const request = require('supertest');
const { createApp } = require('../src/app');

describe('GET /api/v1/health', () => {
  let app;
  let database;

  beforeAll(() => {
    app = createApp();
    database = app.locals.database;
  });

  afterAll(async () => {
    await database.close();
  });

  it('responde 200 quando o banco do Portal está acessível', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'up' });
  });

  it('responde 503 com o formato de erro quando o banco está fora', async () => {
    const brokenDatabase = { query: async () => { throw new Error('conexão recusada'); } };
    const brokenApp = createApp({ database: brokenDatabase });

    const res = await request(brokenApp).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
    expect(res.body.error.details).toEqual([]);
  });
});
