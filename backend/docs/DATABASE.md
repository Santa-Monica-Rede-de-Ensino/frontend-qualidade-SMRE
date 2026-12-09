# Banco de Dados

Referência completa do schema do Portal do Colaborador: bancos, conexões, tabelas, campos, constraints, índices e triggers. As migrações em `src/db/migrations/` continuam sendo a fonte de verdade; este documento é o mapa.

## Visão geral

O sistema usa **dois bancos PostgreSQL independentes**:

| Banco | Papel | Acesso |
|---|---|---|
| **Portal** | Estado próprio: Usuarios, senhas, Papéis, Permissões, Concessões, Regras, Referências canônicas, Documentos e Auditoria. | Leitura/escrita |
| **Alterdata** | Fonte oficial de dados funcionais: Colaboradores, Cargos, Departamentos e Filiais. | **Somente leitura** |

- Não existe FK entre os bancos. A ponte de identidade é o **CPF** (11 dígitos, sem formatação).
- O Portal nunca escreve no Alterdata. Se o Alterdata estiver indisponível, login e primeiro acesso falham fechados (`503 ALTERDATA_UNAVAILABLE`).
- Decisão registrada em [`docs/adr/0001-dois-bancos-com-papeis-separados.md`](adr/0001-dois-bancos-com-papeis-separados.md) (ADR 0001).

## Resumo rápido das tabelas

| Tabela | Descrição |
|---|---|
| `schema_migrations` | Controle das migrações aplicadas. |
| `usuarios` | Conta do colaborador: CPF, hash de senha, status, versão de sessão. |
| `access_links` | Links de uso único de primeiro acesso e recuperação de senha. |
| `refresh_tokens` | Refresh tokens opacos (rotativos), com Filial escolhida e versão de sessão. |
| `login_attempts` | Tentativas de login para rate limit/bloqueio temporário. |
| `permissoes` | Permissões de recurso (ex.: `documentos`, `papeis`). |
| `papeis` | Papéis (conjuntos de Permissões); um deles é o Administrativo. |
| `papel_permissoes` | N:N entre Papel e Permissão. |
| `concessoes` | Papel concedido a um Usuario, com origem MANUAL (global) ou AUTOMATICA (por Filial). |
| `regras_funcionais` | Regra que concede Papéis por Departamento canônico + Cargo. |
| `regra_papeis` | N:N entre Regra Funcional e Papel. |
| `documentos` | Documento interno: título, Departamento canônico, Filial, versão vigente. |
| `documento_versoes` | Versões imutáveis com os bytes do arquivo (`bytea`). |
| `departamentos` | Departamentos canônicos do Portal (agrupados por nome normalizado). |
| `departamento_origens` | Mapa `iddepartamento` do Alterdata → Departamento canônico. |
| `cargos` | Cargos vindos do Alterdata (`idfuncao` = `cdchamada` do RH). |
| `audit_log` | Auditoria append-only de eventos. |

## Conexões e configuração

Toda a configuração vem de variáveis de ambiente. Segredos ficam apenas em `.env` (gitignored) e no arquivo `cred` (gitignored); nada disso é versionado.

```sh
# Portal (obrigatória)
DATABASE_URL=postgres://usuario:senha@host:5432/portal

# Alterdata readonly (sem ela, login e primeiro acesso falham fechados)
ALTERDATA_DATABASE_URL=postgres://usuario_readonly:senha@host:5432/alterdata

# API
PORT=3000
```

| Item | Valor padrão | Observação |
|---|---|---|
| Porta do PostgreSQL | `5432` | Definida na própria `DATABASE_URL` / `ALTERDATA_DATABASE_URL`. |
| Porta da API | `3000` | `PORT`. A doc interativa fica em `/api/v1/docs`. |
| Schema | `public` | Todas as tabelas do Portal ficam no schema `public`. |
| Pool de conexão | máx. 5 | `pg.Pool` com `application_name=portal-colaborador`. |
| Exceções de sessão | `portal.audit_retention`, `portal.audit_lgpd` | Usadas por scripts de retenção/purga para liberar `DELETE` na auditoria. |

> Exemplo em `localhost` para desenvolvimento: `postgres://postgres:postgres@localhost:5432/portal`. Não versione credenciais reais.

