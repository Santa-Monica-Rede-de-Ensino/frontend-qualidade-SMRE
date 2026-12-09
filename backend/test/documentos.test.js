const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth/passwords');
const { createBootstrapAdminService } = require('../src/services/bootstrapAdmin');
const { createReferenciasService } = require('../src/services/referencias');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const SENHA = 'senha-de-teste-bem-longa';

const DEPARTAMENTOS = [
  { iddepartamento: 'D-TI', nome: 'TI', idempresa: '1' },
  { iddepartamento: 'D-RH', nome: 'RH', idempresa: '1' },
  { iddepartamento: 'D-FIN', nome: 'Financeiro', idempresa: '1' },
];
const CARGOS = [
  { idfuncao: 'C-ANA', cdchamada: '000001', nome: 'Analista' },
  { idfuncao: 'C-ADM', cdchamada: '000002', nome: 'Administrador' },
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

const PDF = {
  buffer: Buffer.from('%PDF-1.4\nconteudo do documento'),
  filename: 'manual.pdf',
  contentType: 'application/pdf',
};
const PNG = {
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
  filename: 'imagem.png',
  contentType: 'image/png',
};
const DOCX = {
  buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]),
  filename: 'relatorio.docx',
  contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

describe('documentos com versões e ACL', () => {
  let app;
  let database;
  let audit;
  let bootstrap;
  let alterdata;
  let adminToken;
  let adminId;
  let adminCpf;
  let depId;

  beforeAll(async () => {
    alterdata = createFakeAlterdata();
    alterdata.setCargos(CARGOS);
    alterdata.setDepartamentosOrigem(DEPARTAMENTOS);
    alterdata.setFiliais([
      { codigo: '1', nome: 'Um' },
      { codigo: '2', nome: 'Dois' },
    ]);

    app = createApp({ alterdata });
    database = app.locals.database;
    audit = app.locals.audit;
    bootstrap = createBootstrapAdminService({ database });

    adminCpf = randomCpf();
    alterdata.setColaborador(adminCpf, {
      nome: 'Admin',
      email: `${adminCpf}@exemplo.test`,
      vinculos: enriquecer([
        { empresa: '1', nomeFilial: 'Um', departamento: 'TI', cargo: 'Administrador' },
      ]),
    });
    await bootstrap.bootstrapAdmin({ cpf: adminCpf });
    const hash = await hashPassword(SENHA);
    await database.query('UPDATE usuarios SET senha_hash = $1 WHERE cpf = $2', {
      bind: [hash, adminCpf],
    });
    const [rows] = await database.query('SELECT id FROM usuarios WHERE cpf = $1', {
      bind: [adminCpf],
    });
    adminId = rows[0].id;
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ cpf: adminCpf, senha: SENHA });
    adminToken = login.body.accessToken;

    const referencias = createReferenciasService({ database, alterdata });
    await referencias.sincronizarTudo();

    const refs = await request(app)
      .get('/api/v1/referencias')
      .set(autenticado(adminToken));
    expect(refs.status).toBe(200);
    const porNome = new Map(refs.body.departamentos.map((d) => [d.nome, d.id]));
    depId = (nome) => porNome.get(nome);
  });

  afterAll(async () => {
    await database.close();
  });

  function autenticado(token) {
    return { Authorization: `Bearer ${token}` };
  }

  async function criarPapel({ nome, permissoes }) {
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
    return { usuario, cpf };
  }

  async function login(cpf) {
    const res = await request(app).post('/api/v1/auth/login').send({ cpf, senha: SENHA });
    return res.body.accessToken;
  }

  async function escolherFilial(token, empresa) {
    const res = await request(app)
      .post('/api/v1/colaborador/filial')
      .set(autenticado(token))
      .send({ empresa });
    return res.body.accessToken;
  }

  function publicarRequest(token, campos, arquivo) {
    let req = request(app).post('/api/v1/documentos').set(autenticado(token));
    for (const [campo, valor] of Object.entries(campos)) {
      req = req.field(campo, valor);
    }
    return req.attach('arquivo', arquivo.buffer, {
      filename: arquivo.filename,
      contentType: arquivo.contentType,
    });
  }

  function novaVersaoRequest(token, documentoId, arquivo) {
    return request(app)
      .post(`/api/v1/documentos/${documentoId}/versoes`)
      .set(autenticado(token))
      .attach('arquivo', arquivo.buffer, {
        filename: arquivo.filename,
        contentType: arquivo.contentType,
      });
  }

  async function publicar({ titulo, departamento, filial, arquivo = PDF }) {
    const res = await publicarRequest(
      adminToken,
      { titulo, departamentoId: depId(departamento), filial },
      arquivo,
    );
    expect(res.status).toBe(201);
    return res.body;
  }

  it('publica documento com versão imutável e aceita novos tipos permitidos', async () => {
    const documento = await publicar({
      titulo: 'Política de Férias',
      departamento: 'RH',
      filial: '1',
      arquivo: DOCX,
    });

    expect(documento.versaoAtual).toBe(1);
    expect(documento.contentType).toBe(DOCX.contentType);
    expect(documento.sizeBytes).toBe(DOCX.buffer.length);
    expect(documento.departamento.nome).toBe('RH');

    const eventos = await audit.list({ event: 'documento_publicado', limit: 200 });
    expect(eventos.some((e) => e.details.documentoId === documento.id)).toBe(true);
  });

  it('rejeita tipo não permitido, tamanho acima de 20 MB e conteúdo falsificado', async () => {
    const tipoRuim = await publicarRequest(
      adminToken,
      { titulo: 'X', departamentoId: depId('TI'), filial: '1' },
      { buffer: Buffer.from('texto'), filename: 'a.txt', contentType: 'text/plain' },
    );
    expect(tipoRuim.status).toBe(400);
    expect(tipoRuim.body.error.code).toBe('TIPO_NAO_PERMITIDO');

    const grande = Buffer.alloc(20 * 1024 * 1024 + 10, 0x25);
    const acima = await publicarRequest(
      adminToken,
      { titulo: 'Grande', departamentoId: depId('TI'), filial: '1' },
      { buffer: grande, filename: 'grande.pdf', contentType: 'application/pdf' },
    );
    expect(acima.status).toBe(400);
    expect(acima.body.error.code).toBe('ARQUIVO_MUITO_GRANDE');

    const falsificado = await publicarRequest(
      adminToken,
      { titulo: 'Falso', departamentoId: depId('TI'), filial: '1' },
      { buffer: Buffer.from('nao sou pdf'), filename: 'falso.pdf', contentType: 'application/pdf' },
    );
    expect(falsificado.status).toBe(400);
    expect(falsificado.body.error.code).toBe('ARQUIVO_INVALIDO');
  });

  it('publica nova versão, move o ponteiro e mantém o histórico imutável', async () => {
    const documento = await publicar({
      titulo: 'Procedimento',
      departamento: 'TI',
      filial: '1',
    });

    const nova = await novaVersaoRequest(adminToken, documento.id, PNG);
    expect(nova.status).toBe(201);
    expect(nova.body.versaoAtual).toBe(2);
    expect(nova.body.contentType).toBe(PNG.contentType);

    const historico = await request(app)
      .get(`/api/v1/documentos/${documento.id}/versoes`)
      .set(autenticado(adminToken));
    expect(historico.status).toBe(200);
    expect(historico.body.versoes.map((v) => v.versao)).toEqual([2, 1]);
    expect(historico.body.versoes[0]).toMatchObject({
      contentType: expect.any(String),
      sizeBytes: expect.any(Number),
      createdAt: expect.any(String),
    });

    await expect(
      database.query('UPDATE documento_versoes SET filename = $1 WHERE documento_id = $2', {
        bind: ['adulterado.pdf', documento.id],
      }),
    ).rejects.toThrow(/imutável/);

    const eventos = await audit.list({ event: 'documento_versao_publicada', limit: 200 });
    expect(
      eventos.some(
        (e) => Number(e.details.documentoId) === Number(documento.id) && e.details.versao === 2,
      ),
    ).toBe(true);
  });

  it('exige Papel Administrativo para publicar e consultar histórico', async () => {
    const papel = await criarPapel({ nome: 'DocsPublicador', permissoes: ['documentos'] });
    const { usuario, cpf } = await usuarioComVinculos([
      { empresa: '1', nomeFilial: 'Um', departamento: 'TI', cargo: 'Analista' },
    ]);
    await request(app)
      .post(`/api/v1/usuarios/${usuario.id}/concessoes/manuais`)
      .set(autenticado(adminToken))
      .send({ papelId: papel.id });

    const token = await login(cpf);

    const publicacao = await publicarRequest(token, { titulo: 'T', departamentoId: depId('TI'), filial: '1' }, PDF);
    expect(publicacao.status).toBe(403);

    const documento = await publicar({ titulo: 'Hist', departamento: 'TI', filial: '1' });
    const historico = await request(app)
      .get(`/api/v1/documentos/${documento.id}/versoes`)
      .set(autenticado(token));
    expect(historico.status).toBe(403);
  });

  it('lista e baixa apenas documentos compatíveis com Filial e Departamento', async () => {
    const papel = await criarPapel({ nome: 'LeitorDocumentos', permissoes: ['documentos'] });

    const tiFilial1 = await usuarioComVinculos([
      { empresa: '1', nomeFilial: 'Um', departamento: 'TI', cargo: 'Analista' },
    ]);
    const rhFilial1 = await usuarioComVinculos([
      { empresa: '1', nomeFilial: 'Um', departamento: 'RH', cargo: 'Analista' },
    ]);
    const tiFilial2 = await usuarioComVinculos([
      { empresa: '2', nomeFilial: 'Dois', departamento: 'TI', cargo: 'Analista' },
    ]);

    for (const alvo of [tiFilial1, rhFilial1, tiFilial2]) {
      await request(app)
        .post(`/api/v1/usuarios/${alvo.usuario.id}/concessoes/manuais`)
        .set(autenticado(adminToken))
        .send({ papelId: papel.id });
    }

    const docTi1 = await publicar({ titulo: 'TI Um', departamento: 'TI', filial: '1' });
    await publicar({ titulo: 'RH Um', departamento: 'RH', filial: '1' });
    const docTi2 = await publicar({ titulo: 'TI Dois', departamento: 'TI', filial: '2' });

    const tokenTi1 = await escolherFilial(await login(tiFilial1.cpf), '1');
    const listaTi1 = await request(app).get('/api/v1/documentos').set(autenticado(tokenTi1));
    expect(listaTi1.status).toBe(200);
    expect(listaTi1.body.documentos.map((d) => d.titulo)).toContain('TI Um');
    expect(listaTi1.body.documentos.map((d) => d.titulo)).not.toContain('RH Um');
    expect(listaTi1.body.documentos.map((d) => d.titulo)).not.toContain('TI Dois');

    const downloadOk = await request(app)
      .get(`/api/v1/documentos/${docTi1.id}/download`)
      .set(autenticado(tokenTi1));
    expect(downloadOk.status).toBe(200);
    expect(downloadOk.headers['content-type']).toMatch(/application\/pdf/);
    expect(downloadOk.body).toEqual(PDF.buffer);

    const rhDocs = await publicar({ titulo: 'RH Outro', departamento: 'RH', filial: '1' });
    const negadoDepto = await request(app)
      .get(`/api/v1/documentos/${rhDocs.id}/download`)
      .set(autenticado(tokenTi1));
    expect(negadoDepto.status).toBe(403);
    expect(negadoDepto.body.error.code).toBe('DOCUMENTO_NEGADO');

    const tokenTi2 = await escolherFilial(await login(tiFilial2.cpf), '2');
    const listaTi2 = await request(app).get('/api/v1/documentos').set(autenticado(tokenTi2));
    expect(listaTi2.body.documentos.map((d) => d.titulo)).toContain('TI Dois');
    expect(listaTi2.body.documentos.map((d) => d.titulo)).not.toContain('TI Um');

    const negadoFilial = await request(app)
      .get(`/api/v1/documentos/${docTi2.id}/download`)
      .set(autenticado(tokenTi1));
    expect(negadoFilial.status).toBe(403);

    const baixados = await audit.list({ event: 'documento_baixado', limit: 200 });
    expect(
      baixados.some((e) => Number(e.details.documentoId) === Number(docTi1.id)),
    ).toBe(true);
  });

  it('nega listagem a Usuario sem a Permissão documentos', async () => {
    const { cpf } = await usuarioComVinculos([
      { empresa: '1', nomeFilial: 'Um', departamento: 'TI', cargo: 'Analista' },
    ]);
    const token = await escolherFilial(await login(cpf), '1');

    const res = await request(app).get('/api/v1/documentos').set(autenticado(token));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('SEM_PERMISSAO');
  });

  it('Administrador lista todos os documentos da Filial escolhida', async () => {
    const documento = await publicar({ titulo: 'Visao Admin', departamento: 'Financeiro', filial: '1' });
    const token = await escolherFilial(adminToken, '1');

    const res = await request(app).get('/api/v1/documentos').set(autenticado(token));
    expect(res.status).toBe(200);
    expect(res.body.documentos.map((d) => d.id)).toContain(documento.id);

    const download = await request(app)
      .get(`/api/v1/documentos/${documento.id}/download`)
      .set(autenticado(token));
    expect(download.status).toBe(200);

    expect(adminId).toBeTruthy();
  });
});
