/**
 * StashBook PaymentService
 * Provider-independent payment orchestrator with gateway registry,
 * transaction persistence in PostgreSQL, webhook verification, and idempotency protection.
 */

const crypto = require('crypto');
const RazorpayProvider = require('./RazorpayProvider');
const CashfreeProvider = require('./CashfreeProvider');
const db = require('../../db');
const config = require('../../config');
const auditService = require('../audit/AuditService');
const store = require('../../data/store');

class PaymentService {
  constructor() {
    this.providers = {
      razorpay: new RazorpayProvider(),
      cashfree: new CashfreeProvider()
    };
    this.defaultGateway = 'razorpay';
  }

  maskKey(key) {
    if (!key) return '';
    const str = String(key).trim();
    if (str.length <= 8) return '****';
    return str.substring(0, 8) + '****' + str.slice(-4);
  }

  async syncProvidersFromDb(businessId = 'default-biz') {
    try {
      const res = await db.query(
        'SELECT * FROM gateway_configurations WHERE business_id = $1',
        [businessId]
      );
      for (const row of res.rows) {
        if (this.providers[row.id]) {
          if (row.id === 'razorpay') {
            const isDbPlaceholder = row.key_secret && (row.key_secret.includes('MockSecret') || row.key_secret.includes('mock'));
            const keyId = (!row.key_id || (row.key_id.includes('MockKey') && config.razorpay.keyId && !config.razorpay.keyId.includes('MockKey')))
              ? config.razorpay.keyId
              : (row.key_id || config.razorpay.keyId || '');
            const keySecret = (!row.key_secret || (isDbPlaceholder && config.razorpay.keySecret && !config.razorpay.keySecret.includes('MockSecret')))
              ? config.razorpay.keySecret
              : (row.key_secret || config.razorpay.keySecret || '');
            const webhookSecret = row.webhook_secret || config.razorpay.webhookSecret || '';
            const mode = row.mode || config.razorpay.mode || 'test';

            this.providers.razorpay.setCredentials({
              keyId,
              keySecret,
              mode,
              webhookSecret
            });
          } else if (row.id === 'cashfree') {
            const isDbPlaceholder = row.key_secret && (row.key_secret.includes('MockSecret') || row.key_secret.includes('mock'));
            const appId = (!row.key_id || (row.key_id.includes('StashBookAppId') && config.cashfree.appId && !config.cashfree.appId.includes('StashBookAppId')))
              ? config.cashfree.appId
              : (row.key_id || config.cashfree.appId || '');
            const secretKey = (!row.key_secret || (isDbPlaceholder && config.cashfree.secretKey && !config.cashfree.secretKey.includes('MockSecret')))
              ? config.cashfree.secretKey
              : (row.key_secret || config.cashfree.secretKey || '');
            const webhookSecret = row.webhook_secret || config.cashfree.webhookSecret || '';
            const env = row.mode || config.cashfree.env || 'sandbox';

            this.providers.cashfree.setCredentials({
              appId,
              secretKey,
              env,
              webhookSecret
            });
          }
        }
        if (row.is_default && row.enabled) {
          this.defaultGateway = row.id;
        }
      }
    } catch (e) {
      console.warn('PaymentService.syncProvidersFromDb warning:', e.message);
    }
  }

  async getGatewayConfigs(businessId = 'default-biz') {
    await this.syncProvidersFromDb(businessId);
    const res = await db.query(
      `SELECT g.*, 
        COUNT(t.id) FILTER (WHERE t.status = 'paid') as paid_txns_count,
        COALESCE(SUM(t.amount) FILTER (WHERE t.status = 'paid'), 0) as paid_volume
       FROM gateway_configurations g
       LEFT JOIN payment_transactions t ON (t.gateway = g.id AND t.business_id = g.business_id)
       WHERE g.business_id = $1
       GROUP BY g.id, g.business_id
       ORDER BY g.id`,
      [businessId]
    );

    return res.rows.map(row => ({
      id: row.id,
      name: row.name,
      enabled: Boolean(row.enabled),
      isDefault: Boolean(row.is_default),
      mode: row.mode,
      apiKey: this.maskKey(row.key_id),
      hasSecretKey: Boolean(row.key_secret),
      webhookUrl: row.webhook_url || `/api/webhooks/${row.id}`,
      hasWebhookSecret: Boolean(row.webhook_secret),
      status: row.status,
      lastTestedAt: row.last_tested_at,
      txnCount: parseInt(row.paid_txns_count || '0', 10),
      totalVolume: parseFloat(row.paid_volume || '0')
    }));
  }

