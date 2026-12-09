ALTER TABLE usuarios ADD COLUMN session_version integer NOT NULL DEFAULT 1;

CREATE TABLE refresh_tokens (
  id bigserial PRIMARY KEY,
  usuario_id bigint NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  session_version integer NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX refresh_tokens_usuario_idx ON refresh_tokens (usuario_id);

CREATE TABLE login_attempts (
  id bigserial PRIMARY KEY,
  cpf text NOT NULL,
  ip inet,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX login_attempts_cpf_occurred_idx ON login_attempts (cpf, occurred_at DESC);
