# Aniversário do dia: indicador calculado no backend, sem expor a data

O Portal precisa avisar o Colaborador quando o dia do login é o do seu aniversário. A data de nascimento existe no Alterdata (`wdp.vw_funcionariossmrede.dtnascimento`), mas o requisito de privacidade diz que ela não é exposta pela API.

A decisão: o backend compara mês e dia no fuso `America/Sao_Paulo` e devolve apenas `aniversarioHoje: true|false` dentro de `GET /colaborador/dados-funcionais` — endpoint que o front já chama após o login.

**Considered Options**:

- Devolver `dtnascimento` completa e deixar o front decidir — descartado: contraria o requisito de não expor nascimento e o front pode estar em outro fuso.
- Devolver dia e mês, sem ano — descartado por ora: menos exposição que a data completa, mas ainda entrega dado pessoal que ninguém pediu; se surgir "próximos aniversários", é uma decisão nova.
- Endpoint próprio (`GET /colaborador/aniversario`) — descartado: uma request extra no login por um booleano.
- Calcular no front com data vinda da API — descartado pelo mesmo motivo do fuso, além de duplicar regra em cada cliente.

**Consequences**:

- `aniversarioHoje` é sempre presente e `false` quando o Alterdata não traz a data, então o front não precisa de tratamento especial.
- Nascido em 29/02 recebe `true` em 28/02 quando o ano não é bissexto e em 29/02 quando é. Em 28/02 de ano bissexto continua `false`.
- O campo é derivado em tempo de requisição: nenhuma coluna nova, nenhuma migração e nenhum dado de nascimento em log ou resposta.
- Quem quiser mês/dia para outras telas precisa de uma decisão nova (e de novo ADR), não de uma mudança silenciosa neste contrato.
