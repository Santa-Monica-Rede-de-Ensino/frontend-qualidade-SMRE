const { Router } = require('express');
const { asyncHandler } = require('../middleware/asyncHandler');
const { requirePermission } = require('../middleware/authorize');
const { AppError } = require('../middleware/errors');

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(404, 'NAO_ENCONTRADO', 'Recurso não encontrado.');
  }
  return id;
}

function usuariosRouter({ usuarios, concessoes, authenticate, database }) {
  const router = Router();
  const guarda = [authenticate, requirePermission('usuarios', { database })];

  // Rotas estáticas antes de /:id.
  router.get(
    '/usuarios/bloqueios-email',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await usuarios.bloqueiosEmail());
    }),
  );

  router.get(
    '/usuarios',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(
        await usuarios.listar({ page: req.query.page, perPage: req.query.perPage }),
      );
    }),
  );

  router.get(
    '/usuarios/:id',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await usuarios.obter({ id: parseId(req.params.id) }));
    }),
  );

  router.post(
    '/usuarios/:id/bloquear',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await usuarios.bloquear({ id: parseId(req.params.id) }, req.usuario));
    }),
  );

  router.post(
    '/usuarios/:id/desbloquear',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await usuarios.desbloquear({ id: parseId(req.params.id) }, req.usuario));
    }),
  );

  router.delete(
    '/usuarios/:id',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await usuarios.apagar({ id: parseId(req.params.id) }, req.usuario));
    }),
  );

  // Concessões.
  router.get(
    '/usuarios/:id/concessoes',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await concessoes.listarConcessoes({ usuarioId: parseId(req.params.id) }));
    }),
  );

  router.post(
    '/usuarios/:id/concessoes/manuais',
    guarda,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const resultado = await concessoes.concederManual(
        { usuarioId: parseId(req.params.id), papelId: parseId(body.papelId) },
        req.usuario,
      );
      res.status(201).json(resultado);
    }),
  );

  router.delete(
    '/usuarios/:id/concessoes/manuais/:papelId',
    guarda,
    asyncHandler(async (req, res) => {
      const resultado = await concessoes.revogarManual(
        { usuarioId: parseId(req.params.id), papelId: parseId(req.params.papelId) },
        req.usuario,
      );
      res.status(200).json(resultado);
    }),
  );

  return router;
}

module.exports = { usuariosRouter };
