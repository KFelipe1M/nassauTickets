# Sistema para Controle de Atendimento — Documentação do projeto

Documento de apoio extraído dos requisitos do PDF **"Sistema para controle de atendimento"** e da implementação entregue neste repositório.

> Observação atual: a terceira aba, antes "Configurações", foi substituída por **Sobre**, com apenas placeholders para preenchimento manual. As funções da antiga aba não aparecem mais na interface; a sincronização com MySQL continua automática.

## 1. Visão geral

Aplicativo Ionic/Angular para o laboratório de análises clínicas, com:

- **Totem**: o AC (Agente Cliente) emite senha `SP`, `SG` ou `SE`.
- **Terminal do AA (Agente Atendente)**: chama, rechama, inicia, encerra e registra ausência.
- **Painel**: mostra apenas as **5 últimas senhas chamadas**.
- **Gestor**: consulta relatórios diários e mensais.
- **AS (Agente Sistema)**: serviço de domínio no frontend + API Node pura + MySQL.

### Tecnologias adotadas

| Camada | Tecnologia | Observância ao PDF |
|---|---|---|
| Mobile/web | Ionic + Angular 22 + TypeScript | Atende "Angular 22" e "Ionic"; a versão do Ionic é a já existente no projeto extraído |
| Backend | Node.js puro (`node:http`), sem Express | Decisão acordada: evitar as tecnologias de backend citadas no PDF |
| Banco | MySQL (XAMPP local, `controle_atendimento`) | Atende "MySQL 8.0" na infraestrutura disponível |
| Recuperação | Cópia local em `backend/atendimento.json` | Estratégia para falha do MySQL |

## 2. Requisitos funcionais

| ID | Requisito | Situação |
|---|---|---|
| RF01 | Emitir senha pelo totem para os 3 tipos | Implementado |
| RF02 | Numerar `YYMMDD-PPSQQ`, sequência diária por tipo | Implementado |
| RF03 | Respeitar prioridade `SP → (SE\|SG) → SP → (SE\|SG)` | Implementado |
| RF04 | Chamar próxima senha com funcionalidade específica do AA | Implementado |
| RF05 | Iniciar atendimento ao chegar ao guichê | Implementado |
| RF06 | Encerrar atendimento | Implementado |
| RF07 | Rechamar com áudio precedido de "Última chamada" | Implementado |
| RF08 | Registrar não comparecimento após 2 chamadas e seguir para a próxima prioridade | Implementado |
| RF09 | Exibir as 5 últimas senhas chamadas no painel, sem mostrar a próxima | Implementado |
| RF10 | Operar das 07:00 às 17:00 (configurável), com modo demonstração para testes | Implementado |
| RF11 | Descartar senhas restantes ao final do expediente | Implementado (ação "Descartar restantes") |
| RF12 | Relatório diário e mensal com quantitativos gerais e por prioridade | Implementado no serviço; sem tela após a troca da aba por "Sobre" |
| RF13 | Relatório detalhado com numeração, tipo, emissão, atendimento e guichê | Implementado no serviço; sem tela após a troca da aba por "Sobre" |
| RF14 | Relatório de auditoria: AA, guichê, senha, 1ª/2ª chamada, início e fim | Implementado no serviço; sem tela após a troca da aba por "Sobre" |
| RF15 | Relatório de TM | Implementado no serviço; sem tela após a troca da aba por "Sobre" |
| RF16 | Perfis atendente e gestor com acesso a relatórios | Implementado por seleção de perfil (sem login real) |
| RF17 | Persistir em MySQL com fallback local | Implementado |

## 3. Regras de negócio

| ID | Regra |
|---|---|
| RN01 | `SP` = Prioritária; `SG` = Geral; `SE` = Retirada de exames |
| RN02 | Qualquer guichê atende qualquer tipo de senha |
| RN03 | A cada novo atendimento, a prioridade chamada deve ser diferente da anterior; se a fila preferida estiver vazia, o sistema escolhe a próxima disponível |
| RN04 | Ordem: `SP` se houver; depois `SE` se houver; depois `SG`. Após `SP`, prioriza-se `SE`/`SG` antes de outra `SP` |
| RN05 | TM: `SP` = 15 min com variação de ±5 min; `SG` = 5 min com variação de ±3 min; `SE` = 1 min em 95% dos casos e 5 min em 5% |
| RN06 | Estados da senha: `EMITIDA → AGUARDANDO → CHAMADA → CHAMADA_NOVAMENTE → EM_ATENDIMENTO → ATENDIDA` ou `NAO_COMPARECEU` |
| RN07 | Após duas chamadas sem comparecimento, a senha é considerada abandonada |
| RN08 | Atendimentos em andamento devem ser concluídos; senhas que sobrarem são descartadas |
| RN09 | O painel não pode exibir a próxima senha |
| RN10 | O áudio informa tipo, sequencial e guichê; na rechamada inclui "Última chamada" |

