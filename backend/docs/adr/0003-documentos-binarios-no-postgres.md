# Documentos binários no PostgreSQL

Arquivos internos são gravados como `bytea` no banco do Portal, junto de metadados, versão e regras de acesso. Não há object storage disponível ainda, então storage S3-compatible foi descartado para não criar infraestrutura nova.

**Consequences**: Banco e backups crescem com os arquivos. Uma migração futura para storage externo exigirá mudança de esquema e rotina de migração.
