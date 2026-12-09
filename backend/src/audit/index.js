function createAuditLog({ database }) {
  return {
    async record(event, { actor = null, filial = null, details = {}, ip = null, userAgent = null, transaction } = {}) {
      if (!event || typeof event !== 'string') {
        throw new Error('evento de auditoria é obrigatório');
      }

      const [rows] = await database.query(
        `INSERT INTO audit_log (event, actor, filial, details, ip, user_agent)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, occurred_at`,
        { bind: [event, actor, filial, details, ip, userAgent], transaction },
      );

      return rows[0];
    },

    async list({ event = null, limit = 50 } = {}) {
      const [rows] = await database.query(
        `SELECT id, occurred_at, event, actor, filial, details
           FROM audit_log
          WHERE ($1::text IS NULL OR event = $1)
          ORDER BY id DESC
          LIMIT $2`,
        { bind: [event, limit] },
      );

      return rows;
    },
  };
}

module.exports = { createAuditLog };
