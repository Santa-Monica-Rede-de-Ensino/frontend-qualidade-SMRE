const { Router } = require('express');
const cookie = require('cookie');
const { asyncHandler } = require('../middleware/asyncHandler');
const { REFRESH_COOKIE_NAME, refreshCookieOptions } = require('../auth/cookies');

function readRefreshCookie(req) {
  const cookies = cookie.parse(req.headers.cookie || '');
  return cookies[REFRESH_COOKIE_NAME];
}

function authRouter({ firstAccess, recovery, auth, config }) {
  const router = Router();

  router.post(
    '/auth/primeiro-acesso',
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const result = await firstAccess.requestFirstAccess({
        cpf: body.cpf,
        ip: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(202).json(result);
    }),
  );

  router.post(
    '/auth/primeiro-acesso/senha',
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const result = await firstAccess.setPassword({
        token: body.token,
        password: body.senha,
        ip: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(201).json(result);
    }),
  );

  router.post(
    '/auth/recuperacao',
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const result = await recovery.requestRecovery({
        cpf: body.cpf,
        ip: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(202).json(result);
    }),
  );

  router.post(
    '/auth/recuperacao/senha',
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const result = await recovery.resetPassword({
        token: body.token,
        password: body.senha,
        ip: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(200).json(result);
    }),
  );

  router.post(
    '/auth/login',
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const result = await auth.login({
        cpf: body.cpf,
        senha: body.senha,
        ip: req.ip,
      });
      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, refreshCookieOptions(config, result.refreshExpiresAt));
      res.status(200).json({
        accessToken: result.accessToken,
        tokenType: result.tokenType,
        expiresIn: result.expiresIn,
      });
    }),
  );

  router.post(
    '/auth/refresh',
    asyncHandler(async (req, res) => {
      try {
        const result = await auth.refresh({
          refreshToken: readRefreshCookie(req),
          ip: req.ip,
        });
        res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, refreshCookieOptions(config, result.refreshExpiresAt));
        res.status(200).json({
          accessToken: result.accessToken,
          tokenType: result.tokenType,
          expiresIn: result.expiresIn,
        });
      } catch (err) {
        res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions(config));
        throw err;
      }
    }),
  );

  router.post(
    '/auth/logout',
    asyncHandler(async (req, res) => {
      const result = await auth.logout({ refreshToken: readRefreshCookie(req) });
      res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions(config));
      res.status(200).json(result);
    }),
  );

  return router;
}

module.exports = { authRouter };
