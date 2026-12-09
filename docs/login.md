# Login

O Portal tem dois logins. Uma variável escolhe qual vale:

| `REACT_APP_AUTH` | Login | Uso |
|---|---|---|
| vazio (padrão) | Backend antigo (`/logar`, `REACT_APP_BACKEND`) | Produção e beta |
| `novo` | API nova do Portal (`/api/v1/auth/*`) | Teste local |

Com `novo`, só o login e a sessão funcionam. Home, contra-cheque, Guia, Ramais, Qualidade e as telas
de administração ainda leem o usuário do login antigo e quebram até serem migradas.

## Telas e rotas (modo `novo`)

| Rota | Tela |
|---|---|
| `/login` | CPF e senha |
| `/primeiro-acesso` | Pede o link de primeiro acesso por CPF |
| `/primeiro-acesso?token=...` | Cria a senha (é o link do e-mail) |
| `/recuperacao` | Pede o link de nova senha por CPF |
| `/recuperacao?token=...` | Define a nova senha |
| `/filial` | Escolha da unidade, só se o CPF tem mais de um vínculo |

## Fluxo de entrada

1. `POST /auth/login` com CPF só com números. Devolve `accessToken` (15 min) e grava o cookie
   `refresh_token` (httpOnly).
2. `GET /colaborador/dados-funcionais`. Se responder `FILIAL_NAO_ESCOLHIDA`, lista os vínculos.
   Com um vínculo, escolhe sozinho; com mais, abre `/filial`.
3. `POST /colaborador/filial` devolve um token novo já com a Filial.

## Sessão

- O `accessToken` fica só em memória. Nada de token em `localStorage`.
- Ao reabrir a aba, `POST /auth/refresh` usa o cookie e devolve a sessão sem pedir senha.
- Chamada com 401 renova o token uma vez e repete. Se a renovação falha, volta para `/login`.
- O refresh rotaciona o cookie, então chamadas simultâneas dividem uma única renovação.
- Sair chama `POST /auth/logout` e limpa a sessão local mesmo sem rede.

## Mensagens de erro

A tela decide pelo `code` do erro, nunca pelo texto.

| Código | O que a pessoa vê |
|---|---|
| `CREDENCIAIS_INVALIDAS` | CPF ou senha inválidos. |
| `MUITAS_TENTATIVAS` | Muitas tentativas. Tente de novo em alguns minutos. |
| `ACESSO_ENCERRADO` | Seu acesso foi encerrado. Fale com o RH. |
| `LINK_INVALIDO` | Link inválido ou expirado, com botão para pedir outro. |
| `SENHA_JA_DEFINIDA` | Orienta a usar "Esqueci minha senha". |
| `SENHA_FRACA` | Mensagem da política, com os detalhes da API. |
| Sem resposta | Não foi possível conectar ao servidor. |

Pedir link (primeiro acesso ou recuperação) responde sempre igual, exista o CPF ou não.
A tela segue o mesmo princípio e não confirma se o CPF existe.

## Configuração

| Variável | Para que |
|---|---|
| `REACT_APP_AUTH` | `novo` liga a API nova. |
| `API_PORTAL_ALVO` | Só no `npm start`: endereço da API, ex. `http://192.168.1.214:3000`. |
| `REACT_APP_API_PORTAL` | Build publicado: URL completa da API. Padrão `/api/v1`. |

No `npm start`, `src/setupProxy.js` repassa `/api/v1` para `API_PORTAL_ALVO`. Assim o navegador vê
mesma origem: sem CORS e com o cookie funcionando.

## Como testar local

1. No `FrontEnd/.env`, acrescente `REACT_APP_AUTH="novo"` e `API_PORTAL_ALVO="http://192.168.1.214:3000"`.
2. `npm start` e abra http://localhost:3000/frontend-qualidade-SMRE/#/login. Precisa estar na rede interna.
3. Primeiro acesso: peça o link por CPF, abra o e-mail e crie a senha.
4. Entre. Confira que F5 mantém a sessão e que "Sair" volta ao login.

## Pendências antes de publicar

- **HTTPS e domínio.** O beta (GitHub Pages) é https e o navegador bloqueia chamada a `http://192.168...`.
- **CORS.** A API não responde cabeçalhos CORS para outra origem. Precisa liberar a origem do Portal
  com credenciais.
- **Cookie entre domínios.** O refresh usa `SameSite=Lax`: não vai em chamada de outro site. Portal e
  API precisam estar no mesmo site (ex. `portal.smrede.net.br` e `api.smrede.net.br`).
- **Link do e-mail.** O Portal usa rota com `#`. `APP_BASE_URL` da API precisa terminar em `/#`
  (ex. `https://.../frontend-qualidade-SMRE/#`), senão o link abre sem rota. O caminho do link de
  recuperação deve ser `/recuperacao?token=...`.
- **Tamanho da senha.** A spec exige 10 caracteres; a decisão é não ter mínimo. A tela não valida
  tamanho e mostra o que a API devolver em `SENHA_FRACA`.
- **Telas antigas.** Migrar uma a uma para a API nova, depois remover o login antigo.
