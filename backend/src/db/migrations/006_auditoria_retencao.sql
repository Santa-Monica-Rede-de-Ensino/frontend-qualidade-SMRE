-- Retenção de 12 meses: o DELETE é liberado apenas quando a sessão sinaliza
-- explicitamente uma purga controlada. UPDATE continua sempre bloqueado.
CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('portal.audit_retention', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_log é append-only: % não permitido', TG_OP;
END;
$$ LANGUAGE plpgsql;
