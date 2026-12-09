const { AppError } = require('../middleware/errors');
const { generateToken, hashToken } = require('../auth/tokens');

async function createAccessLink({ database, config, cpf, purpose, now = () => new Date() }) {
  const token = generateToken();
  const expiresAt = new Date(now().getTime() + config.accessLinkTtlMinutes * 60 * 1000);

  await database.query(
    `UPDATE access_links
        SET expires_at = now()
      WHERE cpf = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()`,
    { bind: [cpf, purpose] },
  );

  await database.query(
    `INSERT INTO access_links (cpf, purpose, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    { bind: [cpf, purpose, hashToken(token), expiresAt] },
  );

  return { token, expiresAt };
}

async function expireAccessLink({ database, token }) {
  await database.query('UPDATE access_links SET expires_at = now() WHERE token_hash = $1', {
    bind: [hashToken(token)],
  });
}

async function consumeAccessLink({ database, token, purpose, transaction }) {
  const [links] = await database.query(
    `UPDATE access_links
        SET used_at = now()
      WHERE token_hash = $1
        AND purpose = $2
        AND used_at IS NULL
        AND expires_at > now()
      RETURNING cpf`,
    { bind: [hashToken(token), purpose], transaction },
  );

  if (links.length === 0) {
    throw new AppError(400, 'LINK_INVALIDO', 'Link inválido ou expirado.');
  }

  return links[0].cpf;
}

module.exports = { createAccessLink, expireAccessLink, consumeAccessLink };
