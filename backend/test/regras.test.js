const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth/passwords');
const { maskCpf } = require('../src/lib/cpf');
const { createBootstrapAdminService } = require('../src/services/bootstrapAdmin');
const { createReferenciasService } = require('../src/services/referencias');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const SENHA = 'senha-de-teste-bem-longa';

const DEPARTAMENTOS = [
  { iddepartamento: 'D-ATEND', nome: 'Atendimento', idempresa: '1' },
  { iddepartamento: 'D-VEND', nome: 'Vendas', idempresa: '1' },
  { iddepartamento: 'D-TI', nome: 'TI', idempresa: '1' },
  { iddepartamento: 'D-OPS', nome: 'Operacoes', idempresa: '1' },
  { iddepartamento: 'D-PROF', nome: 'Professor', idempresa: '1' },
];

const CARGOS = [
  { idfuncao: 'C-ATEND', cdchamada: '000010', nome: 'Atendente' },
  { idfuncao: 'C-ATEND-SR', cdchamada: '000011', nome: 'Atendente Senior' },
  { idfuncao: 'C-VEND', cdchamada: '000020', nome: 'Vendedor' },
  { idfuncao: 'C-COORD', cdchamada: '000030', nome: 'Coordenador' },
  { idfuncao: 'C-OP', cdchamada: '000040', nome: 'Operador' },
  { idfuncao: 'C-SUP', cdchamada: '000041', nome: 'Supervisor' },
  { idfuncao: 'C-DOC', cdchamada: '000050', nome: 'Docente' },
];

const ID_ORIGEM = Object.fromEntries(DEPARTAMENTOS.map((d) => [d.nome, d.iddepartamento]));
const CARGO = Object.fromEntries(CARGOS.map((c) => [c.nome, c]));

function enriquecer(vinculos) {
  return vinculos.map((vinculo) => ({
    ...vinculo,
    departamentoNome: vinculo.departamento,
    departamentoIdAlterdata: ID_ORIGEM[vinculo.departamento],
    cargoNome: vinculo.cargo,
    cargoId: CARGO[vinculo.cargo].idfuncao,
    cargoCodigo: CARGO[vinculo.cargo].cdchamada,
  }));
}

