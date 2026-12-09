# Portal do Colaborador

Backend que oferece autenticação, dados funcionais e documentos internos aos colaboradores de uma empresa.

## Language

**Colaborador**:
Pessoa vinculada à empresa, identificada pelo CPF e cujos dados funcionais são mantidos no **Alterdata**.
_Avoid_: Funcionário, empregado

**Usuario**:
Conta de acesso ao Portal, associada a um **Colaborador** por CPF.
_Avoid_: Conta, login, usuário do Alterdata

**Alterdata**:
Sistema de registro funcional da empresa e fonte oficial de **Colaboradores**, **Cargos** e Departamentos.
_Avoid_: RH, sistema de RH

**Cargo**:
Denominação do posto funcional de um **Colaborador** no **Alterdata**.
_Avoid_: Papel, perfil, função

**Filial**:
Unidade da empresa com CNPJ próprio. No **Alterdata** cada Filial aparece como uma "empresa" distinta na view de funcionários.
_Avoid_: Empresa, unidade, matriz

**Departamento canônico**:
Departamento do Portal que agrupa os vários registros de `iddepartamento` do **Alterdata** pelo nome normalizado, porque lá existe uma linha por **Filial** para o mesmo nome. **Regra Funcional** e Documento referenciam o Departamento canônico, não a linha de uma Filial.
_Avoid_: Subdepartamento, departamento do Alterdata

**Vínculo**:
Relação de trabalho entre um **Colaborador** e uma **Filial** no **Alterdata**. Um mesmo **Colaborador** pode ter vários Vínculos, por exemplo um professor que atua em Filiais diferentes.
_Avoid_: Contrato, matrícula, empresa

**Papel**:
Conjunto de **Permissões** concedidas a um **Usuario** no Portal.
_Avoid_: Perfil, grupo, role

**Permissão**:
Direito binário de acessar um recurso do Portal. Não há ações distintas dentro de um recurso: ou o acesso existe, ou não existe.
_Avoid_: Direito, escopo, capability, ação

**Concessão**:
Vínculo entre um **Usuario** e um **Papel**, com origem automática (regra funcional) ou manual (administrador).
_Avoid_: Atribuição, vínculo de papel

**Regra Funcional**:
Critério que associa **Departamento** e **Cargo** de um **Colaborador** aos **Papéis** concedidos automaticamente.
_Avoid_: Regra de perfil, mapeamento de cargo

**Papel Administrativo**:
**Papel** reservado à administração do Portal, concedido somente por administrador.
_Avoid_: Perfil admin, role de sistema
