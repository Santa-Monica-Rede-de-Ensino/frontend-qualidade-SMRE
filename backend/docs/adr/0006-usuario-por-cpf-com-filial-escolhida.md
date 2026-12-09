# Usuario por CPF, com Filial escolhida após o login

Um CPF corresponde a um único Usuario, mesmo quando o Colaborador atua em várias Filiais. Após autenticar, ele escolhe a Filial ativa; permissões, regras funcionais e acesso a documentos são avaliados para essa Filial.

**Considered Options**: um Usuario por (CPF, Filial) — descartado porque o login é por CPF e criaria contas duplicadas para o mesmo professor. União de acessos de todas as Filiais — descartada porque daria acesso a documentos de Filiais onde o Colaborador não está atuando.

**Consequences**: Uma sessão cobre uma Filial por vez; trocar de Filial exige nova escolha (e reavaliação das regras).
