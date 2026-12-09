-- Regras Funcionais: associam Departamento + Cargo a Papéis não administrativos.
-- Várias regras podem casar com o mesmo Colaborador; os Papéis são somados.

CREATE TABLE regras_funcionais (
  id bigserial PRIMARY KEY,
  departamento text NOT NULL,
  cargo text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT regra_departamento_nao_vazio CHECK (length(trim(departamento)) > 0),
  CONSTRAINT regra_cargo_nao_vazio CHECK (length(trim(cargo)) > 0)
);

CREATE TABLE regra_papeis (
  regra_id bigint NOT NULL REFERENCES regras_funcionais(id) ON DELETE CASCADE,
  papel_id bigint NOT NULL REFERENCES papeis(id) ON DELETE CASCADE,
  PRIMARY KEY (regra_id, papel_id)
);

CREATE INDEX regras_funcionais_match_idx
  ON regras_funcionais (lower(trim(departamento)), lower(trim(cargo)));
