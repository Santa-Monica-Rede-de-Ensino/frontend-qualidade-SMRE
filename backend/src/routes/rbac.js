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

function rbacRouter({ rbac, authenticate, database }) {
  const router = Router();

  // Papéis
  const papeis = [authenticate, requirePermission('papeis', { database })];

  router.get(
    '/papeis',
    papeis,
    asyncHandler(async (req, res) => {
      res.status(200).json(await rbac.listarPapeis());
    }),
  );

  router.get(
    '/papeis/:id',
    papeis,
    asyncHandler(async (req, res) => {
      res.status(200).json(await rbac.obterPapel(parseId(req.params.id)));
    }),
  );

  router.post(
    '/papeis',
    papeis,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const papel = await rbac.criarPapel(
        { nome: body.nome, permissoes: body.permissoes },
        req.usuario,
      );
      res.status(201).json(papel);
    }),
  );

  router.put(
    '/papeis/:id',
    papeis,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const papel = await rbac.atualizarPapel(
        { id: parseId(req.params.id), nome: body.nome, permissoes: body.permissoes },
        req.usuario,
      );
      res.status(200).json(papel);
    }),
  );

  router.delete(
    '/papeis/:id',
    papeis,
    asyncHandler(async (req, res) => {
      await rbac.removerPapel({ id: parseId(req.params.id) }, req.usuario);
      res.status(204).send();
    }),
  );

  // Permissões
  const permissoes = [authenticate, requirePermission('permissoes', { database })];

  router.get(
    '/permissoes',
    permissoes,
    asyncHandler(async (req, res) => {
      res.status(200).json(await rbac.listarPermissoes());
    }),
  );

  router.get(
    '/permissoes/:id',
    permissoes,
    asyncHandler(async (req, res) => {
      res.status(200).json(await rbac.obterPermissao(parseId(req.params.id)));
    }),
  );

  router.post(
    '/permissoes',
    permissoes,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      res.status(201).json(await rbac.criarPermissao({ nome: body.nome }, req.usuario));
    }),
  );

  router.put(
    '/permissoes/:id',
    permissoes,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const permissao = await rbac.atualizarPermissao(
        { id: parseId(req.params.id), nome: body.nome },
        req.usuario,
      );
      res.status(200).json(permissao);
    }),
  );

  router.delete(
    '/permissoes/:id',
    permissoes,
    asyncHandler(async (req, res) => {
      await rbac.removerPermissao({ id: parseId(req.params.id) }, req.usuario);
      res.status(204).send();
    }),
  );

  return router;
}

module.exports = { rbacRouter };
