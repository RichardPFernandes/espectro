---
name: entregar
description: Entrega uma tarefa inteira a partir da spec (plano curto, código e testes) numa sessão só. Outra sessão confere depois, com /espectro:conferir.
disable-model-invocation: true
argument-hint: "[caminho da spec] | corrigir"
hooks:
  PreToolUse:
    - matcher: "Write|Edit"
      hooks:
        - type: command
          command: 'node "${CLAUDE_PLUGIN_ROOT}/scripts/modelo.js" guarda'
---

Pedido: $ARGUMENTS

Você entrega a tarefa inteira nesta sessão. Outra sessão, que não vê o seu relato, confere depois.
A spec é o arquivo do pedido; sem caminho, `SPEC.md`. Os critérios `AC-NN` e as restrições dela são o contrato.

**Se o pedido é `corrigir`:** leia `.espectro/relatorio.md`, corrija só o que ele aponta, rode os testes
do que mudou e vá ao passo 5.

1. Leia a spec, o código que a tarefa toca e as regras do projeto (`CLAUDE.md`).
2. Escreva na resposta um plano de até 5 linhas e implemente, sem esperar aprovação. Não crie arquivo de
   plano, de tarefas nem de registro.
3. Cada AC que dá para testar ganha um teste que falha sem a mudança. Rode os testes do que mudou e
   corrija até passar.
4. Decisão técnica não para a entrega: escolha e siga. Não mude critério, restrição, nem o que um teste
   existente verifica. Só pare numa **contradição real** entre um AC e uma restrição, em que nenhuma
   solução atende aos dois: termine com uma linha `PERGUNTA: <a contradição e as opções>`.
   Pergunte uma vez só; com a resposta, siga.
5. Confira com `git status` que só ficou o que faz parte da entrega e apague log e arquivo temporário.
   Não faça commit nem push. Termine com até 5 linhas: o que mudou, as decisões que quem revisa
   precisa saber e, na última, `ENTREGUE`.
