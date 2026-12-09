# Sincronização do catálogo de referências (A + D + C)

- **Status:** Aceito
- **Data:** 2026-12-04
- **Contexto:** Portal do Colaborador — Departamentos, Cargos e Filiais

## Contexto

O Portal precisa de dropdowns de **Departamento**, **Cargo** e **Filial** para montar Regras Funcionais e publicar Documentos. A fonte oficial é o **Alterdata**, consultado somente para leitura.

No Alterdata:

- **Cargo** tem identidade estável em `wdp.funcoesb.idfuncao` (GUID) e um código humano em `cdchamada` (ex.: `000072`). O nome pode ser renomeado.
- **Departamento** é uma linha por Filial em `wdp.depto`: o mesmo nome aparece em várias Filiais com `iddepartamento` diferentes e até `cdchamada` diferentes. Não existe um código global de departamento.
- **Filial** é `empresa` + `nomeempresa` na view `wdp.vw_funcionariossmrede`.

Para que **renomear no RH não quebre Regras nem ACL de documentos**, o Portal passou a guardar:

- Departamentos canônicos em `departamentos` + mapa `departamento_origens` (`iddepartamento` → canônico).
- Cargos por `idfuncao` em `cargos`.
- Regras por `departamento_id` + `cargo_id`.
- Documentos por `departamento_id`.

## Problema

Esse catálogo local pode ficar desatualizado:

1. Cargo criado no Alterdata entre duas cargas não aparece no Portal e impede criar Regra.
2. Departamento novo sem nenhum colaborador logando não aparece no dropdown.
3. Rename só é percebido quando alguém daquele setor loga.
4. Rodar `npm run referencias:sync` manualmente é fácil de esquecer.

Ao mesmo tempo, não queremos colocar I/O do Alterdata em todo request nem escrever no Alterdata.

## Decisão

Adotamos três camadas complementares:

### A — Timer diário

Um **timer systemd de usuário** executa `npm run referencias:sync` todos os dias às 03:17, com `Persistent=true` (recupera execução perdida) e atraso aleatório de até 15 minutos.

- Unidades versionadas em `deploy/systemd/`.
- Independe de a API estar no ar.
- Evita agendador interno e concorrência entre instâncias.

### D — Fallback sob demanda

- `obterCargo(id)` consulta o Portal; se não achar, busca `funcoesb` no Alterdata, grava em `cargos` e segue. Cargo novo já pode ser usado em Regra imediatamente.
- `obterDepartamento(id)` dispara a sincronização de departamentos e tenta de novo se o id não existir, cobrindo itens recém-criados.
- O login/recálculo continua mapeando `iddepartamento` do vínculo sob demanda e atualiza o nome canônico quando todas as origens concordam.

### C — Gatilho manual

`POST /api/v1/referencias/sync` (Permissão `papeis`) força a sincronização e devolve `{ cargos, origensDepartamento, departamentos }`. Serve para um botão “Atualizar catálogo” no painel, sem esperar o timer.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Só sync manual | Depende de disciplina; já foi esquecido na prática. |
| Só agendador dentro da API | Acopla I/O do Alterdata ao processo, duplica em múltiplas instâncias e exige lock. |
| Só lazy | Não popula dropdown de item sem colaborador ativo e não atualiza catálogo parado. |
| Escrever no Alterdata | Fora de escopo e inseguro: a fonte é somente leitura. |

## Modelo de dados (Portal)

- `departamentos (id, nome, nome_normalizado UNIQUE, ativo, revisar)`
- `departamento_origens (iddepartamento PK, departamento_id, nome_origem, idempresa, ativo)`
- `cargos (idfuncao PK, cdchamada, nome, ativo)`
- `regras_funcionais.departamento_id`, `regras_funcionais.cargo_id`
- `documentos.departamento_id`

Normalização do nome: sem acento, minúsculo, pontuação vira espaço, espaços colapsados. Isso junta variantes como `APOIO PEDAGOGICO` e `APOIO PEDAGÓGICO`.

## Operação

```sh
# carga inicial / manual
npm run referencias:sync

# timer
mkdir -p ~/.config/systemd/user
cp deploy/systemd/portal-referencias-sync.service \
   deploy/systemd/portal-referencias-sync.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now portal-referencias-sync.timer
systemctl --user list-timers --all | grep referencias
journalctl --user -u portal-referencias-sync.service

# sob demanda
curl -X POST http://localhost:3000/api/v1/referencias/sync \
  -H "Authorization: Bearer $TOKEN"
```

O sync é **idempotente**: só faz `SELECT` no Alterdata e upsert no Portal.

## Riscos e limitações

- **Rename divergente entre Filiais**: se apenas uma Filial renomear, o canônico é mantido e marcado `revisar=true`. Ainda não há tela de merge/split; é o próximo passo.
- **Departamento novo sem login**: aparece no próximo timer ou em `POST /referencias/sync`.
- **Alterdata indisponível**: sync e operações dependentes falham fechado (`503`); o timer tenta de novo no dia seguinte.
- **Concorrência**: timer e endpoint podem coincidir. Os upserts são idempotentes, mas um advisory lock dedicado é melhoria futura.
- **Custo**: carga pequena (516 cargos, 549 origens de departamento); não impacta a API.

## Critérios de aceite

- Cargo novo do Alterdata pode ser usado em Regra sem sync prévio.
- Catálogo é atualizado diariamente sem intervenção.
- Administrador consegue forçar atualização pela API.
- Nenhuma escrita no Alterdata.
- Suíte automatizada verde.

## Referências

- Migrações `010_referencias.sql`, `011_regras_por_ids.sql`, `012_documentos_departamento_id.sql`.
- `src/services/referencias.js`, `src/routes/referencias.js`, `src/scripts/referencias-sync.js`.
- `deploy/systemd/portal-referencias-sync.{service,timer}`.
- `docs/OPERACAO.md` e `docs/api/openapi.yaml`.
