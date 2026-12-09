const { AppError } = require('./errors');
const { asyncHandler } = require('./asyncHandler');
const { verifyAccessToken } = require('../auth/accessToken');

const SESSAO_INVALIDA = 'Sessão inválida ou expirada.';

function createAuthenticate({ database, config }) {
  return asyncHandler(async (req, res, next) => {
    const header = req.get('authorization') || '';
    const [scheme, token] = header.split(' ');

    if (scheme !== 'Bearer' || !token) {
      throw new AppError(401, 'NAO_AUTENTICADO', 'Autenticação necessária.');
    }

    let claims;
    try {
      claims = verifyAccessToken(token, config);
    } catch (err) {
      throw new AppError(401, 'SESSAO_INVALIDA', SESSAO_INVALIDA);
    }

    const [rows] = await database.query(
      'SELECT id, cpf, ativo, session_version FROM usuarios WHERE id = $1',
      { bind: [claims.sub] },
    );
    const usuario = rows[0];

    if (!usuario || !usuario.ativo || usuario.session_version !== claims.ver) {
      throw new AppError(401, 'SESSAO_INVALIDA', SESSAO_INVALIDA);
    }

    req.usuario = {
      id: usuario.id,
      cpf: usuario.cpf,
      filial: claims.filial || null,
      sessionVersion: usuario.session_version,
    };
    next();
  });
}

module.exports = { createAuthenticate };
