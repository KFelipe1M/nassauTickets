# NassauTickets — Sistema de Gerenciamento de Filas

## Sobre o projeto

O **NassauTickets** é uma aplicação para gerenciamento de filas e atendimentos, desenvolvida para organizar a emissão e a chamada de senhas em um laboratório de análises clínicas. O sistema permite separar os atendimentos por categoria, acompanhar a situação de cada senha e registrar informações do atendimento.

O projeto está organizado em duas partes principais:

- **Frontend:** aplicação construída com Ionic e Angular, responsável pela interface utilizada pelo atendente.
- **Backend:** API desenvolvida com Node.js, responsável por disponibilizar e persistir os dados das senhas. O backend pode utilizar o banco de dados MySQL. Quando o MySQL não está configurado ou fica indisponível, o sistema utiliza o arquivo local `backend/atendimento.json` como alternativa de armazenamento.

## Tecnologias utilizadas

| Tecnologia | Utilização |
| --- | --- |
| Ionic | Construção da interface da aplicação |
| Angular | Estrutura do frontend, componentes e navegação |
| TypeScript | Implementação da lógica do frontend |
| HTML e SCSS | Estrutura e estilos das telas |
| Node.js | Execução do servidor backend |
| JavaScript | Implementação da API |
| MySQL | Armazenamento persistente dos dados, quando disponível |
| mysql2 | Comunicação do backend com o MySQL |
| RxJS | Gerenciamento de dados assíncronos e estados no frontend |
| Capacitor | Recursos de integração com dispositivos |

## Organização de pastas

A estrutura principal do repositório é:

```text
nassauTickets-main/
├── backend/
│   ├── README.md
│   ├── atendimento.json
│   ├── config.example.json
│   ├── config.json
│   ├── db.js
│   ├── package.json
│   └── server.js
├── frontend/
│   ├── angular.json
│   ├── package.json
│   ├── ionic.config.json
│   └── src/
│       ├── app/
│       │   ├── services/
│       │   ├── tab1/
│       │   ├── tab2/
│       │   ├── tab3/
│       │   └── tabs/
│       └── environments/
├── ionic.config.json
└── README.md
```

### Frontend

O diretório `frontend` contém a aplicação visual. Dentro de `src/app` estão as telas e os módulos de navegação:

- **`tab1`:** tela principal de atendimento, emissão e chamada de senhas.
- **`tab2`:** tela de perfil do atendente e edição de dados apresentados no perfil.
- **`tab3`:** tela Sobre, com informações do projeto e da equipe.
- **`tabs`:** estrutura de navegação por abas.
- **`services`:** arquivo de compatibilidade que reexporta o serviço de atendimento implementado em `tab1`.

O endereço da API utilizado pelo ambiente de desenvolvimento está definido em `frontend/src/environments/environment.ts`:

```typescript
apiUrl: 'http://localhost:3000/api'
```

Se o backend estiver em outro endereço, esse valor deverá ser ajustado para que o frontend consiga acessá-lo.

### Backend

O diretório `backend` contém a API e a lógica de persistência:

- **`server.js`:** cria o servidor HTTP e disponibiliza os endpoints da API.
- **`db.js`:** configura a conexão MySQL, cria o banco e as tabelas necessárias e executa operações de leitura e gravação.
- **`config.example.json`:** modelo de configuração para conexão com o MySQL.
- **`config.json`:** arquivo de configuração utilizado localmente.
- **`atendimento.json`:** armazenamento alternativo dos dados quando o MySQL não está ativo.
- **`package.json`:** dependências e comando de inicialização do backend.

## Funcionalidades

### Emissão de senhas

A aplicação disponibiliza três categorias de senha:

| Sigla | Categoria | Descrição |
| --- | --- | --- |
| SP | Prioritária | Atendimento prioritário |
| SG | Geral | Atendimento geral |
| SE | Retirada de exames | Atendimento para retirada de exames |

As senhas recebem uma identificação que contém a data, o tipo e uma sequência numérica. A numeração é controlada separadamente para cada categoria e reiniciada conforme a mudança do dia.

Após a emissão, a senha passa para a situação de aguardando atendimento.

### Gerenciamento da fila

Na tela **Atendimento**, o operador pode:

- Emitir uma senha de uma das categorias disponíveis.
- Chamar a próxima senha da fila.
- Realizar uma segunda chamada da senha.
- Iniciar o atendimento.
- Encerrar o atendimento.
- Registrar que o usuário não compareceu.
- Consultar as últimas cinco senhas chamadas.

A lógica de chamada considera a alternância de prioridades implementada no código:

```text
SP → (SE ou SG) → SP → (SE ou SG)
```

### Controle do atendimento

O sistema registra diferentes estados para cada senha:

| Estado | Significado |
| --- | --- |
| `EMITIDA` | Senha criada |
| `AGUARDANDO` | Senha aguardando chamada |
| `CHAMADA` | Primeira chamada realizada |
| `CHAMADA_NOVAMENTE` | Segunda chamada realizada |
| `EM_ATENDIMENTO` | Atendimento iniciado |
| `ATENDIDA` | Atendimento finalizado |
| `NAO_COMPARECEU` | Usuário não compareceu |

Também podem ser registrados horários de emissão, chamada, início e fim do atendimento, além do guichê, do atendente e do tempo de atendimento.

### Perfil do atendente

A aba **Perfil** apresenta os dados do atendente e permite editar informações como nome e guichê. As configurações do aplicativo são armazenadas localmente no dispositivo pelo frontend.

