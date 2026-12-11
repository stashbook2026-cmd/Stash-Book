/**
 * StashBook Backend Persistent Store
 * Manages transactions, payment links, webhook idempotency, and communications.
 * File-backed for persistence across restarts.
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.resolve(__dirname, '..', '..', 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

class Store {
  constructor() {
    this.data = {
      transactions: [],
      paymentLinks: [],
      processedWebhooks: [],
      communications: []
    };
    this.init();
  }

  init() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(STORE_PATH)) {
        const fileContent = fs.readFileSync(STORE_PATH, 'utf8');
        this.data = JSON.parse(fileContent);
      } else {
        this.save();
      }
    } catch (err) {
      console.warn('Backend store initialization warning:', err.message);
    }
  }

  save() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STORE_PATH, JSON.stringify(this.data, null, 2), 'utf8');
    } catch (err) {
      console.error('Failed to save store to disk:', err.message);
    }
  }

  // ─────────────────────────────────────────────────────────────
  // TRANSACTIONS
  // ─────────────────────────────────────────────────────────────
  addTransaction(txn) {
    const record = {
      id: txn.id || `TXN-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
      invoiceId: txn.invoiceId || '',
      invoiceNumber: txn.invoiceNumber || '',
      amount: Number(txn.amount) || 0,
      currency: txn.currency || 'INR',
      gateway: txn.gateway || 'razorpay',
      status: txn.status || 'pending', // 'pending' | 'paid' | 'failed' | 'refunded'
      orderId: txn.orderId || null,
      paymentId: txn.paymentId || null,
      method: txn.method || 'Online',
      customer: txn.customer || {},
      linkId: txn.linkId || null,
      metadata: txn.metadata || {},
      createdAt: txn.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // Remove any older duplicate with same id
    this.data.transactions = this.data.transactions.filter(t => t.id !== record.id);
    this.data.transactions.unshift(record);
    this.save();
    return record;
  }

  updateTransaction(idOrRef, updates) {
    const txn = this.data.transactions.find(
      t => t.id === idOrRef || t.orderId === idOrRef || t.paymentId === idOrRef || t.invoiceId === idOrRef || t.invoiceNumber === idOrRef
    );
    if (!txn) return null;

    Object.assign(txn, updates, { updatedAt: new Date().toISOString() });
    this.save();
    return txn;
  }

  getTransaction(id) {
    return this.data.transactions.find(t => t.id === id || t.orderId === id || t.paymentId === id);
  }

  getTransactionByInvoice(invoiceIdentifier) {
    return this.data.transactions.find(
      t => t.invoiceId === invoiceIdentifier || t.invoiceNumber === invoiceIdentifier
    );
  }

  getAllTransactions() {
    return this.data.transactions;
  }

  // ─────────────────────────────────────────────────────────────
  // PAYMENT LINKS
  // ─────────────────────────────────────────────────────────────
  addPaymentLink(link) {
    this.data.paymentLinks = this.data.paymentLinks.filter(l => l.linkId !== link.linkId);
    this.data.paymentLinks.unshift(link);
    this.save();
    return link;
  }

  getPaymentLink(linkId) {
    return this.data.paymentLinks.find(l => l.linkId === linkId);
  }

  // ─────────────────────────────────────────────────────────────
  // IDEMPOTENCY / WEBHOOK DEDUPLICATION
  // ─────────────────────────────────────────────────────────────
  isWebhookProcessed(eventId) {
    if (!eventId) return false;
    return this.data.processedWebhooks.some(w => w.eventId === eventId);
  }

  markWebhookProcessed(eventId, details = {}) {
    if (!eventId) return;
    if (!this.isWebhookProcessed(eventId)) {
      this.data.processedWebhooks.unshift({
        eventId,
        processedAt: new Date().toISOString(),
        details
      });
      // Keep last 1000 webhook logs to manage size
      if (this.data.processedWebhooks.length > 1000) {
        this.data.processedWebhooks.pop();
      }
      this.save();
    }
  }

  // ─────────────────────────────────────────────────────────────
  // COMMUNICATION HISTORY
  // ─────────────────────────────────────────────────────────────
  logCommunication(entry) {
    const record = {
      id: `COMM-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
      timestamp: new Date().toISOString(),
      channel: entry.channel || 'whatsapp', // 'whatsapp' | 'email'
      type: entry.type || 'message',
      recipient: entry.recipient || '',
      status: entry.status || 'delivered', // 'queued' | 'sent' | 'delivered' | 'failed'
      referenceId: entry.referenceId || '', // invoiceId or quotationId
      details: entry.details || '',
      providerResponse: entry.providerResponse || null
    };

    this.data.communications.unshift(record);
    if (this.data.communications.length > 500) {
      this.data.communications.pop();
    }
    this.save();
    return record;
  }

  getCommunications(referenceId = null) {
    if (!referenceId) return this.data.communications;
    return this.data.communications.filter(c => c.referenceId === referenceId);
  }
}

module.exports = new Store();
