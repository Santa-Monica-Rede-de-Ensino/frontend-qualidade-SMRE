# Requisitos — Portal do Colaborador (em discussão)

Documento vivo. Decisões aqui ainda podem mudar até a aprovação da arquitetura.

## Autenticação

- Login com CPF e senha; senha guardada apenas no banco do Portal.
- Após o login, o Usuario escolhe a Filial na qual atua; Regras Funcionais e acesso a documentos usam a Filial escolhida.
- Na renovação do token, o CPF é checado no Alterdata; se não estiver mais ativo, o acesso é revogado e um novo login é exigido.
- Reavaliação das Regras Funcionais acontece no login.
- Primeiro acesso e recuperação por link de uso único enviado ao e-mail cadastrado no Alterdata.
- SMTP: `smtp.smrede.rio.br:8025`, remetente `kyocera@smrede.rio.br`; senha apenas por variável de ambiente.
- E-mail ausente, inválido ou compartilhado com outro CPF bloqueia o acesso até correção na base de origem: nenhum link é enviado, mensagem genérica ao usuário e motivo registrado em auditoria.
- Painel administrativo lista CPFs mascarados bloqueados e o motivo, sem expor e-mail de terceiros.
- Access token JWT curto; refresh token opaco em cookie httpOnly; bloqueio administrativo revoga acesso imediatamente.
- Política de senha: mínimo de 10 caracteres, senhas comuns bloqueadas, 5 tentativas por 15 minutos.

## Dados funcionais

- Alterdata é a fonte oficial e é consultado ao vivo, somente leitura.
- Nenhuma cópia local de dados funcionais no Portal.
- Com Alterdata indisponível, login e reavaliação de acesso falham (fail-closed).
- Campos expostos ao colaborador: nome, cargo, departamento, Filial, data de admissão e o indicador `aniversarioHoje` (se hoje é o dia do seu aniversário, calculado no servidor). Endereço, identidade, data de nascimento, telefone e CPF não são expostos.
- Nomes de tabelas e colunas serão descobertos com usuário readonly; não serão presumidos.

### Descoberta real do Alterdata (readonly, 04/12/2026)

- View de funcionários ativos: `wdp.vw_funcionariossmrede` — 1784 linhas, 17 empresas (`empresa` 0001 a 0021).
- Campos úteis confirmados: `nrcpf` (11 dígitos), `nmfuncionario`, `usuarioswmail`, `nmdepartamento`, `nmfuncao`, `dtadmissao`, `empresa`, `cdchamada`.
- `dtnascimento` existe e está preenchida em todas as linhas; o Portal usa **só** para calcular `aniversarioHoje` e nunca devolve a data (ADR 0010).
- Origem: `wdp.f000XX` (uma tabela por empresa) join `wdp.depto` por `iddepartamento` e `wdp.funcoesb` por `idfuncao`; ativos têm `dtdemissao IS NULL`.
- CPFs: 1641 distintos; 111 têm vínculos em mais de uma empresa; 1 tem dois vínculos na mesma empresa; máximo de 4 vínculos por CPF.
- As "empresas" da view são Filiais com CNPJs distintos, não empresas separadas.
- E-mails: 84 vazios, 20 em formato suspeito. Dos 111 e-mails repetidos, 108 são o mesmo CPF em Filiais diferentes (normais) e 3 são CPFs diferentes usando o mesmo e-mail (corrigir na origem).
- Departamentos: `wdp.depto` tem 549 registros, 112 nomes distintos, `sttipo` A (477) e S (72), `cdclassificacao` 1, 1.01, 2, 3, 5, 6. Funcionários ativos só aparecem em departamentos `A`.
- Não existe coluna ou tabela chamada subdepartamento no Alterdata.

## Papéis e concessões

- Cargo é dado do Alterdata; Papel é conjunto de Permissões no Portal.
- Regras funcionais ficam em tabela administrável do Portal; quando várias casam, os Papéis são unidos (sem precedência).
- Cada Concessão registra origem AUTOMATICA ou MANUAL.
- Na mudança de Cargo ou Departamento: conceder novos Papéis automáticos e remover os automáticos que deixaram de ser válidos.
- Concessão manual é global ao Usuario (vale em todas as Filiais em que ele tem Vínculo) e só sai por remoção explícita de administrador.
- Concessões automáticas são escopadas à Filial em que foram calculadas.
- Papéis administrativos nunca são concedidos automaticamente.

## Documentos

- Documentos internos restritos por Departamento e por Filial.
- Upload cria nova versão imutável; ponteiro para versão vigente; histórico consultável.
- Qualquer portador de **Papel Administrativo** pode publicar; nova versão entra em vigor imediatamente; sem aprovação.
- Arquivos armazenados como `bytea` no PostgreSQL do Portal; S3-compatible indisponível.
- Limite de 20 MB por arquivo; tipos aceitos: PDF, DOCX, XLSX, PNG e JPEG.

## Auditoria

- Registrar login (sucesso e falha), tentativa de primeiro acesso bloqueada (com motivo), concessão/revogação de Papel, alteração de Usuario e upload/download de documento.
- Retenção de 12 meses; nunca registrar senha ou token.

## Contrato da API

- Base `/api/v1`.
- Paginação `page` / `perPage`.
- Erro `{ error: { code, message, details } }`.
- Origens CORS liberadas por variável de ambiente.

## Testes

- Jest + Supertest com Postgres de teste isolado (Docker Compose).
- SMTP falso nos testes; consulta ao Alterdata substituída por fixture.
- Casos obrigatórios: login, link de uso único, expiração, escolha de Filial, regras de Papel e bloqueio de documento.

## Deploy e observabilidade

- Dockerfile + Docker Compose (API + Postgres do Portal); configuração por variáveis de ambiente.
- Logs JSON com correlation id; endpoint `/health`.

## LGPD

- CPF nunca em log e mascarado em resposta (`***.123.456-**`).
- Hash forte de senha; token nunca logado.
- Exclusão de Usuario apaga Concessões e auditoria associada, mantendo o mínimo legal.

## Pendências não bloqueantes

- Significado de `sttipo` A/S e `cdclassificacao` (fora das regras por enquanto).