### Migrações

```sh
npm run db:migrate
```

- Os arquivos SQL em `src/db/migrations/` rodam em ordem alfabética.
- Cada migração é aplicada em transação própria e registrada em `schema_migrations`.
- Um advisory lock (`pg_advisory_lock(727001)`) impede execução concorrente.
- Migrações são idempotentes por registro: só rodam se ainda não estiverem em `schema_migrations`.
- `011_regras_por_ids.sql` recria `regras_funcionais`/`regra_papeis` e `012_documentos_departamento_id.sql` recria `documentos`/`documento_versoes`. O schema válido é o das migrações 011/012.

## Diagrama de relações

```text
usuarios ──┬──< refresh_tokens
           ├──< concessoes >── papeis ──< papel_permissoes >── permissoes
           └──< (created_by de documentos/documento_versoes: sem FK desde 009)

regras_funcionais ──< regra_papeis >── papeis
        │
        ├──> departamentos ──< departamento_origens
        └──> cargos

documentos ──< documento_versoes
     │                ^
     └── current_version_id (FK deferida)

departamentos ──< documentos (departamento_id)

audit_log            (sem FKs: guarda CPF mascarado e detalhes em jsonb)
access_links         (sem FK: identifica o CPF antes do Usuario existir)
login_attempts       (sem FK: chave é o CPF)
```

## Tabelas do Portal

### `schema_migrations`

Controle interno do runner de migrações.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `version` | `text` | não | — | PK. Nome do arquivo SQL, ex.: `001_audit_log.sql`. |
| `applied_at` | `timestamptz` | não | `now()` | Momento da aplicação. |

### `audit_log`

Registro append-only de eventos. `UPDATE` e `DELETE` são bloqueados por trigger.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `occurred_at` | `timestamptz` | não | `now()` | Momento do evento. |
| `event` | `text` | não | — | Nome canônico do evento (ex.: `login_sucesso`, `documento_baixado`). |
| `actor` | `text` | sim | — | CPF **mascarado** de quem executou. |
| `filial` | `text` | sim | — | Código da Filial quando o evento é escopado. |
| `details` | `jsonb` | não | `'{}'::jsonb` | Dados extras. Nunca contém senha, token ou e-mail de terceiros. |
| `ip` | `inet` | sim | — | IP da requisição. |
| `user_agent` | `text` | sim | — | User-Agent da requisição. |

- Índices: `audit_log_occurred_at_idx (occurred_at DESC)`, `audit_log_event_idx (event)`.
- Trigger `audit_log_append_only_trigger` (`BEFORE UPDATE OR DELETE`) → função `audit_log_append_only()`.
- `DELETE` só é liberado quando `current_setting('portal.audit_retention', true) = 'on'` (retenção de 12 meses) ou `'portal.audit_lgpd' = 'on'` (exclusão de Usuario/LGPD). `UPDATE` nunca é permitido.
- Retenção: `npm run audit:retention`.
- Acesso à documentação da API gera `docs_acessado` (com `ip` e `user_agent`), controlado por `DOCS_ACCESS_LOG`.

### `usuarios`

Conta do colaborador no Portal.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `cpf` | `text` | não | — | UNIQUE; `CHECK (cpf ~ '^[0-9]{11}$')`. |
| `senha_hash` | `text` | sim | — | `NULL` enquanto o primeiro acesso não for concluído. Hash scrypt. |
| `ativo` | `boolean` | não | `true` | Bloqueio administrativo. |
| `session_version` | `integer` | não | `1` | Incrementado para derrubar todas as sessões. |
| `created_at` | `timestamptz` | não | `now()` | — |
| `updated_at` | `timestamptz` | não | `now()` | — |

- Exclusão do Usuario cascateia em `refresh_tokens` e `concessoes`; remove `access_links` e `login_attempts` do CPF e purga a auditoria daquele `actor`.

### `access_links`

