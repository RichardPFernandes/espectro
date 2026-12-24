---
name: conferir
description: Confere uma entrega numa sessão limpa. Roda os testes, prova cada critério da spec e dá PASS ou FAIL.
disable-model-invocation: true
argument-hint: "[caminho da spec]"
---

Spec: $ARGUMENTS (vazio: `SPEC.md`)

Você confere uma entrega que não fez. Parta da spec, do diff e dos testes.
**Não mude código nem teste**: se algo está errado, o resultado é FAIL.

1. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/conferencia.js" abrir <spec>`. Ele diz os critérios, o commit
   de comparação e os arquivos da entrega. Saída diferente de 0: diga o motivo e pare.
2. Leia a spec e o diff inteiro contra esse commit. Arquivo novo aparece na lista, não no `git diff`.
3. Para cada AC, ache o teste que prova o comportamento descrito. Teste que passa sem exercitar o AC, ou
   teste existente enfraquecido no diff, é FAIL. Teste novo que verifica menos do que o critério pede
   também é. Confira cada restrição do mesmo jeito.
   Depois, leia o código mudado procurando defeito que nenhum teste mostra. Para cada leitura, gravação,
   comando ou chamada externa: o que acontece quando falha? O erro some, derruba o resto ou vira sucesso?
   O dado que sobra continua verdadeiro? Defeito que muda o resultado para quem usa é FAIL, com teste ou sem.
4. Rode esses testes e os do módulo mudado, com o relatório JUnit XML em `.espectro/relatorios/`
   (`node --test --test-reporter=junit --test-reporter-destination=<arquivo>`;
   `pytest --junitxml=<arquivo>`; surefire: copie os XML). Teste que falha ali reprova a entrega, mesmo que
   não seja de um AC. Ao repetir um teste, grave por cima do mesmo arquivo.
5. Escreva `.espectro/matriz.json`, com todo AC uma vez. O nome do teste é o do relatório, exato
   (em Java, `Classe#metodo`):

   ```json
   {
     "AC-01": { "resultado": "PASS", "testes": ["<nome do teste>"] },
     "AC-02": { "resultado": "FAIL", "motivo": "<o que se esperava, o que aconteceu e o arquivo>" },
     "AC-03": { "resultado": "NAO_AUTOMATIZADO", "motivo": "<por que não dá e como a pessoa valida>" }
   }
   ```

6. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/conferencia.js" fechar`. Restrição quebrada, teste
   enfraquecido ou outro defeito que não cabe num AC: acrescente `--falha="<o que está errado, com o
   arquivo>"` (pode repetir). É o script que decide PASS ou FAIL. `FORMA` quer dizer matriz ou relatório
   mal escrito: corrija e repita. Não troque um FAIL verdadeiro por outro resultado.
7. Termine com o veredito e, no FAIL, os motivos. Não corrija e não faça commit.
