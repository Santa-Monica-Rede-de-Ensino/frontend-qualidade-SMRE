const request = require('supertest');
const { createApp } = require('../src/app');

describe('erros e CORS', () => {
  let app;
  let database;

  beforeAll(() => {
    app = createApp();
    database = app.locals.database;
  });

  afterAll(async () => {
    await database.close();
  });

  it('responde 404 no formato único de erro', async () => {
    const res = await request(app).get('/api/v1/inexistente');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NAO_ENCONTRADO',
        message: 'Recurso não encontrado.',
        details: [{ path: '/api/v1/inexistente' }],
      },
    });
  });

  it('responde 400 INVALID_JSON para corpo mal formado', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"quebrado":');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('libera origem configurada na variável de ambiente', async () => {
    const res = await request(app).get('/api/v1/health').set('Origin', 'http://permitido.test');

    expect(res.headers['access-control-allow-origin']).toBe('http://permitido.test');
  });

  it('não devolve cabeçalho CORS para origem não listada', async () => {
    const res = await request(app).get('/api/v1/health').set('Origin', 'http://intruso.test');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
