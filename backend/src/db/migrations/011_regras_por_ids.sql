-- Regras Funcionais passam a referenciar Departamentos canônicos e Cargos por id.
-- Pré-produção: recriadas sem backfill (os nomes antigos deixam de existir).

DROP TABLE IF EXISTS regra_papeis;
DROP TABLE IF EXISTS regras_funcionais;

CREATE TABLE regras_funcionais (
  id bigserial PRIMARY KEY,
  departamento_id bigint NOT NULL REFERENCES departamentos(id),
  cargo_id text NOT NULL REFERENCES cargos(idfuncao),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE regra_papeis (
  regra_id bigint NOT NULL REFERENCES regras_funcionais(id) ON DELETE CASCADE,
  papel_id bigint NOT NULL REFERENCES papeis(id) ON DELETE CASCADE,
  PRIMARY KEY (regra_id, papel_id)
);

CREATE INDEX regras_funcionais_match_idx
  ON regras_funcionais (departamento_id, cargo_id);
