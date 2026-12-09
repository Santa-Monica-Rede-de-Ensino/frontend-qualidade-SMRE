const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');
const { AppError } = require('../src/middleware/errors');
const { maskCpf } = require('../src/lib/cpf');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const SENHA = 'senha-de-teste-bem-longa';

describe('filial e dados funcionais', () => {
  let app;
  let database;
  let alterdata;
  let audit;
  let config;

  beforeAll(() => {
    alterdata = createFakeAlterdata();
    app = createApp({ alterdata });
    database = app.locals.database;
    audit = app.locals.audit;
    config = app.locals.config;
  });

  afterAll(async () => {
    await database.close();
  });

  const VINCULOS = [
    {
      empresa: '1',
      nomeFilial: 'Filial Centro',
      cargoNome: 'Analista',
      cargoId: 'C-ANA',
      cargoCodigo: '000001',
      departamentoNome: 'TI',
      departamentoIdAlterdata: 'D-TI',
      admissao: '2020-01-15',
    },
    {
      empresa: '2',
      nomeFilial: 'Filial Zona Sul',
      cargoNome: 'Assistente',
      cargoId: 'C-ASSIST',
      cargoCodigo: '000002',
      departamentoNome: 'RH',
      departamentoIdAlterdata: 'D-RH',
      admissao: '2021-03-01',
    },
  ];

  async function colaborador({ vinculos = VINCULOS } = {}) {
    const cpf = randomCpf();
    const usuario = await createUser({ database, cpf, senha: SENHA });
    alterdata.setColaborador(cpf, {
      nome: 'Colaborador Teste',
      email: `${cpf}@exemplo.test`,
      vinculos,
    });
    return usuario;
  }

  async function autenticar(cpf) {
    const res = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    return res.body.accessToken;
  }

  function comToken(token) {
    return { Authorization: `Bearer ${token}` };
  }

  it('exige autenticação nos endpoints do colaborador', async () => {
    const semToken = await request(app).get('/api/v1/colaborador/vinculos');
    expect(semToken.status).toBe(401);
    expect(semToken.body.error.code).toBe('NAO_AUTENTICADO');

    const tokenInvalido = await request(app)
      .get('/api/v1/colaborador/vinculos')
      .set(comToken('token-que-nao-e-jwt'));
    expect(tokenInvalido.status).toBe(401);
    expect(tokenInvalido.body.error.code).toBe('SESSAO_INVALIDA');
  });

  it('lista os vínculos do colaborador no Alterdata', async () => {
    const usuario = await colaborador();
    const token = await autenticar(usuario.cpf);

    const res = await request(app).get('/api/v1/colaborador/vinculos').set(comToken(token));

    expect(res.status).toBe(200);
    expect(res.body.vinculos).toHaveLength(2);
    expect(res.body.vinculos[0]).toMatchObject({
      empresa: '1',
      nomeFilial: 'Filial Centro',
      cargo: { id: 'C-ANA', codigo: '000001', nome: 'Analista' },
      admissao: '2020-01-15',
    });
    expect(res.body.vinculos[0].departamento.nome).toBe('TI');
  });

  it('login sem Filial emite token sem filial e dados funcionais exigem escolha', async () => {
    const usuario = await colaborador();
    const token = await autenticar(usuario.cpf);

    expect(jwt.decode(token).filial).toBeNull();

    const res = await request(app).get('/api/v1/colaborador/dados-funcionais').set(comToken(token));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('FILIAL_NAO_ESCOLHIDA');
  });

  it('escolher uma Filial vinculada emite token com filial e libera os dados', async () => {
    const usuario = await colaborador();
    const agent = request.agent(app);
    const login = await agent.post('/api/v1/auth/login').send({ cpf: usuario.cpf, senha: SENHA });
    const token = login.body.accessToken;

    const escolha = await agent
      .post('/api/v1/colaborador/filial')
      .set(comToken(token))
      .send({ empresa: '2' });

    expect(escolha.status).toBe(200);
    expect(escolha.body.filial).toEqual({ codigo: '2', nome: 'Filial Zona Sul' });
    expect(jwt.decode(escolha.body.accessToken).filial).toBe('2');

    const dados = await request(app)
      .get('/api/v1/colaborador/dados-funcionais')
      .set(comToken(escolha.body.accessToken));

    expect(dados.status).toBe(200);
    expect(dados.body).toMatchObject({
      nome: 'Colaborador Teste',
      cargo: { id: 'C-ASSIST', codigo: '000002', nome: 'Assistente' },
      filial: { codigo: '2', nome: 'Filial Zona Sul' },
      admissao: '2021-03-01',
    });
    expect(dados.body.departamento.nome).toBe('RH');
  });

  it('a Filial escolhida persiste na renovação do token', async () => {
    const usuario = await colaborador();
    const agent = request.agent(app);
    const login = await agent.post('/api/v1/auth/login').send({ cpf: usuario.cpf, senha: SENHA });

    await agent
      .post('/api/v1/colaborador/filial')
      .set(comToken(login.body.accessToken))
      .send({ empresa: '1' });

    const renovacao = await agent.post('/api/v1/auth/refresh');
    expect(renovacao.status).toBe(200);
    expect(jwt.decode(renovacao.body.accessToken).filial).toBe('1');
  });

  it('recusa Filial não vinculada ao colaborador', async () => {
    const usuario = await colaborador();
    const token = await autenticar(usuario.cpf);

    const res = await request(app)
      .post('/api/v1/colaborador/filial')
      .set(comToken(token))
      .send({ empresa: '999' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FILIAL_NAO_VINCULADA');
  });

  it('encerra o acesso e as sessões quando o vínculo some do Alterdata', async () => {
    const usuario = await colaborador();
    const agent = request.agent(app);
    const login = await agent.post('/api/v1/auth/login').send({ cpf: usuario.cpf, senha: SENHA });
    expect(login.status).toBe(200);

    const escolha = await agent
      .post('/api/v1/colaborador/filial')
      .set(comToken(login.body.accessToken))
      .send({ empresa: '1' });
    expect(escolha.status).toBe(200);

    alterdata.removeColaborador(usuario.cpf);

    const dados = await request(app)
      .get('/api/v1/colaborador/dados-funcionais')
      .set(comToken(escolha.body.accessToken));
    expect(dados.status).toBe(403);
    expect(dados.body.error.code).toBe('ACESSO_ENCERRADO');

    const renovacao = await agent.post('/api/v1/auth/refresh');
    expect(renovacao.status).toBe(401);

    const eventos = await audit.list({ event: 'login_sucesso', limit: 500 });
    expect(eventos.some((evento) => evento.actor === maskCpf(usuario.cpf))).toBe(true);
  });

  it('falha fechado quando o Alterdata está indisponível', async () => {
    const usuario = await colaborador();
    const token = await autenticar(usuario.cpf);
    alterdata.failWith(
      new AppError(503, 'ALTERDATA_UNAVAILABLE', 'Fonte de dados funcionais indisponível.'),
    );

    const res = await request(app).get('/api/v1/colaborador/vinculos').set(comToken(token));

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ALTERDATA_UNAVAILABLE');

    alterdata.resetFailure();
  });
});
