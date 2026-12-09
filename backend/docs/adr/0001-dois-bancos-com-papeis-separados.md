# Dois bancos PostgreSQL com papéis separados

Dados funcionais ficam no banco do Alterdata, acessado somente leitura; contas, senhas, papéis, documentos e auditoria ficam no banco do Portal. Assim o Alterdata permanece intocável como fonte oficial e o Portal tem autonomia sobre seu próprio estado.

**Consequences**: Nenhuma chave estrangeira cruza os bancos. A relação entre Colaborador e Usuario é feita por CPF.
