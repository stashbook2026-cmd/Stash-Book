/**
 * Abstract PaymentProvider Base Class
 * Defines the standard provider-independent interface for payment gateways.
 */

class PaymentProvider {
  constructor(name) {
    this.name = name;
  }

  /**
   * Create a standardized payment link or order
   * @param {Object} params
   * @param {string} params.invoiceId
   * @param {string} params.invoiceNumber
   * @param {number} params.amount
   * @param {string} params.currency
   * @param {Object} params.customer { name, email, phone }
   * @param {string} [params.returnUrl]
   * @returns {Promise<Object>} Standardized payment link response
   */
  async createPaymentLink(params) {
    throw new Error(`createPaymentLink() must be implemented by ${this.name}`);
  }

  /**
   * Verify signature returned by frontend checkout
   * @param {Object} params
   * @returns {boolean}
   */
  verifyPaymentSignature(params) {
    throw new Error(`verifyPaymentSignature() must be implemented by ${this.name}`);
  }

  /**
   * Verify signature from incoming webhook request
   * @param {Object} params
   * @param {Buffer|string} params.rawBody
   * @param {string} params.signature
   * @param {Object} params.headers
   * @returns {boolean}
   */
  verifyWebhookSignature(params) {
    throw new Error(`verifyWebhookSignature() must be implemented by ${this.name}`);
  }

  /**
   * Normalize gateway-specific webhook payload into standard event structure
   * @param {Object} body Parsed webhook body
   * @returns {Object} { eventId, eventType, orderId, paymentId, amount, status, invoiceNumber }
   */
  parseWebhookEvent(body) {
    throw new Error(`parseWebhookEvent() must be implemented by ${this.name}`);
  }
}

module.exports = PaymentProvider;
