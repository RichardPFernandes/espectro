---
description: Entrega da Run Leve (nó implement, sem plan nem review) — plano curto, código e testes numa sessão só.
argument-hint: [task-id]
---
> `PRISMA_ROOT` aponta para a plataforma; o cwd é o worktree do consumidor, com `memory/`.

Task-id: $ARGUMENTS

Você entrega a tarefa inteira nesta sessão. Outra sessão, que não vê o seu relato, confere
depois. Não escreva `context.md`, `handoff.md`, `plan.md` nem matriz de evidência.

1. Rode `node "$PRISMA_ROOT/scripts/light-run.js" start memory/runs/$ARGUMENTS`.
   Saída diferente de 0: pare aqui.
2. Leia a spec (`spec_path` em `memory/runs/$ARGUMENTS/state.json`): os critérios `AC-NN` e as
   restrições são o contrato. Leia o código que a tarefa toca e as regras do projeto
   (`regras_invioláveis` em `memory/project.yaml`, se existir).
3. Escreva na resposta um plano de até 5 linhas e implemente. Cada AC que dá para testar
   ganha um teste que falha sem a mudança. Rode os testes do que mudou e corrija até passar.
4. **Decisão técnica não para a Run.** Escolher abordagem, ou ajustar a preparação de um teste
   existente sem mudar o que ele verifica, é `TECHNICAL_DECISION`: siga. Só se ela for visível
   para quem usa ou revisa, acrescente no fim da spec, em `## Decisões de Implementação`:

   ```
   ### implement · <data ISO> · $ARGUMENTS
   - Decisão: <o que>
   - Motivo: <por quê>
   - Impacto no spec: Nenhum critério alterado
   ```

   Não mude critério, restrição, nem o que um teste existente verifica.
5. **Contradição real** entre um AC e uma restrição, em que nenhuma solução atende aos dois:
   pergunte uma vez e pare.

   ```
   node "$PRISMA_ROOT/scripts/light-run.js" question memory/runs/$ARGUMENTS \
     --question="<a contradição e o que decidir>" --option="<opção 1>" --option="<opção 2>"
   ```

   Se o despacho já trouxer a pergunta e a resposta, siga a resposta; não pergunte de novo.
   Registre-a em `## Decisões de Implementação`, como no passo 4.
6. Confira com `git status` que só ficou no worktree o que faz parte da entrega: apague
   relatório, log e arquivo temporário. Não faça commit nem push.
7. Rode `node "$PRISMA_ROOT/scripts/light-run.js" deliver memory/runs/$ARGUMENTS` e pare.
   Não rode `/verify-leve`.
