/**
 * StashBook Communication Service
 * Records and retrieves WhatsApp and Email logs in PostgreSQL.
 */

const db = require('../../db');

class CommunicationService {
  /**
   * Log communication record to PostgreSQL
   */
  async logCommunication(entry) {
    try {
      const id = entry.id || `COMM-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const res = await db.query(
        `INSERT INTO communications
          (id, timestamp, channel, type, recipient, status, reference_id, details, provider_response)
         VALUES ($1, NOW(), $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          id,
          entry.channel || 'whatsapp',
          entry.type || 'message',
          entry.recipient || '',
          entry.status || 'delivered',
          entry.referenceId || null,
          entry.details || '',
          entry.providerResponse ? JSON.stringify(entry.providerResponse) : null
        ]
      );
      return res.rows[0];
    } catch (err) {
      console.error('Failed to log communication in PostgreSQL:', err.message);
      return null;
    }
  }

  /**
   * Get communications for a specific reference (invoice, quotation) or all
   */
  async getCommunications(referenceId = null, limit = 100) {
    if (referenceId) {
      const res = await db.query(
        `SELECT * FROM communications WHERE reference_id = $1 ORDER BY timestamp DESC LIMIT $2`,
        [referenceId, limit]
      );
      return res.rows;
    } else {
      const res = await db.query(
        `SELECT * FROM communications ORDER BY timestamp DESC LIMIT $1`,
        [limit]
      );
      return res.rows;
    }
  }
}

module.exports = new CommunicationService();
