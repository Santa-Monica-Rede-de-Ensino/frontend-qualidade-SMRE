# Acesso administrativo exige o bootstrap do primeiro Administrador

- **Status:** Aceito
- **Data:** 2026-12-04
- **Contexto:** Portal do Colaborador — RBAC e APIs de referência

## Contexto

As APIs administrativas do Portal — inclusive as de referência (`/referencias`, `/referencias/departamentos`, `/referencias/cargos`, `/referencias/filiais`) — são protegidas por **Permissão**, não por rota. Cada requisição exige:

1. `Authorization: Bearer <accessToken>` válido;
2. Usuario ativo;
3. a Permissão exigida pela rota — no caso das referências, `papeis`.

As Permissões vêm de **Papéis** e estes vêm de **Concessões** ao Usuario. Em um Portal recém-migrado, as tabelas `papeis`, `permissoes` e `concessoes` estão vazias. Nenhum Usuario tem acesso administrativo até que o primeiro Administrador seja criado.

## Sintoma observado

No ambiente local havia **2 Usuarios** cadastrados, mas **0 Papéis e 0 Permissões**:

```
usuarios: 2
papeis: 0
permissoes: 0
```

Resultado nas chamadas:

| Chamada | Resultado |
|---|---|
| `GET /api/v1/referencias/departamentos` sem token | `401 NAO_AUTENTICADO` |
| `GET /api/v1/referencias/departamentos` com token de usuário sem papel | `403 SEM_PERMISSAO` |
| `GET /api/v1/departamentos` (caminho errado) | `404 NAO_ENCONTRADO` |

Ou seja: o problema não era a API nem o banco — era a **ausência do bootstrap**.

## Por que o bootstrap precisa ser feito

- **Não existe Administrador automático.** Regras Funcionais nunca concedem o Papel Administrativo, e o cadastro de Usuario não cria Papel. O bootstrap é o único caminho inicial.
- **RBAC falha fechado.** Sem a Permissão `papeis`, o endpoint nega. Isso é intencional: estrutura organizacional e administração não podem ficar públicas.
- **Sem bootstrap não há como administrar nada.** Não há como criar Papéis, Permissões, Regras, publicar Documentos ou consultar Auditoria, porque todas as rotas administrativas dependem de Permissão.
- **Segurança.** O primeiro Administrador é criado por comando executado no deploy, com o CPF informado na hora (não versionado), e a Concessão fica registrada como `MANUAL` — coerente com a decisão de que papel administrativo só é concedido manualmente.

## O que o comando faz

```sh
npm run bootstrap:admin -- <CPF_DO_ADMIN>
```

Em uma transação no **Portal** (o Alterdata não é escrito):

1. Cria as seis Permissões iniciais: `colaboradores`, `documentos`, `usuarios`, `papeis`, `permissoes`, `auditoria`.
2. Cria o Papel **Administrativo** (`administrativo = true`) com todas as Permissões.
3. Cria ou reaproveita o Usuario daquele CPF (sem definir senha).
4. Registra a Concessão do Papel ao Usuario com origem `MANUAL`.
5. Grava auditoria `bootstrap_admin` com o CPF mascarado.

O comando é **idempotente**: rodar de novo para o mesmo CPF não duplica Papel, Permissões nem Concessão. Se o Usuario já existir (com senha), ele é reaproveitado.

> O comando **não define senha**. Se o Usuario ainda não tiver senha, ele deve concluir o primeiro acesso pelo link enviado ao e-mail do Alterdata. Se já tiver, pode logar normalmente.

## Como corrigir e validar

```sh
# 1) cria Papel/Permissões/Concessão para o CPF
npm run bootstrap:admin -- <CPF_DO_ADMIN>

# 2) login
TOKEN=$(curl -s -X POST http://localhost:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"cpf":"<CPF>","senha":"<SENHA>"}' | jq -r .accessToken)

# 3) referências
curl -s http://localhost:3000/api/v1/referencias -H "Authorization: Bearer $TOKEN"
```

Resposta esperada: `200` com `departamentos`, `cargos` e `filiais`.

No caso real deste ambiente, após rodar o bootstrap para a conta que havia logado por último:

```
permissoes: 6
papeis_admin: 1
concessoes_manual: 1

GET /api/v1/referencias -> 200
{ departamentos: 72, cargos: 507, filiais: 17 }
```

Os 72 são os departamentos ativos; `?incluirInativos=true` mostra os 94 canônicos.

## Diagnóstico rápido

| Sintoma | Causa provável | Ação |
|---|---|---|
| `401 NAO_AUTENTICADO` | Sem token, token expirado ou sessão revogada | Fazer login e enviar `Authorization: Bearer` |
| `403 SEM_PERMISSAO` | Usuario sem a Permissão `papeis` | Rodar o bootstrap para o CPF correto ou conceder um Papel com `papeis` |
| `404 NAO_ENCONTRADO` em `/departamentos` | Caminho errado | Usar `/referencias/departamentos` |
| `403` mesmo após bootstrap | Bootstrap foi feito no CPF de outra conta | Rodar para o CPF que está logando |
| `503 ALTERDATA_UNAVAILABLE` | Alterdata fora | Restabelecer a fonte; a API falha fechado |

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Criar Administrador automaticamente no primeiro login | Elevaria privilégio sem controle e violaria a regra de papel admin somente manual. |
| Liberar `/referencias` sem autenticação | Expõe estrutura organizacional e fura o RBAC. |
| Semear Papel/Permissões na migração, sem Concessão | Ajudaria, mas ninguém teria o Papel; o acesso continuaria negado. |
| Conceder admin por variável de ambiente a cada request | Inseguro e imprevisível; a Concessão precisa ser auditável. |

## Riscos e limitações

- O CPF informado precisa ser o da conta que será usada; se houver mais de uma conta, rode para a correta.
- O bootstrap não cria senha; depende do fluxo de primeiro acesso (e-mail do Alterdata) ou de senha já existente.
- Outros administradores devem ser concedidos pelo próprio painel, com o Papel Administrativo.
- O comando escreve somente no Portal; o Alterdata permanece somente leitura.

## Critérios de aceite

- Após o bootstrap, existe 1 Papel Administrativo com as 6 Permissões.
- O Usuario do CPF informado tem Concessão `MANUAL` desse Papel.
- `GET /referencias` responde `200` com Departamentos, Cargos e Filiais.
- Rodar o comando duas vezes não duplica nada.
- Auditoria registra `bootstrap_admin` sem CPF completo.

## Referências

- ADR 0004 — Papéis administrativos nunca automáticos.
- ADR 0006 — Usuario por CPF com Filial escolhida.
- ADR 0007 — Concessão manual global ao Usuario.
- `src/services/bootstrapAdmin.js`, `src/scripts/bootstrap-admin.js`.
- `docs/OPERACAO.md` — seção “Primeiro deploy — passo obrigatório”.
