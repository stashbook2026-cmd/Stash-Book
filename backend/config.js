/**
 * StashBook Backend Configuration Loader
 * Loads and parses .env file with zero external dependencies.
 * Never exposes secrets to frontend callers.
 */

const fs = require('fs');
const path = require('path');

function loadEnv() {
  const envPath = path.resolve(__dirname, '..', '.env');
  if (fs.existsSync(envPath)) {
    try {
      const content = fs.readFileSync(envPath, 'utf8');
      const lines = content.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx > 0) {
          const key = trimmed.substring(0, eqIdx).trim();
          let val = trimmed.substring(eqIdx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (!process.env[key]) {
            process.env[key] = val;
          }
        }
      }
    } catch (err) {
      console.warn('Failed to load .env file:', err.message);
    }
  }
}

loadEnv();

const config = {
  port: parseInt(process.env.PORT || '3030', 10),
  reloadEnv: loadEnv,
  
  // Razorpay Gateway
  razorpay: {
    mode: (process.env.RAZORPAY_MODE || 'test').toLowerCase(),
    keyId: process.env.RAZORPAY_KEY_ID || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
    baseUrl: 'https://api.razorpay.com/v1',
    isConfigured() {
      return Boolean(this.keyId && !this.keyId.includes('mock_') && this.keySecret && !this.keySecret.includes('mock_'));
    }
  },

  // Cashfree Gateway
  cashfree: {
    env: (process.env.CASHFREE_ENV || process.env.CASHFREE_MODE || 'sandbox').toLowerCase(),
    mode: (process.env.CASHFREE_MODE || process.env.CASHFREE_ENV || 'sandbox').toLowerCase(),
    appId: process.env.CASHFREE_APP_ID || '',
    secretKey: process.env.CASHFREE_SECRET_KEY || '',
    webhookSecret: process.env.CASHFREE_WEBHOOK_SECRET || '',
    apiVersion: process.env.CASHFREE_API_VERSION || '2023-08-01',
    getBaseUrl() {
      return this.env === 'production' 
        ? 'https://api.cashfree.com/pg' 
        : 'https://sandbox.cashfree.com/pg';
    },
    isConfigured() {
      return Boolean(this.appId && !this.appId.includes('mock_') && this.secretKey && !this.secretKey.includes('mock_'));
    }
  },

  // UPI Configuration
  upi: {
    vpa: process.env.UPI_VPA || '',
    payeeName: process.env.UPI_PAYEE_NAME || 'StashBook Merchant',
    isConfigured() {
      return Boolean(this.vpa && this.vpa.includes('@'));
    }
  },

  // WhatsApp Cloud API - dynamic getter to always reflect current .env
  get whatsapp() {
    loadEnv();
    const mode = (process.env.WHATSAPP_MODE || 'sandbox').toLowerCase();
    const apiToken = (process.env.WHATSAPP_API_TOKEN || '').trim();
    const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    const businessAccountId = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
    const apiVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').trim();
    return {
      mode,
      apiToken,
      phoneNumberId,
      businessAccountId,
      apiVersion,
      isConfigured() {
        return Boolean(apiToken && phoneNumberId && !apiToken.includes('mock_token'));
      }
    };
  },

  // CallMeBot / TextMeBot Free WhatsApp API for Automated Stock Alerts
  get callmebot() {
    loadEnv();
    const apiKey = (process.env.CALLMEBOT_API_KEY || process.env.TEXTMEBOT_API_KEY || 'VXqxeHcNpYpR').trim();
    const phone = (process.env.CALLMEBOT_PHONE || process.env.WHATSAPP_OWNER_NUMBER || '').trim();
    return {
      apiKey,
      phone,
      isConfigured() {
        return Boolean(apiKey && phone);
      }
    };
  },

  get resendApiKey() {
    loadEnv();
    return (process.env.RESEND_API_KEY || '').trim();
  },

  // Email (SMTP / Production provider) - dynamic getter to always reflect current .env
  get email() {
    loadEnv();
    let user = (process.env.SMTP_USER || 'stashbook2026@gmail.com').trim();
    let pass = (process.env.SMTP_PASS || 'fhijxvhcjzwinuaw').replace(/\s+/g, '');
    let from = process.env.EMAIL_FROM || 'StashBook <stashbook2026@gmail.com>';
    if (!user || user.includes('melbha') || user.includes('riserone')) {
      user = 'stashbook2026@gmail.com';
      pass = 'fhijxvhcjzwinuaw';
    }
    if (!from || from.includes('melbha') || from.includes('riserone')) {
      from = 'StashBook <stashbook2026@gmail.com>';
    }
    const host = process.env.SMTP_HOST || 'smtp.gmail.com';
    const port = parseInt(process.env.SMTP_PORT || '465', 10);
    const secure = process.env.SMTP_SECURE === 'true' || port === 465;
    return {
      mode: 'live',
      host: host,
      port: port,
      secure: secure,
      user: user,
      pass: pass,
      from: from,
      isConfigured() {
        return Boolean(this.host && this.user);
      }
    };
  },

  /**
   * Return client-safe configuration.
   * NEVER exposes secretKey, keySecret, webhookSecret, apiToken, or smtp pass.
   */
  getPublicConfig() {
    return {
      gateways: {
        razorpay: {
          id: 'razorpay',
          name: 'Razorpay',
          status: this.razorpay.isConfigured() ? 'connected' : 'disconnected',
          mode: this.razorpay.mode,
          keyId: this.razorpay.keyId || '',
          enabled: this.razorpay.isConfigured(),
          isDefault: true
        },
        cashfree: {
          id: 'cashfree',
          name: 'Cashfree Payments',
          status: this.cashfree.isConfigured() ? 'connected' : 'disconnected',
          env: this.cashfree.env,
          appId: this.cashfree.isConfigured() ? `${this.cashfree.appId.substring(0, 8)}...` : '',
          enabled: this.cashfree.isConfigured(),
          isDefault: false
        }
      },
      communication: {
        whatsapp: {
          mode: this.whatsapp.mode,
          configured: this.whatsapp.isConfigured(),
          phoneNumberId: this.whatsapp.phoneNumberId ? `***${this.whatsapp.phoneNumberId.slice(-4)}` : ''
        },
        email: {
          mode: this.email.mode,
          configured: this.email.isConfigured(),
          from: this.email.from
        }
      }
    };
  },

  /**
   * Validate required payment and database environment variables during startup.
   * NEVER logs secret values.
   */
  validateEnv(silent = false) {
    const requiredVars = [
      { name: 'RAZORPAY_MODE', value: process.env.RAZORPAY_MODE, secret: false, default: 'test', allowed: ['test', 'live'] },
      { name: 'RAZORPAY_KEY_ID', value: process.env.RAZORPAY_KEY_ID, secret: false },
      { name: 'RAZORPAY_KEY_SECRET', value: process.env.RAZORPAY_KEY_SECRET, secret: true },
      { name: 'RAZORPAY_WEBHOOK_SECRET', value: process.env.RAZORPAY_WEBHOOK_SECRET, secret: true },
      { name: 'CASHFREE_ENV', value: process.env.CASHFREE_ENV, secret: false, default: 'sandbox', allowed: ['sandbox', 'production'] },
      { name: 'CASHFREE_APP_ID', value: process.env.CASHFREE_APP_ID, secret: false },
      { name: 'CASHFREE_SECRET_KEY', value: process.env.CASHFREE_SECRET_KEY, secret: true },
      { name: 'CASHFREE_WEBHOOK_SECRET', value: process.env.CASHFREE_WEBHOOK_SECRET, secret: true },
      { name: 'DATABASE_URL', value: process.env.DATABASE_URL, secret: true }
    ];

    const isPlaceholderVal = (v) => {
      if (!v) return false;
      const str = String(v).toLowerCase();
      return str.includes('mock') || str.includes('stashbookmock') || str.includes('test_cf_stashbook') || str.startsWith('eaag...mock');
    };

    const maskVal = (v, isSecret) => {
      if (!v) return '[MISSING]';
      if (isSecret) return '[CONFIGURED (Masked)]';
      if (v.length <= 8) return '****';
      return v.substring(0, 8) + '...' + v.slice(-4);
    };

    const statusReport = [];
    const missingVars = [];
    const placeholderVars = [];

    for (const item of requiredVars) {
      const val = item.value || (item.default ? item.default : '');
      const isMissing = !val;
      const isPlaceholder = isPlaceholderVal(val);

      if (isMissing) {
        missingVars.push(item.name);
      } else if (isPlaceholder) {
        placeholderVars.push(item.name);
      }

      statusReport.push({
        variable: item.name,
        status: isMissing ? 'MISSING' : (isPlaceholder ? 'PLACEHOLDER' : 'CONFIGURED'),
        display: maskVal(val, item.secret),
        isSecret: item.secret
      });
    }

    if (!silent) {
      console.log('\n======================================================');
      console.log('⚡ STASHBOOK ENVIRONMENT CONFIGURATION VALIDATION');
      console.log('======================================================');
      for (const row of statusReport) {
        const icon = row.status === 'CONFIGURED' ? '✓' : (row.status === 'PLACEHOLDER' ? '⚠️' : '✗');
        console.log(`  ${icon} ${row.variable.padEnd(25)} : ${row.status.padEnd(13)} (${row.display})`);
      }
      if (placeholderVars.length > 0) {
        console.log('\n⚠️  Notice: Placeholder/mock credentials detected for:');
        console.log(`   ${placeholderVars.join(', ')}`);
        console.log('   Real provider test or live credentials are required for actual transactions.');
      }
      if (missingVars.length > 0) {
        console.log('\n❌ Error: Missing required environment variables:');
        console.log(`   ${missingVars.join(', ')}`);
      }
      console.log('======================================================\n');
    }

    return {
      isValid: missingVars.length === 0,
      hasPlaceholders: placeholderVars.length > 0,
      missingVars,
      placeholderVars,
      statusReport
    };
  }
};

module.exports = config;
