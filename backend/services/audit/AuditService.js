/**
 * StashBook Enterprise Audit Service
 * Records audit logs for all mutations to ensure tracking & compliance.
 */

const db = require('../../db');

class AuditService {
  /**
   * Record an audit log entry
   */
  async logAction(businessId, userId, action, entityType, entityId, details = {}) {
    try {
      const id = `aud-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
      await db.query(
        `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          id,
          businessId || 'default-biz',
          userId || 'system',
          action,
          entityType,
          entityId || null,
          typeof details === 'object' ? JSON.stringify(details) : JSON.stringify({ message: details })
        ]
      );
      return id;
    } catch (err) {
      console.error('Failed to write audit log:', err.message);
      return null;
    }
  }

  /**
   * Get audit logs for a business
   */
  async getAuditLogs(businessId = 'default-biz', limit = 100) {
    const res = await db.query(
      `SELECT * FROM audit_logs WHERE business_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [businessId, limit]
    );
    return res.rows;
  }
}

module.exports = new AuditService();