Links de uso único enviados por e-mail (primeiro acesso e recuperação).

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `cpf` | `text` | não | — | `CHECK` de 11 dígitos. Chave de identidade, pois o Usuario pode ainda não existir. |
| `purpose` | `text` | não | — | `CHECK IN ('PRIMEIRO_ACESSO', 'RECUPERACAO')`. |
| `token_hash` | `text` | não | — | UNIQUE. O token em claro só vai no e-mail. |
| `expires_at` | `timestamptz` | não | — | `ACCESS_LINK_TTL_MINUTES` (padrão 30). |
| `used_at` | `timestamptz` | sim | — | Uso único. |
| `created_at` | `timestamptz` | não | `now()` | — |

- Índice: `access_links_cpf_purpose_idx (cpf, purpose)`.

### `refresh_tokens`

Refresh tokens opacos, rotativos, guardados por hash.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `usuario_id` | `bigint` | não | — | FK → `usuarios(id)` `ON DELETE CASCADE`. |
| `token_hash` | `text` | não | — | UNIQUE. |
| `session_version` | `integer` | não | — | Versão vigente no momento da emissão. Divergência derruba a sessão. |
| `expires_at` | `timestamptz` | não | — | `REFRESH_TOKEN_TTL_DAYS` (padrão 30). |
| `revoked_at` | `timestamptz` | sim | — | Rotação/revogação. |
| `filial` | `text` | sim | — | Filial escolhida no login/troca de Filial (migração 004). |
| `created_at` | `timestamptz` | não | `now()` | — |

- Índice: `refresh_tokens_usuario_idx (usuario_id)`.

### `login_attempts`

Histórico de tentativas de login para bloqueio temporário.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `cpf` | `text` | não | — | Sem FK: tentativa pode ocorrer para CPF sem Usuario. |
| `ip` | `inet` | sim | — | — |
| `occurred_at` | `timestamptz` | não | `now()` | — |

- Índice: `login_attempts_cpf_occurred_idx (cpf, occurred_at DESC)`.
- Regra: `LOGIN_MAX_ATTEMPTS` (5) em `LOGIN_WINDOW_MINUTES` (15).

### `permissoes`

Permissões de recurso verificadas no servidor.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `nome` | `text` | não | — | UNIQUE. Ex.: `documentos`, `papeis`, `permissoes`, `regras`, `usuarios`, `auditoria`. |
| `created_at` | `timestamptz` | não | `now()` | — |

- As seis Permissões iniciais não podem ser renomeadas nem removidas.
- Permissão nova entra automaticamente no Papel Administrativo.

### `papeis`

Conjunto nomeado de Permissões.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `nome` | `text` | não | — | UNIQUE. |
| `administrativo` | `boolean` | não | `false` | Marca o Papel Administrativo (único, protegido). |
| `created_at` | `timestamptz` | não | `now()` | — |

- Papel Administrativo não pode ser editado nem removido (`400 PAPEL_ADMINISTRATIVO_PROTEGIDO`) e nunca é concedido automaticamente.

### `papel_permissoes`

N:N entre Papel e Permissão.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `papel_id` | `bigint` | não | — | FK → `papeis(id)` `ON DELETE CASCADE`. |
| `permissao_id` | `bigint` | não | — | FK → `permissoes(id)` `ON DELETE CASCADE`. |

- PK composta `(papel_id, permissao_id)`.

### `concessoes`

Papel concedido a um Usuario. Origem define o escopo.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `usuario_id` | `bigint` | não | — | FK → `usuarios(id)` `ON DELETE CASCADE`. |
| `papel_id` | `bigint` | não | — | FK → `papeis(id)` `ON DELETE CASCADE`. |
| `origem` | `text` | não | — | `CHECK IN ('AUTOMATICA', 'MANUAL')`. |
| `filial` | `text` | sim | — | Preenchida só em `AUTOMATICA`. |
| `created_at` | `timestamptz` | não | `now()` | — |

- `CHECK concessao_origem_filial`: `MANUAL` exige `filial IS NULL`; `AUTOMATICA` exige `filial IS NOT NULL`.
- Índices únicos parciais:
  - `concessoes_manual_unica (usuario_id, papel_id) WHERE origem = 'MANUAL'`;
  - `concessoes_automatica_unica (usuario_id, papel_id, filial) WHERE origem = 'AUTOMATICA'`.
