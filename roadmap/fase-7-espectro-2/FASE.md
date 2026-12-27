# Fase 7 — Espectro 2: executor fino

> Sem data fixa · Status: em andamento · Entra no lugar das Fases 4 e 5 (D17, 23/12/2026). Núcleo (F7.1, F7.2,
> com a F1.3, a F2.10 e a F2.8) no primeiro semestre de 2027; Sense (F7.3) no segundo. Frente A: núcleo leve.
> Frente B: Sense e modo completo. Ao lado, o redesign do painel (F7.5 a F7.9, D18) e o modelo de
> dados antes do código (F7.10, D19).

**Objetivo.** Custar no máximo 1,3× o agente direto, sem perder teste, com um executor fino que chama skills de um
plugin do Claude Code: uma sessão entrega, outra sessão limpa confere, e nível, build, testes, commit e PR ficam em
script. O Richard entra na sessão parada quando quiser.

**Por que vem aqui.** Na F3.7 (22/12/2026) o Espectro empatou nos testes e custou 2,82× o agente direto. Código e
testes custaram igual nos dois lados; o excesso estava em registro e instruções, revisões, spec e plano e na abertura
de sessões (42 contra 6). A D15 mandava rever as Fases 4 e 5 nesse caso. O caminho é podar o Espectro atual, não
reescrever (D17).

**Etapas do plano e onde cada uma mora.**

| Etapa | O quê | Fatia |
| -- | -- | -- |
| 1 | Skills `entregar` e `conferir` à mão, nos três tickets da F3.7 | F7.1 |
| 2 | Execução leve no executor, atrás de flag, no launcher do piloto | F2.10 |
| 3 | Correção pela mesma sessão, teto de falhas e espera até o reset do limite de uso da conta | F1.3 |
| 4 | Entrar na sessão, evento de intervenção e recibo enxuto no PR | F7.2 e F2.8 |
| 5 | Adaptadores de Linear e GitHub e as primeiras issues reais do Sense | F7.3 |
| 6 | Modo completo enxuto e tickets de ouro a cada mudança de skill | F7.4 |

**Redesign do painel (D18).** Quinze telas do canvas vão para o código, uma por ticket, nas fatias F7.5 a F7.9, nessa
ordem; cada uma abre com a anterior pronta. O caminho de cada tela: [pedido simples](../../plugins/espectro/README.md#tela-nova)
(o desenho vira ticket com critérios) →
o Richard aprova desenho e critérios → `/espectro:entregar` → script de comparação com o canvas →
`/espectro:conferir` em sessão limpa → PR em draft → o Richard usa numa run real e mescla. Todo ticket anota o tempo
dele e o custo. Telas que ficam fora, e por quê: [proposta aprovada em 24/12/2026](https://claude.ai/artifact/QsyUezXqjYxAp5jBs2jHwA).

## Critério de saída

- [x] Execução leve custa até 1,3× o agente direto nos três tickets da F3.7, sem perder teste do gabarito.
  Medido em 23/12: 0,84×, com o ticket grande mantido na Leve só para a prova ([quadro e limites](../DADOS.md#medida-da-run-leve-f210-ac-09)).
- [ ] O tempo do Richard por ticket aparece no recibo da execução.
- [ ] Cinco issues reais do Sense entregues pelo executor, com custo por ticket medido.
- [ ] O painel novo é o padrão e nenhuma tela antiga abre (F7.9).

## Fatias

| ID | Fatia e demonstração | Dias | Nível | AUTORIZO | Depende de | Premissa / decisão | Status | Issue no Linear |
| -- | -- | -- | -- | -- | -- | -- | -- | -- |
| F7.1 | Skills `entregar` e `conferir` num plugin, usadas à mão no Claude Code nos três tickets da F3.7; quadro de custo contra o agente direto | 4 | Médio | Não | — | D17; meta de 1,3× da F2.10. Medido em 23/12: 0,75×, sem perder teste ([quadro e limites](../DADOS.md#medida-das-skills-à-mão-f71)). Falta saber se a `conferir` pega tantos erros quanto a revisão comum | concluída | sem issue |
| F7.2 | Entrar na sessão: sonda do `claude --resume` sobre sessão criada por `claude -p`, comando de attach que recusa com agente vivo, evento de intervenção no `state.json`. Inclui o aviso por webhook; a fila "Aguardando você" foi para a F7.6 (D18) | 4 | Médio atrás de flag | Não | F2.10 | D17; estudo do Orca, nível 2 | não iniciada | sem issue |
| F7.3 | Sense: porta de tracker (Linear) e de forge (GitHub), primeiras cinco issues reais entregues pelo executor | 5 | Médio | Não | F7.1, F2.10, F1.3 | D17 (abre a porta de tracker e forge que a D4 deixava fora) | não iniciada | sem issue |
| F7.4 | Modo completo enxuto: `revisar` só para risco, pausas por execução se aprovadas, tickets de ouro rodando a cada mudança de skill | 5 | Médio | Não | F7.1 | D17 | não iniciada | sem issue |
| F7.5 | Acertar a base: Run, Decisão e Gates iguais ao canvas, com o modal da etapa; script que compara tela e canvas. A skill `planejar` foi medida três vezes e saiu, por não compensar. Pronto: o script não acha diferença sem motivo anotado e o Richard usou as três numa run real | a definir | Médio atrás de flag | Não | F7.1 | D18. As três telas entraram no PR #258 | em andamento | sem issue |
| F7.6 | O seu dia: Início com a fila "Aguardando você" (há quanto tempo, por quê e o link), Runs e Busca. Pronto: do Início à resposta, sem passar por tela antiga | a definir | Médio atrás de flag | Não | F7.5, F4.3 | D7, D18; recorte que estava na F7.2 | não iniciada | sem issue |
| F7.7 | A prova: Spec, Testes, Cadeia de prova e Pull requests. Pronto: de qualquer critério se chega ao teste e ao PR dele | a definir | Médio atrás de flag | Não | F7.6 | D18 | não iniciada | sem issue |
| F7.8 | Medir e cuidar: Relatório semanal, Padrões de falha, Comparar runs, Tickets e Sistema (com Este computador dentro). Pronto: o relatório mostra o tempo do Richard e o custo por ticket | a definir | Médio atrás de flag | Não | F7.7 | D18 | não iniciada | sem issue |
| F7.9 | Trocar de vez: o painel novo vira o padrão, as telas antigas e a flag `PRISMA_RUN_FLOW` saem do código, Grafo de conhecimento e Roteamento saem do menu; o onboarding só recebe a moldura nova. Pronto: nenhuma tela antiga abre | a definir | Alto | Sim (muda o painel do consumidor) | F7.8 | D18 | não iniciada | sem issue |
| F7.10 | Modelo de dados antes do código: a skill `modelar` propõe tabelas, relações e índices e desenha o diagrama ER; o Richard aprova, corrige ou dispensa, e só então a `entregar` pode mudar o banco. Pronto: usada num ticket real que muda o banco, com o custo e o tempo do Richard anotados. Na Run automática, a parada para aprovar espera as pausas por execução da F7.4 | 2 | Médio | Não | F7.1 | D19 | em andamento | sem issue |
