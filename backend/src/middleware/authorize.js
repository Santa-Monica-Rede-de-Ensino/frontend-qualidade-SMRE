const { AppError } = require('./errors');
const { asyncHandler } = require('./asyncHandler');
const { loadEffectivePermissions } = require('../auth/permissions');

// Verifica a Permissão no servidor. Não depende do método nem do caminho HTTP.
function requirePermission(permission, { database }) {
  return asyncHandler(async (req, res, next) => {
    const usuario = req.usuario;

    if (!usuario) {
      throw new AppError(401, 'NAO_AUTENTICADO', 'Autenticação necessária.');
    }

    const permissoes = await loadEffectivePermissions(database, {
      usuarioId: usuario.id,
      filial: usuario.filial,
    });

    if (!permissoes.has(permission)) {
      throw new AppError(403, 'SEM_PERMISSAO', 'Você não tem permissão para acessar este recurso.');
    }

    next();
  });
}

// Exige que o Usuario tenha o Papel Administrativo (Concessão existente).
function requireAdministrativo({ database }) {
  return asyncHandler(async (req, res, next) => {
    const usuario = req.usuario;
    if (!usuario) {
      throw new AppError(401, 'NAO_AUTENTICADO', 'Autenticação necessária.');
    }

    const [rows] = await database.query(
      `SELECT 1
         FROM concessoes c
         JOIN papeis p ON p.id = c.papel_id
        WHERE c.usuario_id = $1 AND p.administrativo
        LIMIT 1`,
      { bind: [usuario.id] },
    );

    if (rows.length === 0) {
      throw new AppError(
        403,
        'SEM_PERMISSAO',
        'Acesso restrito ao Papel Administrativo.',
      );
    }

    next();
  });
}

module.exports = { requirePermission, requireAdministrativo };