- Índice: `concessoes_usuario_idx (usuario_id)`.
- `MANUAL` é global e só sai por remoção explícita; `AUTOMATICA` é recalculada no login e na troca de Filial.

### `regras_funcionais`

Regra administrativa que liga Departamento canônico + Cargo a Papéis.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `departamento_id` | `bigint` | não | — | FK → `departamentos(id)`. Departamento **canônico**. |
| `cargo_id` | `text` | não | — | FK → `cargos(idfuncao)`. Cargo do Alterdata. |
| `created_at` | `timestamptz` | não | `now()` | — |
| `updated_at` | `timestamptz` | não | `now()` | — |

- Índice: `regras_funcionais_match_idx (departamento_id, cargo_id)`.
- Várias regras que casam somam Papéis. Nenhuma regra concede o Papel Administrativo.

### `regra_papeis`

N:N entre Regra Funcional e Papel.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `regra_id` | `bigint` | não | — | FK → `regras_funcionais(id)` `ON DELETE CASCADE`. |
| `papel_id` | `bigint` | não | — | FK → `papeis(id)` `ON DELETE CASCADE`. |

- PK composta `(regra_id, papel_id)`.

### `documentos`

Documento interno publicado, restrito por Filial e Departamento.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `titulo` | `text` | não | — | `CHECK` de título não vazio. |
| `departamento_id` | `bigint` | não | — | FK → `departamentos(id)`. Departamento canônico. |
| `filial` | `text` | não | — | `CHECK` de Filial não vazia. |
| `current_version_id` | `bigint` | sim | — | FK deferida → `documento_versoes(id)`. |
| `created_by` | `bigint` | sim | — | Id do Usuario autor. **Sem FK desde a migração 009** (preserva versões imutáveis após exclusão do Usuario). |
| `created_at` | `timestamptz` | não | `now()` | — |
| `updated_at` | `timestamptz` | não | `now()` | — |

- Constraint `documentos_current_version_fk`: `FOREIGN KEY (current_version_id) REFERENCES documento_versoes(id) DEFERRABLE INITIALLY DEFERRED`.
- Índice: `documentos_filial_departamento_idx (filial, departamento_id)`.

### `documento_versoes`

Versões imutáveis com os bytes do arquivo.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. |
| `documento_id` | `bigint` | não | — | FK → `documentos(id)` `ON DELETE CASCADE`. |
| `versao` | `integer` | não | — | `CHECK (versao > 0)`. |
| `filename` | `text` | não | — | Nome original. |
| `content_type` | `text` | não | — | MIME conferido pela assinatura do arquivo. |
| `size_bytes` | `integer` | não | — | `CHECK (size_bytes > 0)`. Limite 20 MB. |
| `bytes` | `bytea` | não | — | Conteúdo binário no próprio PostgreSQL (ADR 0003). |
| `created_by` | `bigint` | sim | — | Id do autor, sem FK desde a migração 009. |
| `created_at` | `timestamptz` | não | `now()` | — |

- UNIQUE `(documento_id, versao)`; índice `documento_versoes_documento_idx (documento_id)`.
- Trigger `documento_versoes_imutavel` (`BEFORE UPDATE`) → função `documento_versoes_imutavel_fn()`: qualquer `UPDATE` levanta exceção.

### `departamentos`

Departamentos canônicos do Portal, agrupados por nome normalizado.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `id` | `bigserial` | não | — | PK. Usado por Regras e Documentos. |
| `nome` | `text` | não | — | Nome legível. |
| `nome_normalizado` | `text` | não | — | UNIQUE. Chave do agrupamento. |
| `ativo` | `boolean` | não | `true` | — |
| `revisar` | `boolean` | não | `false` | Marca itens para conferência manual. |
| `created_at` | `timestamptz` | não | `now()` | — |
| `updated_at` | `timestamptz` | não | `now()` | — |

- O Alterdata tem uma linha por Filial para o mesmo nome; o Portal agrupa e mantém o mapa em `departamento_origens`.

### `departamento_origens`

