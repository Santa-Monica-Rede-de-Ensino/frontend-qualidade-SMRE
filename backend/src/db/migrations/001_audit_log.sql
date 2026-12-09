-- Registro de auditoria append-only.
-- Eventos são apenas inseridos; UPDATE e DELETE são bloqueados por trigger.

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  event text NOT NULL,
  actor text,
  filial text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip inet,
  user_agent text
);

CREATE INDEX audit_log_occurred_at_idx ON audit_log (occurred_at DESC);
CREATE INDEX audit_log_event_idx ON audit_log (event);

CREATE FUNCTION audit_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log é append-only: % não permitido', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_append_only_trigger
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW
  EXECUTE FUNCTION audit_log_append_only();
