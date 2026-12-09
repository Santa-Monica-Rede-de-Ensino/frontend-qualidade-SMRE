# Portal do Colaborador — Backend

API REST do Portal do Colaborador: autentica colaboradores por CPF e senha, usa o e-mail do sistema de RH (Alterdata) para primeiro acesso e recuperação, aplica Papéis e Permissões, entrega dados funcionais e documentos internos por Filial e Departamento, e mantém auditoria append-only.

## Stack

- **Node.js** >= 22 (JavaScript CommonJS)
- **Express 4**
- **Sequelize 6** + **PostgreSQL**
- **Jest** + **Supertest**
- **jsonwebtoken**, **cookie**, **nodemailer**, **multer**

## Arquitetura

- **Alterdata** (somente leitura, fonte oficial): Colaboradores, Cargos, Departamentos e Filiais. Consultado ao vivo; se indisponível, as operações falham fechadas.
- **Portal** (estado próprio): Usuarios, senhas, Papéis, Permissões, Regras Funcionais, Concessões, documentos e auditoria.
- Não há FK entre os dois bancos. O CPF é a ponte de identidade.
- **Autenticação**: login por CPF + senha devolve access token JWT curto e refresh token opaco em cookie `httpOnly` (rotativo).
- **Autorização**: verificada no servidor por Permissão (não por rota). Papel Administrativo concentra todas as Permissões e nunca é concedido automaticamente.
- **Concessões**: `MANUAL` é global ao Usuario; `AUTOMATICA` é escopada à Filial e recalculada no login e na troca de Filial a partir das Regras Funcionais (Departamento + Cargo).
- **Documentos**: bytes em `bytea` no PostgreSQL, versões imutáveis com ponteiro para a vigente, ACL por Filial + Departamento e publicação restrita ao Papel Administrativo.

## Pré-requisitos

- Node.js >= 22 e npm
- PostgreSQL (banco do Portal)
- Docker (apenas para rodar os testes automatizados)
- Acesso readonly ao Alterdata (para login e primeiro acesso em execução real)

## Configuração

```sh
cp .env.example .env
```

| Variável | Descrição |
|---|---|
| `PORT` | Porta da API (padrão `3000`). |
| `NODE_ENV` | `development` / `production` / `test`. |
| `DOCS_ENABLED` | Liga `/api/v1/docs` e `/api/v1/openapi.yaml`. Padrão: ligado fora de produção. |
| `DOCS_ACCESS_LOG` | Registra acesso à doc (IP e user-agent) no stdout e na auditoria. Padrão `true`. |
| `TRUST_PROXY` | IP real atrás de proxy: `true`, número de proxies ou lista de sub-redes. Padrão desligado. |
| `DATABASE_URL` | Conexão do PostgreSQL do Portal. **Obrigatória**. |
| `JWT_SECRET` | Segredo do access token. **Obrigatória**, sem padrão. |
| `ALTERDATA_DATABASE_URL` | Conexão readonly do Alterdata. Sem ela, login e primeiro acesso falham fechados. |
| `APP_BASE_URL` | Base dos links enviados por e-mail. |
| `API_PUBLIC_URL` | URL pública fixa da API para a doc e testes (`https://host/api/v1`). Opcional; sem ela, a doc detecta o host da requisição. |
| `ACCESS_LINK_TTL_MINUTES` | Validade do link de uso único (padrão `30`). |
| `ACCESS_TOKEN_TTL_MINUTES` | Validade do access token (padrão `15`). |
| `REFRESH_TOKEN_TTL_DAYS` | Validade do refresh token (padrão `30`). |
| `LOGIN_MAX_ATTEMPTS` / `LOGIN_WINDOW_MINUTES` | Limite de tentativas de login (padrão `5` em `15` min). |
| `CORS_ORIGINS` | Origens permitidas, separadas por vírgula. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | Servidor de e-mail. |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `true` por padrão; use `false` para relay interno com certificado self-signed. |
| `SMTP_USER` / `SMTP_PASSWORD` | Credenciais SMTP (apenas via env). |
| `SMTP_FROM` | Remetente dos e-mails. |

Nenhum segredo é versionado. `cred` e `.env*` estão no `.gitignore`.

## Banco e migrações

As migrações são SQL próprias em `src/db/migrations/`, aplicadas em ordem com controle em `schema_migrations` e advisory lock. Schema completo (bancos, conexões, tabelas e campos): [`docs/DATABASE.md`](docs/DATABASE.md).

```sh
npm run db:migrate
npm run referencias:sync   # carrega Departamentos e Cargos do Alterdata (somente leitura)
```

## Primeiro administrador (passo obrigatório)

O primeiro Administrador nasce por comando, com o CPF informado na hora (não fica gravado no repositório):

```sh
npm run bootstrap:admin -- <CPF_DO_ADMIN>
```

O comando cria as seis Permissões, o Papel **Administrativo**, o Usuario daquele CPF (sem senha) e a Concessão com origem `MANUAL`. É idempotente. Depois, o próprio administrador define a senha pelo fluxo de primeiro acesso.

> Sem esse passo, nenhum Usuario consegue administrar o Portal.

## Rodar a API

```sh
npm run dev     # com --watch
npm start       # produção
```

Healthcheck: `GET /api/v1/health`.

## Testes

```sh
npm test
```

