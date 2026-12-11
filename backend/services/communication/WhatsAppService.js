/**
 * StashBook WhatsApp Service
 * Official WhatsApp Business Cloud API provider with server-side credentials,
 * message templating, document attachments, delivery tracking, and history logging.
 */

const crypto = require('crypto');
const config = require('../../config');
const communicationService = require('./CommunicationService');

class WhatsAppService {
  constructor() {
    // In-memory alert cache for deduplication: productId -> { time, stock, status }
    this.recentStockAlerts = new Map();
  }

  get config() {
    return config.whatsapp;
  }

  get callmebot() {
    return config.callmebot;
  }

  /**
   * Validate and normalize phone number
   * Supports Indian numbers (9876543210 -> +919876543210), 0-prefixed, 91-prefixed,
   * and preserves already valid international numbers with '+' prefix.
   */
  normalizePhone(phone) {
    if (!phone) return { valid: false, phone: '', cleanDigits: '', error: 'Recipient phone number is required.' };
    const trimmed = String(phone).trim();
    const cleaned = trimmed.replace(/[\s\-\(\)]/g, '');

    // Already valid international format with '+'
    if (cleaned.startsWith('+')) {
      const digits = cleaned.slice(1);
      if (/^[0-9]{8,15}$/.test(digits)) {
        return { valid: true, phone: '+' + digits, cleanDigits: digits };
      }
      return { valid: false, phone: trimmed, cleanDigits: '', error: 'Invalid international phone number format.' };
    }

    // 00 prefix notation
    if (cleaned.startsWith('00')) {
      const digits = cleaned.slice(2);
      if (/^[0-9]{8,15}$/.test(digits)) {
        return { valid: true, phone: '+' + digits, cleanDigits: digits };
      }
      return { valid: false, phone: trimmed, cleanDigits: '', error: 'Invalid international phone number format.' };
    }

    // Indian mobile starting with 0 (e.g. 09876543210)
    if (/^0[6-9][0-9]{9}$/.test(cleaned)) {
      const digits = '91' + cleaned.slice(1);
      return { valid: true, phone: '+' + digits, cleanDigits: digits };
    }

    // Indian 10-digit mobile number (e.g. 9876543210)
    if (/^[6-9][0-9]{9}$/.test(cleaned)) {
      const digits = '91' + cleaned;
      return { valid: true, phone: '+' + digits, cleanDigits: digits };
    }

    // 12 digits starting with 91 (e.g. 919876543210)
    if (/^91[6-9][0-9]{9}$/.test(cleaned)) {
      return { valid: true, phone: '+' + cleaned, cleanDigits: cleaned };
    }

    // General 10 digits
    if (/^[0-9]{10}$/.test(cleaned)) {
      const digits = '91' + cleaned;
      return { valid: true, phone: '+' + digits, cleanDigits: digits };
    }

    // Generic digits between 8 and 15 digits
    if (/^[0-9]{8,15}$/.test(cleaned)) {
      return { valid: true, phone: '+' + cleaned, cleanDigits: cleaned };
    }

    return { valid: false, phone: trimmed, cleanDigits: '', error: 'Please enter a valid phone number (e.g. +91 98765 43210 or 10-digit mobile number).' };
  }

  validatePhone(phone) {
    return this.normalizePhone(phone).valid;
  }

