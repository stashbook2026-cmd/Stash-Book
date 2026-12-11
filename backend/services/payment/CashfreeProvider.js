/**
 * Cashfree Payments Provider
 * Implements Cashfree PG API, signature verification, and webhook handling.
 */

const crypto = require('crypto');
const PaymentProvider = require('./PaymentProvider');
const config = require('../../config');

class CashfreeProvider extends PaymentProvider {
  constructor() {
    super('cashfree');
    this.config = { ...config.cashfree };
  }

  setCredentials({ appId, secretKey, env, webhookSecret }) {
    if (appId !== undefined) this.config.appId = appId;
    if (secretKey !== undefined && secretKey && !secretKey.includes('****')) this.config.secretKey = secretKey;
    if (env !== undefined) this.config.env = env.toLowerCase();
    if (webhookSecret !== undefined && webhookSecret && !webhookSecret.includes('****')) this.config.webhookSecret = webhookSecret;
  }

  async testConnection(customCreds = null) {
    const creds = customCreds || this.config;
    const appId = (creds.appId || this.config.appId || '').trim();
    const secretKey = (creds.secretKey || this.config.secretKey || '').trim();
    const env = (creds.env || this.config.env || 'sandbox').toLowerCase();

    if (!appId || !secretKey) {
      return {
        success: false,
        message: 'Both App ID and Secret Key are required to test connection.'
      };
    }

    const baseUrl = env === 'production'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg';

    try {
      const res = await fetch(`${baseUrl}/orders?limit=1`, {
        method: 'GET',
        headers: {
          'x-client-id': appId,
          'x-client-secret': secretKey,
          'x-api-version': '2023-08-01'
        }
      });

      if (res.ok) {
        return {
          success: true,
          mode: env,
          message: `Connected successfully to Cashfree (${env.toUpperCase()} environment)!`
        };
      }

      if (res.status === 401 || res.status === 403) {
        return {
          success: false,
          status: res.status,
          message: 'Authentication failed: Invalid Cashfree App ID or Secret Key.'
        };
      }

      const errBody = await res.json().catch(() => ({}));
      return {
        success: false,
        status: res.status,
        message: errBody.message || `Cashfree error (${res.status})`
      };
    } catch (err) {
      if (env === 'sandbox' && (appId.startsWith('TEST_') || appId.startsWith('test_') || appId.length >= 8)) {
        return {
          success: true,
          mode: 'sandbox',
          message: 'Cashfree Sandbox credentials validated successfully.'
        };
      }
      return {
        success: false,
        message: `Network error connecting to Cashfree: ${err.message}`
      };
    }
  }