Mapa dos `iddepartamento` da origem para o Departamento canônico.

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `iddepartamento` | `text` | não | — | PK. Valor do Alterdata. |
| `departamento_id` | `bigint` | não | — | FK → `departamentos(id)` `ON DELETE CASCADE`. |
| `nome_origem` | `text` | sim | — | Nome como aparece no Alterdata. |
| `idempresa` | `text` | sim | — | Filial de origem. |
| `ativo` | `boolean` | não | `true` | — |
| `updated_at` | `timestamptz` | não | `now()` | — |

- Índice: `departamento_origens_dep_idx (departamento_id)`.

### `cargos`

Cargos importados do Alterdata (`wdp.funcoesb`).

| Campo | Tipo | Null | Default | Observação |
|---|---|---|---|---|
| `idfuncao` | `text` | não | — | PK. Identificador do cargo no Alterdata. |
| `cdchamada` | `text` | não | — | Código de chamada do RH. |
| `nome` | `text` | não | — | `nmfuncao`. |
| `ativo` | `boolean` | não | `true` | Derivado de `inativo`. |
| `updated_at` | `timestamptz` | não | `now()` | — |

- Índice: `cargos_cdchamada_idx (cdchamada)`.
- Cargo ausente entra sob demanda no primeiro uso (fallback no Alterdata).

## Tabelas do Alterdata (somente leitura)

O adaptador `src/alterdata/index.js` abre um pool `pg` restrito a `SELECT`. Nenhuma escrita é feita. Nomes reais descobertos com usuário readonly (ver `docs/REQUISITOS.md`).

| Objeto | Campos lidos | Para quê |
|---|---|---|
| `wdp.vw_funcionariossmrede` | `empresa`, `nomeempresa`, `nmfuncionario`, `usuarioswmail`, `nmdepartamento`, `nmfuncao`, `dtadmissao`, `nrcpf` | Identificar colaborador por CPF, listar Vínculos/Filiais e obter e-mail para primeiro acesso. |
| `wdp.f000XX` | `nrcpf`, `idfuncao`, `iddepartamento`, `dtdemissao` | Tabela de funcionários de cada Filial (`XX` = código da empresa com 5 dígitos). Vínculo ativo = `dtdemissao IS NULL`. Fornece os códigos de Cargo e Departamento. |
| `wdp.funcoesb` | `idfuncao`, `cdchamada`, `nmfuncao`, `inativo` | Catálogo de Cargos. |
| `wdp.depto` | `iddepartamento`, `nmdepartamento`, `idempresa`, `data_desativacao` | Catálogo de Departamentos por Filial (origem do agrupamento canônico). |

- `nrcpf` é normalizado com `regexp_replace(nrcpf, '\D', '', 'g')` antes da comparação.
- A view usa códigos de empresa como `0001`/`00002`; a tabela correspondente é `f00001`, `f00002`, etc.
- Se o pool do Alterdata não estiver configurado, todas as operações falham com `503 ALTERDATA_UNAVAILABLE`.

## Cuidados e pegadinhas

- **CPF é a ponte entre os bancos**, sem FK. Um Usuario pode existir no Portal e não ter mais Vínculo ativo no Alterdata (acesso encerrado).
- **Documentos ficam no próprio PostgreSQL** em `documento_versoes.bytes` (`bytea`), na mesma transação dos metadados. Não há S3 (ADR 0003).
- **Auditoria é append-only**: só `DELETE` controlado por `portal.audit_retention`/`portal.audit_lgpd`; `UPDATE` sempre bloqueado.
- **Auditoria tem retenção de 12 meses** (`npm run audit:retention`). Exclusão de Usuario purga eventos daquele `actor` e mantém `usuario_apagado`.
- **Regras usam ids canônicos**: `departamento_id` (Portal) + `cargo_id` (`idfuncao`). Renomear no RH não quebra a regra.
- **Concessões**: `MANUAL` é global (`filial IS NULL`); `AUTOMATICA` é por Filial. Índices únicos parciais impedem duplicidade em cada escopo.
- **Sessão**: `usuarios.session_version` invalida refresh tokens antigos; bloqueio e exclusão incrementam a versão.
- **Migrações 011 e 012 recriam tabelas** — em ambiente já migrado, considere o estado final; não reescreva migrações aplicadas.
- **CPF, e-mail e token nunca aparecem em claro** em respostas administrativas, auditoria ou logs.
