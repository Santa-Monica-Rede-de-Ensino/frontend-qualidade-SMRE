const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth/passwords');
const { createBootstrapAdminService } = require('../src/services/bootstrapAdmin');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const SENHA = 'senha-de-teste-bem-longa';

describe('papéis e permissões', () => {
  let app;
  let database;
  let audit;
  let bootstrap;
  let alterdata;

  beforeAll(() => {
    alterdata = createFakeAlterdata();
    app = createApp({ alterdata });
    database = app.locals.database;
    audit = app.locals.audit;
    bootstrap = createBootstrapAdminService({ database });
  });

  afterAll(async () => {
    await database.close();
  });

  function autenticado(token) {
    return { Authorization: `Bearer ${token}` };
  }

  async function criarAdmin() {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Admin Teste', email: `${cpf}@exemplo.test` });
    await bootstrap.bootstrapAdmin({ cpf });
    const hash = await hashPassword(SENHA);
    await database.query('UPDATE usuarios SET senha_hash = $1 WHERE cpf = $2', {
      bind: [hash, cpf],
    });

    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    return { cpf, token: login.body.accessToken };
  }

  async function criarUsuarioComum() {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Comum Teste', email: `${cpf}@exemplo.test` });
    await createUser({ database, cpf, senha: SENHA });
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    return { cpf, token: login.body.accessToken };
  }

  async function papelAdministrativo() {
    const res = await request(app)
      .get('/api/v1/papeis')
      .set(autenticado((await criarAdmin()).token));
    return res.body.papeis.find((papel) => papel.administrativo);
  }

  it('exige autenticação', async () => {
    expect((await request(app).get('/api/v1/papeis')).status).toBe(401);
    expect((await request(app).get('/api/v1/permissoes')).status).toBe(401);
  });

  it('nega acesso a Usuario sem a Permissão exigida', async () => {
    const { token } = await criarUsuarioComum();

    const papeis = await request(app).get('/api/v1/papeis').set(autenticado(token));
    expect(papeis.status).toBe(403);
    expect(papeis.body.error.code).toBe('SEM_PERMISSAO');
    expect(papeis.body.error).toHaveProperty('message');

    const permissoes = await request(app).get('/api/v1/permissoes').set(autenticado(token));
    expect(permissoes.status).toBe(403);
  });

  it('Administrador lista o Papel Administrativo com as seis Permissões', async () => {
    const { token } = await criarAdmin();

    const res = await request(app).get('/api/v1/papeis').set(autenticado(token));

    expect(res.status).toBe(200);
    const admin = res.body.papeis.find((papel) => papel.administrativo);
    expect(admin.nome).toBe('Administrativo');
    expect(admin.permissoes.sort()).toEqual(
      ['colaboradores', 'documentos', 'usuarios', 'papeis', 'permissoes', 'auditoria'].sort(),
    );
  });

  it('cria, edita e remove Papéis', async () => {
    const { token } = await criarAdmin();

    const criado = await request(app)
      .post('/api/v1/papeis')
      .set(autenticado(token))
      .send({ nome: 'Leitor de Documentos', permissoes: ['documentos'] });

    expect(criado.status).toBe(201);
    expect(criado.body.nome).toBe('Leitor de Documentos');
    expect(criado.body.permissoes).toEqual(['documentos']);

    const id = criado.body.id;

    const editado = await request(app)
      .put(`/api/v1/papeis/${id}`)
      .set(autenticado(token))
      .send({ nome: 'Leitor', permissoes: ['documentos', 'colaboradores'] });

    expect(editado.status).toBe(200);
    expect(editado.body.nome).toBe('Leitor');
    expect(editado.body.permissoes.sort()).toEqual(['colaboradores', 'documentos']);

    const removido = await request(app)
      .delete(`/api/v1/papeis/${id}`)
      .set(autenticado(token));
    expect(removido.status).toBe(204);

    const busca = await request(app)
      .get(`/api/v1/papeis/${id}`)
      .set(autenticado(token));
    expect(busca.status).toBe(404);

    const eventos = await audit.list({ event: 'papel_criado', limit: 500 });
    expect(eventos.some((evento) => evento.details.papel === 'Leitor de Documentos')).toBe(true);
  });

  it('recusa Papel com nome repetido e Permissão inexistente', async () => {
    const { token } = await criarAdmin();

    await request(app)
      .post('/api/v1/papeis')
      .set(autenticado(token))
      .send({ nome: 'Duplicado', permissoes: [] });

    const repetido = await request(app)
      .post('/api/v1/papeis')
      .set(autenticado(token))
      .send({ nome: 'Duplicado', permissoes: [] });
    expect(repetido.status).toBe(409);
    expect(repetido.body.error.code).toBe('PAPEL_JA_EXISTE');

    const desconhecida = await request(app)
      .post('/api/v1/papeis')
      .set(autenticado(token))
      .send({ nome: 'Estranho', permissoes: ['nao_existe'] });
    expect(desconhecida.status).toBe(400);
    expect(desconhecida.body.error.code).toBe('PERMISSAO_DESCONHECIDA');
  });

  it('protege o Papel Administrativo de edição e remoção', async () => {
    const { token } = await criarAdmin();
    const admin = await papelAdministrativo();

    const edicao = await request(app)
      .put(`/api/v1/papeis/${admin.id}`)
      .set(autenticado(token))
      .send({ permissoes: ['documentos'] });
    expect(edicao.status).toBe(400);
    expect(edicao.body.error.code).toBe('PAPEL_ADMINISTRATIVO_PROTEGIDO');

    const remocao = await request(app)
      .delete(`/api/v1/papeis/${admin.id}`)
      .set(autenticado(token));
    expect(remocao.status).toBe(400);
    expect(remocao.body.error.code).toBe('PAPEL_ADMINISTRATIVO_PROTEGIDO');
  });

  it('autoriza por Permissão e não pelo caminho HTTP', async () => {
    const { token: adminToken } = await criarAdmin();

    const criado = await request(app)
      .post('/api/v1/papeis')
      .set(autenticado(adminToken))
      .send({ nome: 'Gestor de Papéis', permissoes: ['papeis'] });

    const usuario = await criarUsuarioComum();
    const [rows] = await database.query('SELECT id FROM usuarios WHERE cpf = $1', {
      bind: [usuario.cpf],
    });
    await database.query(
      `INSERT INTO concessoes (usuario_id, papel_id, origem, filial)
       VALUES ($1, $2, 'MANUAL', NULL)`,
      { bind: [rows[0].id, criado.body.id] },
    );

    const res = await request(app).get('/api/v1/papeis').set(autenticado(usuario.token));
    expect(res.status).toBe(200);

    // Permissão de papéis não implica permissão de permissões.
    const negado = await request(app)
      .get('/api/v1/permissoes')
      .set(autenticado(usuario.token));
    expect(negado.status).toBe(403);
  });

  it('gerencia Permissões, protege as dos recursos iniciais e dá todas ao Administrativo', async () => {
    const { token } = await criarAdmin();

    const criada = await request(app)
      .post('/api/v1/permissoes')
      .set(autenticado(token))
      .send({ nome: 'relatorios' });
    expect(criada.status).toBe(201);
    expect(criada.body.nome).toBe('relatorios');

    const admin = await papelAdministrativo();
    expect(admin.permissoes).toContain('relatorios');

    const lista = await request(app).get('/api/v1/permissoes').set(autenticado(token));
    expect(lista.body.permissoes.map((item) => item.nome)).toContain('relatorios');

    const core = lista.body.permissoes.find((item) => item.nome === 'auditoria');
    const removerCore = await request(app)
      .delete(`/api/v1/permissoes/${core.id}`)
      .set(autenticado(token));
    expect(removerCore.status).toBe(400);
    expect(removerCore.body.error.code).toBe('PERMISSAO_PROTEGIDA');

    const renomearCore = await request(app)
      .put(`/api/v1/permissoes/${core.id}`)
      .set(autenticado(token))
      .send({ nome: 'auditoria2' });
    expect(renomearCore.status).toBe(400);

    const removerCustom = await request(app)
      .delete(`/api/v1/permissoes/${criada.body.id}`)
      .set(autenticado(token));
    expect(removerCustom.status).toBe(204);
  });

  it('registra auditoria de alterações de Papel e Permissão', async () => {
    const { token } = await criarAdmin();

    const papel = await request(app)
      .post('/api/v1/papeis')
      .set(autenticado(token))
      .send({ nome: 'Temporario', permissoes: ['documentos'] });

    await request(app)
      .put(`/api/v1/papeis/${papel.body.id}`)
      .set(autenticado(token))
      .send({ permissoes: ['colaboradores'] });

    await request(app).delete(`/api/v1/papeis/${papel.body.id}`).set(autenticado(token));

    const criados = await audit.list({ event: 'papel_criado', limit: 500 });
    const atualizados = await audit.list({ event: 'papel_atualizado', limit: 500 });
    const removidos = await audit.list({ event: 'papel_removido', limit: 500 });

    expect(criados.some((evento) => evento.details.papel === 'Temporario')).toBe(true);
    expect(atualizados.some((evento) => evento.details.papel === 'Temporario')).toBe(true);
    expect(removidos.some((evento) => evento.details.papel === 'Temporario')).toBe(true);
  });
});