  async updateGatewayConfig(gatewayId, data = {}, businessId = 'default-biz') {
    const id = (gatewayId || '').toLowerCase().trim();
    if (id !== 'razorpay' && id !== 'cashfree') {
      throw new Error(`Unsupported gateway: "${gatewayId}"`);
    }

    const existingRes = await db.query(
      'SELECT * FROM gateway_configurations WHERE id = $1 AND business_id = $2',
      [id, businessId]
    );
    if (existingRes.rows.length === 0) {
      throw new Error(`Gateway configuration not found for: "${id}"`);
    }
    const existing = existingRes.rows[0];

    let newKeyId = existing.key_id;
    if (data.apiKey !== undefined && data.apiKey.trim() !== '') {
      const trimmed = data.apiKey.trim();
      if (!trimmed.includes('****')) {
        newKeyId = trimmed;
      }
    }

    let newKeySecret = existing.key_secret;
    if (data.secretKey !== undefined && data.secretKey.trim() !== '') {
      const trimmed = data.secretKey.trim();
      if (!trimmed.includes('****')) {
        newKeySecret = trimmed;
      }
    }

    let newWebhookSecret = existing.webhook_secret;
    if (data.webhookSecret !== undefined && data.webhookSecret.trim() !== '') {
      const trimmed = data.webhookSecret.trim();
      if (!trimmed.includes('****')) {
        newWebhookSecret = trimmed;
      }
    }

    let newWebhookUrl = data.webhookUrl !== undefined && data.webhookUrl.trim() !== ''
      ? data.webhookUrl.trim()
      : existing.webhook_url;

    let newMode = data.mode !== undefined && data.mode.trim() !== ''
      ? data.mode.trim().toLowerCase()
      : existing.mode;

    const isConfigured = Boolean(newKeyId && newKeySecret);
    const newStatus = isConfigured ? 'connected' : 'disconnected';
    const newEnabled = isConfigured ? (data.enabled !== undefined ? Boolean(data.enabled) : existing.enabled) : false;

    await db.query(
      `UPDATE gateway_configurations SET
        key_id = $1,
        key_secret = $2,
        webhook_url = $3,
        webhook_secret = $4,
        mode = $5,
        status = $6,
        enabled = $7,
        updated_at = NOW()
       WHERE id = $8 AND business_id = $9`,
      [newKeyId, newKeySecret, newWebhookUrl, newWebhookSecret, newMode, newStatus, newEnabled, id, businessId]
    );

    await this.syncProvidersFromDb(businessId);

    return {
      id,
      name: existing.name,
      enabled: newEnabled,
      isDefault: Boolean(existing.is_default),
      mode: newMode,
      apiKey: this.maskKey(newKeyId),
      hasSecretKey: Boolean(newKeySecret),
      webhookUrl: newWebhookUrl,
      hasWebhookSecret: Boolean(newWebhookSecret),
      status: newStatus
    };
  }

  async testGatewayConnection(gatewayId, customCreds = null, businessId = 'default-biz') {
    const id = (gatewayId || '').toLowerCase().trim();
    const provider = this.getProvider(id);

    const existingRes = await db.query(
      'SELECT * FROM gateway_configurations WHERE id = $1 AND business_id = $2',
      [id, businessId]
    );
    const existing = existingRes.rows[0] || {};

    let testCreds = {};
    if (customCreds) {
      const apiKey = customCreds.apiKey && !customCreds.apiKey.includes('****') ? customCreds.apiKey : existing.key_id;
      const secretKey = customCreds.secretKey && !customCreds.secretKey.includes('****') ? customCreds.secretKey : existing.key_secret;
      const mode = customCreds.mode || existing.mode;

      if (id === 'razorpay') {
        testCreds = { keyId: apiKey, keySecret: secretKey, mode };
      } else {
        testCreds = { appId: apiKey, secretKey: secretKey, env: mode };
      }
    } else {
      if (id === 'razorpay') {
        testCreds = { keyId: existing.key_id, keySecret: existing.key_secret, mode: existing.mode };
      } else {
        testCreds = { appId: existing.key_id, secretKey: existing.key_secret, env: existing.mode };
      }
    }

    const testRes = await provider.testConnection(testCreds);

    const newStatus = testRes.success ? 'connected' : 'error';
    await db.query(
      `UPDATE gateway_configurations SET status = $1, last_tested_at = NOW(), updated_at = NOW() WHERE id = $2 AND business_id = $3`,
      [newStatus, id, businessId]
    );

    return {
      ...testRes,
      gateway: id,
      status: newStatus
    };
  }

  async toggleGateway(gatewayId, enabled, businessId = 'default-biz') {
    const id = (gatewayId || '').toLowerCase().trim();
    const targetEnabled = Boolean(enabled);

    if (targetEnabled) {
      const checkRes = await db.query(
        'SELECT key_id, key_secret FROM gateway_configurations WHERE id = $1 AND business_id = $2',
        [id, businessId]
      );
      if (checkRes.rows.length === 0 || !checkRes.rows[0].key_id || !checkRes.rows[0].key_secret) {
        throw new Error(`Cannot enable ${id}: Please configure API credentials first.`);
      }
    }

    const currRes = await db.query(
      'SELECT is_default FROM gateway_configurations WHERE id = $1 AND business_id = $2',
      [id, businessId]
    );
    const wasDefault = currRes.rows.length > 0 && currRes.rows[0].is_default;

    if (!targetEnabled && wasDefault) {
      const otherRes = await db.query(
        'SELECT id FROM gateway_configurations WHERE id != $1 AND business_id = $2 AND enabled = true LIMIT 1',
        [id, businessId]
      );
      await db.query(
        'UPDATE gateway_configurations SET enabled = false, is_default = false, updated_at = NOW() WHERE id = $1 AND business_id = $2',
        [id, businessId]
      );
      if (otherRes.rows.length > 0) {
        await db.query(
          'UPDATE gateway_configurations SET is_default = true, updated_at = NOW() WHERE id = $1 AND business_id = $2',
          [otherRes.rows[0].id, businessId]
        );
        this.defaultGateway = otherRes.rows[0].id;
      }
    } else if (targetEnabled) {
      const defaultCheck = await db.query(
        'SELECT id FROM gateway_configurations WHERE business_id = $1 AND enabled = true AND is_default = true',
        [businessId]
      );
      const shouldBeDefault = defaultCheck.rows.length === 0;
      await db.query(
        'UPDATE gateway_configurations SET enabled = true, is_default = $1, status = $2, updated_at = NOW() WHERE id = $3 AND business_id = $4',
        [shouldBeDefault, 'connected', id, businessId]
      );
      if (shouldBeDefault) this.defaultGateway = id;
    } else {
      await db.query(
        'UPDATE gateway_configurations SET enabled = false, updated_at = NOW() WHERE id = $1 AND business_id = $2',
        [id, businessId]
      );
    }

    return this.getGatewayConfigs(businessId);
  }

