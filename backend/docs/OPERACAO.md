# Operação

## Desenvolvimento

```sh
npm install
cp .env.example .env        # ajuste DATABASE_URL e CORS_ORIGINS
npm run db:migrate
npm run dev
```

- `GET /api/v1/health` informa o estado da API e do banco do Portal.
- `npm test` sobe um PostgreSQL temporário em container Docker, roda as migrações e executa a suíte HTTP. Requer Docker instalado; nenhum banco local é usado.
- Toda configuração vem de variável de ambiente. Nenhum segredo é versionado.

Schema completo (bancos, conexões, portas, tabelas e campos): [`DATABASE.md`](DATABASE.md).

## Primeiro acesso

- `POST /api/v1/auth/primeiro-acesso` com `{ "cpf": "..." }` envia o link de uso único para o e-mail do Alterdata. A resposta é sempre genérica.
- O link aponta para `APP_BASE_URL` e expira em `ACCESS_LINK_TTL_MINUTES` (padrão 30).
- `POST /api/v1/auth/primeiro-acesso/senha` com `{ "token": "...", "senha": "..." }` define a senha (mínimo 10 caracteres, senhas comuns bloqueadas).
- E-mail ausente, inválido ou compartilhado com outro CPF não recebe link; o motivo fica na auditoria e o colaborador deve procurar o RH.
- `ALTERDATA_DATABASE_URL` é a conexão readonly do Alterdata; sem ela o primeiro acesso falha fechado.
- SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURE`. Para relays internos com certificado self-signed, defina `SMTP_TLS_REJECT_UNAUTHORIZED=false` (padrão `true`).

- `POST /api/v1/auth/recuperacao` com `{ "cpf": "..." }` envia link de redefinição para quem já concluiu o primeiro acesso. Resposta sempre genérica.
- `POST /api/v1/auth/recuperacao/senha` com `{ "token": "...", "senha": "..." }` redefine a senha e derruba as sessões anteriores (incrementa `session_version`).
- Link de recuperação é de uso único, separado do link de primeiro acesso, e expira em `ACCESS_LINK_TTL_MINUTES`.

## Sessão

- `POST /api/v1/auth/login` com `{ "cpf": "...", "senha": "..." }` devolve `accessToken` (15 min) e grava o refresh token em cookie `refresh_token` httpOnly, `Path=/api/v1`.
- `POST /api/v1/auth/refresh` rotaciona o refresh: revoga o atual e grava um novo cookie. Falha fecha a sessão e limpa o cookie.
- `POST /api/v1/auth/logout` revoga o refresh corrente e limpa o cookie.
- Cinco tentativas erradas em 15 minutos bloqueiam temporariamente o CPF (`429 MUITAS_TENTATIVAS`), inclusive a senha correta. `LOGIN_MAX_ATTEMPTS` e `LOGIN_WINDOW_MINUTES` ajustam isso.
- `JWT_SECRET` é obrigatório e não tem valor padrão.
- Renovação verifica se o Usuario continua ativo e se `session_version` foi incrementada; bloqueio, exclusão ou demissão derrubam a sessão na renovação.

## Filial e dados funcionais

- `GET /api/v1/colaborador/vinculos` (Bearer) lista os Vínculos ativos do CPF consultados ao vivo no Alterdata.
- `POST /api/v1/colaborador/filial` com `{ "empresa": "..." }` escolhe a Filial do Vínculo; o novo access token passa a carregar essa Filial e o refresh token guarda a escolha.
- `GET /api/v1/colaborador/dados-funcionais` devolve só nome, Cargo, Departamento, Filial, data de admissão e `aniversarioHoje` (se o dia e o mês batem com o nascimento no fuso `America/Sao_Paulo`; nascido em 29/02 recebe em 28/02 quando o ano não é bissexto). A data de nascimento não é devolvida. Sem Filial escolhida responde `409 FILIAL_NAO_ESCOLHIDA`.
- CPF sem vínculo ativo no Alterdata gera `403 ACESSO_ENCERRADO` e revoga as sessões.
- Sem Alterdata, a consulta falha fechada (`503 ALTERDATA_UNAVAILABLE`).

## Papéis e Permissões (administração)

- Autorização é por Permissão no servidor. Sem a Permissão exigida, a resposta é `403 SEM_PERMISSAO`.
- Permissões efetivas do Usuario somam Concessões MANUAL (globais) e AUTOMATICA da Filial da sessão.
- `GET/POST /api/v1/papeis`, `GET/PUT/DELETE /api/v1/papeis/:id` (Permissão `papeis`). Corpo: `{ "nome": "...", "permissoes": ["documentos"] }`.
- `GET/POST /api/v1/permissoes`, `GET/PUT/DELETE /api/v1/permissoes/:id` (Permissão `permissoes`). As seis Permissões dos recursos iniciais não podem ser renomeadas nem removidas.
- Nova Permissão entra automaticamente no Papel Administrativo, que sempre concentra todas.
- O Papel Administrativo não pode ser editado nem removido (`400 PAPEL_ADMINISTRATIVO_PROTEGIDO`).
- Toda alteração de Papel e Permissão gera auditoria.

## Auditoria

- `GET /api/v1/auditoria` (Permissão `auditoria`) lista eventos paginados: `page`, `perPage` (máx. 100), `de`, `ate`, `usuario` (CPF), `evento`/`acao`, `filial`. Resposta: `{ page, perPage, total, eventos }`.
- O `actor` é sempre CPF mascarado; a consulta por `usuario` aceita o CPF e compara com o mascarado.
- O registro é append-only; UPDATE e DELETE são bloqueados por trigger.
- Retenção de 12 meses: `npm run audit:retention` descarta eventos mais antigos. A purga abre uma exceção explícita na trigger (`portal.audit_retention = 'on'`); o DELETE comum continua proibido.

## Regras Funcionais

- `GET/POST /api/v1/regras`, `GET/PUT/DELETE /api/v1/regras/:id` (Permissão `papeis`). Corpo: `{ "departamentoId": N, "cargoId": "GUID", "papeis": [ids] }`.
- A regra casa pelo **Departamento canônico** (`departamentoId`) e pelo **Cargo** (`cargoId` = `idfuncao`). Renomear no RH não quebra a regra.
- Várias regras que casam somam os Papéis. Regras não podem conceder o Papel Administrativo.
- No login, as Concessões AUTOMATICA são recalculadas para todos os Vínculos; na troca de Filial, para aquela Filial. Só as AUTOMATICA daquela Filial são removidas; as MANUAL nunca são tocadas.
- Concessões e revogações automáticas geram auditoria (`concessao_automatica_criada`/`concessao_automatica_removida`).

## Referências (Departamentos, Cargos e Filiais)

- `GET /api/v1/referencias` (Permissão `papeis`) devolve `{ departamentos[], cargos[], filiais[] }` para popular os dropdowns numa só chamada.
- `GET /api/v1/referencias/departamentos` → `{ departamentos: [{ id, nome, ativo }] }`.
- `GET /api/v1/referencias/cargos` → `{ cargos: [{ id, codigo, nome, ativo }] }` (`id` = `idfuncao`, `codigo` = `cdchamada`).
- `GET /api/v1/referencias/filiais` → `{ filiais: [{ codigo, nome }] }`.
- `?incluirInativos=true` inclui Departamentos/Cargos inativos; o padrão é só ativos.
- **Departamentos canônicos ficam no Portal**: o Alterdata tem uma linha por Filial (vários `iddepartamento` para o mesmo nome). O Portal agrupa por nome normalizado e guarda o mapa `iddepartamento → departamento canônico`, então rename no RH não muda o id usado pela regra.
- Carga inicial/atualização: `npm run referencias:sync`. O login/recálculo também mapeia sob demanda o `iddepartamento` do vínculo.
- Somente `SELECT` no Alterdata. Estrutura organizacional, sem CPF/nome/e-mail. Alterdata indisponível → `503 ALTERDATA_UNAVAILABLE`.

### Sincronização automática (A + D + C)

- **A — timer diário**: unidades em `deploy/systemd/`. Instalação:
  ```sh
  mkdir -p ~/.config/systemd/user
  cp deploy/systemd/portal-referencias-sync.service deploy/systemd/portal-referencias-sync.timer ~/.config/systemd/user/
  systemctl --user daemon-reload
  systemctl --user enable --now portal-referencias-sync.timer
  systemctl --user list-timers --all | grep referencias
  ```
  Roda todo dia às 03:17 (com atraso aleatório de até 15 min e catch-up se a máquina estava desligada). Logs: `journalctl --user -u portal-referencias-sync.service`.
- **D — fallback sob demanda**: se um `cargoId` não existir no Portal, `obterCargo` busca no Alterdata (`funcoesb`), grava e segue. Se um `departamentoId` não existir, dispara o sync de departamentos e tenta de novo. Isso cobre itens criados entre dois timers.
- **C — gatilho manual**: `POST /api/v1/referencias/sync` (Permissão `papeis`) força a sincronização e devolve `{ cargos, origensDepartamento, departamentos }`. Bom para um botão “Atualizar catálogo” no painel.
- O sync é idempotente: só faz `SELECT` no Alterdata e upsert no Portal.
- Registro da decisão: `docs/adr/0008-sincronizacao-de-referencias.md` (PDF em `docs/adr/0008-sincronizacao-de-referencias.pdf`).

## Concessões manuais

- `GET /api/v1/usuarios/:id/concessoes` (Permissão `usuarios`) lista Concessões manuais e automáticas do Usuario.
- `POST /api/v1/usuarios/:id/concessoes/manuais` com `{ "papelId": N }` concede o Papel com origem MANUAL e escopo global (todas as Filiais do Usuario).
- `DELETE /api/v1/usuarios/:id/concessoes/manuais/:papelId` revoga a Concessão manual. Concessões automáticas não são afetadas por esse endpoint.
- A Concessão manual sobrevive ao recálculo automático e à troca de Filial; só sai por remoção explícita.
- O Papel Administrativo só é concedido manualmente (o bootstrap cria o primeiro).
- Concessão e revogação manuais geram auditoria (`concessao_manual_criada`/`concessao_manual_removida`).

## Documentos

- `POST /api/v1/documentos` (multipart, Papel Administrativo) publica um documento: campos `titulo`, `departamentoId`, `filial` e arquivo no campo `arquivo`. Cria a versão 1.
- `POST /api/v1/documentos/:id/versoes` (multipart, Papel Administrativo) publica nova versão e move o ponteiro da vigente.
- `GET /api/v1/documentos` (Permissão `documentos`) lista os documentos da Filial escolhida compatíveis com o Departamento canônico do Vínculo. Administrador vê todos os da Filial.
- `GET /api/v1/documentos/:id/download` (Permissão `documentos`) baixa a versão vigente apenas se o Usuario tem Vínculo ativo naquela Filial com o mesmo Departamento (`departamento_id`), ou é Administrador.
- `GET /api/v1/documentos/:id/versoes` (Papel Administrativo) lista o histórico.
- A resposta do documento traz `departamento: { id, nome }`.
- Tipos aceitos: PDF, DOCX, XLSX, PNG e JPEG, até 20 MB; o conteúdo é conferido pela assinatura do arquivo. Versões são imutáveis (trigger bloqueia UPDATE).
- Bytes ficam em `documento_versoes.bytes` (bytea), na mesma transação dos metadados.
- Upload e download geram auditoria (`documento_publicado`, `documento_versao_publicada`, `documento_baixado`).

## Usuarios, bloqueios e LGPD

- `GET /api/v1/usuarios?page&perPage` (Permissão `usuarios`) lista Usuarios com CPF mascarado. `GET /api/v1/usuarios/:id` traz o detalhe.
- `POST /api/v1/usuarios/:id/bloquear` marca `ativo=false`, incrementa `session_version` e revoga os refresh tokens: o acesso cai na hora. `POST /api/v1/usuarios/:id/desbloquear` reativa; o Usuario precisa logar de novo.
- `GET /api/v1/usuarios/bloqueios-email` lista CPFs (mascarados) bloqueados por `EMAIL_AUSENTE`, `EMAIL_INVALIDO` ou `EMAIL_COMPARTILHADO`, com o motivo mais recente. Nunca devolve e-mail.
- `DELETE /api/v1/usuarios/:id` apaga o Usuario (cascata de Concessões e refresh tokens), remove `access_links` e `login_attempts` do CPF e purga a auditoria com aquele `actor`, mantendo um evento `usuario_apagado` como registro mínimo. Não é possível apagar o próprio Usuario.
- Bloqueio, desbloqueio e exclusão geram auditoria; o CPF aparece sempre mascarado.

## Primeiro deploy — passo obrigatório

Antes de usar o painel administrativo, crie o primeiro administrador (executa uma única vez, com o CPF informado na hora):

```sh
npm run db:migrate
npm run referencias:sync
npm run bootstrap:admin -- <CPF_DO_ADMIN>
```

O `referencias:sync` carrega Departamentos e Cargos do Alterdata (somente leitura) para as tabelas canônicas do Portal. Pode ser reexecutado a qualquer momento para atualizar nomes/novos itens.

O comando cria as seis Permissões, o Papel **Administrativo**, o Usuario daquele CPF (sem senha) e a Concessão com origem MANUAL. Rodar de novo para o mesmo CPF não duplica nada. O CPF não fica gravado no repositório. Depois, o próprio administrador define a senha pelo fluxo de primeiro acesso (o link vai para o e-mail do Alterdata).

**Se esse passo for esquecido, nenhum Papel Administrativo existirá**: regras funcionais nunca concedem papel admin, e não haverá como administrar usuários, papéis ou documentos.

Outros administradores são criados pelo próprio painel.

Registro detalhado (por que o passo é obrigatório, sintomas `401/403/404` e validação): `docs/adr/0009-bootstrap-admin-acesso-referencias.md` (PDF em `docs/adr/0009-bootstrap-admin-acesso-referencias.pdf`).

## Documentação interativa da API

- Com a API rodando, abra `http://localhost:3000/api/v1/docs` (Scalar). Mostra parâmetros, corpo, exemplos de request/response e permite testar as chamadas.
- A spec OpenAPI 3.1 fica em `docs/api/openapi.yaml` e é servida em `GET /api/v1/openapi.yaml`.
- `DOCS_ENABLED=true|false` liga/desliga as rotas. Padrão: ligado fora de produção; desligado em produção.
- `DOCS_ACCESS_LOG` (padrão `true`) registra cada acesso à doc: JSON `DOCS_ACCESS` no stdout (IP, user-agent, método, caminho) e evento `docs_acessado` na auditoria, com `ip` e `user_agent`. Consulta: `GET /api/v1/auditoria?evento=docs_acessado` (Permissão `auditoria`).
- Atrás de proxy, defina `TRUST_PROXY` (`true`, número de proxies ou lista de sub-redes) para o log e o rate limit usarem o IP real; sem isso `req.ip` é o IP do proxy.
- O site carrega a UI do Scalar via CDN; a spec é sempre local.
- O HTML também pode ser aberto direto de `docs/api/index.html` (usa `./openapi.yaml`).
- Os `servers` da spec são **dinâmicos**: a doc detecta o host/porta por onde você abriu (`http://IP:porta/api/v1/docs`) e o “Test Request” usa esse endereço. Para fixar uma URL pública (ex.: atrás de proxy), defina `API_PUBLIC_URL=https://api.exemplo.com/api/v1`.
