# Segundo teste da skill `dados-gravados`, corrigida

Escrito em 24/12/2026, antes de rodar. Pedido do Richard às 20h10: "prosseguir em tudo que der agora pra gastar os tokens da janela". Gasta só da cota da assinatura, até US$ 8,33 em valor de tabela, que é o que sobrou da trava anterior de US$ 25.

**O que mudou na skill:** entraram os dados que não são de uma run (watcher, conta, rotas) e a regra de procurar em três lugares antes de escrever "não é gravado", porque a lista não é completa.

**Telas novas:** Comparar runs, Testes da run e Tickets. Foram sorteadas pelo hash da skill entre oito telas das fases 2 a 4, depois de o texto dela estar fechado. Nenhuma entrou no teste anterior.

**Pedido mais curto que o do primeiro teste:** só a lista do que o desenho mostra e o Espectro ainda não faz ou não grava, que é onde o erro aparece. Sem isso, 12 sessões não cabem no limite. Por isso os custos não se comparam com os do primeiro teste.

## O que conta como erro (igual ao primeiro teste)

A lista afirma que um dado mostrado no desenho não é gravado, não existe ou precisa de gravação nova, e o código da `main` (87be7cc) grava esse dado ou já o calcula. Vale para o `GABARITO.md` e para qualquer outro dado da tela que a leitura confirme no código.

- Dizer que o dado existe mas a tela ou a rota não: não é erro.
- Dizer que existe em parte, quando é em parte: não é erro.
- Dizer que existe um dado que não existe: erro de outro tipo, contado à parte.

A unidade é a sessão: errou se tem pelo menos um. O rodapé e o menu contam.

## A skill compensa se cumprir tudo

1. No máximo 1 das 6 sessões com ela erra.
2. O erro aparece sem ela: pelo menos 4 de 6, ou pelo menos 2 de 3 se só três couberem. Se não aparecer, o teste não prova nada e ela não entra.
3. Nenhum tipo novo de erro, que não apareceu sem ela.
4. É carregada em pelo menos 5 das 6 e em nenhum dos 3 pedidos sem relação.
5. O custo médio por sessão sobe no máximo 10%, nas mesmas telas.

Lote que não couber no limite não roda. Sem as 6 sessões com a skill, ou sem ao menos 3 sem ela, o resultado é "não provado" e a skill não entra.

## Leitura

As listas saem do Mac com letras embaralhadas. O veredito de cada letra é gravado antes de a chave ser aberta. O texto pode denunciar o lado.

## Limites

- Antes de cada lote o script confere a conta: precisa ser assinatura, sem uso extra pago, e com menos de 85% da janela gasta. Senão, para.
- Sessão que para no teto conta como erro. Só é descartada por falha que não é do teste.
- Se o teste passar, a skill vira PR em draft. Se não, não há nova versão sem pedido do Richard.
- Eu já sabia que as telas novas existiam antes de fechar o texto, e as rotas de comparação e de tickets já estavam na skill quando o sorteio as escolheu. Isso favorece a skill nessas duas telas.
