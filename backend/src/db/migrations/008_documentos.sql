-- Documentos internos: metadados + versões imutáveis + ponteiro para a vigente.

CREATE TABLE documentos (
  id bigserial PRIMARY KEY,
  titulo text NOT NULL,
  departamento text NOT NULL,
  filial text NOT NULL,
  current_version_id bigint,
  created_by bigint REFERENCES usuarios(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documento_titulo_nao_vazio CHECK (length(trim(titulo)) > 0),
  CONSTRAINT documento_departamento_nao_vazio CHECK (length(trim(departamento)) > 0),
  CONSTRAINT documento_filial_nao_vazia CHECK (length(trim(filial)) > 0)
);

CREATE TABLE documento_versoes (
  id bigserial PRIMARY KEY,
  documento_id bigint NOT NULL REFERENCES documentos(id) ON DELETE CASCADE,
  versao integer NOT NULL CHECK (versao > 0),
  filename text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  bytes bytea NOT NULL,
  created_by bigint REFERENCES usuarios(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (documento_id, versao)
);

ALTER TABLE documentos
  ADD CONSTRAINT documentos_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES documento_versoes(id)
  DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX documentos_filial_departamento_idx
  ON documentos (filial, lower(trim(departamento)));

CREATE INDEX documento_versoes_documento_idx ON documento_versoes (documento_id);

-- Versões são imutáveis: bytes e metadados não podem ser alterados.
CREATE FUNCTION documento_versoes_imutavel_fn() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'documento_versoes é imutável: % não permitido', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER documento_versoes_imutavel
  BEFORE UPDATE ON documento_versoes
  FOR EACH ROW
  EXECUTE FUNCTION documento_versoes_imutavel_fn();
