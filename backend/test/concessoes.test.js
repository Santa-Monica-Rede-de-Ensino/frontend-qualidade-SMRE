const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth/passwords');
const { maskCpf } = require('../src/lib/cpf');
const { createBootstrapAdminService } = require('../src/services/bootstrapAdmin');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const SENHA = 'senha-de-teste-bem-longa';

describe('concessões manuais', () => {
  let app;
  let database;
  let audit;
  let bootstrap;
  let alterdata;
  let adminToken;

  beforeAll(async () => {
    alterdata = createFakeAlterdata();
    app = createApp({ alterdata });
    database = app.locals.database;
    audit = app.locals.audit;
    bootstrap = createBootstrapAdminService({ database });

    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Admin', email: `${cpf}@exemplo.test`, vinculos: [] });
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

  async function criarPapel({ nome, permissoes = [] }) {
    const res = await request(app)
      .post('/api/v1/papeis')
      .set(autenticado(adminToken))
      .send({ nome, permissoes });
    return res.body;
  }

  async function papelAdministrativo() {
    const res = await request(app).get('/api/v1/papeis').set(autenticado(adminToken));
    return res.body.papeis.find((papel) => papel.administrativo);
  }

  async function usuarioComVinculos(vinculos) {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Colaborador', email: `${cpf}@exemplo.test`, vinculos });
    const usuario = await createUser({ database, cpf, senha: SENHA });
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    return { usuario, cpf, token: login.body.accessToken };
  }

  it('exige autenticação e Permissão de administração', async () => {
    expect((await request(app).get('/api/v1/usuarios/1/concessoes')).status).toBe(401);

    const { usuario, token } = await usuarioComVinculos([]);
    const res = await request(app)
      .get(`/api/v1/usuarios/${usuario.id}/concessoes`)
      .set(autenticado(token));
    expect(res.status).toBe(403);
  });

  it('concede Papel manual global e vale em todas as Filiais', async () => {
    const papel = await criarPapel({ nome: 'ManualGlobal', permissoes: ['papeis'] });
    const { usuario, cpf, token } = await usuarioComVinculos([
      { empresa: '1', nomeFilial: 'Um', departamento: 'X', cargo: 'Y' },
      { empresa: '2', nomeFilial: 'Dois', departamento: 'X', cargo: 'Y' },
    ]);

    const concedido = await request(app)
      .post(`/api/v1/usuarios/${usuario.id}/concessoes/manuais`)
      .set(autenticado(adminToken))
      .send({ papelId: papel.id });
    expect(concedido.status).toBe(201);
    expect(concedido.body).toMatchObject({ origem: 'MANUAL', filial: null });

    // Global: vale sem Filial escolhida.
    const semFilial = await request(app).get('/api/v1/papeis').set(autenticado(token));
    expect(semFilial.status).toBe(200);

    for (const empresa of ['1', '2']) {
      const escolha = await request(app)
        .post('/api/v1/colaborador/filial')
        .set(autenticado(token))
        .send({ empresa });
      expect(escolha.status).toBe(200);

      const res = await request(app)
        .get('/api/v1/papeis')
        .set(autenticado(escolha.body.accessToken));
      expect(res.status).toBe(200);
    }

    const lista = await request(app)
      .get(`/api/v1/usuarios/${usuario.id}/concessoes`)
      .set(autenticado(adminToken));
    const manual = lista.body.concessoes.find((c) => c.papel.nome === 'ManualGlobal');
    expect(manual).toMatchObject({ origem: 'MANUAL', filial: null });

    const eventos = await audit.list({ event: 'concessao_manual_criada', limit: 500 });
    expect(eventos.some((e) => e.details.papel === 'ManualGlobal')).toBe(true);
    expect(cpf).toBeTruthy();
  });

  it('sobrevive ao recálculo automático e à troca de Filial', async () => {
    const papel = await criarPapel({ nome: 'ManualPersistente', permissoes: ['papeis'] });
    const { usuario, cpf } = await usuarioComVinculos([
      { empresa: '3', nomeFilial: 'Tres', departamento: 'SemRegra', cargo: 'SemRegra' },
    ]);

    await request(app)
      .post(`/api/v1/usuarios/${usuario.id}/concessoes/manuais`)
      .set(autenticado(adminToken))
      .send({ papelId: papel.id });

    // Novo login dispara recálculo automático.
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    const escolha = await request(app)
      .post('/api/v1/colaborador/filial')
      .set(autenticado(login.body.accessToken))
      .send({ empresa: '3' });
    expect(escolha.status).toBe(200);

    const lista = await request(app)
      .get(`/api/v1/usuarios/${usuario.id}/concessoes`)
      .set(autenticado(adminToken));
    expect(lista.body.concessoes.some((c) => c.papel.nome === 'ManualPersistente')).toBe(true);
  });

  it('revoga a Concessão manual e retira o acesso', async () => {
    const papel = await criarPapel({ nome: 'ManualRevogavel', permissoes: ['papeis'] });
    const { usuario, token } = await usuarioComVinculos([]);

    await request(app)
      .post(`/api/v1/usuarios/${usuario.id}/concessoes/manuais`)
      .set(autenticado(adminToken))
      .send({ papelId: papel.id });

    expect((await request(app).get('/api/v1/papeis').set(autenticado(token))).status).toBe(200);

    const revogado = await request(app)
      .delete(`/api/v1/usuarios/${usuario.id}/concessoes/manuais/${papel.id}`)
      .set(autenticado(adminToken));
    expect(revogado.status).toBe(200);

    expect((await request(app).get('/api/v1/papeis').set(autenticado(token))).status).toBe(403);

    const eventos = await audit.list({ event: 'concessao_manual_removida', limit: 500 });
    expect(eventos.some((e) => e.details.papel === 'ManualRevogavel')).toBe(true);
  });

  it('recusa concessão duplicada e revogação inexistente', async () => {
    const papel = await criarPapel({ nome: 'ManualDuplicado', permissoes: [] });
    const { usuario } = await usuarioComVinculos([]);

    await request(app)
      .post(`/api/v1/usuarios/${usuario.id}/concessoes/manuais`)
      .set(autenticado(adminToken))
      .send({ papelId: papel.id });

    const duplicada = await request(app)
      .post(`/api/v1/usuarios/${usuario.id}/concessoes/manuais`)
      .set(autenticado(adminToken))
      .send({ papelId: papel.id });
    expect(duplicada.status).toBe(409);
    expect(duplicada.body.error.code).toBe('CONCESSAO_JA_EXISTE');

    await request(app)
      .delete(`/api/v1/usuarios/${usuario.id}/concessoes/manuais/${papel.id}`)
      .set(autenticado(adminToken));

    const inexistente = await request(app)
      .delete(`/api/v1/usuarios/${usuario.id}/concessoes/manuais/${papel.id}`)
      .set(autenticado(adminToken));
    expect(inexistente.status).toBe(404);
    expect(inexistente.body.error.code).toBe('CONCESSAO_NAO_ENCONTRADA');
  });

  it('permite conceder manualmente o Papel Administrativo', async () => {
    const admin = await papelAdministrativo();
    const { usuario, token } = await usuarioComVinculos([]);

    const concedido = await request(app)
      .post(`/api/v1/usuarios/${usuario.id}/concessoes/manuais`)
      .set(autenticado(adminToken))
      .send({ papelId: admin.id });
    expect(concedido.status).toBe(201);

    const auditoria = await request(app).get('/api/v1/auditoria').set(autenticado(token));
    expect(auditoria.status).toBe(200);
    expect(maskCpf(usuario.cpf)).toBeTruthy();
  });
});
