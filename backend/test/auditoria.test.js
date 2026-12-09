const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth/passwords');
const { maskCpf } = require('../src/lib/cpf');
const { createBootstrapAdminService } = require('../src/services/bootstrapAdmin');
const { createAuditoriaService } = require('../src/services/auditoria');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const SENHA = 'senha-de-teste-bem-longa';

describe('auditoria consultável', () => {
  let app;
  let database;
  let audit;
  let auditoria;
  let bootstrap;
  let alterdata;
  let adminToken;

  beforeAll(async () => {
    alterdata = createFakeAlterdata();
    app = createApp({ alterdata });
    database = app.locals.database;
    audit = app.locals.audit;
    auditoria = createAuditoriaService({ database });
    bootstrap = createBootstrapAdminService({ database });

    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Admin', email: `${cpf}@exemplo.test` });
    await bootstrap.bootstrapAdmin({ cpf });
    const hash = await hashPassword(SENHA);
    await database.query('UPDATE usuarios SET senha_hash = $1 WHERE cpf = $2', {
      bind: [hash, cpf],
    });
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    adminToken = login.body.accessToken;
  });

  afterAll(async () => {
    await database.close();
  });

  function autenticado(token) {
    return { Authorization: `Bearer ${token}` };
  }

  let contador = 0;
  function marcador(prefixo) {
    contador += 1;
    return `${prefixo}_${process.pid}_${Date.now()}_${contador}`;
  }

  it('exige autenticação e a Permissão auditoria', async () => {
    expect((await request(app).get('/api/v1/auditoria')).status).toBe(401);

    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Comum', email: `${cpf}@exemplo.test` });
    await createUser({ database, cpf, senha: SENHA });
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });

    const res = await request(app)
      .get('/api/v1/auditoria')
      .set(autenticado(login.body.accessToken));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('SEM_PERMISSAO');
  });

  it('lista eventos e filtra por ação e Filial', async () => {
    const evento = marcador('teste_lista');
    await audit.record(evento, { actor: '***.000.000-**', filial: 'FILIAL-A' });

    const res = await request(app)
      .get('/api/v1/auditoria')
      .query({ evento, filial: 'FILIAL-A' })
      .set(autenticado(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.eventos).toHaveLength(1);
    expect(res.body.eventos[0]).toMatchObject({
      event: evento,
      filial: 'FILIAL-A',
      occurredAt: expect.any(String),
    });
  });

  it('filtra por Usuario usando o CPF mascarado', async () => {
    const cpf = randomCpf();
    const evento = marcador('teste_usuario');
    await audit.record(evento, { actor: maskCpf(cpf) });

    const res = await request(app)
      .get('/api/v1/auditoria')
      .query({ evento, usuario: cpf })
      .set(autenticado(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.eventos[0].actor).toBe(maskCpf(cpf));
    expect(JSON.stringify(res.body)).not.toContain(cpf);
  });

  it('pagina os resultados', async () => {
    const evento = marcador('teste_pagina');
    for (let i = 0; i < 5; i += 1) {
      await audit.record(evento, { actor: '***.111.111-**' });
    }

    const primeira = await request(app)
      .get('/api/v1/auditoria')
      .query({ evento, page: 1, perPage: 2 })
      .set(autenticado(adminToken));

    expect(primeira.status).toBe(200);
    expect(primeira.body.total).toBe(5);
    expect(primeira.body.page).toBe(1);
    expect(primeira.body.perPage).toBe(2);
    expect(primeira.body.eventos).toHaveLength(2);

    const ultima = await request(app)
      .get('/api/v1/auditoria')
      .query({ evento, page: 3, perPage: 2 })
      .set(autenticado(adminToken));
    expect(ultima.body.eventos).toHaveLength(1);
  });

  it('filtra por período', async () => {
    const evento = marcador('teste_periodo');
    const [antigo] = await database.query(
      `INSERT INTO audit_log (occurred_at, event, actor)
       VALUES (now() - interval '120 days', $1, '***.222.222-**')
       RETURNING id`,
      { bind: [evento] },
    );
    await audit.record(evento, { actor: '***.333.333-**' });

    const de = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const res = await request(app)
      .get('/api/v1/auditoria')
      .query({ evento, de })
      .set(autenticado(adminToken));

    expect(res.body.total).toBe(1);
    expect(res.body.eventos[0].actor).toBe('***.333.333-**');
    expect(res.body.eventos.map((e) => e.id)).not.toContain(antigo[0].id);
  });

  it('recusa filtro de data inválido', async () => {
    const res = await request(app)
      .get('/api/v1/auditoria')
      .query({ de: 'nao-e-data' })
      .set(autenticado(adminToken));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('FILTRO_INVALIDO');
  });

  it('descarta eventos com mais de doze meses e mantém os recentes', async () => {
    const evento = marcador('teste_retencao');
    const [velho] = await database.query(
      `INSERT INTO audit_log (occurred_at, event)
       VALUES (now() - interval '13 months', $1)
       RETURNING id`,
      { bind: [evento] },
    );
    const recente = await audit.record(evento, { actor: '***.444.444-**' });

    const resultado = await auditoria.purgarAntigos();
    expect(resultado.removidos).toBeGreaterThanOrEqual(1);

    const [rows] = await database.query('SELECT id FROM audit_log WHERE event = $1', {
      bind: [evento],
    });
    const ids = rows.map((row) => row.id);
    expect(ids).not.toContain(velho[0].id);
    expect(ids).toContain(recente.id);
  });

  it('mantém o registro append-only fora da purga', async () => {
    const evento = marcador('teste_append');
    const criado = await audit.record(evento, { actor: '***.555.555-**' });

    await expect(
      database.query('UPDATE audit_log SET event = $1 WHERE id = $2', {
        bind: ['adulterado', criado.id],
      }),
    ).rejects.toThrow(/append-only/);

    await expect(
      database.query('DELETE FROM audit_log WHERE id = $1', { bind: [criado.id] }),
    ).rejects.toThrow(/append-only/);
  });
});
