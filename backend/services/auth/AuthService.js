/**
 * StashBook Authentication Service
 * Password hashing via Node.js built-in crypto (PBKDF2 + salt).
 * JWT-like tokens via HMAC-SHA256 -- no external dependencies required.
 */

const crypto = require('crypto');
const db = require('../../db');

const JWT_SECRET = process.env.JWT_SECRET || 'sb-super-secret-jwt-key-32-chars-min-2026';
const TOKEN_EXPIRY_HOURS = 72;

const emailService = require('../communication/EmailService');
const ADMIN_EMAIL = 'royalsparesdb2026@gmail.com';

class AuthService {
  formatISTDateTime(date = new Date()) {
    try {
      const d = new Date(date);
      if (isNaN(d.getTime())) return String(date);
      return new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      }).format(d) + ' IST';
    } catch (_) {
      return new Date(date).toLocaleString();
    }
  }

  hashToken(token) {
    return crypto.createHash('sha256').update(String(token).trim()).digest('hex');
  }

  async hashPassword(plaintext) {
    return new Promise((resolve, reject) => {
      const salt = crypto.randomBytes(16).toString('hex');
      crypto.pbkdf2(plaintext, salt, 100000, 64, 'sha512', (err, derivedKey) => {
        if (err) return reject(err);
        resolve(salt + ':' + derivedKey.toString('hex'));
      });
    });
  }

  async verifyPassword(plaintext, stored) {
    return new Promise((resolve, reject) => {
      if (!stored || !stored.includes(':')) return resolve(false);
      const [salt, hash] = stored.split(':');
      crypto.pbkdf2(plaintext, salt, 100000, 64, 'sha512', (err, derivedKey) => {
        if (err) return reject(err);
        const derived = derivedKey.toString('hex');
        try {
          resolve(crypto.timingSafeEqual(Buffer.from(derived, 'hex'), Buffer.from(hash, 'hex')));
        } catch { resolve(false); }
      });
    });
  }

  createToken(payload) {
    const expiresAt = Date.now() + TOKEN_EXPIRY_HOURS * 3600 * 1000;
    const data = { ...payload, expiresAt };
    const encoded = Buffer.from(JSON.stringify(data)).toString('base64url');
    const sig = crypto.createHmac('sha256', JWT_SECRET).update(encoded).digest('base64url');
    return encoded + '.' + sig;
  }

  verifyToken(token) {
    try {
      if (!token || typeof token !== 'string') return null;
      const parts = token.split('.');
      if (parts.length !== 2) return null;
      const [encoded, sig] = parts;
      const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(encoded).digest('base64url');
      if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (payload.expiresAt < Date.now()) return null;
      return payload;
    } catch { return null; }
  }

  async getUserByEmail(email) {
    const res = await db.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    return res.rows[0] || null;
  }

  async getUserById(id) {
    const res = await db.query('SELECT * FROM users WHERE id = $1', [id]);
    return res.rows[0] || null;
  }

  async verifySupabaseAuth(email, password) {
    try {
      const sbUrl = process.env.SUPABASE_URL || 'https://vlqgsudxkxgrcnkdneux.supabase.co';
      const sbKey = process.env.SUPABASE_ANON_KEY || 'sb_publishable_dC7uANC_WrLSlNk45FYPtg_UJZ3xvcb';
      const res = await fetch(`${sbUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          'apikey': sbKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (res.ok && data && data.user) {
        return data;
      }
      return null;
    } catch (err) {
      console.warn('[AuthService] verifySupabaseAuth error:', err.message);
      return null;
    }
  }

  async login(email, password, origin = '') {
    const cleanEmail = (email || '').toLowerCase().trim();
    let user = await this.getUserByEmail(cleanEmail);

    if (!user) {
      // Check if user was created directly in Supabase Auth (Supabase Dashboard -> Authentication -> Users)
      const sbAuth = await this.verifySupabaseAuth(cleanEmail, password);
      if (sbAuth && sbAuth.user) {
        const u = sbAuth.user;
        const bizId = u.user_metadata?.business_id || ('biz-' + String(u.id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16));
        const bizName = u.user_metadata?.business_name || (cleanEmail.split('@')[0] + ' Spares');
        const userName = u.user_metadata?.name || cleanEmail.split('@')[0];

        try {
          await db.query(`
            INSERT INTO businesses (id, name, email, approval_status, created_at, updated_at)
            VALUES ($1, $2, $3, 'approved', NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email
          `, [bizId, bizName, cleanEmail]);

          const hash = await this.hashPassword(password);
          const insRes = await db.query(`
            INSERT INTO users (id, business_id, email, password_hash, name, role, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, 'OWNER', NOW(), NOW())
            ON CONFLICT (email) DO UPDATE SET business_id = EXCLUDED.business_id, password_hash = EXCLUDED.password_hash
            RETURNING *
          `, [u.id || ('usr-' + Date.now()), bizId, cleanEmail, hash, userName]);

          user = insRes.rows[0];
        } catch (dbErr) {
          console.warn('[AuthService] Supabase user sync to PostgreSQL warning:', dbErr.message);
          const token = this.generateToken({
            userId: u.id,
            email: cleanEmail,
            role: 'OWNER',
            businessId: bizId
          });
          return {
            success: true,
            token,
            user: {
              id: u.id,
              email: cleanEmail,
              name: userName,
              role: 'OWNER',
              businessId: bizId,
              businessName: bizName
            }
          };
        }
      }
    }

    if (!user) {
      // Check if this business was approved by the administrator
      const bizCheck = await db.query(
        'SELECT id, name, approval_status FROM businesses WHERE LOWER(email) = $1 ORDER BY created_at ASC LIMIT 1',
        [cleanEmail]
      );

      if (bizCheck.rows.length > 0) {
        const bizRow = bizCheck.rows[0];
        if (bizRow.approval_status === 'approved') {
          // Admin has approved this business! Auto-provision the owner user record with their credentials
          const hash = await this.hashPassword(password);
          const newUserId = 'usr-' + Date.now();
          const insRes = await db.query(
            `INSERT INTO users (id, business_id, email, password_hash, name, role, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, 'OWNER', NOW(), NOW())
             ON CONFLICT (email) DO UPDATE SET business_id = EXCLUDED.business_id, password_hash = EXCLUDED.password_hash
             RETURNING *`,
            [newUserId, bizRow.id, cleanEmail, hash, cleanEmail.split('@')[0]]
          );
          user = insRes.rows[0];
        } else if (bizRow.approval_status === 'rejected') {
          return {
            success: false,
            accessRestricted: true,
            approvalStatus: 'rejected',
            error: 'Access Restricted: Your access request was reviewed and declined by the administrator (royalsparesdb2026@gmail.com).'
          };
        } else if (bizRow.approval_status === 'pending') {
          return {
            success: false,
            accessRestricted: true,
            pendingApproval: true,
            error: 'Access Pending: Your registration request has been submitted and is currently awaiting administrator authorization (royalsparesdb2026@gmail.com). You will be able to sign in as soon as approved.'
          };
        }
      }
    }

    if (!user) {
      // User is NOT in database and NOT in Supabase Auth. Dispatch access approval request with Accept/Decline buttons to royalsparesdb2026@gmail.com
      try {
        await this.requestAccess(cleanEmail, origin);
      } catch (err) {
        console.warn('[AuthService] requestAccess dispatch note:', err.message);
      }

      return {
        success: false,
        accessRestricted: true,
        pendingApproval: true,
        error: 'Access Restricted: An access request notification with approval buttons has been sent to royalsparesdb2026@gmail.com. You will be able to sign in once approved.'
      };
    }

    if (!user.password_hash) {
      // First-time DB user without password hash set: set password hash
      const hash = await this.hashPassword(password);
      await db.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, user.id]);
      user.password_hash = hash;
    } else {
      const valid = await this.verifyPassword(password, user.password_hash);
      if (!valid) {
        return {
          success: false,
          error: 'Incorrect password. Please verify your credentials or click "Forgot Password?" to reset.'
        };
      }
    }

    if (user.business_id) {
      const bRes = await db.query('SELECT approval_status, name FROM businesses WHERE id = $1', [user.business_id]);
      const status = bRes.rows[0]?.approval_status || 'approved';
      if (status === 'pending') {
        return {
          success: false,
          pendingApproval: true,
          approvalStatus: 'pending',
          businessId: user.business_id,
          businessName: bRes.rows[0]?.name || user.name,
          error: 'Your business registration request has been submitted and is awaiting approval by royalsparesdb2026@gmail.com.'
        };
      }
      if (status === 'rejected') {
        return {
          success: false,
          approvalStatus: 'rejected',
          businessId: user.business_id,
          businessName: bRes.rows[0]?.name || user.name,
          error: 'Your registration request has been rejected by the administrator.'
        };
      }
    }

    const bRes = user.business_id ? await db.query('SELECT approval_status, name FROM businesses WHERE id = $1', [user.business_id]) : { rows: [] };
    const bizName = bRes.rows[0]?.name || user.name || 'My Business';
    const token = this.createToken({ userId: user.id, email: user.email, role: user.role, businessId: user.business_id });
    return { success: true, token, user: { ...this.safeUser(user), businessName: bizName } };
  }

  async forgotPassword(email, origin = '') {
    const cleanEmail = (email || '').toLowerCase().trim();
    if (!cleanEmail) return { success: false, error: 'Email is required' };

    const baseUrl = origin || process.env.FRONTEND_URL || 'https://royal-spares.vercel.app';
    const approveToken = crypto.randomBytes(32).toString('hex');
    const rejectToken = crypto.randomBytes(32).toString('hex');
    const appHash = this.hashToken(approveToken);
    const rejHash = this.hashToken(rejectToken);
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);

    try {
      // Invalidate prior unused tokens for this email
      await db.query(`UPDATE password_reset_requests SET used_at = NOW() WHERE email = $1 AND used_at IS NULL`, [cleanEmail]);

      const idApp = `prr-${Date.now()}-app-${Math.random().toString(36).substr(2, 6)}`;
      await db.query(`
        INSERT INTO password_reset_requests (id, email, token_hash, action, status, expires_at, created_at)
        VALUES ($1, $2, $3, 'approve', 'pending', $4, NOW())
      `, [idApp, cleanEmail, appHash, expiresAt]);

      const idRej = `prr-${Date.now()}-rej-${Math.random().toString(36).substr(2, 6)}`;
      await db.query(`
        INSERT INTO password_reset_requests (id, email, token_hash, action, status, expires_at, created_at)
        VALUES ($1, $2, $3, 'reject', 'pending', $4, NOW())
      `, [idRej, cleanEmail, rejHash, expiresAt]);
    } catch (dbErr) {
      console.warn('[AuthService] password_reset_requests DB insert warning:', dbErr.message);
    }

    const approveUrl = `${baseUrl}/api/auth/password-reset/decision-page?action=approve&token=${approveToken}&email=${encodeURIComponent(cleanEmail)}`;
    const rejectUrl = `${baseUrl}/api/auth/password-reset/decision-page?action=reject&token=${rejectToken}&email=${encodeURIComponent(cleanEmail)}`;

    // 1. Send administrative approval email to royalsparesdb2026@gmail.com with Accept and Decline buttons
    try {
      await emailService.sendEmail({
        to: ADMIN_EMAIL,
        subject: `🔒 [Action Required] Password Reset Request: ${cleanEmail}`,
        text: `A password reset was requested for user: ${cleanEmail}. Approve: ${approveUrl} | Decline: ${rejectUrl}`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.06); background: #FFFFFF;">
            <div style="background: linear-gradient(135deg, #0F172A 0%, #1E293B 100%); padding: 22px 26px; color: #fff;">
              <h2 style="margin: 0; font-size: 19px; color: #10B981; font-weight: 800;">StashBook Security • Password Reset Approval</h2>
              <div style="font-size: 13px; color: #94A3B8; margin-top: 4px;">User Credential Management Request</div>
            </div>
            <div style="padding: 26px; color: #1E293B;">
              <p style="font-size: 14px; margin-top: 0; line-height: 1.5;">A user has submitted a password reset request and requires your explicit administrator authorization:</p>
              <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px 18px; margin: 16px 0;">
                <div style="font-size: 12px; color: #64748B;">User Email Address:</div>
                <div style="font-size: 16px; font-weight: 800; color: #0F172A; margin-top: 2px;">${cleanEmail}</div>
                <div style="font-size: 12px; color: #64748B; margin-top: 8px;">Request Timestamp:</div>
                <div style="font-size: 13px; font-weight: 600; color: #334155; margin-top: 2px;">${this.formatISTDateTime()}</div>
              </div>
              <div style="background: #FEF3C7; border: 1px solid #FDE68A; border-radius: 8px; padding: 12px 14px; margin-bottom: 22px; font-size: 12.5px; color: #92400E; line-height: 1.5;">
                <strong>Security Protection:</strong> No password change will be permitted unless you explicitly click <strong>Accept Password Reset</strong> below. Each link is single-use and opens a confirmation screen.
              </div>
              <div style="display: flex; gap: 14px; margin-top: 10px;">
                <a href="${approveUrl}" style="background: #10B981; color: #FFFFFF; font-weight: 700; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 14px; display: inline-block; text-align: center;">
                  Accept Password Reset
                </a>
                <a href="${rejectUrl}" style="background: #EF4444; color: #FFFFFF; font-weight: 700; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 14px; display: inline-block; text-align: center;">
                  Decline Request
                </a>
              </div>
            </div>
            <div style="background: #F1F5F9; padding: 12px 26px; text-align: center; font-size: 11.5px; color: #64748B;">
              StashBook Enterprise Security Layer • Protected by The NexusLab
            </div>
          </div>
        `
      });
    } catch (e) {
      console.warn('[AuthService] forgotPassword admin email warning:', e.message);
    }

    // 2. Acknowledge user that request is pending admin review
    try {
      await emailService.sendEmail({
        to: cleanEmail,
        subject: '🔒 StashBook Password Reset Request Received',
        text: `Your password reset request for ${cleanEmail} has been received and forwarded to the administrator (royalsparesdb2026@gmail.com) for review.`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; background: #fff;">
            <div style="background: #0F172A; padding: 20px 24px; color: #fff;">
              <h2 style="margin: 0; font-size: 18px; color: #10B981;">StashBook Security</h2>
              <div style="font-size: 13px; color: #94A3B8; margin-top: 4px;">Password Reset Request Received</div>
            </div>
            <div style="padding: 24px; background: #fff; color: #1E293B;">
              <p>Your password reset request for <strong>${cleanEmail}</strong> has been received.</p>
              <p>For your security, password resets are gated behind administrator approval. An approval alert has been sent to <strong>royalsparesdb2026@gmail.com</strong>. You will receive a secure reset link once the administrator approves your request.</p>
            </div>
          </div>
        `
      });
    } catch (e) {
      console.warn('[AuthService] forgotPassword user email warning:', e.message);
    }

    return {
      success: true,
      pendingApproval: true,
      message: 'Password reset request forwarded to administrator (royalsparesdb2026@gmail.com) for approval.'
    };
  }

  async renderPasswordResetDecisionScreen({ action, token, email }) {
    if (!token) {
      return this._renderHtmlMessage('Missing Token', 'No verification token provided in approval link.', false);
    }

    const tokenHash = this.hashToken(token);
    const tokenRes = await db.query(
      `SELECT * FROM password_reset_requests WHERE token_hash = $1`,
      [tokenHash]
    );

    if (tokenRes.rows.length === 0) {
      return this._renderHtmlMessage('Invalid Approval Token', 'The link you opened is invalid or does not match any password reset request.', false);
    }

    const row = tokenRes.rows[0];
    if (row.used_at) {
      return this._renderHtmlMessage('Token Already Used', `This decision link has already been used and processed on ${this.formatISTDateTime(row.used_at)}. Duplicate operations are rejected.`, false);
    }

    if (new Date(row.expires_at) < new Date()) {
      return this._renderHtmlMessage('Link Expired', 'This password reset approval link has expired (24-hour limit exceeded).', false);
    }

    const isApprove = (action === 'approve' || row.action === 'approve');
    const actionTitle = isApprove ? 'Confirm Password Reset Approval' : 'Confirm Password Reset Rejection';
    const actionColor = isApprove ? '#10B981' : '#EF4444';
    const actionBtnText = isApprove ? 'Confirm & Send Reset Link to User' : 'Confirm & Decline Request';
    const actionDescription = isApprove
      ? `Approving will generate a secure one-time password reset link and dispatch it to <strong>${row.email}</strong>.`
      : `Rejecting will decline this request. <strong>${row.email}</strong> will NOT be permitted to reset their password.`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${actionTitle} - StashBook</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Inter', sans-serif; background: #0B0F19; color: #FFFFFF; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
    .card { background: rgba(30, 41, 59, 0.95); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 16px; max-width: 500px; width: 100%; padding: 32px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); backdrop-filter: blur(12px); box-sizing: border-box; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; background: ${actionColor}20; color: ${actionColor}; border: 1px solid ${actionColor}50; margin-bottom: 14px; }
    h1 { font-size: 22px; margin: 0 0 10px; font-weight: 800; color: #FFFFFF; }
    p { color: #94A3B8; font-size: 13.5px; line-height: 1.5; margin: 0 0 20px; }
    .info-box { background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(255,255,255,0.06); border-radius: 10px; padding: 14px 16px; margin-bottom: 24px; font-size: 13px; }
    .info-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.04); }
    .info-row:last-child { border-bottom: none; }
    .info-label { color: #64748B; font-weight: 600; }
    .info-val { color: #F8FAFC; font-weight: 700; word-break: break-all; }
    .btn { display: block; width: 100%; padding: 14px; background: ${actionColor}; color: #FFFFFF; border: none; border-radius: 10px; font-size: 15px; font-weight: 700; cursor: pointer; transition: transform 0.1s, opacity 0.2s; box-sizing: border-box; text-align: center; text-decoration: none; }
    .btn:hover { opacity: 0.92; transform: translateY(-1px); }
    .footer { text-align: center; margin-top: 20px; font-size: 11.5px; color: #475569; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">Password Reset Administration</span>
    <h1>${actionTitle}</h1>
    <p>${actionDescription}</p>

    <div class="info-box">
      <div class="info-row">
        <span class="info-label">User Email:</span>
        <span class="info-val">${row.email}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Requested At:</span>
        <span class="info-val">${this.formatISTDateTime(row.created_at)}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Decision Action:</span>
        <span class="info-val" style="color: ${actionColor}; text-transform: uppercase;">${isApprove ? 'Accept' : 'Decline'}</span>
      </div>
    </div>

    <form method="POST" action="/api/auth/password-reset/decide">
      <input type="hidden" name="token" value="${token}">
      <input type="hidden" name="email" value="${row.email}">
      <input type="hidden" name="action" value="${isApprove ? 'approve' : 'reject'}">
      <button type="submit" class="btn">${actionBtnText}</button>
    </form>

    <div class="footer">
      StashBook Enterprise Security • Administrator Control
    </div>
  </div>
</body>
</html>`;
  }

  async processPasswordResetDecision({ token, action, email, origin = '' }) {
    if (!token) throw new Error('Token is required');
    const tokenHash = this.hashToken(token);

    return await db.withTransaction(async (client) => {
      const tRes = await client.query(
        `SELECT * FROM password_reset_requests WHERE token_hash = $1 FOR UPDATE`,
        [tokenHash]
      );
      if (tRes.rows.length === 0) {
        throw new Error('Invalid or non-existent token.');
      }
      const tok = tRes.rows[0];
      if (tok.used_at) {
        throw new Error(`This token has already been used and processed on ${this.formatISTDateTime(tok.used_at)}.`);
      }
      if (new Date(tok.expires_at) < new Date()) {
        throw new Error('This approval link has expired (24-hour limit exceeded).');
      }

      const targetAction = (action || tok.action).toLowerCase();
      const userEmail = tok.email;

      // 1. Mark token as used
      await client.query(`UPDATE password_reset_requests SET used_at = NOW() WHERE id = $1`, [tok.id]);
      // Invalidate counterpart tokens for this request
      await client.query(`UPDATE password_reset_requests SET used_at = NOW() WHERE email = $1 AND used_at IS NULL`, [userEmail]);

      if (targetAction === 'reject') {
        // Send user rejection notification
        try {
          await emailService.sendEmail({
            to: userEmail,
            subject: '🔒 StashBook Password Reset Request Declined',
            text: `Your password reset request for ${userEmail} was reviewed and declined by the administrator.`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 580px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; background: #fff;">
                <div style="background: #1E293B; padding: 20px 24px; color: #fff;">
                  <h2 style="margin: 0; font-size: 18px; color: #EF4444;">StashBook Security Alert</h2>
                  <div style="font-size: 13px; color: #94A3B8; margin-top: 4px;">Password Reset Request Declined</div>
                </div>
                <div style="padding: 24px; color: #1E293B;">
                  <p>Your password reset request for <strong>${userEmail}</strong> was reviewed and declined by the system administrator (royalsparesdb2026@gmail.com).</p>
                  <p>If you believe this was an error or you need assistance accessing your account, please reach out directly to the administrator.</p>
                </div>
              </div>
            `
          });
        } catch (_) {}

        return {
          success: true,
          action: 'reject',
          email: userEmail,
          message: `Password reset request for "${userEmail}" has been declined.`
        };
      }

      // If approve: Generate user reset token
      const userResetToken = crypto.randomBytes(32).toString('hex');
      const userHash = this.hashToken(userResetToken);
      const userExp = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
      const idUserReset = `prr-${Date.now()}-usr-${Math.random().toString(36).substr(2, 6)}`;

      await client.query(`
        INSERT INTO password_reset_requests (id, email, token_hash, action, status, expires_at, created_at)
        VALUES ($1, $2, $3, 'reset', 'approved', $4, NOW())
      `, [idUserReset, userEmail, userHash, userExp]);

      const baseUrl = origin || process.env.FRONTEND_URL || 'https://royal-spares.vercel.app';
      const userResetLink = `${baseUrl}/?action=reset-password&token=${userResetToken}&email=${encodeURIComponent(userEmail)}`;

      // Send email to user with approved reset link
      try {
        await emailService.sendEmail({
          to: userEmail,
          subject: '🔑 [Approved] Reset Your StashBook Password',
          text: `Your password reset request has been approved by the administrator. Set your new password here: ${userResetLink}`,
          html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.06); background: #fff;">
              <div style="background: linear-gradient(135deg, #0F172A 0%, #064E3B 100%); padding: 24px 28px; color: #fff;">
                <h2 style="margin: 0; font-size: 20px; color: #10B981; font-weight: 800;">StashBook • Password Reset Approved</h2>
                <div style="font-size: 13px; color: #A7F3D0; margin-top: 4px;">Administrator Authorized Credential Update</div>
              </div>
              <div style="padding: 28px; color: #1E293B;">
                <p style="font-size: 14.5px; margin-top: 0; line-height: 1.5;">The administrator (royalsparesdb2026@gmail.com) has reviewed and approved your password reset request for <strong>${userEmail}</strong>.</p>
                <div style="text-align: center; margin: 26px 0;">
                  <a href="${userResetLink}" style="display: inline-block; padding: 14px 32px; background: #059669; color: #FFFFFF; font-weight: 800; font-size: 15px; text-decoration: none; border-radius: 8px; box-shadow: 0 4px 12px rgba(5,150,105,0.35);">
                    🔑 Set New Password →
                  </a>
                </div>
                <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 12px 14px; font-size: 12px; color: #64748B; line-height: 1.4;">
                  This link is single-use and will expire in 1 hour. If the button doesn't work, copy and paste this URL into your browser:<br>
                  <span style="word-break: break-all; color: #0284C7;">${userResetLink}</span>
                </div>
              </div>
            </div>
          `
        });
      } catch (err) {
        console.warn('[AuthService] User reset link email warning:', err.message);
      }

      return {
        success: true,
        action: 'approve',
        email: userEmail,
        message: `Password reset approved! A secure reset link has been dispatched to ${userEmail}.`
      };
    });
  }

  async resetPasswordWithToken({ email, token, newPassword }) {
    const cleanEmail = (email || '').toLowerCase().trim();
    if (!cleanEmail || !token || !newPassword) {
      return { success: false, error: 'Email, token, and new password are required' };
    }
    if (newPassword.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters long' };
    }

    const tokenHash = this.hashToken(token);
    const tokenRes = await db.query(`
      SELECT * FROM password_reset_requests 
      WHERE email = $1 AND action = 'reset' AND status = 'approved' AND token_hash = $2 AND used_at IS NULL AND expires_at > NOW()
    `, [cleanEmail, tokenHash]);

    if (tokenRes.rows.length === 0) {
      return {
        success: false,
        error: 'Invalid, expired, or already used password reset link. Please request a new reset.'
      };
    }

    const requestRow = tokenRes.rows[0];

    // Mark reset token as used
    await db.query(`
      UPDATE password_reset_requests SET status = 'used', used_at = NOW() WHERE id = $1
    `, [requestRow.id]);

    // Update password hash in users table
    const hash = await this.hashPassword(newPassword);
    await db.query(`
      UPDATE users SET password_hash = $1, updated_at = NOW() WHERE email = $2
    `, [hash, cleanEmail]);

    return {
      success: true,
      message: 'Your password has been successfully reset. You may now sign in with your new password.'
    };
  }

  _renderHtmlMessage(title, message, isSuccess = false) {
    const color = isSuccess ? '#10B981' : '#EF4444';
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${title} - StashBook</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0B0F19; color: #FFFFFF; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #1E293B; border: 1px solid ${color}40; border-radius: 16px; max-width: 460px; width: 100%; padding: 32px; text-align: center; }
    h1 { font-size: 20px; color: ${color}; margin: 0 0 12px; font-weight: 800; }
    p { color: #CBD5E1; font-size: 14px; line-height: 1.5; margin: 0 0 24px; }
    a { color: #10B981; text-decoration: none; font-weight: 700; font-size: 13.5px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message}</p>
    <a href="/">← Return to StashBook</a>
  </div>
</body>
</html>`;
  }

  async requestAccess(email, origin = '') {
    const cleanEmail = (email || '').toLowerCase().trim();
    if (!cleanEmail) return { success: false, error: 'Email is required' };

    const businessApprovalService = require('../business/BusinessApprovalService');
    const emailSlug = cleanEmail.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    const bizId = 'biz-' + emailSlug;
    const bizName = cleanEmail.split('@')[0] + ' Spares';

    // Ensure pending business row exists
    await db.query(`
      INSERT INTO businesses (id, name, email, approval_status, created_at, updated_at)
      VALUES ($1, $2, $3, 'pending', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `, [bizId, bizName, cleanEmail]).catch(() => {});

    // Generate cryptographic single-click approve and reject links
    try {
      await businessApprovalService.createApprovalRequest({
        businessId: bizId,
        businessName: bizName,
        ownerName: cleanEmail.split('@')[0],
        userEmail: cleanEmail,
        phone: '',
        category: 'New User Access Request',
        origin
      });
    } catch (e) {
      console.warn('[AuthService] requestAccess email warning:', e.message);
    }

    return { success: true, message: 'Access request alert with approval buttons sent to royalsparesdb2026@gmail.com.' };
  }

  async register(data, origin = '') {
    const { email, password, name, businessName, currency, taxId, phone, address, category } = data;
    if (!email || !password || !businessName) return { success: false, error: 'Email, password, and business name are required' };
    const cleanEmail = email.toLowerCase().trim();
    const existing = await this.getUserByEmail(cleanEmail);
    if (existing) return { success: false, error: 'An account with this email already exists. Please sign in.' };

    const passwordHash = await this.hashPassword(password);
    const businessId = 'biz-' + Date.now();
    const userId = 'usr-' + Date.now();

    await db.query(
      `INSERT INTO businesses (id, name, currency, currency_symbol, tax_id, phone, address, email, approval_status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', NOW(), NOW())`,
      [businessId, businessName, currency || 'INR', (currency === 'USD' ? '$' : '₹'), taxId || null, phone || null, address || null, cleanEmail]
    );
    await db.query(
      `INSERT INTO users (id, business_id, email, password_hash, name, role, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'OWNER', NOW(), NOW())`,
      [userId, businessId, cleanEmail, passwordHash, name || businessName || cleanEmail.split('@')[0]]
    );

    // Send admin notification email & generate secure approval tokens
    const businessApprovalService = require('../business/BusinessApprovalService');
    try {
      await businessApprovalService.createApprovalRequest({
        businessId,
        businessName,
        ownerName: name || businessName,
        userEmail: cleanEmail,
        phone: phone || '',
        category: category || 'General Commercial',
        origin
      });
    } catch (e) {
      console.warn('[AuthService] Approval request notification note:', e.message);
    }

    // Do NOT grant access to new business until approved
    return {
      success: true,
      pendingApproval: true,
      approvalStatus: 'pending',
      businessId,
      message: 'Your business registration request has been submitted and is awaiting approval.'
    };
  }

  async me(token) {
    const payload = this.verifyToken(token);
    if (!payload) return { success: false, error: 'Invalid or expired session' };
    const user = await this.getUserById(payload.userId);
    if (!user) return { success: false, error: 'User not found' };

    if (user.business_id) {
      const bRes = await db.query('SELECT approval_status FROM businesses WHERE id = $1', [user.business_id]);
      const status = bRes.rows[0]?.approval_status || 'approved';
      if (status === 'pending') {
        return {
          success: false,
          pendingApproval: true,
          approvalStatus: 'pending',
          error: 'Your business registration request has been submitted and is awaiting approval.'
        };
      }
      if (status === 'rejected') {
        return {
          success: false,
          approvalStatus: 'rejected',
          error: 'Your business registration request has been rejected.'
        };
      }
    }

    return { success: true, user: this.safeUser(user) };
  }

  safeUser(user) {
    return { id: user.id, email: user.email, name: user.name || user.email.split('@')[0], role: user.role, businessId: user.business_id };
  }

  extractToken(req) {
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) return authHeader.slice(7);
    return req.headers['x-sb-auth-token'] || null;
  }

  authenticate(req) {
    const token = this.extractToken(req);
    return this.verifyToken(token);
  }
}

module.exports = new AuthService();
