const request = require('supertest');
const { createApp } = require('../src/app');
const { AppError } = require('../src/middleware/errors');
const { hashPassword } = require('../src/auth/passwords');
const { createBootstrapAdminService } = require('../src/services/bootstrapAdmin');
const { createReferenciasService } = require('../src/services/referencias');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const SENHA = 'senha-de-teste-bem-longa';

describe('referências de Departamentos, Cargos e Filiais', () => {
  let app;
  let database;
  let alterdata;
  let adminToken;

  beforeAll(async () => {
    alterdata = createFakeAlterdata();
    alterdata.setCargos([
      { idfuncao: 'C-ANA', cdchamada: '000001', nome: 'Analista', ativo: true },
      { idfuncao: 'C-COORD', cdchamada: '000002', nome: 'Coordenador', ativo: true },
      { idfuncao: 'C-OLD', cdchamada: '000003', nome: 'Antigo', ativo: false },
    ]);
    alterdata.setDepartamentosOrigem([
      { iddepartamento: 'D-TI', nome: 'TI', idempresa: '1' },
      { iddepartamento: 'D-RH', nome: 'RH', idempresa: '1' },
      { iddepartamento: 'D-APOIO-A', nome: 'APOIO PEDAGOGICO', idempresa: '1' },
      { iddepartamento: 'D-APOIO-B', nome: 'APOIO PEDAGÓGICO', idempresa: '2' },
      { iddepartamento: 'D-OLD', nome: 'DESATIVADO', idempresa: '1', ativo: false },
    ]);
    alterdata.setFiliais([
      { codigo: '1', nome: 'Centro' },
      { codigo: '2', nome: 'Sul' },
    ]);

    app = createApp({ alterdata });
    database = app.locals.database;
    const bootstrap = createBootstrapAdminService({ database });

    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Admin', email: `${cpf}@exemplo.test`, vinculos: [] });
    await bootstrap.bootstrapAdmin({ cpf });
    const hash = await hashPassword(SENHA);
    await database.query('UPDATE usuarios SET senha_hash = $1 WHERE cpf = $2', {
      bind: [hash, cpf],
    });
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    adminToken = login.body.accessToken;

    const referencias = createReferenciasService({ database, alterdata });
    await referencias.sincronizarTudo();
  });

  afterAll(async () => {
    await database.close();
  });

  function autenticado(token) {
    return { Authorization: `Bearer ${token}` };
  }

  it('exige autenticação e a Permissão papeis', async () => {
    expect((await request(app).get('/api/v1/referencias')).status).toBe(401);

    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Comum', email: `${cpf}@exemplo.test`, vinculos: [] });
    await createUser({ database, cpf, senha: SENHA });
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });

    const res = await request(app)
      .get('/api/v1/referencias')
      .set(autenticado(login.body.accessToken));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('SEM_PERMISSAO');
  });

  it('agrega departamentos canônicos, cargos com código e filiais', async () => {
    const res = await request(app).get('/api/v1/referencias').set(autenticado(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.filiais).toEqual([
      { codigo: '1', nome: 'Centro' },
      { codigo: '2', nome: 'Sul' },
    ]);

    expect(res.body.cargos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'C-ANA', codigo: '000001', nome: 'Analista', ativo: true }),
        expect.objectContaining({ id: 'C-COORD', codigo: '000002', nome: 'Coordenador', ativo: true }),
      ]),
    );
    expect(res.body.cargos.map((cargo) => cargo.nome)).not.toContain('Antigo');

    // As duas grafias de APOIO PEDAGOGICO caem no mesmo departamento canônico.
    const nomes = res.body.departamentos.map((departamento) => departamento.nome.toUpperCase());
    expect(nomes).toEqual(expect.arrayContaining(['RH', 'TI']));
    const apoio = res.body.departamentos.filter((departamento) =>
      departamento.nome.toUpperCase().startsWith('APOIO PEDAG'),
    );
    expect(apoio).toHaveLength(1);
  });

  it('lista inativos só com incluirInativos=true', async () => {
    const ativos = await request(app)
      .get('/api/v1/referencias/cargos')
      .set(autenticado(adminToken));
    expect(ativos.body.cargos.map((cargo) => cargo.nome)).not.toContain('Antigo');

    const todos = await request(app)
      .get('/api/v1/referencias/cargos')
      .query({ incluirInativos: 'true' })
      .set(autenticado(adminToken));
    expect(todos.body.cargos.map((cargo) => cargo.nome)).toContain('Antigo');

    const deptosAtivos = await request(app)
      .get('/api/v1/referencias/departamentos')
      .set(autenticado(adminToken));
    expect(deptosAtivos.body.departamentos.map((departamento) => departamento.nome)).not.toContain(
      'DESATIVADO',
    );

    const deptosTodos = await request(app)
      .get('/api/v1/referencias/departamentos')
      .query({ incluirInativos: 'true' })
      .set(autenticado(adminToken));
    expect(deptosTodos.body.departamentos.map((departamento) => departamento.nome)).toContain(
      'DESATIVADO',
    );
  });

  it('lista Filiais', async () => {
    const res = await request(app)
      .get('/api/v1/referencias/filiais')
      .set(autenticado(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.filiais).toEqual([
      { codigo: '1', nome: 'Centro' },
      { codigo: '2', nome: 'Sul' },
    ]);
  });

  it('sincroniza sob demanda pelo endpoint admin', async () => {
    const res = await request(app)
      .post('/api/v1/referencias/sync')
      .set(autenticado(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.cargos).toBeGreaterThanOrEqual(3);
    expect(res.body.origensDepartamento).toBeGreaterThanOrEqual(5);
    expect(res.body.departamentos).toBeGreaterThanOrEqual(3);
  });

  it('falha fechado quando o Alterdata está indisponível', async () => {
    alterdata.failWith(
      new AppError(503, 'ALTERDATA_UNAVAILABLE', 'Fonte de dados funcionais indisponível.'),
    );

    const res = await request(app)
      .get('/api/v1/referencias/filiais')
      .set(autenticado(adminToken));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ALTERDATA_UNAVAILABLE');

    alterdata.resetFailure();
  });
});
