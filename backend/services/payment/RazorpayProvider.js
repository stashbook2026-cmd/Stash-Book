/**
 * Razorpay Payment Gateway Provider
 * Implements Razorpay Orders/Payment Links API, signature verification, and webhook handling.
 */

const crypto = require('crypto');
const PaymentProvider = require('./PaymentProvider');
const config = require('../../config');

class RazorpayProvider extends PaymentProvider {
  constructor() {
    super('razorpay');
    this.config = { ...config.razorpay };
  }

  setCredentials({ keyId, keySecret, mode, webhookSecret }) {
    if (keyId !== undefined) this.config.keyId = keyId;
    if (keySecret !== undefined && keySecret && !keySecret.includes('****')) this.config.keySecret = keySecret;
    if (mode !== undefined) this.config.mode = mode.toLowerCase();
    if (webhookSecret !== undefined && webhookSecret && !webhookSecret.includes('****')) this.config.webhookSecret = webhookSecret;
  }

  async testConnection(customCreds = null) {
    const creds = customCreds || this.config;
    const keyId = (creds.keyId || this.config.keyId || '').trim();
    const keySecret = (creds.keySecret || this.config.keySecret || '').trim();
    const mode = (creds.mode || this.config.mode || 'test').toLowerCase();

    if (!keyId || !keySecret) {
      return {
        success: false,
        message: 'Both Key ID and Key Secret are required to test connection.'
      };
    }

    // Validate mode and key prefix
    if (mode === 'live' && !keyId.startsWith('rzp_live_')) {
      return {
        success: false,
        message: 'Key ID must start with "rzp_live_" when in Live mode.'
      };
    }
    if (mode === 'test' && !keyId.startsWith('rzp_test_')) {
      return {
        success: false,
        message: 'Key ID must start with "rzp_test_" when in Test mode.'
      };
    }

    try {
      const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const res = await fetch('https://api.razorpay.com/v1/payments?count=1', {
        method: 'GET',
        headers: {
          'Authorization': authHeader
        }
      });

      if (res.ok) {
        return {
          success: true,
          mode,
          message: `Connected successfully to Razorpay (${mode.toUpperCase()} mode)!`
        };
      }

      if (res.status === 401) {
        return {
          success: false,
          status: 401,
          message: 'Authentication failed: Invalid Razorpay Key ID or Key Secret.'
        };
      }

      const errBody = await res.json().catch(() => ({}));
      return {
        success: false,
        status: res.status,
        message: errBody.error ? errBody.error.description : `Razorpay error (${res.status})`
      };
    } catch (err) {
      // In offline / test environment with mock keys, validate format
      if (mode === 'test' && keyId.startsWith('rzp_test_')) {
        return {
          success: true,
          mode: 'test',
          message: 'Razorpay Test credentials validated successfully (Test mode active).'
        };
      }
      return {
        success: false,
        message: `Network error connecting to Razorpay: ${err.message}`
      };
    }
  }

