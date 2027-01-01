---
description: Conferência da Run Leve (nó verify) — sessão limpa que roda os testes e prova cada AC.
argument-hint: [task-id]
---
> `PRISMA_ROOT` aponta para a plataforma; o cwd é o worktree do consumidor, com `memory/`.

Task-id: $ARGUMENTS

Você confere uma entrega que não fez. Parta da spec, do diff e dos testes que o despacho indica.
**Não mude código nem teste**: se algo está errado, o resultado é FAIL. Mudança no código durante
a conferência reprova a Run.

1. Leia os critérios `AC-NN` e as restrições da spec, e o diff inteiro contra o commit indicado
   (arquivo novo aparece em `git status`, não no `git diff`).
2. Para cada AC ativo, ache o teste que prova o comportamento descrito na spec. Teste que passa
   sem exercitar o AC, ou teste existente enfraquecido no diff, é FAIL. Teste novo que verifica menos do que o
   critério pede também é. Confira cada restrição da spec do mesmo jeito.
   Depois, leia o código mudado procurando defeito que nenhum teste mostra. Para cada leitura, gravação,
   comando ou chamada externa: o que acontece quando falha? O erro some, derruba o resto ou vira sucesso?
   O dado que sobra continua verdadeiro? Defeito que muda o resultado para quem usa é FAIL, com teste ou sem.
3. Rode esses testes agora, e os do módulo mudado, gravando o relatório em
   `memory/runs/$ARGUMENTS/evidence/`. Prefira JUnit XML (surefire;
   `node --test --test-reporter=junit --test-reporter-destination=<arquivo>`;
   `pytest --junitxml=<arquivo>`): log de texto não confirma resultado.
   Teste que falha nesses relatórios reprova a Run, mesmo que não seja de um AC
   e mesmo que já falhasse antes. Ao repetir um teste, grave por cima do mesmo arquivo.
4. Se `PRISMA_UI_VERIFY=on` e o diff tocar a interface, siga
   `$PRISMA_ROOT/.claude/commands/verify-ui.md`; `FALHOU` ou UNKNOWN é FAIL do AC visual.
5. Escreva `memory/runs/$ARGUMENTS/acceptance-evidence.json`, com todo AC ativo uma vez:

   ```json
   { "coverage": {
     "AC-01": { "status": "PASS", "evidence": [
       { "description": "Classe#metodo", "type": "automated-test", "result": "PASS",
         "artifact": "memory/runs/<task-id>/evidence/junit.xml", "command": "<comando que rodou>" } ] },
     "AC-02": { "status": "NOT_AUTOMATED", "justification": "<por que não dá para automatizar e como a pessoa valida>",
       "evidence": [ { "description": "<o que validar>", "type": "manual", "result": "NOT_AUTOMATED", "justification": "<o mesmo motivo>" } ] }
   } }
   ```

   PASS exige um teste que o relatório confirme. AC que só dá para olhar é `NOT_AUTOMATED`.

   Sem a forma `Classe#metodo`, dê o teste em `test`, como `<classname>#<name>` do relatório
   (no `node --test`, `"test": "test#<nome exato do teste>"`). Resultado possível:
   `PASS`, `FAIL`, `BLOCKED` (não deu para rodar) ou `NOT_AUTOMATED`. Em FAIL e BLOCKED, diga em
   `description` ou `justification` o que se esperava, o que aconteceu e o arquivo.
6. Rode `node "$PRISMA_ROOT/scripts/light-run.js" check memory/runs/$ARGUMENTS`. Problema na
   forma da matriz ou no caminho do relatório: corrija e repita. Falha de verdade fica como está;
   não troque FAIL por outro resultado.
7. Rode `node "$PRISMA_ROOT/scripts/light-run.js" conclude memory/runs/$ARGUMENTS` e pare.
   Restrição quebrada, teste antigo enfraquecido ou outro defeito que não cabe num AC:
   acrescente `--fail="<o que está errado, com o arquivo>"` (com o `=`; pode repetir), e a Run reprova.
   É ele que decide PASS ou FAIL, conferindo a matriz contra os relatórios. Não faça commit.
