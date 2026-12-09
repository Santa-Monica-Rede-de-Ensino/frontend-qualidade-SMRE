const { AppError } = require('../middleware/errors');
const { normalizeCpf, isValidCpfFormat, maskCpf } = require('../lib/cpf');
const { verifyPassword } = require('../auth/passwords');
const { generateToken, hashToken } = require('../auth/tokens');
const { signAccessToken } = require('../auth/accessToken');

// Hash descartável usado para manter o tempo de resposta parecido quando o CPF não existe.
const DUMMY_HASH =
  'scrypt$16384$8$1$FOmChRmuHdS7DRavOmCCNA==$AjKVTvvWCNx3rLEcokAWlo7Pkevjv4lDilcn/zp2YZ37vFfJqkH6PyHTx8w5beJbaR4rM/UOqdNmYuAJmGg3pQ==';

const CREDENCIAIS_INVALIDAS = 'CPF ou senha inválidos.';
const SESSAO_INVALIDA = 'Sessão inválida ou expirada.';

function createAuthService({ database, alterdata, regras, audit, config, now = () => new Date() }) {
  function accessPayload(usuario, filial) {
    return {
      accessToken: signAccessToken(
        { usuarioId: usuario.id, sessionVersion: usuario.session_version, filial },
        config,
      ),
      tokenType: 'Bearer',
      expiresIn: config.accessTokenTtlMinutes * 60,
    };
  }

  async function createRefreshToken(usuario, filial, { transaction } = {}) {
    const token = generateToken();
    const expiresAt = new Date(now().getTime() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);

    await database.query(
      `INSERT INTO refresh_tokens (usuario_id, token_hash, session_version, expires_at, filial)
       VALUES ($1, $2, $3, $4, $5)`,
      { bind: [usuario.id, hashToken(token), usuario.session_version, expiresAt, filial], transaction },
    );

    return { refreshToken: token, refreshExpiresAt: expiresAt };
  }

  async function revogarSessoes(usuarioId, { transaction } = {}) {
    await database.query('UPDATE usuarios SET session_version = session_version + 1 WHERE id = $1', {
      bind: [usuarioId],
      transaction,
    });
    await database.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE usuario_id = $1 AND revoked_at IS NULL',
      { bind: [usuarioId], transaction },
    );
  }

  async function tooManyAttempts(cpf) {
    const [rows] = await database.query(
      `SELECT count(*)::int AS total
         FROM login_attempts
        WHERE cpf = $1
          AND occurred_at > now() - make_interval(mins => $2)`,
      { bind: [cpf, config.loginWindowMinutes] },
    );

    return rows[0].total >= config.loginMaxAttempts;
  }

  async function registerFailure(cpf, ip, motivo) {
    await database.query('INSERT INTO login_attempts (cpf, ip) VALUES ($1, $2)', {
      bind: [cpf, ip],
    });
    await audit.record('login_falha', {
      actor: maskCpf(cpf),
      details: { motivo },
      ip,
    });
  }

  async function login({ cpf: rawCpf, senha, ip } = {}) {
    const cpf = normalizeCpf(rawCpf);

    if (!isValidCpfFormat(cpf)) {
      await registerFailure(cpf, ip, 'CREDENCIAIS_INVALIDAS');
      throw new AppError(401, 'CREDENCIAIS_INVALIDAS', CREDENCIAIS_INVALIDAS);
    }

    if (await tooManyAttempts(cpf)) {
      throw new AppError(429, 'MUITAS_TENTATIVAS', 'Muitas tentativas de login. Tente novamente em alguns minutos.');
    }

    const [usuarios] = await database.query(
      'SELECT id, cpf, senha_hash, ativo, session_version FROM usuarios WHERE cpf = $1',
      { bind: [cpf] },
    );
    const usuario = usuarios[0] || null;
    const hash = usuario && usuario.senha_hash ? usuario.senha_hash : DUMMY_HASH;
    const senhaOk = await verifyPassword(typeof senha === 'string' ? senha : '', hash);

    if (!usuario || !usuario.senha_hash || !senhaOk || !usuario.ativo) {
      await registerFailure(cpf, ip, 'CREDENCIAIS_INVALIDAS');
      throw new AppError(401, 'CREDENCIAIS_INVALIDAS', CREDENCIAIS_INVALIDAS);
    }

    const colaborador = await alterdata.findColaboradorByCpf(cpf);
    if (!colaborador) {
      await revogarSessoes(usuario.id);
      await registerFailure(cpf, ip, 'VINCULO_ENCERRADO');
      throw new AppError(401, 'CREDENCIAIS_INVALIDAS', CREDENCIAIS_INVALIDAS);
    }

    // Papéis automáticos refletem Cargo/Departamento atuais a cada login.
    await regras.recalcular({
      usuario: { id: usuario.id, cpf: usuario.cpf },
      colaborador,
      filial: null,
    });

    const refresh = await createRefreshToken(usuario, null);
    await audit.record('login_sucesso', { actor: maskCpf(cpf), ip });

    return { ...accessPayload(usuario, null), ...refresh };
  }

  async function refresh({ refreshToken: token, ip } = {}) {
    if (typeof token !== 'string' || token.length === 0) {
      throw new AppError(401, 'SESSAO_INVALIDA', SESSAO_INVALIDA);
    }

    const tokenHash = hashToken(token);

    const [rows] = await database.query(
      `SELECT r.id AS refresh_id,
              r.expires_at,
              r.revoked_at,
              r.filial,
              r.session_version AS token_version,
              u.id,
              u.cpf,
              u.ativo,
              u.session_version
         FROM refresh_tokens r
         JOIN usuarios u ON u.id = r.usuario_id
        WHERE r.token_hash = $1`,
      { bind: [tokenHash] },
    );

    const registro = rows[0];
    const valido =
      registro &&
      !registro.revoked_at &&
      new Date(registro.expires_at) > now() &&
      registro.ativo &&
      registro.token_version === registro.session_version;

    if (!valido) {
      throw new AppError(401, 'SESSAO_INVALIDA', SESSAO_INVALIDA);
    }

    // Fonte oficial: sem vínculo ativo no Alterdata, a sessão é encerrada de vez.
    const colaborador = await alterdata.findColaboradorByCpf(registro.cpf);
    if (!colaborador) {
      await revogarSessoes(registro.id);
      throw new AppError(401, 'SESSAO_INVALIDA', SESSAO_INVALIDA);
    }

    const filialAindaValida =
      registro.filial && colaborador.vinculos.some((vinculo) => vinculo.empresa === registro.filial);
    const filial = filialAindaValida ? registro.filial : null;

    return database.transaction(async (transaction) => {
      const [rotacionado] = await database.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id',
        { bind: [registro.refresh_id], transaction },
      );

      if (rotacionado.length === 0) {
        throw new AppError(401, 'SESSAO_INVALIDA', SESSAO_INVALIDA);
      }

      const novo = await createRefreshToken(
        { id: registro.id, session_version: registro.session_version },
        filial,
        { transaction },
      );

      return { ...accessPayload(registro, filial), ...novo };
    });
  }

  async function logout({ refreshToken: token } = {}) {
    if (typeof token === 'string' && token.length > 0) {
      await database.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
        { bind: [hashToken(token)] },
      );
    }

    return { message: 'Sessão encerrada.' };
  }

  return { login, refresh, logout };
}

module.exports = { createAuthService, CREDENCIAIS_INVALIDAS, SESSAO_INVALIDA };
