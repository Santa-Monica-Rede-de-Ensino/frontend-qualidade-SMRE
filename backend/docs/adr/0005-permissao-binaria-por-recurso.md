# Permissão binária por recurso

Acesso é modelado como presença ou ausência de uma Permissão sobre um recurso do Portal. Não há granularidade por ação (ler, editar, excluir) nem por rota HTTP.

**Considered Options**: RBAC com recurso + ação — descartado porque o domínio não precisa distinguir ações dentro de um recurso.

**Consequences**: Uma Permissão concede acesso amplo ao recurso. Regras de negócio mais finas, se surgirem, terão que ser modeladas como recursos distintos.
