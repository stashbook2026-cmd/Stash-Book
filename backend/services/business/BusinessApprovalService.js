/**
 * StashBook Business Approval Service (Requirement 4)
 * Secure email-based business approval without an admin dashboard.
 * - Single-use cryptographic tokens (SHA-256 stored in DB)
 * - 24-hour expiration
 * - Two-step confirmation screen (opening link does not execute action immediately)
 * - Atomic database execution to prevent race conditions
 * - Administrator notification dispatched to stashbook2026@gmail.com
 */

const crypto = require('crypto');
const db = require('../../db');
const emailService = require('../communication/EmailService');

const ADMIN_EMAIL = 'stashbook2026@gmail.com';
const TOKEN_EXPIRY_MS = 24 * 60 * 60 * 1000; // 24 hours

class BusinessApprovalService {
  get adminEmail() {
    return ADMIN_EMAIL;
  }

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

  /**
   * Create pending business approval request and send notification email to administrator
   */
  async createApprovalRequest({ businessId, businessName, ownerName, userEmail, phone, category = 'General Goods & Services', origin = '' }) {
    if (!businessId) throw new Error('businessId is required');

    // Generate cryptographically secure tokens
    const approveToken = crypto.randomBytes(32).toString('hex');
    const rejectToken = crypto.randomBytes(32).toString('hex');

    const approveHash = this.hashToken(approveToken);
    const rejectHash = this.hashToken(rejectToken);
    const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_MS);

    // Persist token hashes atomically
    await db.withTransaction(async (client) => {
      // Invalidate any prior unused tokens for this business
      await client.query(
        `UPDATE business_approval_tokens SET used_at = NOW() WHERE business_id = $1 AND used_at IS NULL`,
        [businessId]
      );

      const idApprove = `bat-${Date.now()}-app-${Math.random().toString(36).substr(2, 6)}`;
      await client.query(
        `INSERT INTO business_approval_tokens 
          (id, business_id, user_id, token_hash, action, expires_at, created_at)
         VALUES ($1, $2, $3, $4, 'approve', $5, NOW())`,
        [idApprove, businessId, userEmail, approveHash, expiresAt]
      );

      const idReject = `bat-${Date.now()}-rej-${Math.random().toString(36).substr(2, 6)}`;
      await client.query(
        `INSERT INTO business_approval_tokens 
          (id, business_id, user_id, token_hash, action, expires_at, created_at)
         VALUES ($1, $2, $3, $4, 'reject', $5, NOW())`,
        [idReject, businessId, userEmail, rejectHash, expiresAt]
      );
    });

    // Build decision links
    const baseUrl = origin || process.env.FRONTEND_URL || 'https://stashbook-app.vercel.app';
    const approveUrl = `${baseUrl}/api/business/decision-page?action=approve&token=${approveToken}&bizId=${businessId}`;
    const rejectUrl = `${baseUrl}/api/business/decision-page?action=reject&token=${rejectToken}&bizId=${businessId}`;

    const regDateStr = this.formatISTDateTime();

    const emailSubject = `[Action Required] New Business Registration: ${businessName}`;
    const emailHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Inter', Helvetica, Arial, sans-serif; max-width: 620px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.06);">
        <div style="background: linear-gradient(135deg, #064E3B 0%, #047857 100%); padding: 24px 28px; color: #FFFFFF;">
          <h1 style="margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.3px;">StashBook Administrator Notification</h1>
          <p style="margin: 6px 0 0; font-size: 13px; color: #D1FAE5;">New Business Registration Request Awaiting Approval</p>
        </div>
        <div style="padding: 28px;">
          <p style="font-size: 14px; color: #334155; margin-top: 0; line-height: 1.5;">
            A new business account has been registered on StashBook and requires administrator review. Access to the business workspace remains restricted until you approve this request.
          </p>

