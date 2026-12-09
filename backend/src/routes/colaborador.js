const { Router } = require('express');
const cookie = require('cookie');
const { asyncHandler } = require('../middleware/asyncHandler');
const { REFRESH_COOKIE_NAME } = require('../auth/cookies');

function readRefreshCookie(req) {
  const cookies = cookie.parse(req.headers.cookie || '');
  return cookies[REFRESH_COOKIE_NAME];
}

function colaboradorRouter({ colaborador, authenticate }) {
  const router = Router();

  router.get(
    '/colaborador/vinculos',
    authenticate,
    asyncHandler(async (req, res) => {
      const result = await colaborador.listarVinculos(req.usuario);
      res.status(200).json(result);
    }),
  );

  router.post(
    '/colaborador/filial',
    authenticate,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const result = await colaborador.escolherFilial({
        usuario: req.usuario,
        empresa: body.empresa,
        refreshToken: readRefreshCookie(req),
      });
      res.status(200).json(result);
    }),
  );

  router.get(
    '/colaborador/dados-funcionais',
    authenticate,
    asyncHandler(async (req, res) => {
      const result = await colaborador.dadosFuncionais(req.usuario);
      res.status(200).json(result);
    }),
  );

  return router;
}

module.exports = { colaboradorRouter };
