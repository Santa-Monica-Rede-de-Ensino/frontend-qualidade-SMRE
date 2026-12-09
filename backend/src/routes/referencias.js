const { Router } = require('express');
const { asyncHandler } = require('../middleware/asyncHandler');
const { requirePermission } = require('../middleware/authorize');

function incluindoInativos(req) {
  return req.query.incluirInativos === 'true';
}

function referenciasRouter({ referencias, authenticate, database }) {
  const router = Router();
  const guarda = [authenticate, requirePermission('papeis', { database })];

  router.get(
    '/referencias',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await referencias.listarTudo({ incluirInativos: incluindoInativos(req) }));
    }),
  );

  router.post(
    '/referencias/sync',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await referencias.sincronizarTudo());
    }),
  );

  router.get(
    '/referencias/departamentos',
    guarda,
    asyncHandler(async (req, res) => {
      res
        .status(200)
        .json(await referencias.listarDepartamentos({ incluirInativos: incluindoInativos(req) }));
    }),
  );

  router.get(
    '/referencias/cargos',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await referencias.listarCargos({ incluirInativos: incluindoInativos(req) }));
    }),
  );

  router.get(
    '/referencias/filiais',
    guarda,
    asyncHandler(async (req, res) => {
      res.status(200).json(await referencias.listarFiliais());
    }),
  );

  return router;
}

module.exports = { referenciasRouter };