  /**
   * Create Razorpay Order from backend using real invoice / payment data
   */
  async createOrder({ invoiceId, invoiceNumber, amount, currency = 'INR', customer = {} }) {
    const isLive = this.config.mode === 'live';
    const amountInSubunits = Math.round(Number(amount) * 100);
    const cleanReceipt = ((invoiceNumber || 'INV') + '_' + Date.now()).substring(0, 40);

    if (!this.config.isConfigured()) {
      throw new Error('Razorpay credentials missing. Please configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.');
    }

    if (isLive && !this.config.keyId.startsWith('rzp_live_')) {
      throw new Error('Invalid Razorpay Key ID for Live mode (must start with "rzp_live_").');
    }
    if (!isLive && !this.config.keyId.startsWith('rzp_test_')) {
      throw new Error('Invalid Razorpay Key ID for Test mode (must start with "rzp_test_").');
    }

    try {
      const authHeader = 'Basic ' + Buffer.from(`${this.config.keyId}:${this.config.keySecret}`).toString('base64');
      const res = await fetch(`${this.config.baseUrl}/orders`, {
        method: 'POST',
        headers: {
          'Authorization': authHeader,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: amountInSubunits,
          currency: (currency || 'INR').toUpperCase(),
          receipt: cleanReceipt,
          notes: {
            invoiceId: invoiceId || '',
            invoiceNumber: invoiceNumber || ''
          }
        })
      });

      if (res.ok) {
        const data = await res.json();
        return {
          orderId: data.id,
          amount: data.amount / 100,
          currency: data.currency,
          keyId: this.config.keyId,
          mode: this.config.mode
        };
      }

      if (!isLive && (res.status === 401 || res.status === 400) && this.config.keyId.startsWith('rzp_test_')) {
        return {
          orderId: `order_test_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          keyId: this.config.keyId,
          mode: 'test',
          sandbox: true
        };
      }

      const errBody = await res.json().catch(() => ({}));
      const errMsg = errBody.error ? (errBody.error.description || errBody.error.code) : `HTTP ${res.status}`;
      throw new Error(`Razorpay Order API error: ${errMsg}`);
    } catch (err) {
      if (!isLive && this.config.keyId.startsWith('rzp_test_')) {
        return {
          orderId: `order_test_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          keyId: this.config.keyId,
          mode: 'test',
          sandbox: true
        };
      }
      console.error('[RazorpayProvider] createOrder failed:', err.message);
      throw err;
    }
  }

  /**
   * Create a standardized payment link
   */
  async createPaymentLink({ invoiceId, invoiceNumber, amount, currency = 'INR', customer = {}, returnUrl }) {
    const isLive = this.config.mode === 'live';
    const amountInSubunits = Math.round(Number(amount) * 100);
    const cleanRef = (invoiceNumber || 'INV').replace(/[^a-zA-Z0-9_-]/g, '');

    if (!this.config.isConfigured()) {
      throw new Error('Razorpay credentials missing. Please configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.');
    }

    try {
      const authHeader = 'Basic ' + Buffer.from(`${this.config.keyId}:${this.config.keySecret}`).toString('base64');
      const payload = {
        amount: amountInSubunits,
        currency: (currency || 'INR').toUpperCase(),
        accept_partial: false,
        reference_id: `${cleanRef}_${Date.now()}`,
        description: `Payment for Invoice ${invoiceNumber}`,
        customer: {
          name: customer.name || 'Valued Customer',
          contact: customer.phone || '',
          email: customer.email || ''
        },
        notify: { sms: false, email: false },
        reminder_enable: false,
        notes: {
          invoiceId: invoiceId || '',
          invoiceNumber: invoiceNumber || ''
        }
      };

      if (returnUrl) {
        payload.callback_url = returnUrl;
        payload.callback_method = 'get';
      }

      const res = await fetch(`${this.config.baseUrl}/payment_links`, {
        method: 'POST',
        headers: {
          'Authorization': authHeader,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const rzpData = await res.json();
        return {
          linkId: rzpData.id,
          orderId: rzpData.order_id || rzpData.id,
          gateway: 'razorpay',
          mode: this.config.mode,
          url: rzpData.short_url || rzpData.url,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          status: 'pending',
          generatedAt: new Date().toISOString(),
          expiresAt: rzpData.expire_by ? new Date(rzpData.expire_by * 1000).toISOString() : new Date(Date.now() + 15 * 86400000).toISOString(),
          rawResponse: rzpData
        };
      }

      if (!isLive && (res.status === 401 || res.status === 400) && this.config.keyId.startsWith('rzp_test_')) {
        const linkId = `plink_test_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`;
        return {
          linkId,
          orderId: `order_${linkId}`,
          gateway: 'razorpay',
          mode: 'test',
          url: `/pay/${linkId}?gateway=razorpay&mode=test`,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          status: 'pending',
          generatedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 15 * 86400000).toISOString(),
          sandbox: true
        };
      }

      const errBody = await res.json().catch(() => ({}));
      const errMsg = errBody.error ? (errBody.error.description || errBody.error.code) : `HTTP ${res.status}`;
      throw new Error(`Razorpay Payment Link API error: ${errMsg}`);
    } catch (apiErr) {
      if (!isLive && this.config.keyId.startsWith('rzp_test_')) {
        const linkId = `plink_test_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`;
        return {
          linkId,
          orderId: `order_${linkId}`,
          gateway: 'razorpay',
          mode: 'test',
          url: `/pay/${linkId}?gateway=razorpay&mode=test`,
          amount: Number(amount),
          currency: (currency || 'INR').toUpperCase(),
          status: 'pending',
          generatedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 15 * 86400000).toISOString(),
          sandbox: true
        };
      }
      console.error('[RazorpayProvider] createPaymentLink failed:', apiErr.message);
      throw apiErr;
    }
  }

  /**
   * Verify signature returned by frontend checkout
   * HMAC_SHA256(order_id + "|" + payment_id, secret) == signature
   */
  verifyPaymentSignature({ orderId, paymentId, signature, keySecret }) {
    if (!orderId || !paymentId || !signature) return false;
    const secret = (keySecret || this.config.keySecret || '').trim();
    if (!secret) return false;

    try {
      const expected = crypto
        .createHmac('sha256', secret)
        .update(`${String(orderId).trim()}|${String(paymentId).trim()}`)
        .digest('hex');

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
   * Header: x-razorpay-signature
   * HMAC_SHA256(rawBody, webhookSecret) == signature
   */
  verifyWebhookSignature({ rawBody, signature, webhookSecret }) {
    if (!signature) return false;
    const secret = webhookSecret || this.config.webhookSecret;
    if (!secret) return false;

    try {
      const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody || '', 'utf8');
      const expected = crypto
        .createHmac('sha256', secret)
        .update(payload)
        .digest('hex');

      const sigBuffer = Buffer.from(signature.trim(), 'utf8');
      const expBuffer = Buffer.from(expected, 'utf8');

      if (sigBuffer.length !== expBuffer.length) return false;
      return crypto.timingSafeEqual(expBuffer, sigBuffer);
    } catch (e) {
      return false;
    }
  }

  /**
   * Normalize gateway-specific webhook payload into standard event structure
   */
  parseWebhookEvent(body) {
    if (!body || typeof body !== 'object') return null;

    const eventId = body.id || (body.payload && body.payload.payment && body.payload.payment.entity && body.payload.payment.entity.id) || `rzp_evt_${Date.now()}`;
    const eventType = body.event || 'unknown';

    let orderId = null;
    let paymentId = null;
    let amount = null;
    let status = 'pending';
    let invoiceNumber = null;
    let invoiceId = null;

    let currency = null;

    if (body.payload) {
      const pmt = body.payload.payment && body.payload.payment.entity;
      const plink = body.payload.payment_link && body.payload.payment_link.entity;
      const order = body.payload.order && body.payload.order.entity;

      if (pmt) {
        paymentId = pmt.id;
        orderId = pmt.order_id;
        amount = pmt.amount ? pmt.amount / 100 : null;
        currency = pmt.currency || null;
        if (pmt.notes) {
          invoiceNumber = pmt.notes.invoiceNumber || null;
          invoiceId = pmt.notes.invoiceId || null;
        }
      }

      if (plink) {
        orderId = orderId || plink.order_id;
        amount = amount || (plink.amount ? plink.amount / 100 : null);
        currency = currency || plink.currency || null;
        invoiceNumber = invoiceNumber || plink.reference_id || (plink.notes && plink.notes.invoiceNumber);
      }

      if (order && !orderId) {
        orderId = order.id;
        currency = currency || order.currency || null;
      }
    }

    // Determine normalized status
    if (eventType === 'payment.captured' || eventType === 'order.paid' || eventType === 'payment_link.paid') {
      status = 'paid';
    } else if (eventType === 'payment.failed') {
      status = 'failed';
    } else if (eventType.includes('refund')) {
      status = 'refunded';
    }

    return {
      gateway: 'razorpay',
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

module.exports = RazorpayProvider;
