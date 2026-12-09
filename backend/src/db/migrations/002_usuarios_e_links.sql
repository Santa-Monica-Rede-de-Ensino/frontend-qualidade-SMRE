CREATE TABLE usuarios (
  id bigserial PRIMARY KEY,
  cpf text NOT NULL UNIQUE CHECK (cpf ~ '^[0-9]{11}$'),
  senha_hash text,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Links de uso único. O CPF é a chave de identidade porque o Usuario
-- só passa a existir depois que a senha é definida.
CREATE TABLE access_links (
  id bigserial PRIMARY KEY,
  cpf text NOT NULL CHECK (cpf ~ '^[0-9]{11}$'),
  purpose text NOT NULL CHECK (purpose IN ('PRIMEIRO_ACESSO', 'RECUPERACAO')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX access_links_cpf_purpose_idx ON access_links (cpf, purpose);