          <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 13.5px; border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden;">
            <tr style="background: #F8FAFC; border-bottom: 1px solid #E2E8F0;">
              <td style="padding: 10px 14px; font-weight: 700; color: #475569; width: 38%;">Business / Entity Name</td>
              <td style="padding: 10px 14px; font-weight: 800; color: #0F172A;">${businessName}</td>
            </tr>
            <tr style="border-bottom: 1px solid #E2E8F0;">
              <td style="padding: 10px 14px; font-weight: 700; color: #475569;">Owner Name</td>
              <td style="padding: 10px 14px; color: #0F172A;">${ownerName || 'N/A'}</td>
            </tr>
            <tr style="background: #F8FAFC; border-bottom: 1px solid #E2E8F0;">
              <td style="padding: 10px 14px; font-weight: 700; color: #475569;">Registered User Email</td>
              <td style="padding: 10px 14px; color: #0F172A;"><a href="mailto:${userEmail}" style="color: #059669; text-decoration: none; font-weight: 600;">${userEmail}</a></td>
            </tr>
            <tr style="border-bottom: 1px solid #E2E8F0;">
              <td style="padding: 10px 14px; font-weight: 700; color: #475569;">Contact Number</td>
              <td style="padding: 10px 14px; color: #0F172A;">${phone || 'Not provided'}</td>
            </tr>
            <tr style="background: #F8FAFC; border-bottom: 1px solid #E2E8F0;">
              <td style="padding: 10px 14px; font-weight: 700; color: #475569;">Business Category</td>
              <td style="padding: 10px 14px; color: #0F172A;">${category}</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; font-weight: 700; color: #475569;">Registration Date</td>
              <td style="padding: 10px 14px; color: #0F172A;">${regDateStr}</td>
            </tr>
          </table>

          <div style="background: #FEF3C7; border: 1px solid #FDE68A; border-radius: 8px; padding: 12px 14px; margin-bottom: 24px; font-size: 12px; color: #92400E; line-height: 1.5;">
            <strong>Security Notice:</strong> Clicking an action link below will open a confirmation screen. The action is only executed after explicit confirmation. Each link is single-use and expires in 24 hours.
          </div>

          <div style="display: flex; gap: 14px; margin-top: 10px;">
            <a href="${approveUrl}" style="background: #10B981; color: #FFFFFF; font-weight: 700; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 14px; display: inline-block; text-align: center;">
              Approve Business Access
            </a>
            <a href="${rejectUrl}" style="background: #EF4444; color: #FFFFFF; font-weight: 700; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 14px; display: inline-block; text-align: center;">
              Reject Request
            </a>
          </div>

