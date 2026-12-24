# Fase 7 — Espectro 2: executor fino

> Sem data fixa · Status: não iniciada · Entra no lugar das Fases 4 e 5 (D17, 23/12/2026). Núcleo (F7.1, F7.2,
> com a F1.3, a F2.10 e a F2.8) no primeiro semestre de 2027; Sense (F7.3) no segundo. Frente A: núcleo leve.
> Frente B: Sense e modo completo.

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

## Critério de saída

- [x] Execução leve custa até 1,3× o agente direto nos três tickets da F3.7, sem perder teste do gabarito.
  Medido em 23/12: 0,84×, com o ticket grande mantido na Leve só para a prova ([quadro e limites](../DADOS.md#medida-da-run-leve-f210-ac-09)).
- [ ] O tempo do Richard por ticket aparece no recibo da execução.
- [ ] Cinco issues reais do Sense entregues pelo executor, com custo por ticket medido.

## Fatias

| ID | Fatia e demonstração | Dias | Nível | AUTORIZO | Depende de | Premissa / decisão | Status | Issue no Linear |
| -- | -- | -- | -- | -- | -- | -- | -- | -- |
| F7.1 | Skills `entregar` e `conferir` num plugin, usadas à mão no Claude Code nos três tickets da F3.7; quadro de custo contra o agente direto | 4 | Médio | Não | — | D17; meta de 1,3× da F2.10. Medido em 23/12: 0,75×, sem perder teste ([quadro e limites](../DADOS.md#medida-das-skills-à-mão-f71)). Falta saber se a `conferir` pega tantos erros quanto a revisão comum | concluída | sem issue |
| F7.2 | Entrar na sessão: sonda do `claude --resume` sobre sessão criada por `claude -p`, comando de attach que recusa com agente vivo, evento de intervenção no `state.json` e painel enxuto com a fila "Aguardando você" | 4 | Médio atrás de flag | Não | F2.10, F4.3 | D17; estudo do Orca, nível 2 | não iniciada | sem issue |
| F7.3 | Sense: porta de tracker (Linear) e de forge (GitHub), primeiras cinco issues reais entregues pelo executor | 5 | Médio | Não | F7.1, F2.10, F1.3 | D17 (abre a porta de tracker e forge que a D4 deixava fora) | não iniciada | sem issue |
| F7.4 | Modo completo enxuto: `planejar` e `revisar` só para risco, pausas por execução se aprovadas, tickets de ouro rodando a cada mudança de skill | 5 | Médio | Não | F7.1 | D17 | não iniciada | sem issue |
