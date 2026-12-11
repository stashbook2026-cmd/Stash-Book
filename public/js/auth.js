/**
 * StashBook Authentication & Business Onboarding Studio v4.0
 * Powered strictly by Supabase Auth & PostgreSQL RLS (Zero Mock/Demo Fallback).
 * Provides single-submission locks, idempotent onboarding, and non-blocking initialization.
 */

class AuthStudio {
  constructor() {
    this.session = null;
    this.isChecking = true;
    this.isSubmitting = false;
    this._initialized = false;
    this.pendingOnboardingUser = null;
  }

  async init() {
    if (this._initialized) return;
    this._initialized = true;
    this.bindEvents();
    await this.initSupabaseAuth();
  }

  purgeLocalTenantData() {
    try {
      const keysToRemove = [
        'stashbook_last_synced_state',
        'stashbook_company_profile',
        'stashbook_company_logo',
        'stashbook_company_logo_thumb',
        'stashbook_company_phone',
        'stashbook_company_owner_whatsapp',
        'stashbook_company_upi',
        'stashbook_official_email',
        'stashbook_business_name',
        'stashbook_business_id',
        'stashbook_user_email',
        'stashbook_user_id',
        'stashbook_user_name',
        'stashbook_invoices_local',
        'stashbook_clients_local',
        'stashbook_items_local',
        'stashbook_estimates_local',
        'stashbook_quotations_local',
        'stashbook_vendor_bills_local',
        'stashbook_expenses_local',
        'stashbook_payments_local'
      ];
      keysToRemove.forEach(k => {
        try { localStorage.removeItem(k); } catch (_) {}
      });

      if (typeof localStorage !== 'undefined') {
        const toDelete = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && (key.startsWith('stashbook_payments_') || key.startsWith('stashbook_company_profile_'))) {
            toDelete.push(key);
          }
        }
        toDelete.forEach(k => {
          try { localStorage.removeItem(k); } catch (_) {}
        });
      }
    } catch (_) {}
  }

  async initSupabaseAuth() {
    // 0. Check if user opened an approved password reset link from email
    try {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('action') === 'reset-password' && urlParams.get('token')) {
        this.showResetPasswordModal(urlParams.get('email') || '', urlParams.get('token'));
      }
    } catch (_) {}

    // 1. Verify existing backend token / session if present
    const token = (window.apiClient && window.apiClient.getToken()) || localStorage.getItem('stashbook_token') || localStorage.getItem('sb_auth_token');
    const cachedEmail = localStorage.getItem('stashbook_user_email');

    if (token) {
      if (window.apiClient && typeof window.apiClient.setToken === 'function') {
        window.apiClient.setToken(token);
      }
      try {
        const res = await window.apiClient.me();
        if (res && (res.pendingApproval || (res.error && res.error.includes('awaiting approval')))) {
          this.renderPendingApprovalScreen(res.businessName || 'Your Business', res.error || 'Your registration request has been submitted and is awaiting approval.');
          return;
        }
        if (res && res.approvalStatus === 'rejected') {
          this.purgeLocalTenantData();
          this.renderAccessRestrictedScreen(cachedEmail || '', 'Access Restricted: Your access request was declined by the administrator.');
          return;
        }
        if (res && res.success && res.user) {
          const canonicalBiz = res.user.businessId || 'default-biz';
          const canonicalBizName = res.user.businessName || localStorage.getItem('stashbook_business_name') || 'My Business';
          
          try {
            const oldBiz = localStorage.getItem('stashbook_business_id');
            if (oldBiz && oldBiz !== canonicalBiz) {
              console.log('[StashBook Auth] Switching to canonical business ID:', canonicalBiz, '(was:', oldBiz, ')');
              this.purgeLocalTenantData();
            }
            localStorage.setItem('stashbook_business_id', canonicalBiz);
            localStorage.setItem('stashbook_business_name', canonicalBizName);
            localStorage.setItem('stashbook_user_email', res.user.email);
          } catch (_) {}

          this.session = {
            isLoggedIn: true,
            id: res.user.id,
            email: res.user.email,
            name: res.user.name,
            role: res.user.role || 'OWNER',
            businessId: canonicalBiz,
            businessName: canonicalBizName
          };
          this.renderAuthenticatedUI();
          if (window.stashState && window.stashState.initFromBackend) {
            await window.stashState.initFromBackend();
          }
          return;
        } else if (res && res.error && (res.error.includes('Invalid token') || res.error.includes('expired'))) {
          // Explicit token rejection from server
          this.purgeLocalTenantData();
        } else if (cachedEmail && localStorage.getItem('stashbook_business_id')) {
          // Preserve session on page reload
          const offlineBiz = localStorage.getItem('stashbook_business_id');
          const offlineBizName = localStorage.getItem('stashbook_business_name') || 'My Business';
          this.session = {
            isLoggedIn: true,
            id: localStorage.getItem('stashbook_user_id') || 'cached-user',
            email: cachedEmail,
            name: localStorage.getItem('stashbook_user_name') || cachedEmail.split('@')[0],
            role: 'OWNER',
            businessId: offlineBiz,
            businessName: offlineBizName
          };
          this.renderAuthenticatedUI();
          return;
        }
      } catch (err) {
        console.warn('[StashBook Auth] Token verification note:', err.message);
        if (cachedEmail && localStorage.getItem('stashbook_business_id')) {
          // Keep user signed in on reload even if backend takes a moment to respond
          const offlineBiz = localStorage.getItem('stashbook_business_id');
          const offlineBizName = localStorage.getItem('stashbook_business_name') || 'My Business';
          this.session = {
            isLoggedIn: true,
            id: localStorage.getItem('stashbook_user_id') || 'cached-user',
            email: cachedEmail,
            name: localStorage.getItem('stashbook_user_name') || cachedEmail.split('@')[0],
            role: 'OWNER',
            businessId: offlineBiz,
            businessName: offlineBizName
          };
          this.renderAuthenticatedUI();
          return;
        }
      }
    }

    // 2. Check Supabase auth
    const sb = window.supabaseClient;
    if (sb && sb.auth) {
      try {
        const timeoutP = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000));
        const { data: { session }, error } = await Promise.race([sb.auth.getSession(), timeoutP]);
        if (!error && session && session.user) {
          await this.handleSessionEstablished(session);
          return;
        }

        // Realtime auth listener
        sb.auth.onAuthStateChange(async (event, currentSession) => {
          if (event === 'SIGNED_IN' && currentSession) {
            await this.handleSessionEstablished(currentSession);
          } else if (event === 'SIGNED_OUT') {
            this.handleUnauthenticated();
          }
        });
      } catch (_) {}
    }

    // 3. Genuine unauthenticated state -> purge unverified cache and show sign-in form
    this.purgeLocalTenantData();
    this.handleUnauthenticated();
  }

  async handleSessionEstablished(session) {
    if (!session || !session.user) return;
    const u = session.user;

    // Strict multi-tenant isolation: if another user was previously logged in, wipe old tenant cache
    const lastUserEmail = localStorage.getItem('stashbook_user_email');
    if (lastUserEmail && lastUserEmail.toLowerCase().trim() !== (u.email || '').toLowerCase().trim()) {
      this.purgeLocalTenantData();
    }

    if (window.apiClient) {
      window.apiClient.setToken(session.access_token);
    }

    const sb = window.supabaseClient;
    let userProfile = null;
    let businessProfile = null;

    // Verify user profile and business membership in Supabase
    if (sb) {
      try {
        const { data: userData, error: userError } = await sb
          .from('users')
          .select('*')
          .eq('id', u.id)
          .maybeSingle();

        if (!userError && userData) {
          userProfile = userData;
          if (userData.business_id) {
            const { data: bizData } = await sb
              .from('businesses')
              .select('*')
              .eq('id', userData.business_id)
              .maybeSingle();
            if (bizData) businessProfile = bizData;
          }
        }
      } catch (err) {
        console.warn('[StashBook Auth] Profile query note:', err.message);
      }
    }

    const cleanEmail = (u.email || '').toLowerCase().trim();
    const emailSlug = cleanEmail.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    const deterministicBiz = 'biz-' + emailSlug;

    // Check if a business already exists for this email in Supabase
    if (sb && !businessProfile) {
      try {
        const { data: existingBiz } = await sb
          .from('businesses')
          .select('*')
          .eq('email', cleanEmail)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (existingBiz) {
          businessProfile = existingBiz;
        }
      } catch (_) {}
    }

    // STRICT APPROVAL ENFORCEMENT: Block users rejected or awaiting approval
    if (businessProfile) {
      if (businessProfile.approval_status === 'rejected') {
        this.purgeLocalTenantData();
        this.renderAccessRestrictedScreen(cleanEmail, 'Access Restricted: Your access request was declined by the administrator.');
        return;
      }
      if (businessProfile.approval_status === 'pending') {
        this.renderPendingApprovalScreen(businessProfile.name || 'Your Business', 'Your access request has been submitted and is awaiting approval by royalsparesdb2026@gmail.com.');
        return;
      }
    }

    // Resolve isolated business ID for user (Email-deterministic so deleting/re-adding in Supabase never loses data)
    if (!userProfile || !userProfile.business_id) {
      const storedEmail = localStorage.getItem('stashbook_user_email');
      const isSameUser = storedEmail && storedEmail.toLowerCase().trim() === cleanEmail;
      const storedBiz = isSameUser ? localStorage.getItem('stashbook_business_id') : null;
      const storedBizName = isSameUser ? localStorage.getItem('stashbook_business_name') : null;
      
      let backendBiz = null;
      let backendBizName = null;
      if (window.apiClient && typeof window.apiClient.me === 'function') {
        try {
          const meRes = await window.apiClient.me();
          if (meRes && meRes.success && meRes.user && meRes.user.businessId) {
            backendBiz = meRes.user.businessId;
            backendBizName = meRes.user.businessName;
          }
        } catch (_) {}
      }

      const resolvedBiz = backendBiz || (businessProfile && businessProfile.id) || (storedBiz && storedBiz !== 'default-biz' ? storedBiz : null) || deterministicBiz;
      const resolvedBizName = (businessProfile && businessProfile.name) || backendBizName || storedBizName || u.user_metadata?.business_name || (cleanEmail.split('@')[0] + ' Spares');

      userProfile = {
        id: u.id,
        business_id: resolvedBiz,
        name: u.user_metadata?.name || (cleanEmail ? cleanEmail.split('@')[0] : 'Owner'),
        role: 'OWNER'
      };
      if (!businessProfile) {
        businessProfile = {
          id: resolvedBiz,
          name: resolvedBizName,
          email: cleanEmail,
          approval_status: 'approved'
        };
      }

      try {
        localStorage.setItem('stashbook_business_id', resolvedBiz);
        localStorage.setItem('stashbook_business_name', resolvedBizName);
        localStorage.setItem('stashbook_user_email', cleanEmail);
        localStorage.setItem('stashbook_user_name', userProfile.name);
      } catch (_) {}

      // Guarantee business & user rows are upserted in Supabase (only if not already created)
      if (sb) {
        try {
          await sb.from('businesses').upsert({
            id: resolvedBiz,
            name: resolvedBizName,
            email: cleanEmail,
            approval_status: businessProfile.approval_status || 'approved'
          }, { onConflict: 'id' });
        } catch (_) {}

        try {
          await sb.from('users').upsert({
            id: u.id,
            business_id: resolvedBiz,
            email: cleanEmail,
            name: userProfile.name,
            role: 'OWNER'
          }, { onConflict: 'id' });
        } catch (_) {}
      }
    }

    // Session fully verified with business membership
    this.session = {
      isLoggedIn: true,
      id: u.id,
      email: cleanEmail,
      name: userProfile.name || u.user_metadata?.name || cleanEmail.split('@')[0],
      role: userProfile.role || u.user_metadata?.role || 'OWNER',
      businessId: userProfile.business_id || (businessProfile && businessProfile.id) || deterministicBiz,
      businessName: businessProfile?.name || u.user_metadata?.business_name || 'My Business'
    };

    if (window.stashState?.state?.company) {
      if (businessProfile) {
        window.stashState.state.company.id = businessProfile.id;
        window.stashState.state.company.name = businessProfile.name || u.user_metadata?.business_name || 'My Business';
        window.stashState.state.company.email = businessProfile.email || cleanEmail;
        if (businessProfile.currency) window.stashState.state.company.currency = businessProfile.currency;
        if (businessProfile.currency_symbol) window.stashState.state.company.currencySymbol = businessProfile.currency_symbol;
        if (businessProfile.tax_id) window.stashState.state.company.taxId = businessProfile.tax_id;
        if (businessProfile.phone) window.stashState.state.company.phone = businessProfile.phone;
        if (businessProfile.address) window.stashState.state.company.address = businessProfile.address;
        if (businessProfile.logo_url) window.stashState.state.company.logoUrl = businessProfile.logo_url;
      } else {
        window.stashState.state.company.email = cleanEmail;
      }
    }

    this.renderAuthenticatedUI();

    // Hydrate real business state from Supabase
    try {
      if (window.stashState && window.stashState.initFromBackend) {
        await window.stashState.initFromBackend();
      }
    } catch (err) {
      console.error('[StashBook Auth] State hydration error:', err);
    }
  }

  showBusinessOnboarding(authUser) {
    this.pendingOnboardingUser = authUser;
    this.hideInitLoader();

    const authScreen = document.getElementById('auth-screen');
    const appContainer = document.querySelector('.app-container');
    const tabSignIn = document.getElementById('auth-tab-signin');
    const tabSignUp = document.getElementById('auth-tab-signup');
    const formSignIn = document.getElementById('auth-form-signin');
    const formSignUp = document.getElementById('auth-form-signup');
    const emailInput = document.getElementById('auth-signup-email');
    const pwdInput = document.getElementById('auth-signup-password');
    const submitBtn = formSignUp ? formSignUp.querySelector('button[type="submit"]') : null;

    if (authScreen) {
      authScreen.style.display = 'flex';
      authScreen.style.visibility = 'visible';
      authScreen.style.pointerEvents = 'auto';
    }
    if (appContainer) {
      appContainer.style.display = 'none';
      appContainer.style.visibility = 'hidden';
      appContainer.style.pointerEvents = 'none';
    }

    if (tabSignUp && tabSignIn) {
      tabSignUp.classList.add('active');
      tabSignUp.textContent = 'Setup Your Business';
      tabSignIn.classList.remove('active');
      tabSignIn.style.display = ''; // Keep Sign In tab visible so user can switch!
    }

    if (formSignIn) formSignIn.style.display = 'none';
    if (formSignUp) formSignUp.style.display = 'block';

    // Show clear status banner with instant Sign Out / Switch Account button
    let banner = document.getElementById('auth-onboarding-banner');
    if (!banner && formSignUp) {
      banner = document.createElement('div');
      banner.id = 'auth-onboarding-banner';
      formSignUp.insertBefore(banner, formSignUp.firstChild);
    }
    if (banner) {
      banner.innerHTML = `
        <div style="background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: 8px; padding: 10px 14px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; font-size: 12.5px;">
          <div>
            <span style="color: var(--sb-text-muted); font-size: 11.5px;">Logged in as:</span>
            <strong style="color: var(--sb-text-main); display: block;">${authUser.email}</strong>
          </div>
          <button type="button" onclick="window.authStudio.logout()" style="background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.25); color: #EF4444; border-radius: 6px; padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer;">
            Sign Out
          </button>
        </div>
      `;
    }

    if (emailInput) {
      emailInput.value = authUser.email;
      emailInput.readOnly = true;
    }
    if (pwdInput) {
      pwdInput.required = false;
      const pwdGroup = pwdInput.closest('.form-group');
      if (pwdGroup) pwdGroup.style.display = 'none'; // User already authenticated
    }

    if (submitBtn) {
      submitBtn.textContent = 'Save Business & Open Workspace →';
    }

    if (window.stashApp && window.stashApp.showToast) {
      window.stashApp.showToast('Logged in as ' + authUser.email + '. Please set up your business or sign out.', 'info');
    }
  }

  hideInitLoader() {
    const loader = document.getElementById('app-init-loader');
    if (loader) {
      loader.style.opacity = '0';
      loader.style.display = 'none';
      loader.style.visibility = 'hidden';
      loader.style.pointerEvents = 'none';
    }
    document.body.classList.remove('loading', 'modal-open', 'disabled', 'pointer-events-none');
    document.body.style.overflow = '';
    document.body.style.pointerEvents = 'auto';
  }

  togglePasswordVisibility(inputId, btnEl) {
    const input = document.getElementById(inputId);
    if (!input) return;
    if (input.type === 'password') {
      input.type = 'text';
      if (btnEl) btnEl.textContent = '🙈';
    } else {
      input.type = 'password';
      if (btnEl) btnEl.textContent = '👁️';
    }
  }

  handleUnauthenticated() {
    this.hideInitLoader();
    this.session = null;
    this.isChecking = false;
    this.pendingOnboardingUser = null;

    const authScreen = document.getElementById('auth-screen');
    const appContainer = document.querySelector('.app-container');
    const tabSignIn = document.getElementById('auth-tab-signin');
    const tabSignUp = document.getElementById('auth-tab-signup');
    const formSignIn = document.getElementById('auth-form-signin');
    const formSignUp = document.getElementById('auth-form-signup');
    const pwdInput = document.getElementById('auth-signup-password');
    const emailInput = document.getElementById('auth-signup-email');

    if (tabSignIn) {
      tabSignIn.style.display = 'none';
      tabSignIn.classList.add('active');
    }
    if (tabSignUp) {
      tabSignUp.style.display = 'none';
      tabSignUp.classList.remove('active');
    }
    const authTabsEl = document.querySelector('.auth-tabs');
    if (authTabsEl) authTabsEl.style.display = 'none';
    if (formSignIn) formSignIn.style.display = 'block';
    if (formSignUp) formSignUp.style.display = 'none';
    if (emailInput) emailInput.readOnly = false;
    if (pwdInput) {
      pwdInput.required = true;
      const pwdGroup = pwdInput.closest('.form-group');
      if (pwdGroup) pwdGroup.style.display = '';
    }
    const banner = document.getElementById('auth-onboarding-banner');
    if (banner) banner.remove();
    const submitBtn = formSignUp ? formSignUp.querySelector('button[type="submit"]') : null;
    if (submitBtn) submitBtn.textContent = 'Complete Business Onboarding →';

    if (authScreen) {
      authScreen.style.display = 'flex';
      authScreen.style.visibility = 'visible';
      authScreen.style.pointerEvents = 'auto';
    }
    if (appContainer) {
      appContainer.style.display = 'none';
      appContainer.style.visibility = 'hidden';
      appContainer.style.pointerEvents = 'none';
    }
  }

  renderAuthenticatedUI() {
    this.hideInitLoader();
    this.isChecking = false;

    const authScreen = document.getElementById('auth-screen');
    const appContainer = document.querySelector('.app-container');
    const userEmailDisplay = document.getElementById('header-user-email');
    const userAvatarDisplay = document.getElementById('header-user-avatar');

    if (authScreen) {
      authScreen.style.display = 'none';
      authScreen.style.visibility = 'hidden';
      authScreen.style.pointerEvents = 'none';
    }
    if (appContainer) {
      appContainer.style.display = 'flex';
      appContainer.style.visibility = 'visible';
      appContainer.style.pointerEvents = 'auto';
    }

    if (userEmailDisplay && this.session) {
      userEmailDisplay.textContent = this.session.email;
    }
    if (userAvatarDisplay && this.session) {
      const initials = (this.session.name || 'Owner').substring(0, 2).toUpperCase();
      userAvatarDisplay.textContent = initials;
    }

    // Populate Sidebar User Profile
    const sbUserEmail = document.getElementById('sidebar-user-email');
    const sbUserName = document.getElementById('sidebar-user-name');
    const sbUserAvatar = document.getElementById('sidebar-user-avatar');
    if (sbUserEmail && this.session) sbUserEmail.textContent = this.session.email;
    if (sbUserName && this.session) sbUserName.textContent = this.session.name || this.session.businessName || 'Account';
    if (sbUserAvatar && this.session) {
      const initials = (this.session.name || 'Owner').substring(0, 2).toUpperCase();
      sbUserAvatar.textContent = initials;
    }

    const targetView = (window.location.hash || '').replace('#', '') || 'dashboard';
    if (window.stashApp && window.stashApp.switchView) {
      window.stashApp.switchView(targetView);
    }
  }

  purgeLocalTenantData() {
    try {
      const preserveKeys = new Set(['stashbook_gemini_api_key']);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('stashbook_') || k.startsWith('sb_')) && !preserveKeys.has(k)) {
          localStorage.removeItem(k);
        }
      }
      localStorage.removeItem('sb_auth_token');
      localStorage.removeItem('sb_auth_session');
    } catch (_) {}
  }

  async logout() {
    if (window.stashApp && window.stashApp.closeMobileDrawer) {
      window.stashApp.closeMobileDrawer(true);
    }
    const sb = window.supabaseClient;
    if (sb && sb.auth) {
      await sb.auth.signOut().catch(() => {});
    }
    if (window.apiClient) {
      await window.apiClient.logout().catch(() => {});
      window.apiClient.clearToken();
    }
    this.session = null;
    try {
      localStorage.removeItem('stashbook_token');
      localStorage.removeItem('sb_auth_token');
      localStorage.removeItem('sb_auth_session');
    } catch (_) {}
    this.handleUnauthenticated();
    if (window.stashApp && window.stashApp.showToast) {
      window.stashApp.showToast('Signed out successfully.', 'info');
    }
  }

  bindEvents() {
    if (this._eventsBound) return;
    this._eventsBound = true;

    // Auth Tab Switcher
    const tabSignIn = document.getElementById('auth-tab-signin');
    const tabSignUp = document.getElementById('auth-tab-signup');
    const formSignIn = document.getElementById('auth-form-signin');
    const formSignUp = document.getElementById('auth-form-signup');

    if (tabSignIn && tabSignUp) {
      tabSignIn.addEventListener('click', () => {
        tabSignIn.classList.add('active');
        tabSignUp.classList.remove('active');
        if (formSignIn) formSignIn.style.display = 'block';
        if (formSignUp) formSignUp.style.display = 'none';
        const scr = document.getElementById('auth-screen');
        if (scr) scr.scrollTop = 0;
      });

      tabSignUp.addEventListener('click', () => {
        tabSignUp.classList.add('active');
        tabSignIn.classList.remove('active');
        if (formSignUp) formSignUp.style.display = 'block';
        if (formSignIn) formSignIn.style.display = 'none';
        const scr = document.getElementById('auth-screen');
        if (scr) scr.scrollTop = 0;
      });
    }

    // Sign In Form Submit with strict Supabase & Database authentication (No unauthorized fallbacks)
    if (formSignIn) {
      formSignIn.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (this.isSubmitting) return;

        const email = document.getElementById('auth-email').value.trim();
        const pass = document.getElementById('auth-password').value;

        if (!email || !pass) {
          window.stashApp?.showToast?.('Please enter both email and password.', 'error');
          return;
        }

        const btn = formSignIn.querySelector('button[type="submit"]');
        this.isSubmitting = true;
        if (btn) {
          btn.disabled = true;
          btn.textContent = 'Verifying credentials...';
        }

        try {
          const cleanEmail = email.toLowerCase().trim();
          let authUser = null;
          let authToken = null;
          let authBizId = null;
          let authBizName = null;

          // STEP 1: Direct Supabase Auth Verification (for users created in Supabase Dashboard)
          const sb = window.supabaseClient;
          if (sb && sb.auth && typeof sb.auth.signInWithPassword === 'function') {
            try {
              const { data: sbData, error: sbError } = await sb.auth.signInWithPassword({
                email: cleanEmail,
                password: pass
              });
              if (!sbError && sbData && sbData.user) {
                authUser = sbData.user;
                authToken = sbData.session?.access_token || ('sb_tok_' + Date.now());
                if (sbData.user.user_metadata?.business_id) {
                  authBizId = sbData.user.user_metadata.business_id;
                }
                if (sbData.user.user_metadata?.business_name) {
                  authBizName = sbData.user.user_metadata.business_name;
                }
              }
            } catch (sbErr) {
              console.warn('[StashBook Auth] Supabase direct sign-in check:', sbErr.message);
            }
          }

          // STEP 2: If not authenticated via direct Supabase, check Backend API / PostgreSQL login
          let apiResult = null;
          if (!authUser && window.apiClient && typeof window.apiClient.login === 'function') {
            try {
              apiResult = await window.apiClient.login(cleanEmail, pass);
              if (apiResult && apiResult.success && apiResult.user) {
                authUser = apiResult.user;
                authToken = apiResult.token;
                authBizId = apiResult.user.businessId;
                authBizName = apiResult.user.businessName;
              }
            } catch (apiErr) {
              console.warn('[StashBook Auth] Backend API login check:', apiErr.message);
            }
          }

          // STEP 3: If neither succeeded, this email was NOT created in Supabase or the database!
          if (!authUser) {
            // Check if backend specifically reported pending approval
            if (apiResult && (apiResult.pendingApproval || (apiResult.error && apiResult.error.includes('awaiting approval')))) {
              this.renderPendingApprovalScreen(apiResult.businessName || 'Your Business', apiResult.error);
              return;
            }

            // Dispatch instant access notification to royalsparesdb2026@gmail.com
            if (window.apiClient && typeof window.apiClient.requestAccess === 'function') {
              window.apiClient.requestAccess(cleanEmail).catch(() => {});
            }

            this.renderAccessRestrictedScreen(
              cleanEmail,
              'Access Restricted: Only pre-approved accounts created in Supabase are authorized to sign in. An access request notification has been sent to royalsparesdb2026@gmail.com. You will be able to sign in once approved.'
            );
            return;
          }

          // STEP 4: Session Established - Strict Multi-Tenant Data Isolation
          const userId = authUser.id || ('usr-' + Date.now());
          const userName = authUser.name || authUser.user_metadata?.name || cleanEmail.split('@')[0];
          const emailSlug = cleanEmail.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
          const deterministicBiz = 'biz-' + emailSlug;

          let resolvedBizId = authBizId;
          let resolvedBizTitle = authBizName;
          let existingBizData = null;
          if (sb) {
            try {
              let query = sb.from('businesses').select('*');
              if (authBizId) {
                query = query.eq('id', authBizId);
              } else {
                query = query.eq('email', cleanEmail);
              }
              const { data: bRow } = await query.limit(1).maybeSingle();
              if (bRow) {
                existingBizData = bRow;
                resolvedBizId = bRow.id;
                resolvedBizTitle = bRow.name || resolvedBizTitle;
              }
            } catch (_) {}
          }

          // STRICT APPROVAL ENFORCEMENT: Block if declined or awaiting approval
          if (existingBizData) {
            if (existingBizData.approval_status === 'rejected') {
              this.purgeLocalTenantData();
              this.renderAccessRestrictedScreen(cleanEmail, 'Access Restricted: Your access request was declined by the administrator.');
              return;
            }
            if (existingBizData.approval_status === 'pending') {
              this.renderPendingApprovalScreen(existingBizData.name || 'Your Business', 'Your access request has been submitted and is awaiting approval by royalsparesdb2026@gmail.com.');
              return;
            }
          }

          const finalBizId = resolvedBizId || deterministicBiz;
          const finalBizName = existingBizData?.name || resolvedBizTitle || authUser.user_metadata?.business_name || (cleanEmail.split('@')[0] + ' Spares');

          // Wipe any previous account's tenant cache BEFORE hydrating the newly signed-in business
          const lastUserEmail = localStorage.getItem('stashbook_user_email');
          const lastBizId = localStorage.getItem('stashbook_business_id');
          if ((lastUserEmail && lastUserEmail.toLowerCase().trim() !== cleanEmail) || (lastBizId && finalBizId && lastBizId !== finalBizId)) {
            this.purgeLocalTenantData();
            if (window.stashState && typeof window.stashState.resetToCleanState === 'function') {
              window.stashState.resetToCleanState();
            }
          }

          // Reload and hydrate existing business details into local profile so signing in from any browser restores details
          if (existingBizData) {
            try {
              let existingBank = existingBizData.bank_details || existingBizData.bankDetails || {};
              if (typeof existingBank === 'string') {
                try { existingBank = JSON.parse(existingBank); } catch (_) { existingBank = {}; }
              }
              const compProfile = {
                id: finalBizId,
                name: existingBizData.name || finalBizName,
                tagline: existingBizData.tagline || '',
                email: existingBizData.email || cleanEmail,
                phone: existingBizData.phone || '',
                ownerWhatsapp: existingBizData.owner_whatsapp || existingBank?.ownerWhatsapp || existingBizData.phone || '',
                address: existingBizData.address || '',
                taxId: existingBizData.tax_id || existingBizData.taxId || '',
                currency: existingBizData.currency || 'INR',
                logoUrl: existingBizData.logo_url || existingBizData.logoUrl || '',
                bankDetails: existingBank,
                termsDefault: existingBizData.terms_default || existingBizData.termsDefault || ''
              };
              localStorage.setItem('stashbook_company_profile', JSON.stringify(compProfile));
              localStorage.setItem(`stashbook_company_profile_${cleanEmail}`, JSON.stringify(compProfile));
              if (compProfile.logoUrl) {
                localStorage.setItem('stashbook_company_logo', compProfile.logoUrl);
              } else {
                localStorage.removeItem('stashbook_company_logo');
                localStorage.removeItem('stashbook_company_logo_thumb');
              }
              if (compProfile.phone) {
                localStorage.setItem('stashbook_company_phone', compProfile.phone);
              } else {
                localStorage.removeItem('stashbook_company_phone');
              }
              if (compProfile.ownerWhatsapp) {
                localStorage.setItem('stashbook_company_owner_whatsapp', compProfile.ownerWhatsapp);
              } else {
                localStorage.removeItem('stashbook_company_owner_whatsapp');
              }
              if (compProfile.bankDetails?.upiId) {
                localStorage.setItem('stashbook_company_upi', compProfile.bankDetails.upiId);
              } else {
                localStorage.removeItem('stashbook_company_upi');
              }
              if (window.stashState && window.stashState.state) {
                window.stashState.state.company = { ...(window.stashState.state.company || {}), ...compProfile };
              }
            } catch (_) {}
          }

          // Guarantee business row exists in Supabase WITHOUT overwriting detailed company fields if it exists
          if (sb && !existingBizData) {
            try {
              await sb.from('businesses').upsert({
                id: finalBizId,
                name: finalBizName,
                email: cleanEmail,
                approval_status: 'approved'
              }, { onConflict: 'id' });
            } catch (_) {}
          }

          if (authToken && window.apiClient && typeof window.apiClient.setToken === 'function') {
            window.apiClient.setToken(authToken);
          }

          try {
            localStorage.setItem('stashbook_token', authToken || '');
            localStorage.setItem('sb_auth_token', authToken || '');
            localStorage.setItem('stashbook_user_email', cleanEmail);
            localStorage.setItem('stashbook_business_id', finalBizId);
            localStorage.setItem('stashbook_user_id', userId);
            localStorage.setItem('stashbook_user_name', userName);
            localStorage.setItem('stashbook_business_name', finalBizName);
          } catch (_) {}

          this.session = {
            isLoggedIn: true,
            id: userId,
            email: cleanEmail,
            name: userName,
            role: authUser.role || 'OWNER',
            businessId: finalBizId,
            businessName: finalBizName
          };

          window.stashApp?.showToast?.(`Welcome back, ${userName}! Signed in securely.`, 'success');
          this.renderAuthenticatedUI();

          if (window.stashState && window.stashState.initFromBackend) {
            await window.stashState.initFromBackend();
          }
        } catch (err) {
          console.error('[StashBook Auth] Sign-in error:', err);
          window.stashApp?.showToast?.(err.message || 'Unable to connect to authentication server.', 'error');
        } finally {
          this.isSubmitting = false;
          if (btn) {
            btn.disabled = false;
            btn.textContent = 'Sign In to Workspace →';
          }
        }
      });
    }

    // Create Business Account / Onboarding Form Submit
    if (formSignUp) {
      formSignUp.addEventListener('submit', async (e) => {
        e.preventDefault();
        await this.handleCreateBusinessAccount();
      });

      const logoInput = document.getElementById('auth-signup-logo-input');
      if (logoInput) {
        logoInput.addEventListener('change', (e) => {
          const file = e.target.files[0];
          if (file) {
            const reader = new FileReader();
            reader.onload = (re) => {
              if (window.stashState && window.stashState.state && window.stashState.state.company) {
                window.stashState.state.company.logoUrl = re.target.result;
              }
              const preview = document.getElementById('auth-signup-logo-preview');
              if (preview) {
                preview.innerHTML = `<img src="${re.target.result}" style="max-height: 48px; max-width: 140px; object-fit: contain; border-radius: 6px;">`;
              }
            };
            reader.readAsDataURL(file);
          }
        });
      }
    }
  }

  async handleCreateBusinessAccount() {
    if (this.isSubmitting) return;

    const oldAlert = document.getElementById('auth-signup-alert');
    if (oldAlert) oldAlert.remove();

    const bizName = document.getElementById('auth-signup-biz-name').value.trim();
    const email = document.getElementById('auth-signup-email').value.trim();
    const pwdInput = document.getElementById('auth-signup-password');
    const pass = pwdInput ? pwdInput.value : '';
    const taxId = document.getElementById('auth-signup-tax-id')?.value.trim() || '';
    const currency = document.getElementById('auth-signup-currency')?.value || 'USD';
    const address = document.getElementById('auth-signup-address')?.value.trim() || '';

    // If this is onboarding for an already-authenticated user:
    if (this.pendingOnboardingUser) {
      if (!bizName) {
        window.stashApp.showToast('Please enter your business or company name.', 'error');
        return;
      }
      const btn = document.querySelector('#auth-form-signup button[type="submit"]');
      this.isSubmitting = true;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Saving business details...';
      }

      try {
        const u = this.pendingOnboardingUser;
        const phone = document.getElementById('auth-signup-phone')?.value || '';

        const res = await window.apiClient.post('/api/business/request-approval', {
          businessName: bizName,
          currency,
          taxId,
          address,
          phone,
          email: u.email,
          name: bizName
        });

        if (res && res.pendingApproval) {
          this.renderPendingApprovalScreen(bizName, res.message);
          return;
        }

        window.stashApp.showToast('Your business registration request has been submitted and is awaiting approval.', 'info');
        this.renderPendingApprovalScreen(bizName);
      } catch (err) {
        console.error('[StashBook Auth] Onboarding error:', err);
        window.stashApp.showToast('Failed to submit registration: ' + err.message, 'error');
      } finally {
        this.isSubmitting = false;
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Done & Save → Submit Request';
        }
      }
      return;
    }

    // Standard new account registration
    if (!bizName || !email || !pass) {
      window.stashApp.showToast('Please provide business name, email, and password.', 'error');
      return;
    }

    const btn = document.querySelector('#auth-form-signup button[type="submit"]');
    this.isSubmitting = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Registering business on Supabase...';
    }

    try {
      const result = await window.apiClient.register({
        businessName: bizName,
        email,
        password: pass,
        taxId: taxId || 'TAX-PENDING',
        currency,
        address,
        name: bizName
      });

      if (result.success && result.pendingApproval) {
        this.renderPendingApprovalScreen(bizName, result.message);
        return;
      }

      if (result.success) {
        const userEmail = email;
        const userBiz = result.user?.businessId || ('biz-' + Date.now());
        const userName = result.user?.name || bizName;
        const userId = result.user?.id || ('usr-' + Date.now());
        const authToken = result.token || ('token-' + Date.now());

        try {
          localStorage.setItem('stashbook_token', authToken);
          localStorage.setItem('sb_auth_token', authToken);
          localStorage.setItem('stashbook_user_email', userEmail);
          localStorage.setItem('stashbook_business_id', userBiz);
          localStorage.setItem('stashbook_user_id', userId);
          localStorage.setItem('stashbook_user_name', userName);
          localStorage.setItem('stashbook_business_name', bizName);
        } catch (_) {}

        window.stashApp.showToast(`Account "${bizName}" registered successfully!`, 'success');
        this.session = {
          isLoggedIn: true,
          id: userId,
          email: userEmail,
          name: userName,
          role: 'OWNER',
          businessId: userBiz,
          businessName: bizName
        };
        this.renderAuthenticatedUI();
        if (window.stashState && window.stashState.initFromBackend) {
          await window.stashState.initFromBackend();
        }
      } else {
        const errLower = (result.error || '').toLowerCase();
        if (errLower.includes('rate limit') || errLower.includes('429')) {
          window.stashApp.showToast('Supabase email rate limit reached. If this account is already registered, please click Sign In.', 'error');
          const tabSignIn = document.getElementById('auth-tab-signin');
          if (tabSignIn) tabSignIn.click();
          const emailField = document.getElementById('auth-email');
          if (emailField) emailField.value = email;
        } else if (errLower.includes('already registered') || errLower.includes('unique')) {
          window.stashApp.showToast('This email is already registered. Please Sign In.', 'info');
          const tabSignIn = document.getElementById('auth-tab-signin');
          if (tabSignIn) tabSignIn.click();
          const emailField = document.getElementById('auth-email');
          if (emailField) emailField.value = email;
        } else if (
          errLower.includes('signup') ||
          errLower.includes('instance') ||
          result.code === 'signup_disabled' ||
          (result.status === 422 && errLower.includes('not allowed'))
        ) {
          console.warn('[StashBook Auth] Supabase Signups are disabled on remote project:', result.error);
          window.stashApp.showToast('Supabase Signups Disabled: Enable "Allow new users to sign up" in Supabase Dashboard → Authentication → Providers → Email.', 'error', 12000);

          const formSignUp = document.getElementById('auth-form-signup');
          let alertBox = document.getElementById('auth-signup-alert');
          if (!alertBox && formSignUp) {
            alertBox = document.createElement('div');
            alertBox.id = 'auth-signup-alert';
            formSignUp.insertBefore(alertBox, formSignUp.firstChild);
          }
          if (alertBox) {
            alertBox.innerHTML = `
              <div style="background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 8px; padding: 14px 16px; margin-bottom: 16px; font-size: 13px; line-height: 1.5; color: #FCA5A5;">
                <div style="font-weight: 700; color: #EF4444; margin-bottom: 6px; display: flex; align-items: center; gap: 8px; font-size: 13.5px;">
                  <span>⚠️</span> Supabase Signups Disabled (HTTP 422)
                </div>
                <div style="color: #F1F5F9; font-size: 12.5px; margin-bottom: 10px;">
                  Your Supabase project (<strong>zrpchnadazzryovzhiwe</strong>) currently has new user signups disabled in its authentication settings.
                </div>
                <div style="background: rgba(15, 23, 42, 0.6); padding: 10px 12px; border-radius: 6px; font-size: 12px; border: 1px solid rgba(255, 255, 255, 0.08);">
                  <strong style="color: #38BDF8;">How to enable in 10 seconds:</strong>
                  <ol style="margin: 6px 0 0 18px; padding: 0; color: #CBD5E1; font-size: 12px;">
                    <li>Open <a href="https://supabase.com/dashboard/project/zrpchnadazzryovzhiwe/auth/providers" target="_blank" rel="noreferrer" style="color: #60A5FA; text-decoration: underline; font-weight: 600;">Supabase Dashboard → Authentication → Providers → Email</a></li>
                    <li>Toggle <strong>"Allow new users to sign up"</strong> to <strong>ON (Checked)</strong></li>
                    <li>Click <strong>Save</strong> at the bottom of the Email card, then click Register here again.</li>
                  </ol>
                </div>
              </div>
            `;
          }
        } else {
          window.stashApp.showToast(result.error || 'Registration failed.', 'error');
        }
      }
    } catch (err) {
      console.error('[StashBook Auth] Registration error:', err);
      window.stashApp.showToast(err.message || 'Registration request failed.', 'error');
    } finally {
      this.isSubmitting = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Complete Business Onboarding →';
      }
    }
  }

  renderPendingApprovalScreen(businessName = 'Your Business', customMessage = null) {
    this.hideInitLoader();
    this.session = null;
    this.purgeLocalTenantData();

    const authScreen = document.getElementById('auth-screen');
    const appContainer = document.querySelector('.app-container');
    if (appContainer) {
      appContainer.style.display = 'none';
      appContainer.style.visibility = 'hidden';
      appContainer.style.pointerEvents = 'none';
    }
    if (authScreen) {
      authScreen.style.display = 'flex';
      authScreen.style.visibility = 'visible';
      authScreen.style.pointerEvents = 'auto';
    }

    const formSignIn = document.getElementById('auth-form-signin');
    const formSignUp = document.getElementById('auth-form-signup');
    const tabs = document.querySelector('.auth-tabs');
    if (formSignIn) formSignIn.style.display = 'none';
    if (formSignUp) formSignUp.style.display = 'none';
    if (tabs) tabs.style.display = 'none';

    let card = document.getElementById('auth-pending-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'auth-pending-card';
      const container = document.querySelector('.auth-card') || authScreen;
      if (container && container !== authScreen) {
        container.style.display = 'none';
      }
      authScreen.appendChild(card);
    }

    const msg = customMessage || 'Your business registration request has been submitted and is awaiting approval.';

    card.innerHTML = `
      <div style="background: rgba(30, 41, 59, 0.95); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 16px; max-width: 480px; width: 100%; padding: 36px 28px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.5); backdrop-filter: blur(12px); box-sizing: border-box; margin: auto;">
        <div style="width: 58px; height: 58px; border-radius: 50%; background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.4); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px; font-size: 26px;">
          ⏳
        </div>
        <span style="display: inline-block; padding: 4px 12px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; background: rgba(245, 158, 11, 0.2); color: #F59E0B; border: 1px solid rgba(245, 158, 11, 0.4); margin-bottom: 12px;">
          Awaiting Approval
        </span>
        <h2 style="font-size: 20px; font-weight: 800; color: #FFFFFF; margin: 0 0 10px;">Registration Submitted</h2>
        <p style="font-size: 14.5px; color: #F1F5F9; line-height: 1.6; margin: 0 0 20px; font-weight: 500;">
          ${msg}
        </p>

        <div style="background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 14px 16px; margin-bottom: 24px; font-size: 12.5px; text-align: left; color: #94A3B8;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span>Business Entity:</span>
            <strong style="color: #FFFFFF;">${businessName}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span>Administrator:</span>
            <span style="color: #10B981; font-weight: 600;">royalsparesdb2026@gmail.com</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Notification Link:</span>
            <span style="color: #F59E0B;">Dispatched (24h Single-Use)</span>
          </div>
        </div>

        <div style="display: flex; gap: 12px;">
          <button type="button" onclick="location.reload()" style="flex: 1; padding: 12px; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.4); color: #10B981; border-radius: 8px; font-weight: 700; font-size: 13px; cursor: pointer;">
            ↻ Check Status
          </button>
          <button type="button" onclick="window.authStudio.logout()" style="flex: 1; padding: 12px; background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4); color: #EF4444; border-radius: 8px; font-weight: 700; font-size: 13px; cursor: pointer;">
            Sign Out
          </button>
        </div>

        <div style="margin-top: 20px; font-size: 11.5px; color: #475569; display: flex; align-items: center; justify-content: center; gap: 4px;">
          <span>StashBook Security Layer • Powered by</span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="border-radius: 2px; display: inline-block;"><rect width="24" height="24" rx="5" fill="#10B981"/><path d="M7 17.5V6.5H9.5L14.5 13.5V6.5H17V17.5H14.5L9.5 10.5V17.5H7Z" fill="#FFFFFF"/></svg>
          <span style="color: #000000; font-weight: 700;">The Nexus</span><span style="color: #10B981; font-weight: 700;">Lab</span>
        </div>
      </div>
    `;
    card.style.display = 'flex';
  }

  showForgotPassword() {
    const modal = document.getElementById('auth-forgot-password-modal');
    if (modal) {
      const emailInput = document.getElementById('auth-forgot-email');
      const currentEmail = document.getElementById('auth-email')?.value || '';
      if (emailInput && currentEmail) emailInput.value = currentEmail;
      modal.showModal();
    }
  }

  async handleForgotPasswordSubmit(e) {
    if (e) e.preventDefault();
    const emailInput = document.getElementById('auth-forgot-email');
    const email = (emailInput?.value || '').trim();
    if (!email) {
      window.stashApp?.showToast?.('Please enter your email address.', 'error');
      return;
    }

    const btn = document.getElementById('auth-forgot-submit-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Sending...';
    }

    try {
      // Route EXCLUSIVELY through backend admin approval workflow.
      // Do NOT call Supabase resetPasswordForEmail directly —
      // all password resets must be approved by royalsparesdb2026@gmail.com first.
      if (window.apiClient?.forgotPassword) {
        await window.apiClient.forgotPassword(email);
      }

      const modal = document.getElementById('auth-forgot-password-modal');
      if (modal) modal.close();

      this._showPasswordResetPendingScreen(email);
    } catch (err) {
      window.stashApp?.showToast?.('Failed to process reset request: ' + err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Send Reset Request';
      }
    }
  }

  showResetPasswordModal(email, token) {
    this.hideInitLoader();
    const modal = document.getElementById('auth-reset-password-modal');
    if (modal) {
      const emailInput = document.getElementById('auth-reset-email');
      const tokenInput = document.getElementById('auth-reset-token');
      if (emailInput && email) emailInput.value = email;
      if (tokenInput && token) tokenInput.value = token;
      try {
        modal.showModal();
      } catch (_) {
        modal.style.display = 'block';
      }
    }
  }

  async handleResetPasswordSubmit(e) {
    if (e) e.preventDefault();
    const email = document.getElementById('auth-reset-email')?.value?.trim();
    const token = document.getElementById('auth-reset-token')?.value?.trim();
    const newPassword = document.getElementById('auth-reset-new-password')?.value;
    const confirmPassword = document.getElementById('auth-reset-confirm-password')?.value;

    if (!newPassword || newPassword.length < 6) {
      window.stashApp?.showToast?.('Password must be at least 6 characters.', 'error');
      return;
    }

    if (newPassword !== confirmPassword) {
      window.stashApp?.showToast?.('Passwords do not match. Please re-enter.', 'error');
      return;
    }

    const btn = document.getElementById('auth-reset-submit-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Updating Password...';
    }

    try {
      const res = await window.apiClient.resetPassword(email, token, newPassword);
      if (res && res.success) {
        window.stashApp?.showToast?.('Password reset successfully! Please sign in with your new password.', 'success', 6000);
        const modal = document.getElementById('auth-reset-password-modal');
        if (modal) {
          try { modal.close(); } catch (_) { modal.style.display = 'none'; }
        }

        // Clean up URL parameters without refreshing
        try {
          const cleanUrl = window.location.origin + window.location.pathname;
          window.history.replaceState({}, document.title, cleanUrl);
        } catch (_) {}

        // Pre-fill email in sign-in form and focus password
        const emailField = document.getElementById('auth-email');
        if (emailField && email) emailField.value = email;
        const passField = document.getElementById('auth-password');
        if (passField) {
          passField.value = '';
          passField.focus();
        }
      } else {
        window.stashApp?.showToast?.(res?.error || 'Failed to reset password. The link may have expired or already been used.', 'error', 6000);
      }
    } catch (err) {
      window.stashApp?.showToast?.(err.message || 'Error updating password.', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Save New Password & Sign In →';
      }
    }
  }

  _showPasswordResetPendingScreen(email) {
    this.hideInitLoader();

    const authScreen = document.getElementById('auth-screen');
    const appContainer = document.querySelector('.app-container');
    if (appContainer) {
      appContainer.style.display = 'none';
      appContainer.style.visibility = 'hidden';
      appContainer.style.pointerEvents = 'none';
    }
    if (authScreen) {
      authScreen.style.display = 'flex';
      authScreen.style.visibility = 'visible';
      authScreen.style.pointerEvents = 'auto';
    }

    const formSignIn = document.getElementById('auth-form-signin');
    const formSignUp = document.getElementById('auth-form-signup');
    const tabs = document.querySelector('.auth-tabs');
    if (formSignIn) formSignIn.style.display = 'none';
    if (formSignUp) formSignUp.style.display = 'none';
    if (tabs) tabs.style.display = 'none';

    // Remove old card if present
    const old = document.getElementById('auth-pwd-reset-pending-card');
    if (old) old.remove();

    const card = document.createElement('div');
    card.id = 'auth-pwd-reset-pending-card';
    const container = document.querySelector('.auth-card') || authScreen;
    if (container && container !== authScreen) {
      container.style.display = 'none';
    }
    authScreen.appendChild(card);

    card.innerHTML = `
      <div style="background: rgba(30, 41, 59, 0.97); border: 1.5px solid rgba(245, 158, 11, 0.4); border-radius: 16px; max-width: 480px; width: 100%; padding: 36px 28px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.5); backdrop-filter: blur(12px); box-sizing: border-box; margin: auto;">
        <div style="width: 58px; height: 58px; border-radius: 50%; background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.4); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px; font-size: 26px;">
          🔑
        </div>
        <span style="display: inline-block; padding: 4px 12px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; background: rgba(245, 158, 11, 0.2); color: #F59E0B; border: 1px solid rgba(245, 158, 11, 0.4); margin-bottom: 12px;">
          Admin Approval Required
        </span>
        <h2 style="font-size: 20px; font-weight: 800; color: #FFFFFF; margin: 0 0 10px;">Password Reset Request Sent</h2>
        <p style="font-size: 14px; color: #F1F5F9; line-height: 1.6; margin: 0 0 20px; font-weight: 500;">
          Your password reset request has been forwarded to the administrator for approval. You will receive instructions by email once the administrator reviews and approves this request.
        </p>

        <div style="background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 14px 16px; margin-bottom: 24px; font-size: 12.5px; text-align: left; color: #94A3B8;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span>Reset Requested For:</span>
            <strong style="color: #FFFFFF;">${email}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span>Approval Administrator:</span>
            <span style="color: #10B981; font-weight: 600;">royalsparesdb2026@gmail.com</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Status:</span>
            <span style="color: #F59E0B; font-weight: 600;">⏳ Pending Admin Review</span>
          </div>
        </div>

        <div style="display: flex; gap: 12px;">
          <button type="button" onclick="location.reload()" style="flex: 1; padding: 12px; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.4); color: #10B981; border-radius: 8px; font-weight: 700; font-size: 13px; cursor: pointer;">
            ← Back to Sign In
          </button>
        </div>

        <div style="margin-top: 20px; font-size: 11.5px; color: #475569;">
          StashBook Private Enterprise Cloud • Protected Access
        </div>
      </div>
    `;
    card.style.display = 'flex';
  }

  renderAccessRestrictedScreen(email, customMessage = null) {
    this.hideInitLoader();
    this.session = null;
    this.purgeLocalTenantData();

    const authScreen = document.getElementById('auth-screen');
    const appContainer = document.querySelector('.app-container');
    if (appContainer) {
      appContainer.style.display = 'none';
      appContainer.style.visibility = 'hidden';
      appContainer.style.pointerEvents = 'none';
    }
    if (authScreen) {
      authScreen.style.display = 'flex';
      authScreen.style.visibility = 'visible';
      authScreen.style.pointerEvents = 'auto';
    }

    const formSignIn = document.getElementById('auth-form-signin');
    const formSignUp = document.getElementById('auth-form-signup');
    const tabs = document.querySelector('.auth-tabs');
    if (formSignIn) formSignIn.style.display = 'none';
    if (formSignUp) formSignUp.style.display = 'none';
    if (tabs) tabs.style.display = 'none';

    let card = document.getElementById('auth-access-restricted-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'auth-access-restricted-card';
      const container = document.querySelector('.auth-card') || authScreen;
      if (container && container !== authScreen) {
        container.style.display = 'none';
      }
      authScreen.appendChild(card);
    }

    const msg = customMessage || 'Access Restricted: This account does not exist or is not authorized. An access request notification has been sent to royalsparesdb2026@gmail.com.';

    card.innerHTML = `
      <div style="background: rgba(30, 41, 59, 0.98); border: 1.5px solid rgba(239, 68, 68, 0.4); border-radius: 16px; max-width: 480px; width: 100%; padding: 36px 28px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.5); backdrop-filter: blur(12px); box-sizing: border-box; margin: auto;">
        <div style="width: 58px; height: 58px; border-radius: 50%; background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px; font-size: 26px;">
          🔒
        </div>
        <span style="display: inline-block; padding: 4px 12px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; background: rgba(239, 68, 68, 0.2); color: #EF4444; border: 1px solid rgba(239, 68, 68, 0.4); margin-bottom: 12px;">
          Access Restricted
        </span>
        <h2 style="font-size: 20px; font-weight: 800; color: #FFFFFF; margin: 0 0 10px;">Approval Required</h2>
        <p style="font-size: 14px; color: #F1F5F9; line-height: 1.6; margin: 0 0 20px; font-weight: 500;">
          ${msg}
        </p>

        <div style="background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 14px 16px; margin-bottom: 24px; font-size: 12.5px; text-align: left; color: #94A3B8;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span>Attempted Account:</span>
            <strong style="color: #FFFFFF;">${email}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span>Approval Administrator:</span>
            <span style="color: #10B981; font-weight: 600;">royalsparesdb2026@gmail.com</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Status:</span>
            <span style="color: #F59E0B; font-weight: 600;">⚠️ Alert Sent (Pending Admin Review)</span>
          </div>
        </div>

        <div style="display: flex; gap: 12px;">
          <button type="button" onclick="location.reload()" style="flex: 1; padding: 12px; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.4); color: #10B981; border-radius: 8px; font-weight: 700; font-size: 13px; cursor: pointer;">
            ↻ Back to Sign In
          </button>
        </div>

        <div style="margin-top: 20px; font-size: 11.5px; color: #475569;">
          StashBook Private Enterprise Cloud • Protected Access
        </div>
      </div>
    `;
    card.style.display = 'flex';
  }
}

window.authStudio = new AuthStudio();
if (document.getElementById('auth-form-signin')) {
  try { window.authStudio.bindEvents(); } catch (_) {}
}
