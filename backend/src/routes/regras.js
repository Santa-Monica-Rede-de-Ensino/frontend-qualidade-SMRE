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

function regrasRouter({ regras, authenticate, database }) {
  const router = Router();
  const guarda = [authenticate, requirePermission('papeis', { database })];

  router.get(
    '/regras',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await regras.listarRegras());
    }),
  );

  router.get(
    '/regras/:id',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await regras.obterRegra(parseId(req.params.id)));
    }),
  );

  router.post(
    '/regras',
    guarda,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const regra = await regras.criarRegra(
        { departamentoId: body.departamentoId, cargoId: body.cargoId, papeis: body.papeis },
        req.usuario,
      );
      res.status(201).json(regra);
    }),
  );

  router.put(
    '/regras/:id',
    guarda,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const regra = await regras.atualizarRegra(
        {
          id: parseId(req.params.id),
          departamentoId: body.departamentoId,
          cargoId: body.cargoId,
          papeis: body.papeis,
        },
        req.usuario,
      );
      res.status(200).json(regra);
    }),
  );

  router.delete(
    '/regras/:id',
    guarda,
    asyncHandler(async (req, res) => {
      await regras.removerRegra({ id: parseId(req.params.id) }, req.usuario);
      res.status(204).send();
    }),
  );

  return router;
}

module.exports = { regrasRouter };