          <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #E2E8F0; font-size: 11.5px; color: #94A3B8;">
            Direct approval link: <br>
            <span style="word-break: break-all; color: #64748B;">${approveUrl}</span>
          </div>
        </div>
        <div style="background: #F1F5F9; padding: 12px 28px; text-align: center; font-size: 11.5px; color: #64748B;">
          StashBook Enterprise Security • Powered by The NexusLab
        </div>
      </div>
    `;

    // Dispatch email safely
    let emailResult = { success: false };
    try {
      emailResult = await emailService.sendEmail({
        to: ADMIN_EMAIL,
        subject: emailSubject,
        html: emailHtml,
        text: `New Business Registration Request: ${businessName} by ${userEmail}. Approve: ${approveUrl} | Reject: ${rejectUrl}`,
        type: 'Business Registration Approval'
      });
    } catch (err) {
      console.warn('[BusinessApprovalService] Notification email dispatch warning:', err.message);
    }

    return {
      success: true,
      businessId,
      status: 'pending',
      emailDelivered: emailResult.success,
      message: 'Your business registration request has been submitted and is awaiting approval.'
    };
  }

  /**
   * Render Confirmation Screen HTML for Email Link Click (Step 1 of 2)
   * Opening link does NOT immediately approve/reject. It shows confirmation screen.
   */
  async renderDecisionScreen({ action, token, bizId }) {
    if (!token) {
      return this._renderErrorHtml('Missing Token', 'No verification token provided in approval link.');
    }

    const tokenHash = this.hashToken(token);
    const tokenRes = await db.query(
      `SELECT t.*, b.name as business_name, b.email as business_email, b.phone as business_phone, b.approval_status
       FROM business_approval_tokens t
       JOIN businesses b ON t.business_id = b.id
       WHERE t.token_hash = $1`,
      [tokenHash]
    );

    if (tokenRes.rows.length === 0) {
      return this._renderErrorHtml('Invalid Approval Token', 'The link you opened is invalid or does not match any registration request.');
    }

    const row = tokenRes.rows[0];

    if (row.used_at) {
      if (row.approval_status === 'approved') {
        return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Business Approved - StashBook</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0B0F19; color: #FFFFFF; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #1E293B; border: 1px solid #10B981; border-radius: 16px; max-width: 480px; width: 100%; padding: 36px; text-align: center; }
    .icon { font-size: 48px; margin-bottom: 16px; }
    h1 { font-size: 22px; color: #10B981; margin: 0 0 12px; font-weight: 800; }
    p { color: #CBD5E1; font-size: 14.5px; line-height: 1.6; margin: 0 0 24px; }
    .btn { display: inline-block; padding: 12px 28px; background: #10B981; color: #FFFFFF; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 14px; }
    .meta { font-size: 12px; color: #64748B; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 16px; margin-top: 24px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✅</div>
    <h1>Business Already Approved</h1>
    <p>The registration for <strong>${row.business_name}</strong> was already approved and processed on ${this.formatISTDateTime(row.used_at)}. The account is active and the owner can sign in immediately.</p>
    <a href="/" class="btn">Go to StashBook Home / Sign In →</a>
    <div class="meta">Processed securely • Powered by StashBook Enterprise</div>
  </div>
</body>
</html>`;
      }
      return this._renderErrorHtml('Token Already Used', `This decision link has already been used and processed on ${this.formatISTDateTime(row.used_at)}. Duplicate or repeated operations are rejected.`);
    }

    if (new Date(row.expires_at) < new Date()) {
      return this._renderErrorHtml('Link Expired', 'This approval link has expired (24-hour limit exceeded). Please request a new registration.');
    }

    const isApprove = (action === 'approve' || row.action === 'approve');
    const actionTitle = isApprove ? 'Confirm Business Approval' : 'Confirm Business Rejection';
    const actionColor = isApprove ? '#10B981' : '#EF4444';
    const actionBtnText = isApprove ? 'Confirm & Approve Business' : 'Confirm & Reject Request';
    const actionDescription = isApprove
      ? `Approving will grant <strong>${row.business_name}</strong> immediate access to their StashBook business workspace.`
      : `Rejecting will block <strong>${row.business_name}</strong> from accessing workspace features.`;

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
    .info-val { color: #F8FAFC; font-weight: 700; }
    .btn { display: block; width: 100%; padding: 14px; background: ${actionColor}; color: #FFFFFF; border: none; border-radius: 10px; font-size: 15px; font-weight: 700; cursor: pointer; transition: transform 0.1s, opacity 0.2s; box-sizing: border-box; text-align: center; text-decoration: none; }
    .btn:hover { opacity: 0.92; transform: translateY(-1px); }
    .footer { text-align: center; margin-top: 20px; font-size: 11.5px; color: #475569; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">Administrator Confirmation</span>
    <h1>${actionTitle}</h1>
    <p>${actionDescription}</p>

    <div class="info-box">
      <div class="info-row">
        <span class="info-label">Business:</span>
        <span class="info-val">${row.business_name}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Owner Email:</span>
        <span class="info-val">${row.business_email || row.user_id}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Current Status:</span>
        <span class="info-val" style="text-transform: capitalize;">${row.approval_status}</span>
      </div>
    </div>

    <form method="POST" action="/api/business/decide">
      <input type="hidden" name="token" value="${token}">
      <input type="hidden" name="action" value="${isApprove ? 'approve' : 'reject'}">
      <button type="submit" class="btn">${actionBtnText}</button>
    </form>

    <div class="footer">
      StashBook Security Layer • Powered by The NexusLab
    </div>
  </div>
</body>
</html>`;
  }

  _renderErrorHtml(title, message) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${title} - StashBook</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0B0F19; color: #FFFFFF; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #1E293B; border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 16px; max-width: 460px; width: 100%; padding: 32px; text-align: center; }
    h1 { font-size: 20px; color: #EF4444; margin: 0 0 12px; font-weight: 800; }
    p { color: #94A3B8; font-size: 14px; line-height: 1.5; margin: 0 0 24px; }
    a { color: #10B981; text-decoration: none; font-weight: 700; font-size: 13.5px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message}</p>
    <a href="/">← Return to StashBook Home</a>
  </div>
</body>
</html>`;
  }

  /**
   * Process decision atomically (Step 2 of 2: upon explicit administrator confirmation)
   */
  async processDecision({ token, action }) {
    if (!token) throw new Error('Token is required');
    const tokenHash = this.hashToken(token);

    return await db.withTransaction(async (client) => {
      // Query token with FOR UPDATE to serialize concurrent attempts
      const tRes = await client.query(
        `SELECT * FROM business_approval_tokens WHERE token_hash = $1 FOR UPDATE`,
        [tokenHash]
      );

      if (tRes.rows.length === 0) {
        throw new Error('Invalid verification token.');
      }

      const tok = tRes.rows[0];

      if (tok.used_at) {
        const bCheck = await client.query('SELECT approval_status, name FROM businesses WHERE id = $1', [tok.business_id]);
        if (bCheck.rows[0]?.approval_status === 'approved') {
          return {
            success: true,
            action: 'approve',
            approvalStatus: 'approved',
            businessId: tok.business_id,
            businessName: bCheck.rows[0]?.name || '',
            message: `Business "${bCheck.rows[0]?.name}" is already approved. The owner can access their workspace.`
          };
        }
        throw new Error(`This token has already been used and processed on ${this.formatISTDateTime(tok.used_at)}.`);
      }

      if (new Date(tok.expires_at) < new Date()) {
        throw new Error('This approval link has expired (24-hour limit exceeded).');
      }

      const targetAction = (action || tok.action).toLowerCase();
      if (targetAction !== 'approve' && targetAction !== 'reject') {
        throw new Error('Invalid action. Must be approve or reject.');
      }

      const newStatus = targetAction === 'approve' ? 'approved' : 'rejected';

      // 1. Mark this token as used
      await client.query(
        `UPDATE business_approval_tokens SET used_at = NOW() WHERE id = $1`,
        [tok.id]
      );

      // 2. Invalidate other tokens for this business so counterpart action cannot be executed later
      await client.query(
        `UPDATE business_approval_tokens SET used_at = NOW() WHERE business_id = $1 AND used_at IS NULL`,
        [tok.business_id]
      );

      // 3. Atomically update business approval_status
      const bRes = await client.query(
        `UPDATE businesses 
         SET approval_status = $1, updated_at = NOW() 
         WHERE id = $2 
         RETURNING id, name, email, approval_status`,
        [newStatus, tok.business_id]
      );

      const updatedBiz = bRes.rows[0];

      // Auto-provision user record for the owner so they can log in immediately
      if (newStatus === 'approved' && tok.user_id && tok.user_id.includes('@')) {
        const uEmail = tok.user_id.toLowerCase().trim();
        const uChk = await client.query('SELECT id FROM users WHERE LOWER(email) = $1', [uEmail]);
        if (uChk.rows.length === 0) {
          const newUid = 'usr-' + Date.now();
          await client.query(
            `INSERT INTO users (id, business_id, email, name, role, created_at, updated_at)
             VALUES ($1, $2, $3, $4, 'OWNER', NOW(), NOW())
             ON CONFLICT (email) DO UPDATE SET business_id = EXCLUDED.business_id`,
            [newUid, tok.business_id, uEmail, uEmail.split('@')[0]]
          );
        }
      }

      return {
        success: true,
        action: targetAction,
        approvalStatus: newStatus,
        businessId: tok.business_id,
        businessName: updatedBiz ? updatedBiz.name : '',
        message: targetAction === 'approve'
          ? `Business "${updatedBiz?.name}" has been successfully approved. The owner can now access their workspace.`
          : `Business "${updatedBiz?.name}" registration request has been rejected.`
      };
    });
  }
}

module.exports = new BusinessApprovalService();
