-- LGPD: permite a purga controlada da auditoria de um Usuario apagado e
-- remove as FKs de autoria de documentos (autores ficam apenas como id,
-- preservando as versões imutáveis quando o Usuario é excluído).

CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND (
    current_setting('portal.audit_retention', true) = 'on'
    OR current_setting('portal.audit_lgpd', true) = 'on'
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_log é append-only: % não permitido', TG_OP;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE documentos DROP CONSTRAINT IF EXISTS documentos_created_by_fkey;
ALTER TABLE documento_versoes DROP CONSTRAINT IF EXISTS documento_versoes_created_by_fkey;
