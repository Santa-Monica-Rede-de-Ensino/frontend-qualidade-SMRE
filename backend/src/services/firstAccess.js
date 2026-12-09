const { AppError } = require('../middleware/errors');
const { normalizeCpf, isValidCpfFormat, maskCpf } = require('../lib/cpf');
const { isValidEmail } = require('../lib/email');
const { GENERIC_ACCESS_MESSAGE } = require('../lib/messages');
const { validatePassword } = require('../auth/passwordPolicy');
const { hashPassword } = require('../auth/passwords');
const { createAccessLink, expireAccessLink, consumeAccessLink } = require('./accessLinks');

const PURPOSE = 'PRIMEIRO_ACESSO';

function createFirstAccessService({ database, alterdata, mailer, audit, config, now = () => new Date() }) {
  function buildLink(token) {
    const base = config.appBaseUrl.replace(/\/$/, '');
    return `${base}/primeiro-acesso?token=${encodeURIComponent(token)}`;
  }

  async function registerBlocked(cpf, motivo, { ip, userAgent } = {}) {
    await audit.record('primeiro_acesso_bloqueado', {
      actor: maskCpf(cpf),
      details: { motivo },
      ip,
      userAgent,
    });
  }

  async function requestFirstAccess({ cpf: rawCpf, ip, userAgent } = {}) {
    const cpf = normalizeCpf(rawCpf);

    if (!isValidCpfFormat(cpf)) {
      await registerBlocked(cpf, 'CPF_INVALIDO', { ip, userAgent });
      return { message: GENERIC_ACCESS_MESSAGE };
    }

    const colaborador = await alterdata.findColaboradorByCpf(cpf);
    if (!colaborador) {
      await registerBlocked(cpf, 'CPF_NAO_ENCONTRADO', { ip, userAgent });
      return { message: GENERIC_ACCESS_MESSAGE };
    }

    const email = (colaborador.email || '').trim();
    if (!email) {
      await registerBlocked(cpf, 'EMAIL_AUSENTE', { ip, userAgent });
      return { message: GENERIC_ACCESS_MESSAGE };
    }

    if (!isValidEmail(email)) {
      await registerBlocked(cpf, 'EMAIL_INVALIDO', { ip, userAgent });
      return { message: GENERIC_ACCESS_MESSAGE };
    }

    if (await alterdata.emailSharedWithOtherCpf(email, cpf)) {
      await registerBlocked(cpf, 'EMAIL_COMPARTILHADO', { ip, userAgent });
      return { message: GENERIC_ACCESS_MESSAGE };
    }

    const [usuarios] = await database.query('SELECT id, senha_hash FROM usuarios WHERE cpf = $1', {
      bind: [cpf],
    });

    if (usuarios.length > 0 && usuarios[0].senha_hash) {
      await audit.record('primeiro_acesso_ignorado', {
        actor: maskCpf(cpf),
        details: { motivo: 'USUARIO_JA_CADASTRADO' },
        ip,
        userAgent,
      });
      return { message: GENERIC_ACCESS_MESSAGE };
    }

    const { token } = await createAccessLink({ database, config, cpf, purpose: PURPOSE, now });

    try {
      await mailer.sendAccessLink({ to: email, nome: colaborador.nome, link: buildLink(token) });
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', code: 'EMAIL_ENVIO_FALHOU', message: err.message }));
      await expireAccessLink({ database, token });
      await audit.record('primeiro_acesso_bloqueado', {
        actor: maskCpf(cpf),
        details: { motivo: 'EMAIL_ENVIO_FALHOU' },
        ip,
        userAgent,
      });
      throw new AppError(503, 'EMAIL_ENVIO_FALHOU', 'Não foi possível enviar o link agora. Tente novamente em instantes.');
    }

    await audit.record('primeiro_acesso_solicitado', {
      actor: maskCpf(cpf),
      details: { resultado: 'ENVIADO' },
      ip,
      userAgent,
    });

    return { message: GENERIC_ACCESS_MESSAGE };
  }

  async function setPassword({ token, password, ip, userAgent } = {}) {
    if (typeof token !== 'string' || token.length === 0) {
      throw new AppError(400, 'LINK_INVALIDO', 'Link inválido ou expirado.');
    }

    validatePassword(password);
    const senhaHash = await hashPassword(password);

    const cpf = await database.transaction(async (transaction) => {
      const linkCpf = await consumeAccessLink({ database, token, purpose: PURPOSE, transaction });

      const [usuarios] = await database.query(
        `INSERT INTO usuarios (cpf, senha_hash)
         VALUES ($1, $2)
         ON CONFLICT (cpf) DO UPDATE
           SET senha_hash = EXCLUDED.senha_hash,
               updated_at = now()
           WHERE usuarios.senha_hash IS NULL
         RETURNING id`,
        { bind: [linkCpf, senhaHash], transaction },
      );

      if (usuarios.length === 0) {
        throw new AppError(409, 'SENHA_JA_DEFINIDA', 'A senha já foi definida. Use a recuperação de senha.');
      }

      return linkCpf;
    });

    await audit.record('senha_definida', {
      actor: maskCpf(cpf),
      details: { origem: PURPOSE },
      ip,
      userAgent,
    });

    return { message: 'Senha definida. Faça login.' };
  }

  return { requestFirstAccess, setPassword };
}

module.exports = { createFirstAccessService };