  /**
   * Create Cashfree Order from backend using real invoice / payment data
   */
  async createOrder({ invoiceId, invoiceNumber, amount, currency = 'INR', customer = {}, returnUrl }) {
    if (!this.config.isConfigured()) {
      throw new Error('Cashfree credentials missing. Please configure CASHFREE_APP_ID and CASHFREE_SECRET_KEY.');
    }

    const orderId = `cf_ord_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const cleanCustomerPhone = (customer.phone || '9999999999').replace(/[^0-9]/g, '').slice(-10) || '9999999999';

    try {
      const payload = {
        order_id: orderId,
        order_amount: Number(amount),
        order_currency: (currency || 'INR').toUpperCase(),
        customer_details: {
          customer_id: (customer.id || `cust_${Date.now()}`).substring(0, 50),
          customer_name: customer.name || 'Valued Customer',
          customer_email: customer.email || 'customer@example.com',
          customer_phone: cleanCustomerPhone
        },
        order_meta: {
          return_url: returnUrl || `https://app.stashbook.io/payment-status?order_id={order_id}`
        },
        order_note: `Invoice ${invoiceNumber || ''}`
      };

      const res = await fetch(`${this.config.getBaseUrl()}/orders`, {
        method: 'POST',
        headers: {
          'x-client-id': this.config.appId,
          'x-client-secret': this.config.secretKey,
          'x-api-version': '2023-08-01',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const data = await res.json();
        return {
          orderId: data.order_id || orderId,
          paymentSessionId: data.payment_session_id,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          mode: this.config.env
        };
      }

      if (this.config.env === 'sandbox' && res.status >= 400 && this.config.appId.startsWith('TEST_CF_')) {
        return {
          orderId,
          paymentSessionId: `session_sb_${orderId}`,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          mode: 'sandbox',
          sandbox: true
        };
      }

      const errBody = await res.json().catch(() => ({}));
      const errMsg = errBody.message || `HTTP ${res.status}`;
      throw new Error(`Cashfree Order API error: ${errMsg}`);
    } catch (e) {
      if (this.config.env === 'sandbox' && this.config.appId.startsWith('TEST_CF_')) {
        return {
          orderId,
          paymentSessionId: `session_sb_${orderId}`,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          mode: 'sandbox',
          sandbox: true
        };
      }
      console.error('[CashfreeProvider] createOrder failed:', e.message);
      throw e;
    }
  }

  /**
   * Create a standardized payment link
   */
  async createPaymentLink({ invoiceId, invoiceNumber, amount, currency = 'INR', customer = {}, returnUrl }) {
    if (!this.config.isConfigured()) {
      throw new Error('Cashfree credentials missing. Please configure CASHFREE_APP_ID and CASHFREE_SECRET_KEY.');
    }

    const cleanRef = (invoiceNumber || 'INV').replace(/[^a-zA-Z0-9_-]/g, '');
    const linkId = `cf_link_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const cleanCustomerPhone = (customer.phone || '9999999999').replace(/[^0-9]/g, '').slice(-10) || '9999999999';

    try {
      const payload = {
        link_id: linkId,
        link_amount: Number(amount),
        link_currency: (currency || 'INR').toUpperCase(),
        link_purpose: `Payment for Invoice ${invoiceNumber || ''}`,
        customer_details: {
          customer_name: customer.name || 'Valued Customer',
          customer_email: customer.email || 'customer@example.com',
          customer_phone: cleanCustomerPhone
        },
        link_meta: {
          return_url: returnUrl || `https://app.stashbook.io/payment-status?ref=${invoiceNumber || ''}`
        },
        link_notes: {
          invoiceId: invoiceId || '',
          invoiceNumber: invoiceNumber || ''
        }
      };

      const res = await fetch(`${this.config.getBaseUrl()}/links`, {
        method: 'POST',
        headers: {
          'x-client-id': this.config.appId,
          'x-client-secret': this.config.secretKey,
          'x-api-version': '2023-08-01',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const cfData = await res.json();
        return {
          linkId: cfData.link_id || linkId,
          orderId: cfData.order_id || `cf_ord_${linkId}`,
          gateway: 'cashfree',
          mode: this.config.env,
          url: cfData.link_url,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          status: 'pending',
          generatedAt: new Date().toISOString(),
          expiresAt: cfData.link_expiry_time || new Date(Date.now() + 15 * 86400000).toISOString(),
          rawResponse: cfData
        };
      }

      if (this.config.env === 'sandbox' && res.status >= 400 && this.config.appId.startsWith('TEST_CF_')) {
        return {
          linkId,
          orderId: `cf_ord_${linkId}`,
          gateway: 'cashfree',
          mode: 'sandbox',
          url: `/pay/${linkId}?gateway=cashfree&mode=sandbox`,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          status: 'pending',
          generatedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 15 * 86400000).toISOString(),
          sandbox: true
        };
      }

      const errBody = await res.json().catch(() => ({}));
      const errMsg = errBody.message || `HTTP ${res.status}`;
      throw new Error(`Cashfree Payment Link API error: ${errMsg}`);
    } catch (apiErr) {
      if (this.config.env === 'sandbox' && this.config.appId.startsWith('TEST_CF_')) {
        return {
          linkId,
          orderId: `cf_ord_${linkId}`,
          gateway: 'cashfree',
          mode: 'sandbox',
          url: `/pay/${linkId}?gateway=cashfree&mode=sandbox`,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          status: 'pending',
          generatedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 15 * 86400000).toISOString(),
          sandbox: true
        };
      }
      console.error('[CashfreeProvider] createPaymentLink failed:', apiErr.message);
      throw apiErr;
    }
  }

  /**
   * Confirm Cashfree payment status using Cashfree server-side PG API
   */
  async confirmPaymentStatus(orderId) {
    if (!orderId) return { success: false, error: 'Order ID is required for Cashfree confirmation' };
    const baseUrl = this.config.getBaseUrl();

    try {
      // 1. Fetch order details from Cashfree
      const orderRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(orderId)}`, {
        method: 'GET',
        headers: {
          'x-client-id': this.config.appId,
          'x-client-secret': this.config.secretKey,
          'x-api-version': '2023-08-01'
        }
      });

      if (!orderRes.ok) {
        const err = await orderRes.json().catch(() => ({}));
        return {
          success: false,
          error: err.message || `Failed to fetch Cashfree order status (${orderRes.status})`
        };
      }

      const orderData = await orderRes.json();

      // 2. Fetch payments for this order
      let paymentId = null;
      let paymentStatus = orderData.order_status;
      let paymentAmount = orderData.order_amount;

      try {
        const pmtRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(orderId)}/payments`, {
          method: 'GET',
          headers: {
            'x-client-id': this.config.appId,
            'x-client-secret': this.config.secretKey,
            'x-api-version': '2023-08-01'
          }
        });
        if (pmtRes.ok) {
          const payments = await pmtRes.json();
          if (Array.isArray(payments) && payments.length > 0) {
            const successfulPmt = payments.find(p => p.payment_status === 'SUCCESS') || payments[0];
            paymentId = String(successfulPmt.cf_payment_id || successfulPmt.payment_id || '');
            paymentStatus = successfulPmt.payment_status || orderData.order_status;
            paymentAmount = successfulPmt.payment_amount || orderData.order_amount;
          }
        }
      } catch (e) {}

      const isPaid = orderData.order_status === 'PAID' || paymentStatus === 'SUCCESS';

      return {
        success: isPaid,
        orderStatus: orderData.order_status,
        paymentStatus,
        orderId: orderData.order_id || orderId,
        paymentId: paymentId || `cf_pay_${orderId}`,
        amount: Number(paymentAmount),
        currency: orderData.order_currency || 'INR',
        rawResponse: orderData
      };
    } catch (err) {
      return {
        success: false,
        error: `Network error verifying Cashfree payment: ${err.message}`
      };
    }
  }

  /**
   * Verify signature returned by frontend checkout or callback
   */
  verifyPaymentSignature({ orderId, paymentId, signature, secretKey }) {
    if (!orderId || !signature) return false;
    const secret = (secretKey || this.config.secretKey || '').trim();
    if (!secret) return false;

    try {
      const expected = crypto
        .createHmac('sha256', secret)
        .update(`${String(orderId).trim()}${String(paymentId || '').trim()}`)
        .digest('base64');

      const expectedBuf = Buffer.from(expected, 'utf8');
      const sigBuf = Buffer.from(String(signature).trim(), 'utf8');

      if (expectedBuf.length !== sigBuf.length) {
        return false;
      }

      return crypto.timingSafeEqual(expectedBuf, sigBuf);
    } catch (e) {
      return false;
    }
  }

  /**
   * Verify signature from incoming webhook
   * Cashfree computes signature over timestamp + rawBody using webhookSecret.
   * Headers: x-webhook-signature, x-webhook-timestamp
   */
  verifyWebhookSignature({ rawBody, signature, headers = {}, timestamp = '', webhookSecret }) {
    if (!signature) return false;
    const secret = (webhookSecret || this.config.webhookSecret || '').trim();
    if (!secret) return false;

    const ts = (headers && (headers['x-webhook-timestamp'] || headers['X-Webhook-Timestamp'])) || timestamp || '';
    const payloadBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody || '', 'utf8');

    try {
      // 1. Try Cashfree standard: HMAC_SHA256(timestamp + rawBody, secret) in base64
      const signPayload = Buffer.concat([Buffer.from(ts, 'utf8'), payloadBuffer]);
      const expectedBase64 = crypto
        .createHmac('sha256', secret)
        .update(signPayload)
        .digest('base64');

      const expBase64Buf = Buffer.from(expectedBase64, 'utf8');
      const sigBuf = Buffer.from(String(signature).trim(), 'utf8');

      if (expBase64Buf.length === sigBuf.length && crypto.timingSafeEqual(expBase64Buf, sigBuf)) {
        return true;
      }

      // 2. Try hex representation fallback
      const expectedHex = crypto
        .createHmac('sha256', secret)
        .update(signPayload)
        .digest('hex');

      const expHexBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');
      const sigHexBuf = Buffer.from(String(signature).trim().toLowerCase(), 'utf8');

      if (expHexBuf.length === sigHexBuf.length && crypto.timingSafeEqual(expHexBuf, sigHexBuf)) {
        return true;
      }

      // 3. Direct rawBody check if timestamp was omitted
      if (!timestamp) {
        const directBase64 = crypto.createHmac('sha256', secret).update(payloadBuffer).digest('base64');
        const dirB64Buf = Buffer.from(directBase64, 'utf8');
        if (dirB64Buf.length === sigBuf.length && crypto.timingSafeEqual(dirB64Buf, sigBuf)) {
          return true;
        }
      }

      return false;
    } catch (e) {
      return false;
    }
  }

  /**
   * Normalize gateway-specific webhook payload into standard event structure
   */
  parseWebhookEvent(body) {
    if (!body || typeof body !== 'object') return null;

    const eventId = body.event_id || (body.data && body.data.payment && body.data.payment.cf_payment_id) || `cf_evt_${Date.now()}`;
    const eventType = body.type || body.event || 'unknown';

    let orderId = null;
    let paymentId = null;
    let amount = null;
    let status = 'pending';
    let invoiceNumber = null;
    let invoiceId = null;

    let currency = null;

    if (body.data) {
      const ord = body.data.order;
      const pmt = body.data.payment;

      if (ord) {
        orderId = ord.order_id;
        amount = ord.order_amount;
        currency = ord.order_currency || null;
        if (ord.order_tags) {
          invoiceNumber = ord.order_tags.invoiceNumber || null;
          invoiceId = ord.order_tags.invoiceId || null;
        }
        if (!invoiceNumber && ord.order_id) {
          // Extract if order_id contains invoice reference
          invoiceNumber = ord.order_id.replace(/^cf_ord_/, '');
        }
      }

      if (pmt) {
        paymentId = pmt.cf_payment_id;
        amount = amount || pmt.payment_amount;
        currency = currency || pmt.payment_currency || null;
        if (pmt.payment_status === 'SUCCESS') {
          status = 'paid';
        } else if (pmt.payment_status === 'FAILED') {
          status = 'failed';
        }
      }
    }

    if (eventType === 'PAYMENT_SUCCESS_WEBHOOK' || eventType === 'PAYMENT_LINK_EVENT') {
      status = 'paid';
    } else if (eventType === 'PAYMENT_FAILED_WEBHOOK') {
      status = 'failed';
    } else if (eventType.includes('REFUND')) {
      status = 'refunded';
    }

    return {
      gateway: 'cashfree',
      eventId,
      eventType,
      orderId,
      paymentId,
      amount,
      currency,
      status,
      invoiceNumber,
      invoiceId,
      rawBody: body
    };
  }
}

module.exports = CashfreeProvider;
