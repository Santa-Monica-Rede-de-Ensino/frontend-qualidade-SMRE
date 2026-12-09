# Alterdata consultado ao vivo, sem replicação local

Vínculo, cargo e departamento do Colaborador são lidos no Alterdata no momento da autenticação; o Portal não mantém cópia local desses dados. Preferimos isso a um snapshot para não criar uma segunda fonte que pode divergir da oficial.

**Considered Options**: snapshot mínimo com atualização no login — adiado porque reintroduziria dados funcionais no Portal.

**Consequences**: Se o Alterdata estiver indisponível, login e reavaliação de acesso ficam bloqueados. E-mail ausente no Alterdata também bloqueia o acesso: a correção deve ser feita na base de origem, não no Portal. A renovação do token também checa se o CPF continua ativo, então uma demissão encerra o acesso na janela do token curto.
