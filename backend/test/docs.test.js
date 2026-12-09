const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const yaml = require('js-yaml');
const { createApp } = require('../src/app');
const { readConfig } = require('../src/config');

const SPEC_PATH = path.join(__dirname, '..', 'docs', 'api', 'openapi.yaml');

describe('documentação da API', () => {
  let app;
  let database;

  beforeAll(() => {
    app = createApp();
    database = app.locals.database;
  });

  afterAll(async () => {
    await database.close();
  });

  it('a spec OpenAPI é um YAML válido e cobre os grupos principais', () => {
    const spec = yaml.load(fs.readFileSync(SPEC_PATH, 'utf8'));

    expect(spec.openapi).toMatch(/^3\.1/);
    expect(spec.info.title).toContain('Portal do Colaborador');

    for (const caminho of [
      '/auth/login',
      '/colaborador/vinculos',
      '/papeis',
      '/permissoes',
      '/regras',
      '/usuarios',
      '/documentos',
      '/auditoria',
    ]) {
      expect(spec.paths).toHaveProperty(caminho);
    }
  });

  it('serve a spec em /api/v1/openapi.yaml', async () => {
    const res = await request(app).get('/api/v1/openapi.yaml');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/yaml/);
    expect(res.text).toContain('openapi: 3.1.0');
  });

  it('detecta o host/porta da requisição nos servers da spec', async () => {
    const res = await request(app)
      .get('/api/v1/openapi.yaml')
      .set('Host', '192.168.1.50:8080');

    const spec = yaml.load(res.text);
    const urls = spec.servers.map((server) => server.url);

    expect(urls).toContain('http://192.168.1.50:8080/api/v1');
    expect(urls).toContain('http://localhost:3000/api/v1');
  });

  it('usa API_PUBLIC_URL como server quando configurado', async () => {
    const config = {
      ...readConfig(),
      docsEnabled: true,
      publicApiUrl: 'https://api.exemplo.com/api/v1',
    };
    const comUrl = createApp({ config });

    try {
      const res = await request(comUrl).get('/api/v1/openapi.yaml');
      const urls = yaml.load(res.text).servers.map((server) => server.url);

      expect(urls).toContain('https://api.exemplo.com/api/v1');
    } finally {
      await comUrl.locals.database.close();
    }
  });

  it('serve o site do Scalar em /api/v1/docs', async () => {
    const res = await request(app).get('/api/v1/docs');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toContain('Scalar.createApiReference');
  });

  it('embute o logo da marca, sem requisição externa', async () => {
    const res = await request(app).get('/api/v1/docs');

    expect(res.status).toBe(200);
    expect(res.text).toContain('data:image/png;base64,');
    expect(res.text).not.toContain('inventario.smrede.net.br');
  });

  it('registra o acesso à documentação com IP e user-agent', async () => {
    await request(app)
      .get('/api/v1/docs')
      .set('User-Agent', 'jest-docs/1.0')
      .expect(200);

    const [rows] = await database.query(
      `SELECT ip, user_agent, details
         FROM audit_log
        WHERE event = 'docs_acessado' AND user_agent = 'jest-docs/1.0'
        ORDER BY id DESC
        LIMIT 1`,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].ip).toBeTruthy();
    expect(rows[0].details.path).toBe('/api/v1/docs');
  });

  it('usa o IP do cabeçalho X-Forwarded-For quando TRUST_PROXY está configurado', async () => {
    const config = { ...readConfig(), docsEnabled: true, trustProxy: 1 };
    const atrasDeProxy = createApp({ config });

    try {
      await request(atrasDeProxy)
        .get('/api/v1/openapi.yaml')
        .set('X-Forwarded-For', '203.0.113.9')
        .set('User-Agent', 'jest-proxy/1.0')
        .expect(200);

      const [rows] = await atrasDeProxy.locals.database.query(
        `SELECT ip FROM audit_log
          WHERE event = 'docs_acessado' AND user_agent = 'jest-proxy/1.0'
          ORDER BY id DESC LIMIT 1`,
      );

      expect(rows[0].ip).toBe('203.0.113.9');
    } finally {
      await atrasDeProxy.locals.database.close();
    }
  });

  it('não publica a documentação quando DOCS_ENABLED=false', async () => {
    const config = { ...readConfig(), docsEnabled: false };
    const semDocs = createApp({ config });

    try {
      const docs = await request(semDocs).get('/api/v1/docs');
      expect(docs.status).toBe(404);

      const spec = await request(semDocs).get('/api/v1/openapi.yaml');
      expect(spec.status).toBe(404);
    } finally {
      await semDocs.locals.database.close();
    }
  });
});
