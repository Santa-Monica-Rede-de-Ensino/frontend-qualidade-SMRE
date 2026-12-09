-- Referências canônicas no Portal (o Alterdata continua somente leitura).
-- Departamentos: o Alterdata tem uma linha por Filial; aqui agrupamos em um
-- departamento canônico estável, mapeando cada iddepartamento de origem.

CREATE TABLE departamentos (
  id bigserial PRIMARY KEY,
  nome text NOT NULL,
  nome_normalizado text NOT NULL UNIQUE,
  ativo boolean NOT NULL DEFAULT true,
  revisar boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE departamento_origens (
  iddepartamento text PRIMARY KEY,
  departamento_id bigint NOT NULL REFERENCES departamentos(id) ON DELETE CASCADE,
  nome_origem text,
  idempresa text,
  ativo boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX departamento_origens_dep_idx ON departamento_origens (departamento_id);

CREATE TABLE cargos (
  idfuncao text PRIMARY KEY,
  cdchamada text NOT NULL,
  nome text NOT NULL,
  ativo boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX cargos_cdchamada_idx ON cargos (cdchamada);