- Jest + Supertest cobrem os fluxos HTTP de ponta a ponta (15 suítes, 97 testes).
- Sobe um PostgreSQL temporário em container Docker e aplica as migrações.
- Alterdata e SMTP são adaptadores falsos (`test/helpers/`), sem dependências externas.
- Requer Docker. Nenhum banco local é usado.

Rodar uma suíte específica:

```sh
npx jest test/documentos.test.js --runInBand
```

Guia completo de teste manual (curl e `.http`): [`docs/COMO_TESTAR.md`](docs/COMO_TESTAR.md).

## API

Base: `/api/v1`. Paginação `page`/`perPage`. Erro único `{ error: { code, message, details } }`.

| Grupo | Endpoints |
|---|---|
| Saúde | `GET /health` |
| Autenticação | `POST /auth/primeiro-acesso`, `POST /auth/primeiro-acesso/senha`, `POST /auth/recuperacao`, `POST /auth/recuperacao/senha`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` |
| Colaborador | `GET /colaborador/vinculos`, `POST /colaborador/filial`, `GET /colaborador/dados-funcionais` |
| Papéis | `GET/POST /papeis`, `GET/PUT/DELETE /papeis/:id` |
| Permissões | `GET/POST /permissoes`, `GET/PUT/DELETE /permissoes/:id` |
| Regras Funcionais | `GET/POST /regras`, `GET/PUT/DELETE /regras/:id` |
| Referências | `GET /referencias`, `GET /referencias/departamentos`, `GET /referencias/cargos`, `GET /referencias/filiais`, `POST /referencias/sync` |
| Usuários | `GET /usuarios`, `GET /usuarios/:id`, `POST /usuarios/:id/bloquear`, `POST /usuarios/:id/desbloquear`, `DELETE /usuarios/:id`, `GET /usuarios/bloqueios-email` |
| Concessões | `GET /usuarios/:id/concessoes`, `POST /usuarios/:id/concessoes/manuais`, `DELETE /usuarios/:id/concessoes/manuais/:papelId` |
| Documentos | `POST /documentos`, `POST /documentos/:id/versoes`, `GET /documentos`, `GET /documentos/:id/download`, `GET /documentos/:id/versoes` |
| Auditoria | `GET /auditoria` |

Detalhes de comportamento e payloads: [`docs/OPERACAO.md`](docs/OPERACAO.md).

O catálogo de referências (Departamentos, Cargos, Filiais) é atualizado por `npm run referencias:sync`, por um timer systemd (`deploy/systemd/`) e sob demanda via `POST /referencias/sync`. Cargos novos também entram no primeiro uso (fallback no Alterdata).

## Segurança

- Segredos apenas por variável de ambiente; `.env` e `cred` fora do git.
- Senhas com scrypt e política de 10+ caracteres com bloqueio de senhas comuns.
- Bloqueio temporário após 5 tentativas de login em 15 minutos.
- Refresh token rotativo em cookie `httpOnly`; bloqueio administrativo revoga sessões imediatamente.
- CPF sempre mascarado nas respostas administrativas e na auditoria.
- Auditoria append-only (UPDATE/DELETE bloqueados por trigger), retenção de 12 meses e nunca grava senha, token ou e-mail de terceiros.
- Documentos rejeitam tipo/tamanho inválidos e versões são imutáveis.

## Documentação

- [`GLOSSARY.md`](GLOSSARY.md) — vocabulário canônico do domínio.
- [`docs/REQUISITOS.md`](docs/REQUISITOS.md) — requisitos.
- [`docs/OPERACAO.md`](docs/OPERACAO.md) — operação e comportamento dos endpoints.
- [`docs/DATABASE.md`](docs/DATABASE.md) — bancos, conexões, tabelas, campos, índices e triggers.
- [`docs/COMO_TESTAR.md`](docs/COMO_TESTAR.md) — testes automatizados e manuais.
- [`docs/api/portal.http`](docs/api/portal.http) — coleção de requisições.
- **API interativa (Scalar):** com a API rodando, abra `http://localhost:3000/api/v1/docs` (ou [`docs/api/index.html`](docs/api/index.html)). A spec fica em [`docs/api/openapi.yaml`](docs/api/openapi.yaml) e em `GET /api/v1/openapi.yaml`.
- [`docs/adr/`](docs/adr/) — decisões de arquitetura.
- **Bootstrap do Administrador (PDF):** [`docs/adr/0009-bootstrap-admin-acesso-referencias.pdf`](docs/adr/0009-bootstrap-admin-acesso-referencias.pdf) — por que é obrigatório e como diagnosticar `401/403`.
- [`.scratch/portal-colaborador/spec.md`](.scratch/portal-colaborador/spec.md) — spec e tickets.

## Estrutura

```
src/
  app.js, config.js, server.js
  alterdata/        adaptador readonly do Alterdata
  audit/            registro append-only
  auth/             senha, tokens, permissões, cookies
  db/               Sequelize + migrações SQL
  lib/              cpf, e-mail, tipos de arquivo, mensagens
  middleware/       erros, autenticação, autorização, async handler
  routes/           auth, colaborador, rbac, regras, usuarios, documentos, auditoria, health
  services/         regras de negócio
  scripts/          bootstrap do admin e retenção de auditoria
test/               suítes Jest + helpers (fakes de Alterdata/SMTP)
docs/               requisitos, operação, testes, ADRs
```