  /**
   * Send WhatsApp message (Invoice, Quotation, Payment Receipt, or Vendor Bill)
   */
  async sendMessage({ phone, message, documentUrl = null, documentName = 'Document.pdf', invoiceId = null, quotationId = null, paymentId = null, billId = null, referenceId = null, type = 'Invoice', openWeb = false }) {
    const refId = invoiceId || quotationId || paymentId || billId || referenceId || '';
    const norm = this.normalizePhone(phone);
    if (!norm.valid) {
      await communicationService.logCommunication({
        channel: 'whatsapp',
        type: `${type} WhatsApp Dispatch`,
        recipient: phone || 'Unknown',
        status: 'failed',
        referenceId: refId,
        details: norm.error
      });
      return { success: false, error: norm.error };
    }

    const cleanPhone = norm.cleanDigits;
    const formattedPhone = norm.phone;
    const isLive = this.config.mode === 'live' && this.config.isConfigured() && !this.config.apiToken.includes('mock_token');

    // If explicit openWeb request or wa.me dispatch
    if (openWeb) {
      const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
      await communicationService.logCommunication({
        channel: 'whatsapp',
        type: `${type} WhatsApp Dispatch`,
        recipient: formattedPhone,
        status: 'opened_via_web',
        referenceId: refId,
        details: `Opened via WhatsApp Web direct link (${formattedPhone})`
      });
      return {
        success: true,
        openedViaWeb: true,
        waUrl: waUrl,
        recipient: formattedPhone,
        message: 'WhatsApp opened. Please press Send in WhatsApp to deliver the message.'
      };
    }

    if (isLive) {
      try {
        const url = `https://graph.facebook.com/${this.config.apiVersion}/${this.config.phoneNumberId}/messages`;
        
        let payload = null;
        if (documentUrl) {
          payload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: cleanPhone,
            type: 'document',
            document: {
              link: documentUrl,
              caption: message,
              filename: documentName
            }
          };
        } else {
          payload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: cleanPhone,
            type: 'text',
            text: {
              preview_url: true,
              body: message
            }
          };
        }

        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${this.config.apiToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });

