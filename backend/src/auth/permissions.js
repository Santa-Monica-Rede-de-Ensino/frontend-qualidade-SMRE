// Recursos iniciais do Portal. Cada um vira uma Permissão binária.
const CORE_PERMISSIONS = [
  'colaboradores',
  'documentos',
  'usuarios',
  'papeis',
  'permissoes',
  'auditoria',
];

async function loadEffectivePermissions(database, { usuarioId, filial = null }) {
  const [rows] = await database.query(
    `SELECT DISTINCT p.nome
       FROM concessoes c
       JOIN papel_permissoes pp ON pp.papel_id = c.papel_id
       JOIN permissoes p ON p.id = pp.permissao_id
      WHERE c.usuario_id = $1
        AND (
          c.origem = 'MANUAL'
          OR (c.origem = 'AUTOMATICA' AND c.filial = $2)
        )`,
    { bind: [usuarioId, filial] },
  );

  return new Set(rows.map((row) => row.nome));
}

module.exports = { CORE_PERMISSIONS, loadEffectivePermissions };
