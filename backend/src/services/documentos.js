const { AppError } = require('../middleware/errors');
const { maskCpf } = require('../lib/cpf');
const { validarArquivo } = require('../lib/fileTypes');

function texto(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function nomeSeguro(originalname, ext) {
  const base = texto(originalname)
    .replace(/[\\/]/g, '')
    .replace(/["\r\n]/g, '')
    .slice(0, 200);
  return base || `documento.${ext}`;
}

function metaDocumento(row) {
  return {
    id: row.id,
    titulo: row.titulo,
    departamento: { id: row.departamento_id, nome: row.departamento_nome },
    filial: row.filial,
    versaoAtual: row.versao,
    filename: row.filename,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createDocumentosService({ database, alterdata, referencias, audit }) {
  function ator(usuario) {
    return usuario && usuario.cpf ? maskCpf(usuario.cpf) : null;
  }

  async function ehAdministrativo(usuarioId) {
    const [rows] = await database.query(
      `SELECT 1
         FROM concessoes c
         JOIN papeis p ON p.id = c.papel_id
        WHERE c.usuario_id = $1 AND p.administrativo
        LIMIT 1`,
      { bind: [usuarioId] },
    );
    return rows.length > 0;
  }

  async function colaboradorAtivo(usuario) {
    const colaborador = await alterdata.findColaboradorByCpf(usuario.cpf);
    if (!colaborador) {
      throw new AppError(403, 'ACESSO_ENCERRADO', 'Seu vínculo não está mais ativo.');
    }
    return colaborador;
  }

  function vinculoNaFilial(colaborador, filial) {
    return colaborador.vinculos.find((vinculo) => String(vinculo.empresa) === String(filial)) || null;
  }

  const selectDocumento = `SELECT d.id, d.titulo, d.departamento_id, dep.nome AS departamento_nome,
                                  d.filial, d.current_version_id, d.created_at, d.updated_at,
                                  v.versao, v.filename, v.content_type, v.size_bytes
                             FROM documentos d
                             JOIN departamentos dep ON dep.id = d.departamento_id
                             JOIN documento_versoes v ON v.id = d.current_version_id`;

  async function obterDocumento(id) {
    const [rows] = await database.query(`${selectDocumento} WHERE d.id = $1`, { bind: [id] });

    if (rows.length === 0) {
      throw new AppError(404, 'DOCUMENTO_NAO_ENCONTRADO', 'Documento não encontrado.');
    }

    return metaDocumento(rows[0]);
  }

  async function publicar({ titulo, departamentoId, filial, arquivo } = {}, usuario) {
    const tituloLimpo = texto(titulo);
    const filialLimpa = texto(filial);
    const idDepartamento = Number(departamentoId);

    if (!tituloLimpo || !filialLimpa || !Number.isInteger(idDepartamento) || idDepartamento <= 0) {
      throw new AppError(400, 'DADOS_INVALIDOS', 'Informe título, Departamento e Filial.');
    }

    const departamento = await referencias.obterDepartamento(idDepartamento);
    const meta = validarArquivo(arquivo);
    const filename = nomeSeguro(arquivo.originalname, meta.ext);

    const id = await database.transaction(async (transaction) => {
      const [documento] = await database.query(
        `INSERT INTO documentos (titulo, departamento_id, filial, created_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        { bind: [tituloLimpo, departamento.id, filialLimpa, usuario.id], transaction },
      );
      const documentoId = documento[0].id;

      const [versao] = await database.query(
        `INSERT INTO documento_versoes
           (documento_id, versao, filename, content_type, size_bytes, bytes, created_by)
         VALUES ($1, 1, $2, $3, $4, $5, $6)
         RETURNING id`,
        {
          bind: [
            documentoId,
            filename,
            meta.contentType,
            arquivo.buffer.length,
            arquivo.buffer,
            usuario.id,
          ],
          transaction,
        },
      );

      await database.query(
        'UPDATE documentos SET current_version_id = $1, updated_at = now() WHERE id = $2',
        { bind: [versao[0].id, documentoId], transaction },
      );

      await audit.record('documento_publicado', {
        actor: ator(usuario),
        filial: filialLimpa,
        details: {
          documentoId,
          titulo: tituloLimpo,
          departamento: departamento.nome,
          versao: 1,
        },
        transaction,
      });

      return documentoId;
    });

    return obterDocumento(id);
  }

  async function novaVersao({ documentoId, arquivo } = {}, usuario) {
    const [docs] = await database.query(
      `SELECT d.id, d.titulo, d.filial, dep.nome AS departamento_nome
         FROM documentos d
         JOIN departamentos dep ON dep.id = d.departamento_id
        WHERE d.id = $1`,
      { bind: [documentoId] },
    );
    if (docs.length === 0) {
      throw new AppError(404, 'DOCUMENTO_NAO_ENCONTRADO', 'Documento não encontrado.');
    }
    const documento = docs[0];

    const meta = validarArquivo(arquivo);
    const filename = nomeSeguro(arquivo.originalname, meta.ext);

    await database.transaction(async (transaction) => {
      await database.query('SELECT id FROM documentos WHERE id = $1 FOR UPDATE', {
        bind: [documentoId],
        transaction,
      });

      const [proxima] = await database.query(
        `SELECT COALESCE(max(versao), 0) + 1 AS versao
           FROM documento_versoes
          WHERE documento_id = $1`,
        { bind: [documentoId], transaction },
      );
      const versao = proxima[0].versao;

      const [inserida] = await database.query(
        `INSERT INTO documento_versoes
           (documento_id, versao, filename, content_type, size_bytes, bytes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        {
          bind: [
            documentoId,
            versao,
            filename,
            meta.contentType,
            arquivo.buffer.length,
            arquivo.buffer,
            usuario.id,
          ],
          transaction,
        },
      );

      await database.query(
        'UPDATE documentos SET current_version_id = $1, updated_at = now() WHERE id = $2',
        { bind: [inserida[0].id, documentoId], transaction },
      );

      await audit.record('documento_versao_publicada', {
        actor: ator(usuario),
        filial: documento.filial,
        details: { documentoId, titulo: documento.titulo, versao },
        transaction,
      });
    });

    return obterDocumento(documentoId);
  }

  async function listar({ usuario } = {}) {
    const filial = usuario && usuario.filial;
    if (!filial) {
      throw new AppError(409, 'FILIAL_NAO_ESCOLHIDA', 'Escolha uma Filial para continuar.');
    }

    const admin = await ehAdministrativo(usuario.id);

    let departamentoId = null;
    if (!admin) {
      const colaborador = await colaboradorAtivo(usuario);
      const vinculo = vinculoNaFilial(colaborador, filial);
      if (!vinculo) {
        throw new AppError(403, 'FILIAL_NAO_VINCULADA', 'Você não atua nesta Filial.');
      }
      const departamento = await referencias.mapearVinculo(vinculo);
      if (!departamento) {
        return { documentos: [] };
      }
      departamentoId = departamento.id;
    }

    const [rows] = departamentoId
      ? await database.query(
          `${selectDocumento}
            WHERE d.filial = $1 AND d.departamento_id = $2
            ORDER BY d.titulo, d.id`,
          { bind: [String(filial), departamentoId] },
        )
      : await database.query(
          `${selectDocumento}
            WHERE d.filial = $1
            ORDER BY d.titulo, d.id`,
          { bind: [String(filial)] },
        );

    return { documentos: rows.map(metaDocumento) };
  }

  async function autorizarAcesso({ documento, usuario }) {
    const admin = await ehAdministrativo(usuario.id);
    if (admin) {
      return;
    }

    const filial = usuario.filial;
    if (!filial) {
      throw new AppError(409, 'FILIAL_NAO_ESCOLHIDA', 'Escolha uma Filial para continuar.');
    }
    if (String(filial) !== String(documento.filial)) {
      throw new AppError(403, 'DOCUMENTO_NEGADO', 'Você não tem acesso a este documento.');
    }

    const colaborador = await colaboradorAtivo(usuario);
    const vinculo = vinculoNaFilial(colaborador, documento.filial);
    if (!vinculo) {
      throw new AppError(403, 'DOCUMENTO_NEGADO', 'Você não tem acesso a este documento.');
    }

    const departamento = await referencias.mapearVinculo(vinculo);
    if (!departamento || Number(departamento.id) !== Number(documento.departamento_id)) {
      throw new AppError(403, 'DOCUMENTO_NEGADO', 'Você não tem acesso a este documento.');
    }
  }

  async function baixar({ documentoId, usuario } = {}) {
    const [rows] = await database.query(
      `SELECT d.id, d.titulo, d.departamento_id, dep.nome AS departamento_nome, d.filial,
              v.versao, v.filename, v.content_type, v.size_bytes, v.bytes
         FROM documentos d
         JOIN departamentos dep ON dep.id = d.departamento_id
         JOIN documento_versoes v ON v.id = d.current_version_id
        WHERE d.id = $1`,
      { bind: [documentoId] },
    );

    if (rows.length === 0) {
      throw new AppError(404, 'DOCUMENTO_NAO_ENCONTRADO', 'Documento não encontrado.');
    }
    const documento = rows[0];

    await autorizarAcesso({ documento, usuario });

    await audit.record('documento_baixado', {
      actor: ator(usuario),
      filial: documento.filial,
      details: {
        documentoId,
        versao: documento.versao,
        titulo: documento.titulo,
        departamento: documento.departamento_nome,
      },
    });

    return {
      filename: documento.filename,
      contentType: documento.content_type,
      bytes: documento.bytes,
      versao: documento.versao,
    };
  }

  async function historico({ documentoId } = {}) {
    const [docs] = await database.query('SELECT id FROM documentos WHERE id = $1', {
      bind: [documentoId],
    });
    if (docs.length === 0) {
      throw new AppError(404, 'DOCUMENTO_NAO_ENCONTRADO', 'Documento não encontrado.');
    }

    const [rows] = await database.query(
      `SELECT versao, filename, content_type, size_bytes, created_at
         FROM documento_versoes
        WHERE documento_id = $1
        ORDER BY versao DESC`,
      { bind: [documentoId] },
    );

    return {
      documentoId,
      versoes: rows.map((row) => ({
        versao: row.versao,
        filename: row.filename,
        contentType: row.content_type,
        sizeBytes: row.size_bytes,
        createdAt: row.created_at,
      })),
    };
  }

  return { publicar, novaVersao, listar, baixar, historico };
}

module.exports = { createDocumentosService };