  async setDefaultGateway(gatewayId, businessId = 'default-biz') {
    const id = (gatewayId || '').toLowerCase().trim();

    const checkRes = await db.query(
      'SELECT enabled, key_id, key_secret FROM gateway_configurations WHERE id = $1 AND business_id = $2',
      [id, businessId]
    );
    if (checkRes.rows.length === 0) {
      throw new Error(`Gateway "${gatewayId}" does not exist.`);
    }
    if (!checkRes.rows[0].enabled) {
      if (!checkRes.rows[0].key_id || !checkRes.rows[0].key_secret) {
        throw new Error(`Cannot set "${gatewayId}" as default: credentials are missing.`);
      }
      await db.query(
        'UPDATE gateway_configurations SET enabled = true, status = $1 WHERE id = $2 AND business_id = $3',
        ['connected', id, businessId]
      );
    }

    await db.query(
      'UPDATE gateway_configurations SET is_default = (id = $1), updated_at = NOW() WHERE business_id = $2',
      [id, businessId]
    );

    this.defaultGateway = id;
    return this.getGatewayConfigs(businessId);
  }

  async getPaymentOverview(businessId = 'default-biz') {
    const kpiRes = await db.query(
      `SELECT 
        COALESCE(SUM(amount), 0) as total_volume,
        COUNT(*) as total_count,
        COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0) as successful_volume,
        COUNT(*) FILTER (WHERE status = 'paid') as successful_count,
        COALESCE(SUM(amount) FILTER (WHERE status = 'pending'), 0) as pending_volume,
        COUNT(*) FILTER (WHERE status = 'pending') as pending_count,
        COALESCE(SUM(amount) FILTER (WHERE status = 'failed'), 0) as failed_volume,
        COUNT(*) FILTER (WHERE status = 'failed') as failed_count,
        COALESCE(SUM(amount) FILTER (WHERE status = 'refunded'), 0) as refunded_volume,
        COUNT(*) FILTER (WHERE status = 'refunded') as refunded_count
       FROM payment_transactions
       WHERE business_id = $1`,
      [businessId]
    );
    const k = kpiRes.rows[0] || {};

    const gwRes = await db.query(
      `SELECT gateway, 
        COUNT(*) as total_txns,
        COUNT(*) FILTER (WHERE status = 'paid') as paid_txns,
        COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0) as paid_volume
       FROM payment_transactions
       WHERE business_id = $1
       GROUP BY gateway`,
      [businessId]
    );

    const gatewayStats = {};
    for (const r of gwRes.rows) {
      if (r.gateway) {
        gatewayStats[r.gateway.toLowerCase()] = {
          totalTxns: parseInt(r.total_txns || '0', 10),
          paidTxns: parseInt(r.paid_txns || '0', 10),
          paidVolume: parseFloat(r.paid_volume || '0')
        };
      }
    }

    return {
      success: true,
      kpis: {
        total: parseFloat(k.total_volume || '0'),
        totalCount: parseInt(k.total_count || '0', 10),
        successful: parseFloat(k.successful_volume || '0'),
        successfulCount: parseInt(k.successful_count || '0', 10),
        pending: parseFloat(k.pending_volume || '0'),
        pendingCount: parseInt(k.pending_count || '0', 10),
        failed: parseFloat(k.failed_volume || '0'),
        failedCount: parseInt(k.failed_count || '0', 10),
        refunded: parseFloat(k.refunded_volume || '0'),
        refundedCount: parseInt(k.refunded_count || '0', 10)
      },
      gateways: gatewayStats
    };
  }

  /**
   * Get provider by gateway key
   */
  getProvider(gateway) {
    const key = (gateway || this.defaultGateway).toLowerCase();
    const provider = this.providers[key];
    if (!provider) {
      throw new Error(`Unsupported payment gateway provider: "${gateway}"`);
    }
    return provider;
  }