## 4. Casos de uso

### CU01 — Emitir senha (AC)
O cliente aciona o totem, escolhe `SP`, `SG` ou `SE`. O AS gera o ID `YYMMDD-PPSQQ`, registra `EMITIDA`, passa para `AGUARDANDO` e exibe a confirmação.

### CU02 — Chamar próximo atendimento (AA)
O AA aciona "Chamar próxima senha". O AS escolhe o tipo conforme RN03/RN04, marca `CHAMADA`, grava guichê/AA, atualiza o painel e reproduz o áudio.

### CU03 — Rechamar senha (AA)
O AA aciona "Rechamar". O AS marca `CHAMADA_NOVAMENTE` e repete o áudio com o prefixo "Última chamada".

### CU04 — Atender e encerrar (AA)
O AA aciona "Iniciar" (`EM_ATENDIMENTO`) e, ao terminar, "Encerrar" (`ATENDIDA`), registrando início, fim e duração.

### CU05 — Registrar ausência (AA)
Após a segunda chamada, o AA aciona "Não compareceu". O AS marca `NAO_COMPARECEU` e chama a próxima prioridade.

### CU06 — Emitir relatórios (gestor)
O serviço gera quantitativos, por prioridade, detalhamento, TM e auditoria; a interface desses relatórios foi removida quando a aba Configurações foi trocada por Sobre.

### CU07 — Descartar restantes / sincronizar (AS)
O gestor/AA pode descartar senhas aguardando e sincronizar com a API. Se o MySQL falhar, o backend usa o JSON local e a interface mostra `Offline`.

## 5. Diagramas

### 5.1 Arquitetura

```mermaid
flowchart LR
  AC[AC · Totem] --> UI[Ionic/Angular]
  AA[AA · Terminal] --> UI
  G[ Gestor ] --> UI
  UI --> SVC[AtendimentoService]
  SVC --> API[API Node pura]
  API --> DB[(MySQL)]
  API --> JSON[(atendimento.json · fallback)]
  SVC --> PANEL[Painel: últimas 5 chamadas]
```

### 5.2 Máquina de estados da senha

```mermaid
stateDiagram-v2
  [*] --> EMITIDA
  EMITIDA --> AGUARDANDO
  AGUARDANDO --> CHAMADA
  CHAMADA --> CHAMADA_NOVAMENTE
  CHAMADA_NOVAMENTE --> EM_ATENDIMENTO
  CHAMADA --> EM_ATENDIMENTO
  EM_ATENDIMENTO --> ATENDIDA
  CHAMADA_NOVAMENTE --> NAO_COMPARECEU
  AGUARDANDO --> NAO_COMPARECEU: descarte no fim do expediente
  ATENDIDA --> [*]
  NAO_COMPARECEU --> [*]
```

### 5.3 Priorização

```mermaid
flowchart LR
  A[Chamar próxima] --> B{Última foi SP?}
  B -- Sim --> C[SE → SG → SP]
  B -- Não --> D[SP → SE → SG]
  C --> E[Primeira fila não vazia]
  D --> E
```

## 6. Requisitos não funcionais

- **Disponibilidade**: se a API/MySQL falhar, o app continua com `localStorage` e o backend com JSON local; o badge mostra `Offline`.
- **Auditoria**: toda transição relevante grava horários, AA e guichê.
- **Desempenho**: operações locais em memória; persistência assíncrona via `PUT /api/estado`.
- **Segurança**: sem dados pessoais do AC; acesso ao totem é anônimo. Perfis atendente/gestor são locais (ver ressalva).
- **LGPD**: o sistema registra apenas número da senha, horários, AA e guichê — nenhum dado identificável do cliente.
- **Acessibilidade**: componentes Ionic com rótulos e navegação por teclado; alto contraste nas cores das prioridades (`SP` verde, `SG` azul, `SE` vermelho).

## 7. Ressalvas em relação aos "desafios" do PDF

Estes pontos foram listados no documento como **desafios de implementação** e receberam solução simplificada:

1. **Login**: há seleção de perfil atendente/gestor, mas não há autenticação com usuário/senha.
2. **Concorrência entre dois AAs**: a API grava o estado por chamada (`last write wins`); não há travamento distribuído/transação otimista entre terminais.
3. **Monitoramento de desempenho**: disponível indiretamente pelo TM e quantitativos dos relatórios; sem dashboard de metas/SLA.
4. **Infraestrutura**: backend em Node puro (sem Express/Spring/Flask), conforme decisão acordada.

Todos os demais requisitos funcionais e regras de negócio do PDF estão implementados no fluxo `Atendimento`, `Perfil` e `Configurações`.