### Relatórios e registros

A lógica do serviço contém estruturas e operações para gerar relatórios por dia ou por mês, com informações como:

- Quantidade de senhas emitidas, atendidas e não comparecidas.
- Divisão por categoria.
- Tempo médio de atendimento.

O código também define uma estrutura para registros de auditoria.

> **Observação:** a tela `tab3` atualmente apresenta informações do projeto e da equipe. A implementação de uma tela específica para consulta dos relatórios não está evidenciada na interface fornecida.

## API do backend

O servidor disponibiliza os seguintes endpoints:

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/api/health` | Verifica se o servidor está ativo e informa o tipo de armazenamento utilizado (`mysql` ou `json`). |
| `GET` | `/api/estado` | Retorna o estado atual das senhas, sequências e data de referência. |
| `PUT` | `/api/estado` | Recebe e salva o estado das senhas e das sequências. |

### Consulta de saúde

**Requisição:**

```http
GET http://localhost:3000/api/health
```

A resposta informa se o atendimento está ativo e qual armazenamento está sendo utilizado.

### Consulta do estado

**Requisição:**

```http
GET http://localhost:3000/api/estado
```

O retorno contém, entre outros dados, a lista de senhas, os contadores de cada categoria e a data da sequência.

### Atualização do estado

**Requisição:**

```http
PUT http://localhost:3000/api/estado
Content-Type: application/json
```

O corpo deve conter o campo `senhas` como uma lista. Também pode incluir `sequencias`, `dataSequencia` e `atualizadoEm`.

## Banco de dados e persistência

Quando a conexão MySQL está configurada e disponível, o backend utiliza o banco de dados para armazenar as informações. Na inicialização, o código cria o banco, quando necessário, e as seguintes tabelas:

- **`senhas`:** guarda os dados e o histórico das senhas.
- **`sequencias`:** armazena os contadores por data e categoria.
- **`meta`:** guarda informações auxiliares, como a data da sequência e a última atualização.

O backend também mantém os dados em `atendimento.json`. Se o MySQL não estiver configurado ou ficar indisponível, o servidor utiliza esse arquivo para continuar o funcionamento. O endpoint `/api/health` informa qual modo está ativo.

### Configuração do MySQL

Na pasta `backend`, utilize `config.example.json` como modelo para configurar o arquivo `config.json`:

```json
{
  "host": "127.0.0.1",
  "port": 3306,
  "user": "root",
  "password": "",
  "database": "controle_atendimento"
}
```

Informe os dados correspondentes à instalação local do MySQL.

O backend também aceita as variáveis de ambiente `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` e `DB_NAME`. Conforme a documentação do backend, os valores definidos em `config.json` têm prioridade.

> **Atenção:** não publique senhas reais nem credenciais de banco de dados em repositórios públicos. O arquivo `config.json` deve conter apenas configurações apropriadas ao ambiente local.

## Instalação e execução

### Pré-requisitos

Antes de iniciar, instale:

- Node.js e npm.
- Um navegador atualizado.
- MySQL, caso deseje utilizar o banco de dados MySQL.

### Executar o backend

Abra um terminal na pasta do projeto e execute:

```bash
cd backend
npm install
npm start
```

O servidor utiliza a porta `3000` por padrão. A porta pode ser alterada pela variável de ambiente `PORT`.

Com o backend iniciado, teste no navegador:

```text
http://localhost:3000/api/health
```

Se o MySQL não estiver disponível, o backend poderá iniciar utilizando o arquivo JSON, conforme a implementação.

### Executar o frontend

Abra outro terminal na pasta do projeto e execute:

```bash
cd frontend
npm install
npm start
```

O comando `npm start` executa o script `ng serve`. Após a compilação, acesse o endereço local informado pelo Angular CLI no terminal, normalmente:

```text
http://localhost:4200
```

Mantenha o backend em execução enquanto utiliza o frontend para que a aplicação possa consultar e atualizar os dados pela API.

## Fluxo básico de utilização

1. Inicie o backend.
2. Inicie o frontend em outro terminal.
3. Acesse a aplicação pelo navegador.
4. Abra a aba **Atendimento**.
5. Emita uma senha selecionando a categoria desejada.
6. Utilize a opção de chamar a próxima senha.
7. Quando necessário, realize a segunda chamada.
8. Inicie o atendimento e, ao concluir, encerre-o.
9. Caso o usuário não compareça após a segunda chamada, registre a ausência.
10. Consulte as últimas chamadas e as informações do perfil.

## Equipe e informações acadêmicas

As informações apresentadas na tela Sobre do projeto identificam a seguinte equipe:

| Kauã Filipe | Desenvolvedor |
| Lucas Teobaldo | Documentador |
| Vitor Ribeiro | Testador |

**Disciplina:** Alta Performance Mobile  
**Professor:** João Ferreira da Silva Junior  
**Turma:** 4MA

## Considerações finais

O NassauTickets reúne recursos para organizar o fluxo de atendimento por meio da emissão, classificação e chamada de senhas. A separação entre frontend e backend permite que a interface se comunique com uma API responsável pela persistência dos dados.

A possibilidade de utilizar MySQL ou armazenamento local em JSON oferece uma alternativa para execução em ambientes nos quais o banco de dados não esteja disponível.

---

*Este README foi elaborado com base na estrutura e nos arquivos presentes no repositório. Recursos não identificados na implementação ou não expostos pela interface foram descritos com essa limitação.*
