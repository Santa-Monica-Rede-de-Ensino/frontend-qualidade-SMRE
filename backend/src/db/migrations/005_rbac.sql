-- RBAC: Papéis, Permissões, vínculo Papel–Permissão e Concessões a Usuários.

CREATE TABLE permissoes (
  id bigserial PRIMARY KEY,
  nome text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE papeis (
  id bigserial PRIMARY KEY,
  nome text NOT NULL UNIQUE,
  administrativo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE papel_permissoes (
  papel_id bigint NOT NULL REFERENCES papeis(id) ON DELETE CASCADE,
  permissao_id bigint NOT NULL REFERENCES permissoes(id) ON DELETE CASCADE,
  PRIMARY KEY (papel_id, permissao_id)
);

CREATE TABLE concessoes (
  id bigserial PRIMARY KEY,
  usuario_id bigint NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  papel_id bigint NOT NULL REFERENCES papeis(id) ON DELETE CASCADE,
  origem text NOT NULL CHECK (origem IN ('AUTOMATICA', 'MANUAL')),
  filial text,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Concessão manual é global (sem Filial); automática é escopada à Filial.
  CONSTRAINT concessao_origem_filial CHECK (
    (origem = 'MANUAL' AND filial IS NULL) OR
    (origem = 'AUTOMATICA' AND filial IS NOT NULL)
  )
);

-- Uma concessão manual por Usuario/Papel, e uma automática por Usuario/Papel/Filial.
CREATE UNIQUE INDEX concessoes_manual_unica
  ON concessoes (usuario_id, papel_id)
  WHERE origem = 'MANUAL';

CREATE UNIQUE INDEX concessoes_automatica_unica
  ON concessoes (usuario_id, papel_id, filial)
  WHERE origem = 'AUTOMATICA';

CREATE INDEX concessoes_usuario_idx ON concessoes (usuario_id);
