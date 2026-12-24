# SPEC F2.10: Run Leve, o agente direto faz e o Espectro confere

> **Fatia:** [F2.10](../../roadmap/fase-2-economia-e-poda/FASE.md) · **Issue:** sem issue própria (origem: PRI-81, prova F3.7) · **Nível:** Médio, atrás de flag; ligar é Alto
> **AUTORIZO:** pendente, só para ligar no launcher do piloto · **Flag:** `WATCHER_RUN_LEVEL` (nova, desligada)
> **Decisões citadas:** D11, D15 · **Código lido em:** `main` `9629231`

## Contexto (AS-IS)

- Toda Run percorre os mesmos nós, com uma sessão nova por nó; só `fetch_ticket` e `plan` dividem a sessão (`.graph/graph.yaml`, `scripts/readmine-watcher.js:4978`).
- Na F3.7 isso custou 2,82× o agente direto, com os mesmos testes passando ([quadro](../../roadmap/DADOS.md#prova-de-valor-f37)). Código e testes custaram igual nos dois lados. O excesso está em registro e instruções, revisões e 42 sessões contra 6.
- Cortar só dentro do ciclo atual não basta: sem nenhum registro e sem sessão extra, a conta ainda dá 1,77×.
- O risco só é classificado no `verify`, por um agente, depois de quase tudo pago (`.claude/commands/verify.md`, passo 4). Já existe código que classifica caminho sem LLM (`scripts/lib/plan-signals.js`: `sensitive`, `schema`, `behavior`, `config`).

## Objetivo

Com a flag ligada, a Run comum usa duas sessões em vez de seis: uma **entrega**, como o agente direto, e outra **confere**, sem ter visto a primeira. O ciclo completo fica para tarefa de risco. Meta: até 1,3× o agente direto na soma dos três tickets da F3.7, sem perder teste do gabarito.

## Como funciona

| Passo | Quem | O que faz |
| -- | -- | -- |
| 1. Nível | watcher, sem LLM | Decide Leve ou Completo e grava `run_level` e o motivo no `state.json` |
| 2. Entrega | sessão 1 | `/fetch-ticket` e um comando curto novo, `/implement-leve`: plano de poucas linhas, código, testes e correção. Não escreve `context.md` nem matriz |
| 3. Nível de novo | watcher, sem LLM | Classifica o diff real. Tocou área de risco: sobe para Completo |
| 4. Conferência | sessão 2, limpa | `/verify-leve`: lê a spec e o diff, roda os testes, dá PASS ou FAIL por AC com a prova e grava a matriz (`acceptance-evidence.json`) |
| 5. Fechamento | watcher, sem LLM | Commit, push, PR em draft e recibo, com os scripts que já existem |

- **Sem nó novo.** A Leve usa os nós `implement`, `verify` e `commit`, com outros comandos (como já fazem `implement-step` e `verify-ui`, GRAFO-R09). Retomada, replay e dashboard continuam lendo os mesmos nomes.
- **É Completo** quando: a pessoa pede; o ticket é recusa de QA; o ticket cita termo sensível e um arquivo do diff também, no caminho (até 23/12 bastava o ticket citar; a medida do AC-09 mostrou que uma palavra levava ao completo um diff sem risco); o diff toca caminho `sensitive`, `schema`, `behavior` ou `config`; o diff viola uma regra inviolável do consumidor; ou o nível não pôde ser calculado.
- **Subir de nível** leva a Run ao `plan` com o diff preservado. Leve nunca rebaixa uma Run Completa.

## Não inclui

- Ligar em qualquer consumidor, ou mudar o ciclo completo.
- Modelo menor na conferência (fica para a F4.2); recibo completo (F2.8); transição só pelo grafo (F2.7).
- Atualizar a memória do consumidor na Run Leve: a spec do ticket e a matriz ficam, o resto não é escrito.

## Critérios de aceite

- AC-01: com a flag desligada ou ausente, comandos, argv e estado são os de hoje, byte a byte; os goldens existentes continuam verdes.
- AC-02: o nível sai de função pura, sem LLM. Cada condição de Completo acima tem um teste, e entrada ausente ou ilegível dá Completo.
- AC-03: uma Run Leve sem falha abre exatamente duas sessões principais; a segunda não retoma a primeira nem recebe o relato dela, só a spec, o diff e o caminho dos testes.
- AC-04: diff que toca área de risco nunca chega ao commit como Leve: a Run vai ao `plan` como Completa, com o motivo gravado e o diff intacto.
- AC-05: conferência com AC em FAIL, sem prova ou com teste que não rodou não gera commit. Volta à entrega uma vez; na segunda reprovação, para e chama a pessoa.
- AC-06: ajustar a preparação de um teste existente, sem mudar o que ele verifica, é `TECHNICAL_DECISION` e não para a Run. Contradição real entre AC e restrição para uma vez, com uma pergunta e as opções; a mesma pergunta não se repete depois de respondida. (Foi o que travou a rodada 9 da F3.7.)
- AC-07: o PR em draft traz o recibo: nível e motivo, resultado e prova por AC, o que não foi automatizado e o custo. Nenhum LLM roda no fechamento.
- AC-08: o weekly mostra custo, retrabalho e primeira passada por nível; Run sem preço aparece como sem preço, nunca como zero.
- AC-09 (medida, antes de ligar): 6 rodadas da Leve nos três tickets da F3.7, com o critério travado antes. Passa se custar até 1,3× o direto na soma, não passar menos testes em nenhum ticket e concluir as 6. O quadro é publicado mesmo se perder.

## Conta que sustenta a meta (estimativa, não medida)

| Parcela, 6 rodadas | US$ |
| -- | -- |
| Agente direto sem a própria revisão | 13,81 |
| Leitura do ticket, na mesma sessão | 1,79 |
| Conferência, pelo custo do `verify` de hoje | 5,06 |
| **Total** | **20,66 (1,24×)** |

A folga é pequena: se o fechamento continuasse com um agente, como hoje, passaria do limite. No ticket pequeno a Leve ainda custaria cerca de 2×, porque a conferência pesa quase o mesmo que a tarefa.

## Delta de capacidade

- **Modificado** · `grafo` `GRAFO-R01`: ordem única → com `run_level: leve`, a Run vai de `implement` a `verify` e a `commit`; sem isso, a ordem é a de hoje.
- **Modificado** · `grafo` `GRAFO-R09`: entram `implement-leve` e `verify-leve` entre os comandos sem nó.
- **Modificado** · `grafo` `GRAFO-R11`: na Leve não há `plan` escolhendo contexto, e o fechamento não escreve na memória do consumidor.
- **Adicionado** · `portoes`: o nível da Run e a subida de nível pelo diff. A spec viva de `portoes` nasce no PR que implementa.

## Entrega em partes

1. **Nível e weekly** (AC-02, AC-08): só classifica e mostra, sem mudar o caminho da Run. Leve.
2. **Caminho Leve atrás da flag** (AC-01, AC-03 a AC-07). Médio. Valor `on` da flag; a spec viva é `portoes` (PORTOES-R10 a R14).
3. **Medida** (AC-09) e, se passar, pedido de AUTORIZO para ligar no piloto. Alto.

## Fica ligado?

Não: atrás de `WATCHER_RUN_LEVEL`, no registro de flags com data de decisão. Gatilho para ligar: AC-09 passar.

## Riscos e perguntas abertas

- **A conferência única deixa passar algo que o ciclo completo pegaria.** Na F3.7 os dois lados passaram em tudo, então ela não mostra ganho das revisões extras, mas são só três tickets. O AC-09 e a primeira passada por nível (AC-08) vigiam isso.
- **As bases da prova são de novembro.** A versão atual contém as soluções dos três tickets, então a medida exige aplicar o caminho Leve sobre as bases antigas. Se não aplicar limpo, escolhem-se três tickets novos e o agente direto também roda de novo.
- **P1, Richard: abrir a F2.10 antes de a Fase 1 fechar?** Recomendo que sim, registrada como exceção de gate: a Fase 2 otimizaria um ciclo que a F3.7 mostrou caro demais.
- **P2, Richard: configuração (`config`) conta como risco?** Recomendo que sim no começo. Se quase toda Run subir por causa de `package.json`, revê-se com o dado da parte 1.
