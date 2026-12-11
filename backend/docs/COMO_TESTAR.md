# Como testar as APIs

Duas formas: **testes automatizados** (recomendado e sem dependências externas) e **teste manual** com `curl` ou arquivo `.http`.

## 1. Testes automatizados

A suíte usa Jest + Supertest e cobre os fluxos HTTP de ponta a ponta.

```sh
npm install
npm test
```

O que acontece:

- O `globalSetup` sobe um PostgreSQL temporário em container Docker (`postgres:16-alpine`) numa porta aleatória.
- As migrações são aplicadas e cada suíte roda contra esse banco.
- Alterdata e SMTP são **adaptadores falsos** injetados em `test/helpers/`, então não é preciso banco Alterdata nem servidor de e-mail.
- O container é removido no `globalTeardown`.

Rodar uma suíte específica:

```sh
npx jest test/documentos.test.js --runInBand
npx jest test/auth-login.test.js --runInBand
```

Requisito: Docker instalado e em execução. Nenhum banco local é necessário.

## 2. Teste manual

Para testar manualmente você precisa do PostgreSQL do Portal e, para login/primeiro acesso, do Alterdata (fonte oficial) e de um jeito de ler o e-mail do link.

### 2.1. Preparar variáveis

```sh
cp .env.example .env
```

Ajuste no `.env`:

| Variável | Para o teste manual |
|---|---|
| `DATABASE_URL` | PostgreSQL do Portal (pode ser um Docker local). |
| `JWT_SECRET` | Qualquer segredo longo e aleatório. |
| `ALTERDATA_DATABASE_URL` | Conexão **readonly** do Alterdata (`postgres://usuario:senha@host:5432/base`). |
| `SMTP_*` | Um SMTP real ou um catcher local (ex.: Mailpit/MailHog em `localhost:1025`). |
| `APP_BASE_URL` | Onde o frontend/tela de link está; o link enviado aponta para cá. |

> O token do link só existe no e-mail: no banco fica apenas o hash. Para testar o primeiro acesso manualmente, use um SMTP que você consiga ler (catcher local ou caixa real).

### 2.2. Subir banco, migrar e iniciar

Se não tiver PostgreSQL local:

```sh
docker run -d --rm --name portal-pg \
  -e POSTGRES_USER=portal -e POSTGRES_PASSWORD=portal -e POSTGRES_DB=portal \
  -p 5432:5432 postgres:16-alpine
```

Depois:

```sh
npm run db:migrate
npm run bootstrap:admin -- 12345678901   # CPF do primeiro administrador (uma vez)
npm run dev                              # ou: npm start
```

Healthcheck:

```sh
curl -s http://localhost:3000/api/v1/health
```

### 2.3. Fluxo por `curl`

Defina a base e faça login. O access token vai no header `Authorization`; o refresh token fica num cookie `httpOnly` — use um cookie jar (`-c`/`-b`).

```sh
BASE=http://localhost:3000/api/v1

# 1) Primeiro acesso (envia link para o e-mail do Alterdata)
curl -s -X POST "$BASE/auth/primeiro-acesso" \
  -H 'Content-Type: application/json' \
  -d '{"cpf":"12345678901"}'

# 2) Defina a senha com o token que chegou no e-mail
curl -s -X POST "$BASE/auth/primeiro-acesso/senha" \
  -H 'Content-Type: application/json' \
  -d '{"token":"TOKEN_DO_EMAIL","senha":"uma-senha-bem-longa"}'

# 3) Login (guarda o cookie de refresh)
curl -s -c cookies.txt -X POST "$BASE/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"cpf":"12345678901","senha":"uma-senha-bem-longa"}'
# copie o accessToken da resposta
TOKEN='cole-o-accessToken-aqui'

# 4) Vínculos e escolha da Filial
curl -s "$BASE/colaborador/vinculos" -H "Authorization: Bearer $TOKEN"
curl -s -X POST "$BASE/colaborador/filial" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"empresa":"1"}'
# use o novo accessToken retornado (já carrega a Filial)

# 5) Dados funcionais (inclui aniversarioHoje: true/false)
curl -s "$BASE/colaborador/dados-funcionais" -H "Authorization: Bearer $TOKEN"

# 6) Refresh (usa o cookie) e logout
curl -s -b cookies.txt -c cookies.txt -X POST "$BASE/auth/refresh"
curl -s -b cookies.txt -X POST "$BASE/auth/logout"
```