  /**
   * Create a standardized payment link through the chosen gateway
   */
  async createPaymentLink({ invoiceId, invoiceNumber, amount, currency = 'INR', customer = {}, gateway = null, returnUrl = null }) {
    await this.syncProvidersFromDb('default-biz');
    const provider = this.getProvider(gateway || this.defaultGateway);
    
    // Call provider to generate link/order
    const linkResult = await provider.createPaymentLink({
      invoiceId,
      invoiceNumber,
      amount,
      currency,
      customer,
      returnUrl
    });

    // Validate if invoiceId actually exists in invoices table (foreign key protection)
    let validInvoiceId = null;
    if (invoiceId) {
      const invCheck = await db.query('SELECT id FROM invoices WHERE id = $1', [invoiceId]);
      if (invCheck.rows.length > 0) validInvoiceId = invoiceId;
    }

    // 1. Store payment link in PostgreSQL
    await db.query(
      `INSERT INTO payment_links 
        (link_id, business_id, invoice_id, invoice_number, gateway, url, amount, currency, status, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
       ON CONFLICT (link_id) DO UPDATE SET
        url = EXCLUDED.url,
        amount = EXCLUDED.amount,
        status = EXCLUDED.status`,
      [
        linkResult.linkId,
        'default-biz',
        validInvoiceId,
        invoiceNumber || null,
        linkResult.gateway,
        linkResult.url,
        Number(linkResult.amount) || 0,
        linkResult.currency || 'INR',
        'active',
        linkResult.expiresAt ? new Date(linkResult.expiresAt) : null
      ]
    );

    // 2. Create or update pending transaction in PostgreSQL
    const txnId = `TXN-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const res = await db.query(
      `INSERT INTO payment_transactions
        (id, business_id, invoice_id, invoice_number, amount, currency, gateway, status, order_id, link_id, customer, metadata, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())
       RETURNING *`,
      [
        txnId,
        'default-biz',
        validInvoiceId,
        invoiceNumber || null,
        Number(linkResult.amount) || 0,
        linkResult.currency || 'INR',
        linkResult.gateway,
        'pending',
        linkResult.orderId || null,
        linkResult.linkId || null,
        JSON.stringify(customer),
        JSON.stringify({ mode: linkResult.mode, url: linkResult.url })
      ]
    );

    await auditService.logAction('default-biz', 'system', 'CREATE_PAYMENT_LINK', 'PAYMENT_LINK', linkResult.linkId, {
      invoiceNumber,
      amount: linkResult.amount,
      gateway: linkResult.gateway
    });

    try {
      store.addPaymentLink({ ...linkResult, invoiceId, invoiceNumber, customer });
      store.addTransaction({
        id: txnId,
        invoiceId,
        invoiceNumber,
        amount: linkResult.amount,
        currency: linkResult.currency,
        gateway: linkResult.gateway,
        status: 'pending',
        orderId: linkResult.orderId,
        linkId: linkResult.linkId,
        customer,
        metadata: { mode: linkResult.mode, url: linkResult.url }
      });
    } catch (e) {}

    return {
      ...linkResult,
      transactionId: txnId
    };
  }

  /**
   * Create an official payment order through the chosen gateway
   */
  async createOrder({ invoiceId, invoiceNumber, amount, currency = 'INR', customer = {}, gateway = 'razorpay', businessId = 'default-biz' }) {
    await this.syncProvidersFromDb(businessId);
    const provider = this.getProvider(gateway || this.defaultGateway);

    // Look up real invoice if possible
    let validInvoiceId = null;
    let invNum = invoiceNumber;
    let custData = customer || {};

    if (invoiceId || invoiceNumber) {
      const invCheck = await db.query(
        'SELECT id, invoice_number, client_id, client_name, total_amount, balance_due, currency, status FROM invoices WHERE id = $1 OR invoice_number = $2',
        [invoiceId || null, invoiceNumber || null]
      );
      if (invCheck.rows.length > 0) {
        const inv = invCheck.rows[0];
        if (inv.status === 'paid' || Number(inv.balance_due) <= 0.005) {
          throw new Error('This invoice has already been fully paid.');
        }
        validInvoiceId = inv.id;
        invNum = inv.invoice_number;
        if (!custData.name && inv.client_name) {
          custData = { ...custData, name: inv.client_name };
        }
        if (!custData.clientId && inv.client_id) {
          custData = { ...custData, clientId: inv.client_id };
        }
        if (inv.currency) {
          currency = inv.currency;
        }
      }
    }

    const orderResult = await provider.createOrder({
      invoiceId: validInvoiceId,
      invoiceNumber: invNum,
      amount,
      currency,
      customer: custData
    });

    const txnId = `TXN-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    await db.query(
      `INSERT INTO payment_transactions
        (id, business_id, invoice_id, invoice_number, amount, currency, gateway, status, order_id, customer, metadata, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())`,
      [
        txnId,
        businessId,
        validInvoiceId,
        invNum || null,
        Number(amount) || 0,
        (currency || 'INR').toUpperCase(),
        gateway || 'razorpay',
        'pending',
        orderResult.orderId,
        JSON.stringify(custData),
        JSON.stringify({ mode: orderResult.mode, keyId: orderResult.keyId })
      ]
    );

    try {
      store.addTransaction({
        id: txnId,
        invoiceId: validInvoiceId,
        invoiceNumber: invNum,
        amount: Number(amount) || 0,
        currency: (currency || 'INR').toUpperCase(),
        gateway: gateway || 'razorpay',
        status: 'pending',
        orderId: orderResult.orderId,
        customer: custData
      });
    } catch (e) {}

    return {
      ...orderResult,
      currency: orderResult.currency || (currency || 'INR').toUpperCase(),
      gateway: gateway || 'razorpay',
      transactionId: txnId,
      invoiceId: validInvoiceId,
      invoiceNumber: invNum
    };
  }

