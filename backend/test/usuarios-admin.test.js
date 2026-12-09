const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth/passwords');
const { maskCpf } = require('../src/lib/cpf');
const { createBootstrapAdminService } = require('../src/services/bootstrapAdmin');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const SENHA = 'senha-de-teste-bem-longa';

describe('administração de Usuarios, bloqueios e LGPD', () => {
  let app;
  let database;
  let audit;
  let bootstrap;
  let alterdata;
  let adminToken;
  let adminId;

  beforeAll(async () => {
    alterdata = createFakeAlterdata();
    app = createApp({ alterdata });
    database = app.locals.database;
    audit = app.locals.audit;
    bootstrap = createBootstrapAdminService({ database });

    const cpf = randomCpf();
    alterdata.setColaborador(cpf, {
      nome: 'Admin',
      email: `${cpf}@exemplo.test`,
      vinculos: [{ empresa: '1', nomeFilial: 'Um', departamento: 'TI', cargo: 'Administrador' }],
    });
    await bootstrap.bootstrapAdmin({ cpf });
    const hash = await hashPassword(SENHA);
    await database.query('UPDATE usuarios SET senha_hash = $1 WHERE cpf = $2', {
      bind: [hash, cpf],
    });
    const [adminRows] = await database.query('SELECT id FROM usuarios WHERE cpf = $1', {
      bind: [cpf],
    });
    adminId = adminRows[0].id;
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    adminToken = login.body.accessToken;
  });

  afterAll(async () => {
    await database.close();
  });

  function autenticado(token) {
    return { Authorization: `Bearer ${token}` };
  }

  async function criarUsuario(vinculos = []) {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Colaborador', email: `${cpf}@exemplo.test`, vinculos });
    const usuario = await createUser({ database, cpf, senha: SENHA });
    return { usuario, cpf };
  }

  it('exige autenticação e a Permissão usuarios', async () => {
    expect((await request(app).get('/api/v1/usuarios')).status).toBe(401);

    const { cpf } = await criarUsuario();
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    const res = await request(app).get('/api/v1/usuarios').set(autenticado(login.body.accessToken));
    expect(res.status).toBe(403);
  });

  it('lista Usuarios paginados com CPF mascarado', async () => {
    const alvo = await criarUsuario();
    await criarUsuario();
    await criarUsuario();

    const res = await request(app)
      .get('/api/v1/usuarios')
      .query({ page: 1, perPage: 2 })
      .set(autenticado(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.page).toBe(1);
    expect(res.body.perPage).toBe(2);
    expect(res.body.total).toBeGreaterThanOrEqual(3);
    expect(res.body.usuarios).toHaveLength(2);
    for (const usuario of res.body.usuarios) {
      expect(usuario.cpf).toMatch(/^\*{3}\.\d{3}\.\d{3}-\*{2}$/);
      expect(usuario.cpf).not.toBe(alvo.cpf);
    }

    const detalhe = await request(app)
      .get(`/api/v1/usuarios/${alvo.usuario.id}`)
      .set(autenticado(adminToken));
    expect(detalhe.status).toBe(200);
    expect(detalhe.body.cpf).toBe(maskCpf(alvo.cpf));
    expect(JSON.stringify(detalhe.body)).not.toContain(alvo.cpf);
  });

  it('bloquear revoga o acesso imediatamente e desbloquear devolve', async () => {
    const { usuario, cpf } = await criarUsuario([
      { empresa: '1', nomeFilial: 'Um', departamento: 'TI', cargo: 'Analista' },
    ]);
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    const token = login.body.accessToken;

    expect(
      (await request(app).get('/api/v1/colaborador/vinculos').set(autenticado(token))).status,
    ).toBe(200);

    const bloqueado = await request(app)
      .post(`/api/v1/usuarios/${usuario.id}/bloquear`)
      .set(autenticado(adminToken));
    expect(bloqueado.status).toBe(200);
    expect(bloqueado.body.ativo).toBe(false);

    const tentativa = await request(app)
      .get('/api/v1/colaborador/vinculos')
      .set(autenticado(token));
    expect(tentativa.status).toBe(401);

    const relogin = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    expect(relogin.status).toBe(401);

    const desbloqueado = await request(app)
      .post(`/api/v1/usuarios/${usuario.id}/desbloquear`)
      .set(autenticado(adminToken));
    expect(desbloqueado.status).toBe(200);
    expect(desbloqueado.body.ativo).toBe(true);

    const acesso = await request(app)
      .post('/api/v1/auth/login')
      .send({ cpf, senha: SENHA });
    expect(acesso.status).toBe(200);

    const bloqueios = await audit.list({ event: 'usuario_bloqueado', limit: 200 });
    const desbloqueios = await audit.list({ event: 'usuario_desbloqueado', limit: 200 });
    expect(bloqueios.some((e) => e.details.cpf === maskCpf(cpf))).toBe(true);
    expect(desbloqueios.some((e) => e.details.cpf === maskCpf(cpf))).toBe(true);
  });

  it('lista CPFs bloqueados por e-mail com motivo, sem expor e-mail', async () => {
    const cpfAusente = randomCpf();
    const cpfCompartilhado = randomCpf();
    const cpfOutroMotivo = randomCpf();

    await audit.record('primeiro_acesso_bloqueado', {
      actor: maskCpf(cpfAusente),
      details: { motivo: 'EMAIL_AUSENTE' },
    });
    await audit.record('recuperacao_bloqueada', {
      actor: maskCpf(cpfCompartilhado),
      details: { motivo: 'EMAIL_COMPARTILHADO' },
    });
    await audit.record('primeiro_acesso_bloqueado', {
      actor: maskCpf(cpfOutroMotivo),
      details: { motivo: 'CPF_NAO_ENCONTRADO' },
    });

    const res = await request(app)
      .get('/api/v1/usuarios/bloqueios-email')
      .set(autenticado(adminToken));

    expect(res.status).toBe(200);
    const cpfs = res.body.bloqueios.map((b) => b.cpf);
    expect(cpfs).toContain(maskCpf(cpfAusente));
    expect(cpfs).toContain(maskCpf(cpfCompartilhado));
    expect(cpfs).not.toContain(maskCpf(cpfOutroMotivo));

    const item = res.body.bloqueios.find((b) => b.cpf === maskCpf(cpfAusente));
    expect(item.motivo).toBe('EMAIL_AUSENTE');
    expect(JSON.stringify(res.body)).not.toContain('@');
  });

  it('apaga Usuario removendo Concessões e auditoria associada, preservando o mínimo legal', async () => {
    const { usuario, cpf } = await criarUsuario([
      { empresa: '1', nomeFilial: 'Um', departamento: 'TI', cargo: 'Analista' },
    ]);
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    expect(login.status).toBe(200);

    const papeis = await request(app).get('/api/v1/papeis').set(autenticado(adminToken));
    const algumPapel = papeis.body.papeis.find((papel) => !papel.administrativo);
    if (algumPapel) {
      await request(app)
        .post(`/api/v1/usuarios/${usuario.id}/concessoes/manuais`)
        .set(autenticado(adminToken))
        .send({ papelId: algumPapel.id });
    }

    const eventosAntes = await audit.list({ limit: 1000 });
    expect(eventosAntes.some((e) => e.actor === maskCpf(cpf))).toBe(true);

    const res = await request(app)
      .delete(`/api/v1/usuarios/${usuario.id}`)
      .set(autenticado(adminToken));
    expect(res.status).toBe(200);

    const [usuarios] = await database.query('SELECT id FROM usuarios WHERE id = $1', {
      bind: [usuario.id],
    });
    expect(usuarios).toHaveLength(0);

    const [concessoes] = await database.query('SELECT id FROM concessoes WHERE usuario_id = $1', {
      bind: [usuario.id],
    });
    expect(concessoes).toHaveLength(0);

    const [refresh] = await database.query('SELECT id FROM refresh_tokens WHERE usuario_id = $1', {
      bind: [usuario.id],
    });
    expect(refresh).toHaveLength(0);

    const [restante] = await database.query('SELECT id FROM audit_log WHERE actor = $1', {
      bind: [maskCpf(cpf)],
    });
    expect(restante).toHaveLength(0);

    const [apagados] = await database.query(
      "SELECT details FROM audit_log WHERE event = 'usuario_apagado' ORDER BY id DESC LIMIT 1",
    );
    expect(apagados[0].details.cpf).toBe(maskCpf(cpf));
  });

  it('impede o Administrador de apagar o próprio Usuario', async () => {
    const res = await request(app)
      .delete(`/api/v1/usuarios/${adminId}`)
      .set(autenticado(adminToken));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('NAO_PODE_APAGAR_SE');
  });
});