        const data = await res.json();
        if (res.ok) {
          const msgId = (data.messages && data.messages[0] && data.messages[0].id) || `wamid_${Date.now()}`;
          
          await communicationService.logCommunication({
            channel: 'whatsapp',
            type: `${type} WhatsApp Dispatch`,
            recipient: formattedPhone,
            status: 'delivered',
            referenceId: refId,
            details: `Dispatched via WhatsApp Cloud API (${msgId})`,
            providerResponse: data
          });

          return {
            success: true,
            messageId: msgId,
            status: 'delivered',
            recipient: formattedPhone,
            mode: 'live'
          };
        } else {
          const errMsg = (data.error && data.error.message) || 'WhatsApp Cloud API dispatch failed';
          await communicationService.logCommunication({
            channel: 'whatsapp',
            type: `${type} WhatsApp Dispatch`,
            recipient: formattedPhone,
            status: 'failed',
            referenceId: refId,
            details: errMsg,
            providerResponse: data
          });
          return {
            success: false,
            error: errMsg,
            fallbackWaUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
          };
        }
      } catch (networkErr) {
        await communicationService.logCommunication({
          channel: 'whatsapp',
          type: `${type} WhatsApp Dispatch`,
          recipient: formattedPhone,
          status: 'failed',
          referenceId: refId,
          details: `WhatsApp API network error: ${networkErr.message}`
        });
        return {
          success: false,
          error: `Network error connecting to WhatsApp API: ${networkErr.message}`,
          fallbackWaUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
        };
      }
    }

    // If CallMeBot is configured and Meta Cloud API is not, dispatch via CallMeBot
    if (this.callmebot && this.callmebot.isConfigured()) {
      return await this.sendCallMeBotAlert({
        phone: formattedPhone,
        message,
        type,
        referenceId: refId
      });
    }

    // Automatic sending requested, but live WhatsApp Business API is not configured
    await communicationService.logCommunication({
      channel: 'whatsapp',
      type: `${type} WhatsApp Dispatch`,
      recipient: formattedPhone,
      status: 'not_configured',
      referenceId: refId,
      details: 'WhatsApp Business Cloud API / CallMeBot is not configured with live credentials.'
    });

    return {
      success: false,
      notConfigured: true,
      error: 'WhatsApp integration is not configured. Please configure it in Payments & Integrations or set CALLMEBOT_API_KEY in .env.',
      fallbackWaUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`,
      recipient: formattedPhone
    };
  }

  /**
   * Send WhatsApp Template Message via Meta Cloud API
   * Used for transactional alerts (Low Stock, Order Notifications)
   */
  async sendTemplateMessage({ phone, templateName, languageCode = 'en', bodyParameters = [], type = 'Low Stock Alert', referenceId = null }) {
    const refId = referenceId || '';
    const norm = this.normalizePhone(phone);
    if (!norm.valid) {
      await communicationService.logCommunication({
        channel: 'whatsapp',
        type: `${type} WhatsApp Template Dispatch`,
        recipient: phone || 'Unknown',
        status: 'failed',
        referenceId: refId,
        details: norm.error
      });
      return { success: false, error: norm.error };
    }

    const cleanPhone = norm.cleanDigits;
    const formattedPhone = norm.phone;
    const isLive = this.config.mode === 'live' && this.config.isConfigured() && !this.config.apiToken.includes('mock_token');

    if (!isLive) {
      return {
        success: false,
        notConfigured: true,
        error: 'WhatsApp Business Cloud API is not configured with live credentials.'
      };
    }

    try {
      const url = `https://graph.facebook.com/${this.config.apiVersion}/${this.config.phoneNumberId}/messages`;
      
      const components = [];
      if (Array.isArray(bodyParameters) && bodyParameters.length > 0) {
        components.push({
          type: 'body',
          parameters: bodyParameters.map(p => ({
            type: 'text',
            text: String(p || '')
          }))
        });
      }

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'template',
        template: {
          name: templateName,
          language: {
            code: languageCode
          },
          ...(components.length > 0 ? { components } : {})
        }
      };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.config.apiToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (res.ok) {
        const msgId = (data.messages && data.messages[0] && data.messages[0].id) || `wamid_${Date.now()}`;
        
        await communicationService.logCommunication({
          channel: 'whatsapp',
          type: `${type} WhatsApp Template Dispatch`,
          recipient: formattedPhone,
          status: 'delivered',
          referenceId: refId,
          details: `Template "${templateName}" dispatched via WhatsApp Cloud API (${msgId})`,
          providerResponse: data
        });

        return {
          success: true,
          messageId: msgId,
          status: 'delivered',
          recipient: formattedPhone,
          mode: 'live',
          provider: 'meta_cloud_api'
        };
      } else {
        const errMsg = (data.error && data.error.message) || 'WhatsApp Cloud API template dispatch failed';
        await communicationService.logCommunication({
          channel: 'whatsapp',
          type: `${type} WhatsApp Template Dispatch`,
          recipient: formattedPhone,
          status: 'failed',
          referenceId: refId,
          details: errMsg,
          providerResponse: data
        });
        return {
          success: false,
          error: errMsg,
          providerResponse: data
        };
      }
    } catch (networkErr) {
      await communicationService.logCommunication({
        channel: 'whatsapp',
        type: `${type} WhatsApp Template Dispatch`,
        recipient: formattedPhone,
        status: 'failed',
        referenceId: refId,
        details: `WhatsApp API network error: ${networkErr.message}`
      });
      return {
        success: false,
        error: `Network error connecting to WhatsApp API: ${networkErr.message}`
      };
    }
  }

  /**
   * Send WhatsApp Alert via CallMeBot API (100% Free for Owner Notifications)
   */
  async sendCallMeBotAlert({ phone, message, type = 'Low Stock Alert', referenceId = null }) {
    const refId = referenceId || '';
    const norm = this.normalizePhone(phone || (this.callmebot && this.callmebot.phone));
    if (!norm.valid) {
      await communicationService.logCommunication({
        channel: 'whatsapp',
        type: `${type} CallMeBot Dispatch`,
        recipient: phone || 'Unknown',
        status: 'failed',
        referenceId: refId,
        details: norm.error
      });
      return { success: false, error: norm.error };
    }

    const cleanPhone = norm.cleanDigits;
    const formattedPhone = norm.phone;
    const apiKey = (this.callmebot && this.callmebot.apiKey) || process.env.CALLMEBOT_API_KEY || '';

    if (!apiKey) {
      const errMsg = 'CallMeBot API key is not configured. Add CALLMEBOT_API_KEY in .env';
      await communicationService.logCommunication({
        channel: 'whatsapp',
        type: `${type} CallMeBot Dispatch`,
        recipient: formattedPhone,
        status: 'not_configured',
        referenceId: refId,
        details: errMsg
      });
      return {
        success: false,
        notConfigured: true,
        error: errMsg,
        fallbackWaUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
      };
    }

    try {
      // If key is alphanumeric (like VXqxeHcNpYpR), it is a TextMeBot key; if numeric, it is CallMeBot
      const isTextMeBotKey = !/^\d+$/.test(apiKey);
      const endpoints = isTextMeBotKey ? [
        `https://api.textmebot.com/send.php?recipient=${cleanPhone}&apikey=${apiKey}&text=${encodeURIComponent(message)}`,
        `http://api.textmebot.com/send.php?recipient=${cleanPhone}&apikey=${apiKey}&text=${encodeURIComponent(message)}`,
        `https://api.callmebot.com/whatsapp.php?phone=${cleanPhone}&text=${encodeURIComponent(message)}&apikey=${apiKey}`
      ] : [
        `https://api.callmebot.com/whatsapp.php?phone=${cleanPhone}&text=${encodeURIComponent(message)}&apikey=${apiKey}`,
        `https://api.textmebot.com/send.php?recipient=${cleanPhone}&apikey=${apiKey}&text=${encodeURIComponent(message)}`
      ];

      let lastText = '';
      let isSuccess = false;

      for (const url of endpoints) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 9000);
          const res = await fetch(url, { method: 'GET', signal: controller.signal });
          clearTimeout(timeoutId);
          lastText = await res.text();
          const hasError = lastText.toLowerCase().includes('error') ||
                           lastText.toLowerCase().includes('invalid') ||
                           lastText.toLowerCase().includes('trial period is over') ||
                           lastText.toLowerCase().includes('trial is over');
          if (!hasError && (lastText.toLowerCase().includes('success') || lastText.toLowerCase().includes('message queued') || lastText.toLowerCase().includes('ok') || (res.ok && !lastText.includes('<h3')))) {
            isSuccess = true;
            break;
          }
        } catch (_) {}
      }

      if (isSuccess) {
        const msgId = `cmb_${Date.now()}`;
        await communicationService.logCommunication({
          channel: 'whatsapp',
          type: `${type} CallMeBot/TextMeBot Dispatch`,
          recipient: formattedPhone,
          status: 'delivered',
          referenceId: refId,
          details: `Dispatched via WhatsApp Bot Gateway (${msgId})`,
          providerResponse: { response: lastText }
        });

        return {
          success: true,
          mode: 'callmebot',
          messageId: msgId,
          status: 'delivered',
          recipient: formattedPhone
        };
      } else {
        await communicationService.logCommunication({
          channel: 'whatsapp',
          type: `${type} CallMeBot Dispatch`,
          recipient: formattedPhone,
          status: 'failed',
          referenceId: refId,
          details: `WhatsApp gateway response: ${lastText}`
        });

        return {
          success: false,
          error: `WhatsApp gateway error: ${lastText}`,
          fallbackWaUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
        };
      }
    } catch (err) {
      await communicationService.logCommunication({
        channel: 'whatsapp',
        type: `${type} CallMeBot Dispatch`,
        recipient: formattedPhone,
        status: 'failed',
        referenceId: refId,
        details: `CallMeBot network error: ${err.message}`
      });
      return {
        success: false,
        error: `Network error connecting to CallMeBot: ${err.message}`,
        fallbackWaUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
      };
    }
  }

  /**
   * Automated Low-Stock WhatsApp Alert via CallMeBot (Requirement 7)
   * Dispatches strictly to the authenticated shop's configured WhatsApp number.
   * Never hardcodes a shared recipient across shops.
   */
  async sendAutomatedLowStockCallMeBotAlert({ product, businessName = 'StashBook Shop', location = 'Main Shop', shopPhone = '', minStockThreshold = 5 }) {
    if (!product || !product.name) {
      return { success: false, error: 'Product is required for automated stock alert' };
    }

    const curStock = Number(product.stockQuantity !== undefined ? product.stockQuantity : (product.stock || 0));
    const unit = product.unit || 'units';
    const isOutOfStock = curStock <= 0;
    const alertTitle = isOutOfStock ? '🚨 *AUTOMATIC OUT OF STOCK ALERT*' : '⚠️ *AUTOMATIC LOW STOCK ALERT*';

    const message = `${alertTitle} - *${businessName}*\n\n` +
      `📦 *Product:* ${product.name}\n` +
      `🏷️ *SKU:* ${product.sku || 'N/A'}\n` +
      `📍 *Location:* ${location}\n` +
      `📉 *Updated Stock:* ${curStock} ${unit} ${isOutOfStock ? '(OUT OF STOCK!)' : ''}\n` +
      `⚠️ *Shop Alert Threshold:* ${minStockThreshold} ${unit}\n` +
      `ℹ️ Stock is strictly below the configured threshold for ${businessName}. Please reorder immediately.`;

    // Send strictly via CallMeBot with shop-specific phone number
    return await this.sendCallMeBotAlert({
      phone: shopPhone,
      message,
      type: isOutOfStock ? 'Automatic Out of Stock Alert' : 'Automatic Low Stock Alert',
      referenceId: product.id || ''
    });
  }

  /**
   * Automated Low Stock & Out of Stock WhatsApp Alert
   * Dispatches via CallMeBot (or Meta Cloud API if configured)
   * Includes product name, SKU, available quantity, and stock location
   * Deduplicates alerts so duplicate messages are prevented within cooldown window
   */
  async sendStockAlert({ product, businessName = 'StashBook Business', location = '', ownerPhone = '', force = false, message: customMessage = null }) {
    if (!product || !product.name) {
      return { success: false, error: 'Product data is required for stock alert' };
    }

    const rawCurStock = Number(product.stockQuantity !== undefined && product.stockQuantity !== null ? product.stockQuantity : (product.stock || 0));
    const curStock = Math.max(0, rawCurStock);
    const rawMinStock = product.minStockLevel !== undefined && product.minStockLevel !== null
      ? product.minStockLevel
      : (product.min_stock_level !== undefined && product.min_stock_level !== null ? product.min_stock_level : 5);
    const minStock = Number(rawMinStock);
    const isOutOfStock = rawCurStock <= 0;
    const isLowStock = curStock <= minStock;

    if (!isLowStock && !isOutOfStock && !force) {
      return { success: false, skipped: true, message: `Product "${product.name}" has sufficient stock (${curStock})` };
    }

    // Deduplication check: prevent spamming same alert within 2-hour cooldown unless stock changed
    const alertKey = String(product.id || product.sku || product.name);
    const now = Date.now();
    const cooldownMs = 2 * 60 * 60 * 1000; // 2 hours
    const existing = this.recentStockAlerts.get(alertKey);

    if (!force && existing) {
      const isWithinCooldown = (now - existing.time) < cooldownMs;
      const isSameStock = existing.stock === curStock;
      const isSameStatus = existing.isOutOfStock === isOutOfStock;
      if (isWithinCooldown && isSameStock && isSameStatus) {
        return {
          success: true,
          deduplicated: true,
          message: `Stock alert for "${product.name}" was recently dispatched (${Math.round((now - existing.time) / 60000)} mins ago). Duplicate suppressed.`
        };
      }
    }

    const stockLocation = location || product.location || 'Main Shop / Warehouse';
    const unit = product.unit || 'units';
    const alertTitle = isOutOfStock ? '🚨 *OUT OF STOCK ALERT*' : '⚠️ *LOW STOCK ALERT*';
    const actionText = isOutOfStock
      ? 'Immediate restocking required to resume billing!'
      : 'Reorder immediately to prevent stockout!';

    const message = customMessage || (`${alertTitle} - *${businessName}*\n\n` +
      `📦 *Product:* ${product.name}\n` +
      `🏷️ *SKU:* ${product.sku || 'N/A'}\n` +
      `📍 *Location:* ${stockLocation}\n` +
      `📉 *Available Quantity:* ${curStock} ${unit} ${isOutOfStock ? '(ZERO STOCK!)' : `(Min Threshold: ${minStock} ${unit})`}\n` +
      `ℹ️ *Action:* ${actionText}`);

    const targetPhone = String(ownerPhone || (this.callmebot && this.callmebot.phone) || process.env.WHATSAPP_OWNER_NUMBER || '').trim();
    const targetPhones = targetPhone.split(/[,;]+/).map(p => p.trim()).filter(Boolean);
    if (targetPhones.length === 0) {
      return {
        success: false,
        skipped: true,
        notConfigured: true,
        error: 'Owner WhatsApp number is not configured in Company Settings.'
      };
    }

    let res = null;
    const isMetaLive = Boolean(this.config && this.config.isConfigured() && this.config.mode === 'live');

    // 1. Primary: Meta WhatsApp Cloud API with official low_stock_alert template
    if (isMetaLive) {
      const templateResults = await Promise.allSettled(targetPhones.map(phone =>
        this.sendTemplateMessage({
          phone,
          templateName: 'low_stock_alert',
          languageCode: 'en',
          bodyParameters: [
            businessName,
            product.name,
            stockLocation,
            `${curStock} ${unit}`
          ],
          type: isOutOfStock ? 'Out of Stock Alert' : 'Low Stock Alert',
          referenceId: product.id || ''
        })
      ));

      const successful = templateResults.find(r => r.status === 'fulfilled' && r.value && r.value.success);
      if (successful) {
        res = successful.value;
      } else {
        const firstErr = templateResults[0]?.value || (templateResults[0]?.reason ? { success: false, error: templateResults[0].reason.message } : null);
        console.warn('[WhatsAppService] Meta template dispatch returned:', firstErr?.error, '- attempting fallback dispatch');
        if (this.callmebot && this.callmebot.isConfigured()) {
          res = await this.sendCallMeBotAlert({
            phone: targetPhones[0],
            message,
            type: isOutOfStock ? 'Out of Stock Alert' : 'Low Stock Alert',
            referenceId: product.id || ''
          });
        } else {
          res = await this.sendMessage({
            phone: targetPhones[0],
            message,
            type: isOutOfStock ? 'Out of Stock Alert' : 'Low Stock Alert',
            referenceId: product.id || ''
          });
        }
      }
    } else if (this.callmebot && this.callmebot.isConfigured()) {
      // 2. Secondary: CallMeBot / TextMeBot Gateway
      res = await this.sendCallMeBotAlert({
        phone: targetPhone,
        message,
        type: isOutOfStock ? 'Out of Stock Alert' : 'Low Stock Alert',
        referenceId: product.id || ''
      });
    } else {
      // Neither is configured - log and provide direct link
      const norm = this.normalizePhone(targetPhone);
      const cleanPhone = norm.valid ? norm.cleanDigits : '';
      res = {
        success: false,
        notConfigured: true,
        error: 'WhatsApp stock alert API not configured. Set CALLMEBOT_API_KEY in .env or configure WhatsApp settings.',
        fallbackWaUrl: cleanPhone ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}` : `https://wa.me/?text=${encodeURIComponent(message)}`
      };
    }

    // Record in deduplication map on dispatch
    this.recentStockAlerts.set(alertKey, {
      time: now,
      stock: curStock,
      isOutOfStock
    });

    return res;
  }
}

module.exports = new WhatsAppService();
