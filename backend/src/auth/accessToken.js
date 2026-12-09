const jwt = require('jsonwebtoken');

function signAccessToken({ usuarioId, sessionVersion, filial = null }, config) {
  return jwt.sign({ ver: sessionVersion, filial }, config.jwtSecret, {
    subject: String(usuarioId),
    issuer: 'portal-colaborador',
    expiresIn: config.accessTokenTtlMinutes * 60,
  });
}

function verifyAccessToken(token, config) {
  return jwt.verify(token, config.jwtSecret, { issuer: 'portal-colaborador' });
}

module.exports = { signAccessToken, verifyAccessToken };
