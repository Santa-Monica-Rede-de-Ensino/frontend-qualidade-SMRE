const fs = require('node:fs/promises');
const path = require('node:path');
const yaml = require('js-yaml');
const { Router } = require('express');
const { asyncHandler } = require('../middleware/asyncHandler');

const DOCS_DIR = path.join(__dirname, '..', '..', 'docs', 'api');
const SPEC_PATH = path.join(DOCS_DIR, 'openapi.yaml');

function primeiraCabecalho(valor) {
  return String(valor || '')
    .split(',')[0]
    .trim();
}

// Base da API a partir do host por onde a documentação foi aberta.
function baseDaRequisicao(req) {
  const proto = primeiraCabecalho(req.get('x-forwarded-proto')) || req.protocol || 'http';
  const host = primeiraCabecalho(req.get('x-forwarded-host')) || req.get('host');
  return host ? `${proto}://${host}/api/v1` : null;
}

function montarServers(req, config) {
  const porUrl = new Map();
  const adicionar = (url, description) => {
    if (url && !porUrl.has(url)) {
      porUrl.set(url, { url, description });
    }
  };

  adicionar(baseDaRequisicao(req), 'Host atual (detectado pela requisição)');
  adicionar(config.publicApiUrl, 'API_PUBLIC_URL (configurado)');
  adicionar('http://localhost:3000/api/v1', 'Local');

  return [...porUrl.values()];
}

// Documentação interativa (Scalar) + spec OpenAPI com servers dinâmicos.
function docsRouter({ config, audit }) {
  const router = Router();

  if (!config.docsEnabled) {
    return router;
  }

  // Registra quem abriu a documentação: IP e user-agent no log e na auditoria.
  async function registrarAcesso(req, _res, next) {
    if (!config.docsAccessLog) {
      return next();
    }

    const registro = {
      method: req.method,
      path: req.originalUrl.split('?')[0],
      ip: req.ip || null,
      userAgent: req.get('user-agent') || null,
    };

    console.log(JSON.stringify({ level: 'info', code: 'DOCS_ACCESS', ...registro }));

    if (audit) {
      try {
        await audit.record('docs_acessado', {
          ip: registro.ip,
          userAgent: registro.userAgent,
          details: { method: registro.method, path: registro.path },
        });
      } catch (err) {
        console.error(
          JSON.stringify({ level: 'error', code: 'DOCS_AUDIT_FAILED', message: err.message }),
        );
      }
    }

    return next();
  }

  router.get('/docs', registrarAcesso, (req, res) => {
    // A UI muda com frequência; evita o navegador reaproveitar index.html antigo.
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(DOCS_DIR, 'index.html'));
  });

  router.get(
    '/openapi.yaml',
    registrarAcesso,
    asyncHandler(async (req, res) => {
      const spec = yaml.load(await fs.readFile(SPEC_PATH, 'utf8'));
      spec.servers = montarServers(req, config);

      res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(yaml.dump(spec));
    }),
  );

  return router;
}

module.exports = { docsRouter, montarServers, baseDaRequisicao };
