const { AppError } = require('../middleware/errors');
const { ehAniversarioHoje } = require('../lib/datas');

function createColaboradorService({ database, alterdata, regras, referencias, config }) {
  async function revogarAcesso(usuarioId) {
    await database.query('UPDATE usuarios SET session_version = session_version + 1 WHERE id = $1', {
      bind: [usuarioId],
    });
    await database.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE usuario_id = $1 AND revoked_at IS NULL',
      { bind: [usuarioId] },
    );
  }

  async function colaboradorAtivo(usuario) {
    const colaborador = await alterdata.findColaboradorByCpf(usuario.cpf);
    if (!colaborador) {
      await revogarAcesso(usuario.id);
      throw new AppError(403, 'ACESSO_ENCERRADO', 'Seu vínculo não está mais ativo.');
    }
    return colaborador;
  }

  function encontrarVinculo(colaborador, empresa) {
    return colaborador.vinculos.find((vinculo) => vinculo.empresa === String(empresa).trim()) || null;
  }

  function filialDoVinculo(vinculo) {
    return { codigo: vinculo.empresa, nome: vinculo.nomeFilial };
  }

  function cargoDoVinculo(vinculo) {
    return {
      id: vinculo.cargoId || null,
      codigo: vinculo.cargoCodigo || null,
      nome: vinculo.cargoNome || '',
    };
  }

  async function departamentoDoVinculo(vinculo) {
    const departamento = await referencias.mapearVinculo(vinculo);
    if (departamento) {
      return { id: departamento.id, nome: departamento.nome };
    }
    return { id: null, nome: vinculo.departamentoNome || '' };
  }

  async function listarVinculos(usuario) {
    const colaborador = await colaboradorAtivo(usuario);

    const vinculos = [];
    for (const vinculo of colaborador.vinculos) {
      vinculos.push({
        empresa: vinculo.empresa,
        nomeFilial: vinculo.nomeFilial,
        cargo: cargoDoVinculo(vinculo),
        departamento: await departamentoDoVinculo(vinculo),
        admissao: vinculo.admissao,
      });
    }

    return { vinculos };
  }

  async function escolherFilial({ usuario, empresa, refreshToken }) {
    const colaborador = await colaboradorAtivo(usuario);
    const vinculo = encontrarVinculo(colaborador, empresa);

    if (!vinculo) {
      throw new AppError(403, 'FILIAL_NAO_VINCULADA', 'Você não atua nesta Filial.');
    }

    // Papéis automáticos recalculados para a Filial escolhida.
    await regras.recalcular({ usuario, colaborador, filial: vinculo.empresa });

    if (typeof refreshToken === 'string' && refreshToken.length > 0) {
      const { hashToken } = require('../auth/tokens');
      await database.query(
        'UPDATE refresh_tokens SET filial = $1 WHERE token_hash = $2 AND revoked_at IS NULL',
        { bind: [vinculo.empresa, hashToken(refreshToken)] },
      );
    }

    const { signAccessToken } = require('../auth/accessToken');
    return {
      accessToken: signAccessToken(
        { usuarioId: usuario.id, sessionVersion: usuario.sessionVersion, filial: vinculo.empresa },
        config,
      ),
      tokenType: 'Bearer',
      expiresIn: config.accessTokenTtlMinutes * 60,
      filial: filialDoVinculo(vinculo),
    };
  }

  async function dadosFuncionais(usuario) {
    if (!usuario.filial) {
      throw new AppError(409, 'FILIAL_NAO_ESCOLHIDA', 'Escolha uma Filial para continuar.');
    }

    const colaborador = await colaboradorAtivo(usuario);
    const vinculo = encontrarVinculo(colaborador, usuario.filial);

    if (!vinculo) {
      throw new AppError(403, 'FILIAL_NAO_VINCULADA', 'Você não atua nesta Filial.');
    }

    return {
      nome: colaborador.nome,
      cargo: cargoDoVinculo(vinculo),
      departamento: await departamentoDoVinculo(vinculo),
      filial: filialDoVinculo(vinculo),
      admissao: vinculo.admissao,
      aniversarioHoje: ehAniversarioHoje(colaborador.nascimento),
    };
  }

  return { listarVinculos, escolherFilial, dadosFuncionais };
}

module.exports = { createColaboradorService };