  /**
   * Generate test payment credentials with authentic cryptographic HMAC signature
   * for development test execution (never exposes keySecret to frontend).
   */
  async generateTestPaymentSignature(orderId, gateway = 'razorpay', businessId = 'default-biz') {
    await this.syncProvidersFromDb(businessId);
    const provider = this.getProvider(gateway);
    if (gateway === 'cashfree') {
      const paymentId = `cf_pay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const secret = provider.config.secretKey || 'test_secret';
      const signature = crypto
        .createHmac('sha256', secret)
        .update(`${orderId}${paymentId}`)
        .digest('base64');
      return {
        orderId,
        paymentId,
        signature,
        gateway: 'cashfree'
      };
    }

    const paymentId = `pay_test_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const secret = provider.config.keySecret || 'test_secret';
    const signature = crypto
      .createHmac('sha256', secret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    return {
      orderId,
      paymentId,
      signature,
      gateway: 'razorpay'
    };
  }

  /**
   * Verify frontend checkout payment response with HMAC-SHA256 signature verification,
   * idempotency checking, and real-time database settlement inside a single PostgreSQL transaction.
   */
  async verifyPayment({
    gateway = 'razorpay',
    orderId,
    paymentId,
    signature,
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    cf_order_id,
    cf_payment_id,
    invoiceId,
    invoiceNumber,
    amount,
    businessId = 'default-biz'
  }) {
    const gw = (gateway || 'razorpay').toLowerCase().trim();
    const actualOrderId = razorpay_order_id || orderId || cf_order_id;
    let actualPaymentId = razorpay_payment_id || paymentId || cf_payment_id;
    const actualSignature = razorpay_signature || signature;

    if (!actualOrderId) {
      return { success: false, error: 'Missing required parameter: orderId (or razorpay_order_id)' };
    }

    await this.syncProvidersFromDb(businessId);
    const provider = this.getProvider(gw);
    const mode = provider.config.mode || provider.config.env || 'unknown';

    // 1. Verify against existing order stored in PostgreSQL
    const txnRes = await db.query(
      `SELECT * FROM payment_transactions WHERE order_id = $1`,
      [actualOrderId]
    );
    const existingTxn = txnRes.rows.length > 0 ? txnRes.rows[0] : null;

    // 2. Idempotency Check: Already processed payment
    if (actualPaymentId) {
      const existingPmt = await db.query(
        `SELECT * FROM payment_transactions WHERE payment_id = $1 AND status = 'paid'`,
        [actualPaymentId]
      );
      if (existingPmt.rows.length > 0) {
        console.log(`[PaymentDiagnostic] Provider: ${gw} | Mode: ${mode} | InternalTxnId: ${existingPmt.rows[0].id} | ProviderOrderId: ${actualOrderId} | PaymentId: ${actualPaymentId} | Verification: IDEMPOTENT_DUPLICATE`);
        return {
          success: true,
          message: 'Payment already verified and processed (idempotent)',
          duplicate: true,
          transaction: existingPmt.rows[0]
        };
      }
    }

    if (existingTxn && existingTxn.status === 'paid') {
      console.log(`[PaymentDiagnostic] Provider: ${gw} | Mode: ${mode} | InternalTxnId: ${existingTxn.id} | ProviderOrderId: ${actualOrderId} | PaymentId: ${actualPaymentId || existingTxn.payment_id} | Verification: IDEMPOTENT_ALREADY_PAID`);
      return {
        success: true,
        message: 'Order already verified and paid (idempotent)',
        duplicate: true,
        transaction: existingTxn
      };
    }

    // 3. Cryptographic Signature & Provider Verification
    let isValid = false;
    let verifyError = null;

    if (gw === 'razorpay') {
      if (!actualOrderId || !actualPaymentId || !actualSignature) {
        return {
          success: false,
          error: 'Missing required Razorpay parameters (razorpay_order_id, razorpay_payment_id, razorpay_signature)'
        };
      }
      isValid = provider.verifyPaymentSignature({
        orderId: actualOrderId,
        paymentId: actualPaymentId,
        signature: actualSignature
      });
      if (!isValid) {
        verifyError = 'Invalid payment signature';
      }
    } else if (gw === 'cashfree') {
      if (actualSignature) {
        isValid = provider.verifyPaymentSignature({
          orderId: actualOrderId,
          paymentId: actualPaymentId,
          signature: actualSignature
        });
        if (!isValid) verifyError = 'Invalid payment signature';
      } else {
        // Confirm payment status using Cashfree's server-side PG API
        const cfConfirm = await provider.confirmPaymentStatus(actualOrderId);
        if (cfConfirm.success) {
          isValid = true;
          if (cfConfirm.paymentId) actualPaymentId = cfConfirm.paymentId;
          if (cfConfirm.amount) amount = cfConfirm.amount;
        } else {
          verifyError = cfConfirm.error || `Cashfree payment not confirmed (status: ${cfConfirm.orderStatus || 'PENDING'})`;
        }
      }
    } else {
      return { success: false, error: `Unsupported gateway: ${gateway}` };
    }

    // Safe Diagnostic Log (Never logs secrets, keys, or full signatures)
    const internalTxnId = existingTxn ? existingTxn.id : 'NEW';
    console.log(`[PaymentDiagnostic] Provider: ${gw} | Mode: ${mode} | InternalTxnId: ${internalTxnId} | ProviderOrderId: ${actualOrderId} | PaymentId: ${actualPaymentId || 'N/A'} | Verification: ${isValid ? 'VERIFIED' : 'FAILED'}`);

    if (!isValid) {
      if (actualOrderId) {
        await db.query(
          `UPDATE payment_transactions SET status = 'failed', updated_at = NOW() WHERE order_id = $1`,
          [actualOrderId]
        );
      }
      return { success: false, error: verifyError || 'Invalid payment signature' };
    }

    // 4. ATOMIC POSTGRESQL TRANSACTION SETTLEMENT
    const client = await db.pool.connect();
    let updatedTxn = null;
    let invNum = invoiceNumber || (existingTxn ? existingTxn.invoice_number : null);
    let finalPaymentAmount = Number(amount) || (existingTxn ? Number(existingTxn.amount) : 0);
    let isPartial = false;
    let invoiceStatus = 'paid';
    let remainingBalance = 0;

    try {
      await client.query('BEGIN');

      // 4.1 Lookup Invoice with row-level lock
      let invoice = null;
      const invLookup = invoiceId || invoiceNumber || (existingTxn ? (existingTxn.invoice_id || existingTxn.invoice_number) : null);
      if (invLookup) {
        const invRes = await client.query(
          `SELECT * FROM invoices WHERE (id = $1 OR invoice_number = $1) AND business_id = $2 FOR UPDATE`,
          [invLookup, businessId]
        );
        if (invRes.rows.length > 0) {
          invoice = invRes.rows[0];
        } else {
          const invAnyBiz = await client.query(
            `SELECT * FROM invoices WHERE id = $1 OR invoice_number = $1 FOR UPDATE`,
            [invLookup]
          );
          if (invAnyBiz.rows.length > 0) invoice = invAnyBiz.rows[0];
        }
      }

      if (invoice) {
        if (invoice.status === 'paid' || Number(invoice.balance_due) <= 0.005) {
          await client.query('ROLLBACK');
          return {
            success: false,
            error: 'This invoice has already been fully paid.'
          };
        }

        if (invoice.currency && existingTxn && existingTxn.currency) {
          if (invoice.currency.toUpperCase() !== existingTxn.currency.toUpperCase()) {
            await client.query('ROLLBACK');
            return {
              success: false,
              error: `Currency mismatch: payment was in ${existingTxn.currency} but invoice is in ${invoice.currency}.`
            };
          }
        }

        invNum = invoice.invoice_number;
        if (!finalPaymentAmount || finalPaymentAmount === 0) {
          finalPaymentAmount = Number(invoice.balance_due) > 0 ? Number(invoice.balance_due) : Number(invoice.total_amount);
        }
      }

      const invId = invoice ? invoice.id : (existingTxn ? existingTxn.invoice_id : null);
      const clientId = invoice ? invoice.client_id : null;
      let clientName = (invoice && invoice.client_name) || 'Valued Customer';
      if (existingTxn && existingTxn.customer) {
        try {
          const cust = typeof existingTxn.customer === 'string' ? JSON.parse(existingTxn.customer) : existingTxn.customer;
          if (cust && cust.name) clientName = cust.name;
        } catch (e) {}
      }

      // 4.2 Update or Insert Payment Transaction in PostgreSQL
      if (existingTxn) {
        const upRes = await client.query(
          `UPDATE payment_transactions SET
            status = 'paid',
            payment_id = $1,
            amount = CASE WHEN amount = 0 THEN $2 ELSE amount END,
            method = 'Online',
            updated_at = NOW(),
            metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{verifiedAt}', to_jsonb(NOW()::text))
           WHERE id = $3
           RETURNING *`,
          [actualPaymentId, finalPaymentAmount, existingTxn.id]
        );
        updatedTxn = upRes.rows[0];
      } else {
        const newTxnId = `TXN-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const insRes = await client.query(
          `INSERT INTO payment_transactions
            (id, business_id, invoice_id, invoice_number, amount, currency, gateway, status, order_id, payment_id, method, customer, metadata, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, 'INR', $6, 'paid', $7, $8, 'Online', $9, $10, NOW(), NOW())
           RETURNING *`,
          [
            newTxnId,
            businessId,
            invId,
            invNum,
            finalPaymentAmount,
            gw,
            actualOrderId,
            actualPaymentId,
            JSON.stringify({ name: clientName }),
            JSON.stringify({ verified: true, verifiedAt: new Date().toISOString() })
          ]
        );
        updatedTxn = insRes.rows[0];
      }

      // 4.3 Update Invoice: Support Partial and Full Payments Correctly
      if (invoice) {
        const currentPaid = Number(invoice.amount_paid || 0);
        const totalAmount = Number(invoice.total_amount || 0);
        const newAmountPaid = Math.min(totalAmount, currentPaid + finalPaymentAmount);
        const newBalanceDue = Math.max(0, totalAmount - newAmountPaid);
        const newStatus = newBalanceDue <= 0.005 ? 'paid' : (newAmountPaid > 0 ? 'partially_paid' : invoice.status);

        isPartial = newStatus === 'partially_paid';
        invoiceStatus = newStatus;
        remainingBalance = newBalanceDue;

        await client.query(
          `UPDATE invoices SET
            amount_paid = $1,
            balance_due = $2,
            status = $3,
            payment_mode = 'Online',
            updated_at = NOW()
           WHERE id = $4`,
          [newAmountPaid, newBalanceDue, newStatus, invoice.id]
        );

        // Update Client Balance
        if (clientId) {
          await client.query(
            `UPDATE clients SET
              outstanding_balance = GREATEST(0.00, outstanding_balance - $1),
              updated_at = NOW()
             WHERE id = $2`,
            [finalPaymentAmount, clientId]
          );
        }
      }

      // 4.4 Record in Payments Ledger
      const pmtCheck = await client.query(
        `SELECT id FROM payments WHERE transaction_ref = $1`,
        [actualPaymentId]
      );
      if (pmtCheck.rows.length === 0) {
        const numRes = await client.query(
          `SELECT payment_number FROM payments WHERE business_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [businessId]
        );
        let nextNum = 'PAY-2026-0001';
        if (numRes.rows.length > 0 && numRes.rows[0].payment_number) {
          const match = numRes.rows[0].payment_number.match(/PAY-\d{4}-(\d+)/);
          if (match) {
            const nextSeq = parseInt(match[1], 10) + 1;
            nextNum = `PAY-2026-${String(nextSeq).padStart(4, '0')}`;
          }
        }

        const pmtId = `PAY-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
        await client.query(
          `INSERT INTO payments
            (id, business_id, payment_number, reference_type, reference_id, reference_number, invoice_id, client_or_vendor_id, client_or_vendor_name, amount, payment_date, payment_mode, transaction_ref, notes, created_at)
           VALUES ($1, $2, $3, 'invoice', $4, $5, $6, $7, $8, $9, CURRENT_DATE, $10, $11, $12, NOW())`,
          [
            pmtId,
            businessId,
            nextNum,
            invId,
            invNum,
            invId,
            clientId,
            clientName,
            finalPaymentAmount,
            `${gw === 'cashfree' ? 'Cashfree' : 'Razorpay'} PG`,
            actualPaymentId,
            `Verified online payment via ${gw.toUpperCase()} (${actualPaymentId})`
          ]
        );
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      console.error('[PaymentService] Database transaction failed:', txErr.message);
      throw txErr;
    } finally {
      client.release();
    }

    // 5. In-Memory Store Sync & Audit Logging
    try {
      store.updateTransaction(actualOrderId || actualPaymentId || invNum, {
        status: 'paid',
        paymentId: actualPaymentId,
        orderId: actualOrderId
      });
    } catch (e) {}

    await auditService.logAction(businessId, 'gateway', 'VERIFY_PAYMENT', 'PAYMENT_TRANSACTION', actualPaymentId, {
      gateway: gw,
      orderId: actualOrderId,
      paymentId: actualPaymentId,
      amount: finalPaymentAmount,
      invoiceNumber: invNum
    });

    return {
      success: true,
      message: 'Payment verified and settled successfully',
      transaction: updatedTxn,
      invoiceNumber: invNum,
      invoiceStatus,
      isPartial,
      remainingBalance,
      amount: finalPaymentAmount
    };
  }

  /**
   * Secure Webhook Handler
   * Enforces signature verification and deduplication (idempotency)
   */
  async handleWebhook(gateway, { rawBody, signature, headers = {}, body = null }) {
    await this.syncProvidersFromDb();
    const provider = this.getProvider(gateway);

    // 1. Signature Verification with untampered raw request body
    const isSignatureValid = provider.verifyWebhookSignature({ rawBody, signature, headers });
    if (!isSignatureValid) {
      console.warn(`[PaymentDiagnostic] Webhook signature rejected for ${gateway}`);
      return {
        success: false,
        statusCode: 401,
        error: 'Invalid webhook signature'
      };
    }

    // 2. Parse Gateway Event
    const parsedEvent = provider.parseWebhookEvent(body);
    if (!parsedEvent || !parsedEvent.eventId) {
      return {
        success: false,
        statusCode: 400,
        error: 'Unrecognized webhook event format'
      };
    }

    // 3. Idempotency Check in PostgreSQL: Prevent duplicate event processing
    const dupCheck = await db.query('SELECT event_id FROM processed_webhooks WHERE event_id = $1', [parsedEvent.eventId]);
    if (dupCheck.rows.length > 0) {
      return {
        success: true,
        statusCode: 200,
        duplicate: true,
        message: `Event ${parsedEvent.eventId} was already processed (idempotent skip)`
      };
    }

    // 4. Mark Webhook as Processed in PostgreSQL
    await db.query(
      `INSERT INTO processed_webhooks (event_id, gateway, event_type, details, processed_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (event_id) DO NOTHING`,
      [
        parsedEvent.eventId,
        gateway,
        parsedEvent.eventType,
        JSON.stringify({
          gateway,
          eventType: parsedEvent.eventType,
          invoiceNumber: parsedEvent.invoiceNumber,
          status: parsedEvent.status
        })
      ]
    );

    try {
      store.markWebhookProcessed(parsedEvent.eventId, {
        gateway,
        eventType: parsedEvent.eventType,
        invoiceNumber: parsedEvent.invoiceNumber,
        status: parsedEvent.status
      });
      const updateKey = parsedEvent.invoiceNumber || parsedEvent.orderId || parsedEvent.paymentId || parsedEvent.invoiceId;
      if (updateKey) {
        store.updateTransaction(updateKey, {
          status: parsedEvent.status,
          paymentId: parsedEvent.paymentId || undefined,
          orderId: parsedEvent.orderId || undefined
        });
      }
    } catch (e) {}

    // 5. ATOMIC DATABASE UPDATE FOR WEBHOOK EVENT
    const client = await db.pool.connect();
    let txn = null;
    const lookupKey = parsedEvent.orderId || parsedEvent.paymentId || parsedEvent.invoiceNumber || parsedEvent.invoiceId;

    try {
      await client.query('BEGIN');

      if (parsedEvent.orderId || parsedEvent.paymentId || parsedEvent.invoiceNumber || parsedEvent.invoiceId) {
        const upRes = await client.query(
          `UPDATE payment_transactions SET
            status = $1,
            payment_id = COALESCE($2, payment_id),
            order_id = COALESCE($3, order_id),
            updated_at = NOW(),
            metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{lastWebhook}', $4::jsonb)
           WHERE ($5::text IS NOT NULL AND order_id = $5)
              OR ($6::text IS NOT NULL AND payment_id = $6)
              OR ($7::text IS NOT NULL AND invoice_number = $7)
              OR ($8::text IS NOT NULL AND invoice_id = $8)
           RETURNING *`,
          [
            parsedEvent.status,
            parsedEvent.paymentId || null,
            parsedEvent.orderId || null,
            JSON.stringify({ eventId: parsedEvent.eventId, type: parsedEvent.eventType }),
            parsedEvent.orderId || null,
            parsedEvent.paymentId || null,
            parsedEvent.invoiceNumber || null,
            parsedEvent.invoiceId || null
          ]
        );
        txn = upRes.rows[0] || null;
      }

      if (!txn && parsedEvent.amount) {
        let validInvId = null;
        if (parsedEvent.invoiceId) {
          const check = await client.query('SELECT id FROM invoices WHERE id = $1', [parsedEvent.invoiceId]);
          if (check.rows.length > 0) validInvId = parsedEvent.invoiceId;
        }
        const newTxnId = `TXN-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const insRes = await client.query(
          `INSERT INTO payment_transactions
            (id, business_id, invoice_id, invoice_number, amount, currency, gateway, status, order_id, payment_id, metadata, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
           RETURNING *`,
          [
            newTxnId,
            'default-biz',
            validInvId,
            parsedEvent.invoiceNumber || `INV-EXT-${Date.now()}`,
            Number(parsedEvent.amount) || 0,
            'INR',
            gateway,
            parsedEvent.status,
            parsedEvent.orderId || null,
            parsedEvent.paymentId || null,
            JSON.stringify({ webhookEventId: parsedEvent.eventId, webhookType: parsedEvent.eventType })
          ]
        );
        txn = insRes.rows[0];
      }

      // 5.1 If payment is successful, validate invoice, update invoice balance/status, and record in payments ledger
      if (parsedEvent.status === 'paid') {
        const targetInv = parsedEvent.invoiceNumber || parsedEvent.invoiceId || txn?.invoice_number || txn?.invoice_id;
        if (!targetInv) {
          await client.query('ROLLBACK');
          return {
            success: false,
            statusCode: 400,
            error: 'Missing invoice identifier in webhook event'
          };
        }

        const invRes = await client.query(
          `SELECT * FROM invoices WHERE id = $1 OR invoice_number = $1 FOR UPDATE`,
          [targetInv]
        );
        if (invRes.rows.length === 0) {
          await client.query('ROLLBACK');
          return {
            success: false,
            statusCode: 400,
            error: `Referenced invoice "${targetInv}" not found for webhook`
          };
        }

        const inv = invRes.rows[0];
        const pmtAmt = Number(parsedEvent.amount) || Number(txn?.amount) || Number(inv.balance_due) || Number(inv.total_amount);

        if (pmtAmt <= 0) {
          await client.query('ROLLBACK');
          return {
            success: false,
            statusCode: 400,
            error: 'Invalid payment amount in webhook'
          };
        }

        if (parsedEvent.currency && inv.currency && parsedEvent.currency.toUpperCase() !== inv.currency.toUpperCase()) {
          await client.query('ROLLBACK');
          return {
            success: false,
            statusCode: 400,
            error: `Currency mismatch in webhook: received ${parsedEvent.currency}, invoice is in ${inv.currency}`
          };
        }

        // Only update invoice and record payment if invoice has remaining balance or is not already fully settled
        if (Number(inv.balance_due) > 0.005 || inv.status !== 'paid') {
          const currentPaid = Number(inv.amount_paid || 0);
          const totalAmount = Number(inv.total_amount || 0);
          const newAmountPaid = Math.min(totalAmount, currentPaid + pmtAmt);
          const newBalanceDue = Math.max(0, totalAmount - newAmountPaid);
          const newStatus = newBalanceDue <= 0.005 ? 'paid' : (newAmountPaid > 0 ? 'partially_paid' : inv.status);

          await client.query(
            `UPDATE invoices SET
              amount_paid = $1,
              balance_due = $2,
              status = $3,
              payment_mode = 'Online',
              updated_at = NOW()
             WHERE id = $4`,
            [newAmountPaid, newBalanceDue, newStatus, inv.id]
          );

          if (inv.client_id) {
            await client.query(
              `UPDATE clients SET
                outstanding_balance = GREATEST(0.00, outstanding_balance - $1),
                updated_at = NOW()
               WHERE id = $2`,
              [pmtAmt, inv.client_id]
            );
          }
        }

        // Record in Payments Ledger table with duplicate protection
        const pmtRef = parsedEvent.paymentId || parsedEvent.orderId || parsedEvent.eventId;
        const pmtCheck = await client.query(
          `SELECT id FROM payments WHERE transaction_ref = $1`,
          [pmtRef]
        );
        if (pmtCheck.rows.length === 0) {
          const numRes = await client.query(
            `SELECT payment_number FROM payments WHERE business_id = $1 ORDER BY created_at DESC LIMIT 1`,
            [inv.business_id || 'default-biz']
          );
          let nextNum = 'PAY-2026-0001';
          if (numRes.rows.length > 0 && numRes.rows[0].payment_number) {
            const match = numRes.rows[0].payment_number.match(/PAY-\d{4}-(\d+)/);
            if (match) {
              const nextSeq = parseInt(match[1], 10) + 1;
              nextNum = `PAY-2026-${String(nextSeq).padStart(4, '0')}`;
            }
          }

          const pmtId = `PAY-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
          await client.query(
            `INSERT INTO payments
              (id, business_id, payment_number, reference_type, reference_id, reference_number, invoice_id, client_or_vendor_id, client_or_vendor_name, amount, payment_date, payment_mode, transaction_ref, notes, created_at)
             VALUES ($1, $2, $3, 'invoice', $4, $5, $6, $7, $8, $9, CURRENT_DATE, $10, $11, $12, NOW())`,
            [
              pmtId,
              inv.business_id || 'default-biz',
              nextNum,
              inv.id,
              inv.invoice_number,
              inv.id,
              inv.client_id,
              inv.client_name,
              pmtAmt,
              `${gateway === 'cashfree' ? 'Cashfree' : 'Razorpay'} Webhook`,
              pmtRef,
              `Verified webhook payment via ${gateway.toUpperCase()} (${pmtRef})`
            ]
          );
        }
      }

      await client.query('COMMIT');

      try {
        if (txn) {
          store.updateTransaction(txn.invoice_number || txn.order_id || txn.payment_id, {
            status: txn.status,
            paymentId: txn.payment_id,
            orderId: txn.order_id
          });
        }
      } catch (e) {}
    } catch (hookErr) {
      await client.query('ROLLBACK');
      console.error('[PaymentService] Webhook database update error:', hookErr.message);
      throw hookErr;
    } finally {
      client.release();
    }

    await auditService.logAction('default-biz', 'webhook', 'WEBHOOK_PROCESSED', 'WEBHOOK', parsedEvent.eventId, {
      gateway,
      eventType: parsedEvent.eventType,
      status: parsedEvent.status
    });

    return {
      success: true,
      statusCode: 200,
      event: parsedEvent,
      transaction: txn,
      message: `Webhook ${parsedEvent.eventType} processed successfully`
    };
  }

  /**
   * Get transaction status by invoice identifier
   */
  async getTransactionStatus(invoiceIdentifier) {
    if (!invoiceIdentifier) return { found: false, status: 'not_found' };

    try {
      const res = await db.query(
        `SELECT * FROM payment_transactions 
         WHERE invoice_number = $1 OR invoice_id = $1 OR order_id = $1 OR id = $1 OR payment_id = $1
         ORDER BY created_at DESC LIMIT 1`,
        [invoiceIdentifier]
      );
      if (res.rows.length > 0) {
        const txn = res.rows[0];
        return {
          found: true,
          status: txn.status,
          transaction: txn
        };
      }
    } catch (e) {}

    try {
      store.init();
      const txn = store.getTransactionByInvoice(invoiceIdentifier) || store.getTransaction(invoiceIdentifier);
      if (txn) {
        return {
          found: true,
          status: txn.status,
          transaction: txn
        };
      }
    } catch (e) {}

    return { found: false, status: 'not_found' };
  }

  /**
   * Get all transactions directly from PostgreSQL
   */
  async getAllTransactions(businessId = 'default-biz') {
    const res = await db.query(
      `SELECT t.*, i.client_name as invoice_client_name
       FROM payment_transactions t
       LEFT JOIN invoices i ON (t.invoice_id = i.id OR t.invoice_number = i.invoice_number)
       WHERE t.business_id = $1
       ORDER BY t.created_at DESC`,
      [businessId]
    );
    return res.rows.map(r => {
      let cust = 'Valued Customer';
      if (r.invoice_client_name) {
        cust = r.invoice_client_name;
      } else if (r.customer) {
        if (typeof r.customer === 'string') {
          try { cust = JSON.parse(r.customer).name || r.customer; } catch (e) { cust = r.customer; }
        } else if (r.customer.name) {
          cust = r.customer.name;
        }
      }
      return {
        id: r.id,
        customer: cust,
        invoice: r.invoice_number || 'N/A',
        invoiceId: r.invoice_id,
        amount: parseFloat(r.amount) || 0,
        currency: r.currency || 'INR',
        gateway: (r.gateway || 'razorpay').toLowerCase(),
        status: (r.status || 'pending').toLowerCase(),
        date: (r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString()).split('T')[0],
        method: r.method || 'Online',
        ref: r.payment_id || r.order_id || r.id,
        orderId: r.order_id,
        paymentId: r.payment_id,
        createdAt: r.created_at
      };
    });
  }
}

module.exports = new PaymentService();