Administração (precisa de Papel Administrativo / Permissão correspondente):

```sh
# Papéis e permissões
curl -s "$BASE/papeis" -H "Authorization: Bearer $TOKEN"
curl -s -X POST "$BASE/papeis" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"nome":"Leitor","permissoes":["documentos"]}'
curl -s "$BASE/permissoes" -H "Authorization: Bearer $TOKEN"

# Referências (dropdowns): departamentos canônicos, cargos com código, filiais
curl -s "$BASE/referencias" -H "Authorization: Bearer $TOKEN"
curl -s "$BASE/referencias/departamentos" -H "Authorization: Bearer $TOKEN"
curl -s "$BASE/referencias/cargos" -H "Authorization: Bearer $TOKEN"
curl -s "$BASE/referencias/filiais" -H "Authorization: Bearer $TOKEN"
curl -s -X POST "$BASE/referencias/sync" -H "Authorization: Bearer $TOKEN"

# Regra Funcional (departamentoId + cargoId -> Papéis)
curl -s -X POST "$BASE/regras" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"departamentoId":1,"cargoId":"ZZZG7E24131001202F205BC3637D4D870D","papeis":[2]}'

# Concessão manual (global) de um Papel a um Usuario
curl -s -X POST "$BASE/usuarios/5/concessoes/manuais" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"papelId":2}'

# Usuários: listar, bloquear, desbloquear, bloquear por e-mail
curl -s "$BASE/usuarios?page=1&perPage=20" -H "Authorization: Bearer $TOKEN"
curl -s -X POST "$BASE/usuarios/5/bloquear" -H "Authorization: Bearer $TOKEN"
curl -s -X POST "$BASE/usuarios/5/desbloquear" -H "Authorization: Bearer $TOKEN"
curl -s "$BASE/usuarios/bloqueios-email" -H "Authorization: Bearer $TOKEN"

# Documentos: publicar (multipart), listar, baixar, histórico
curl -s -X POST "$BASE/documentos" -H "Authorization: Bearer $TOKEN" \
  -F 'titulo=Manual do Colaborador' -F 'departamentoId=1' -F 'filial=1' \
  -F 'arquivo=@./manual.pdf;type=application/pdf'
curl -s "$BASE/documentos" -H "Authorization: Bearer $TOKEN"
curl -s -OJ "$BASE/documentos/1/download" -H "Authorization: Bearer $TOKEN"
curl -s "$BASE/documentos/1/versoes" -H "Authorization: Bearer $TOKEN"

# Auditoria (paginação e filtros)
curl -s "$BASE/auditoria?page=1&perPage=20" -H "Authorization: Bearer $TOKEN"
curl -s "$BASE/auditoria?evento=login_sucesso&filial=1" -H "Authorization: Bearer $TOKEN"
```

### 2.4. Arquivo `.http`

Há uma coleção pronta em [`docs/api/portal.http`](api/portal.http) para VS Code (REST Client), JetBrains HTTP Client e similares. Ajuste as variáveis no topo (`@baseUrl`, `@cpf`, `@senha`, `@token`, ids) e execute as requisições na ordem.

## 3. Erros esperados

Formato único de erro:

```json
{ "error": { "code": "CODIGO", "message": "Mensagem.", "details": [] } }
```

| HTTP | Quando |
|---|---|
| `400` | Validação (senha fraca, tipo de arquivo, filtro inválido). |
| `401` | Sem token, token expirado, credenciais inválidas, sessão revogada/bloqueada. |
| `403` | Sem a Permissão exigida, Filial/Departamento sem acesso, restrito ao Administrativo. |
| `404` | Recurso inexistente. |
| `409` | Nome/Papel duplicado, Filial não escolhida, concessão duplicada. |
| `429` | Muitas tentativas de login (5 em 15 min). |
| `503` | Alterdata indisponível, falha de envio de e-mail. |

## 4. Dicas

- Sem Docker, a suíte automatizada não roda; para manual, um PostgreSQL local basta.
- O login exige que o CPF exista no Alterdata. Use um CPF real com e-mail válido e não compartilhado.
- Para ver o link de primeiro acesso sem caixa real, rode um catcher SMTP (Mailpit/MailHog) e aponte `SMTP_HOST`/`SMTP_PORT` para ele.
- Nunca cole segredos reais em arquivos versionados; use `.env` (ignorado pelo git).
