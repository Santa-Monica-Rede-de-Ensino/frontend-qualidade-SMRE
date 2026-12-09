const { Router } = require('express');
const { asyncHandler } = require('../middleware/asyncHandler');
const { requirePermission } = require('../middleware/authorize');

function auditoriaRouter({ auditoria, authenticate, database }) {
  const router = Router();

  router.get(
    '/auditoria',
    authenticate,
    requirePermission('auditoria', { database }),
    asyncHandler(async (req, res) => {
      const q = req.query || {};
      const resultado = await auditoria.consultar({
        page: q.page,
        perPage: q.perPage,
        de: q.de,
        ate: q.ate,
        usuario: q.usuario,
        evento: q.evento !== undefined ? q.evento : q.acao,
        filial: q.filial,
      });
      res.status(200).json(resultado);
    }),
  );

  return router;
}

module.exports = { auditoriaRouter };