describe('regras funcionais e concessões automáticas', () => {
  let app;
  let database;
  let audit;
  let bootstrap;
  let alterdata;
  let adminToken;
  let depId;
  let cargoId;

  beforeAll(async () => {
    alterdata = createFakeAlterdata();
    alterdata.setCargos(CARGOS);
    alterdata.setDepartamentosOrigem(DEPARTAMENTOS);
    alterdata.setFiliais(
      ['1', '2', '3', '4', '5'].map((codigo) => ({ codigo, nome: `Filial ${codigo}` })),
    );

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

    const referencias = createReferenciasService({ database, alterdata });
    await referencias.sincronizarTudo();

    const refs = await request(app)
      .get('/api/v1/referencias')
      .set({ Authorization: `Bearer ${adminToken}` });
    expect(refs.status).toBe(200);

    const porNome = (lista, nome) => lista.find((item) => item.nome === nome).id;
    depId = (nome) => porNome(refs.body.departamentos, nome);
    cargoId = (nome) => porNome(refs.body.cargos, nome);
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

  async function usuarioComVinculos(vinculos) {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, {
      nome: 'Colaborador',
      email: `${cpf}@exemplo.test`,
      vinculos: enriquecer(vinculos),
    });
    const usuario = await createUser({ database, cpf, senha: SENHA });
    const login = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    return { usuario, cpf, token: login.body.accessToken };
  }

  async function concessoes(cpf) {
    const [rows] = await database.query(
      `SELECT p.nome AS papel, c.origem, c.filial
         FROM concessoes c
         JOIN usuarios u ON u.id = c.usuario_id
         JOIN papeis p ON p.id = c.papel_id
        WHERE u.cpf = $1
        ORDER BY p.nome`,
      { bind: [cpf] },
    );
    return rows;
  }

  it('exige a Permissão de administração e faz CRUD de regras', async () => {
    expect((await request(app).get('/api/v1/regras')).status).toBe(401);

    const papel = await criarPapel({ nome: 'Atendente', permissoes: ['colaboradores'] });

    const criada = await request(app)
      .post('/api/v1/regras')
      .set(autenticado(adminToken))
      .send({
        departamentoId: depId('Atendimento'),
        cargoId: cargoId('Atendente'),
        papeis: [papel.id],
      });

    expect(criada.status).toBe(201);
    expect(criada.body.departamento.nome).toBe('Atendimento');
    expect(criada.body.cargo).toMatchObject({ codigo: '000010', nome: 'Atendente' });
    expect(criada.body.papeis).toEqual([{ id: papel.id, nome: 'Atendente' }]);

    const lista = await request(app).get('/api/v1/regras').set(autenticado(adminToken));
    expect(lista.body.regras.some((regra) => regra.id === criada.body.id)).toBe(true);

    const editada = await request(app)
      .put(`/api/v1/regras/${criada.body.id}`)
      .set(autenticado(adminToken))
      .send({ cargoId: cargoId('Atendente Senior') });
    expect(editada.body.cargo.nome).toBe('Atendente Senior');

    const removida = await request(app)
      .delete(`/api/v1/regras/${criada.body.id}`)
      .set(autenticado(adminToken));
    expect(removida.status).toBe(204);

    const eventos = await audit.list({ event: 'regra_criada', limit: 500 });
    expect(eventos.some((evento) => evento.details.departamento === 'Atendimento')).toBe(true);
  });

  it('não permite que uma Regra conceda o Papel Administrativo', async () => {
    const papeis = await request(app).get('/api/v1/papeis').set(autenticado(adminToken));
    const admin = papeis.body.papeis.find((papel) => papel.administrativo);

    const res = await request(app)
      .post('/api/v1/regras')
      .set(autenticado(adminToken))
      .send({ departamentoId: depId('TI'), cargoId: cargoId('Coordenador'), papeis: [admin.id] });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PAPEL_ADMINISTRATIVO_NAO_PERMITIDO');
  });

  it('soma Papéis de várias regras e concede automaticamente no login', async () => {
    const papelA = await criarPapel({ nome: 'SumA', permissoes: ['colaboradores'] });
    const papelB = await criarPapel({ nome: 'SumB', permissoes: ['documentos'] });

    await request(app)
      .post('/api/v1/regras')
      .set(autenticado(adminToken))
      .send({ departamentoId: depId('Vendas'), cargoId: cargoId('Vendedor'), papeis: [papelA.id] });
    await request(app)
      .post('/api/v1/regras')
      .set(autenticado(adminToken))
      .send({ departamentoId: depId('Vendas'), cargoId: cargoId('Vendedor'), papeis: [papelB.id] });

    const { cpf } = await usuarioComVinculos([
      { empresa: '1', nomeFilial: 'Um', departamento: 'Vendas', cargo: 'Vendedor' },
    ]);

    const rows = await concessoes(cpf);
    const automaticas = rows.filter((row) => row.origem === 'AUTOMATICA');
    expect(automaticas.map((row) => row.papel).sort()).toEqual(['SumA', 'SumB']);
    expect(automaticas.every((row) => row.filial === '1')).toBe(true);

    const concedidos = await audit.list({ event: 'concessao_automatica_criada', limit: 500 });
    expect(concedidos.some((evento) => evento.actor === maskCpf(cpf))).toBe(true);
  });

  it('dá a Permissão automática escopada à Filial após escolher a Filial', async () => {
    const papel = await criarPapel({ nome: 'GestorPapeisAuto', permissoes: ['papeis'] });

    await request(app)
      .post('/api/v1/regras')
      .set(autenticado(adminToken))
      .send({ departamentoId: depId('TI'), cargoId: cargoId('Coordenador'), papeis: [papel.id] });

    const { cpf, token } = await usuarioComVinculos([
      { empresa: '2', nomeFilial: 'Dois', departamento: 'TI', cargo: 'Coordenador' },
    ]);

    const escolha = await request(app)
      .post('/api/v1/colaborador/filial')
      .set(autenticado(token))
      .send({ empresa: '2' });
    expect(escolha.status).toBe(200);

    const permitido = await request(app)
      .get('/api/v1/papeis')
      .set(autenticado(escolha.body.accessToken));
    expect(permitido.status).toBe(200);

    const semFilial = await request(app).get('/api/v1/papeis').set(autenticado(token));
    expect(semFilial.status).toBe(403);

    expect(cpf).toBeTruthy();
  });

  it('remove concessões automáticas inválidas e preserva as manuais', async () => {
    const papelRegra = await criarPapel({ nome: 'CargoAntigo', permissoes: ['colaboradores'] });
    const papelManual = await criarPapel({ nome: 'ManualFixo', permissoes: ['auditoria'] });

    const regra = await request(app)
      .post('/api/v1/regras')
      .set(autenticado(adminToken))
      .send({
        departamentoId: depId('Operacoes'),
        cargoId: cargoId('Operador'),
        papeis: [papelRegra.id],
      });

    const { usuario, cpf } = await usuarioComVinculos([
      { empresa: '3', nomeFilial: 'Tres', departamento: 'Operacoes', cargo: 'Operador' },
    ]);

    await database.query(
      `INSERT INTO concessoes (usuario_id, papel_id, origem, filial)
       VALUES ($1, $2, 'MANUAL', NULL)`,
      { bind: [usuario.id, papelManual.id] },
    );

    let rows = await concessoes(cpf);
    expect(rows.some((row) => row.papel === 'CargoAntigo' && row.origem === 'AUTOMATICA')).toBe(true);

    alterdata.setColaborador(cpf, {
      nome: 'Colaborador',
      email: `${cpf}@exemplo.test`,
      vinculos: enriquecer([
        { empresa: '3', nomeFilial: 'Tres', departamento: 'Operacoes', cargo: 'Supervisor' },
      ]),
    });

    await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });

    rows = await concessoes(cpf);
    expect(rows.some((row) => row.papel === 'CargoAntigo')).toBe(false);
    expect(rows.some((row) => row.papel === 'ManualFixo' && row.origem === 'MANUAL')).toBe(true);

    const revogados = await audit.list({ event: 'concessao_automatica_removida', limit: 500 });
    expect(revogados.some((evento) => evento.details.papel === 'CargoAntigo')).toBe(true);

    await request(app).delete(`/api/v1/regras/${regra.body.id}`).set(autenticado(adminToken));
  });

  it('escopa cada concessão automática à sua Filial', async () => {
    const papel = await criarPapel({ nome: 'MultiFilial', permissoes: ['documentos'] });

    await request(app)
      .post('/api/v1/regras')
      .set(autenticado(adminToken))
      .send({ departamentoId: depId('Professor'), cargoId: cargoId('Docente'), papeis: [papel.id] });

    const { cpf } = await usuarioComVinculos([
      { empresa: '4', nomeFilial: 'Quatro', departamento: 'Professor', cargo: 'Docente' },
      { empresa: '5', nomeFilial: 'Cinco', departamento: 'Professor', cargo: 'Docente' },
    ]);

    const rows = await concessoes(cpf);
    const filiais = rows
      .filter((row) => row.papel === 'MultiFilial')
      .map((row) => row.filial)
      .sort();
    expect(filiais).toEqual(['4', '5']);
  });

  it('aceita Cargo novo do Alterdata sem sincronização prévia', async () => {
    alterdata.setCargos([
      ...CARGOS,
      { idfuncao: 'C-NOVO', cdchamada: '000099', nome: 'Cargo Novo' },
    ]);

    const res = await request(app)
      .post('/api/v1/regras')
      .set(autenticado(adminToken))
      .send({ departamentoId: depId('TI'), cargoId: 'C-NOVO', papeis: [] });

    expect(res.status).toBe(201);
    expect(res.body.cargo).toMatchObject({
      id: 'C-NOVO',
      codigo: '000099',
      nome: 'Cargo Novo',
    });
  });
});
