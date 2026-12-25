---
id: dashboard
tipo: fluxo
resumo: Painel local do Espectro, com Runs, custo, PRs, tickets, roteamento e pedidos de autorização, mais preview e checkout local.
situacao: ligada
spec: viva
flags: [PRISMA_DASHBOARD_READONLY, PRISMA_RUN_FLOW, PRISMA_NEW_SHELL]
modulos:
  - dashboard/*
  - scripts/preview-manager.js
  - scripts/preview-gruntfile.js
  - scripts/local-checkout.js
  - scripts/plan-reader.js
  - scripts/lib/flow-stage-fixture.js
---

# Dashboard

O `dashboard/server.js` é um servidor HTTP local que lê as Runs (`state.json`, custo,
transcrições) e as mostra nas telas de `dashboard/public/`: Runs, grafo, custo, PRs, tickets do
Redmine, roteamento, saúde do watcher e aprovação humana. O preview sobe o ambiente de um ticket por vez, em porta fixa,
e o checkout local põe os repositórios principais no commit do worktree da Run; os dois moram em
`scripts/`, mas só o painel os chama. Este mapa trata o painel como uma capacidade só.

## Propósito

A pessoa precisa ver onde cada Run está e responder quando ela para, sem abrir arquivo nem
terminal. O painel junta isso num lugar só, na máquina de quem roda o watcher.

## Requisitos

| ID | Comportamento | Porquê |
| -- | -- | -- |
| DASHBOARD-R01 | O servidor só sobe em loopback (`127.0.0.1`, `localhost` ou `::1`; outro `HOST` sai com 2). Recusa com 403 `Host` ou `Origin` que não seja local, escrita vinda de outro site e leitura da API disparada por outra página, e não abre em iframe. Exceção: `GET /api/status`, só contadores, responde sem o filtro. | O painel não tem login: outra máquina ou página de terceiro não pode ler nem acionar. |
| DASHBOARD-R02 | Mensagem ao agente entra em `human-input.md`; o watcher lê antes do próximo despacho. A mensagem não muda o status da Run. | Várias mensagens antes do watcher passar não podem se perder. |
| DASHBOARD-R03 | Aprovar ou recusar pelo painel publica a palavra-chave no ticket e manda a versão do estado que a tela leu. | A decisão vale pelo mesmo caminho de quem responde no ticket. |
| DASHBOARD-R04 | Com `PRISMA_RUN_FLOW=on`, abrir uma Run mostra as telas Run e Decisão; desligada, ou se a pergunta à API falhar, continua o detalhe de antes. O detalhe antigo segue a um clique. | A tela nova entra sem tirar nada de quem usa a antiga. |
| DASHBOARD-R05 | A trilha mostra as 7 etapas na ordem do grafo e só diz que um portão passou, está armado ou parou a Run. Não prevê parada. | O Espectro não tem dado para prever; previsão inventada levaria a decisão errada. |
| DASHBOARD-R06 | A tela Decisão traz uma pergunta, as opções e um botão, sem opção escolhida nem recomendação. O resto abre em janela. | O Espectro não grava recomendação do agente, e a pessoa decide mais rápido com uma pergunta só. |
| DASHBOARD-R07 | A nota vai para o agente antes da decisão. Se a decisão falha, a escolha fica na tela e o novo envio usa o mesmo `operation_id`, sem repetir a nota (enquanto a página não recarrega). | A Run pode andar logo depois da decisão, e dois envios são uma resposta só. |
| DASHBOARD-R08 | A spec escrita pelo Espectro só pode ser aprovada na tela Decisão depois de aberta ali. | Aprovar sem ler tira o sentido do portão. |
| DASHBOARD-R09 | Parada que o painel não consegue responder diz onde responder, e watcher parado gera aviso. | Botão que não faz a Run andar é pior que não ter botão. |
| DASHBOARD-R10 | O tempo por portão vai da parada à resposta gravada, em tempo corrido, numa janela de 7 dias. Parada sem fim gravado fica fora da soma e da mediana, e portão que não grava a abertura (spec) aparece como "sem medição". | É a medida do tempo que as Runs esperam pela pessoa. |
| DASHBOARD-R11 | A tela de portões só lê: mostra o valor em vigor e a configuração que o muda. | O watcher ainda não lê portão editado no painel. |
| DASHBOARD-R12 | O terminal da tela Run mostra a transcrição da última etapa quando a Run parou ou terminou, e o log quando ela anda. Saída de comando vem fechada, com o resumo na linha e só a falha à vista: vermelho para teste ou build, âmbar para comando bloqueado ou com erro; tentativa que caiu antes de trabalhar vira uma opção só. | O agente só escreve no log ao fim da etapa; os comandos e os testes estão na transcrição. |
| DASHBOARD-R13 | A moldura nova (menu, marca, rodapé e cores) vale em todas as telas, sem ligar nada. O controle, a saúde e os avisos do watcher abrem pelo rodapé. `PRISMA_NEW_SHELL=off` volta à antiga, a não ser com `PRISMA_RUN_FLOW=on`. | Duas molduras ao mesmo tempo confundem, e a volta tem que ser só mudar uma variável. |
| DASHBOARD-R14 | Com `PRISMA_RUN_FLOW=on`, clicar numa etapa da trilha abre uma janela que diz como ela funciona, em que situação está, o que recebeu, o que fez e o que prova o resultado, por tentativa. Etapa que rodou na sessão de outra leva até ela, sem repetir o custo. A pirâmide conta cada teste uma vez e mostra "sem marca" o que não diz o nível; a nota do plano por item só aparece quando a conta refeita bate com a gravada. | Entender uma etapa sem abrir arquivo nem terminal, e sem número que o Espectro não gravou. |
| DASHBOARD-R15 | Com `PRISMA_RUN_FLOW=on`, a Run e a Decisão guardam o que é secundário no menu "Opções" (comparar, copiar link, detalhe completo, abrir os portões). Os portões têm tela própria, em Governança no menu lateral, só leitura: "Configurar" mostra o caminho e o que cada portão faz; "Histórico", o tempo da pessoa em cada um. Aberta por uma run, a prévia é a dela e há um botão para voltar. | Portão é configuração, não passo da run: quem acompanha vê só o que acompanha e decide. |
| DASHBOARD-R16 | Com `PRISMA_RUN_FLOW=on`, abrir o painel sem endereço mostra o Início. A fila "Aguardando você" junta decisão, falha, PR para mesclar, PR recusado, recusa do QA e ticket parado antes da Run, cada ticket uma vez e o mais antigo primeiro. O número do alto, o rodapé e o título da aba usam a mesma conta. Quando o Redmine não responde, a tela diz de quantos tickets a situação é antiga e de quando é a leitura. | A pessoa vê num lugar só o que está parado por ela, sem procurar em outra tela. |
| DASHBOARD-R17 | O Início só lê: a fila abre a tela Decisão, o PR ou os passos do ticket. A Decisão também manda corrigir o que o QA recusou, e avisa antes que o ticket muda no Redmine. | Resposta tem um lugar só, com as mesmas travas de versão. |
| DASHBOARD-R18 | "Custo de hoje" soma as transcrições que terminaram hoje, no fuso de quem olha, das Runs que estão na lista. Etapa que terminou sem custo gravado vira aviso de "parcial". | Soma que esconde o que falta parece mais barata do que é. |
| DASHBOARD-R19 | Com `PRISMA_RUN_FLOW=on`, Runs é uma tela só: o dia em barras no alto e uma linha por Run embaixo, com filtro, busca e ordem. "Esperando você" usa a mesma conta da fila do Início; o ticket parado sem Run conta só no Início, e a tela diz isso. Marcar, comparar, remover e arquivar seguem as rotas e confirmações de antes. Voltar da Run devolve filtro, busca, ordem e rolagem. Quadro, Tabela e Linha do tempo levam à tela nova; desligada a flag, voltam. | Achar uma Run e ver o dia sem abrir uma por uma, com um número só para o que espera a pessoa. |
| DASHBOARD-R20 | Com `PRISMA_RUN_FLOW=on`, ⌘K, Ctrl K ou o campo do menu abrem a Busca: runs, tickets que já saíram da lista, o que espera a pessoa, telas e ações, com filtro por tipo e prévia. Esses tickets vêm do Knowledge Graph e abrem o PR, ou o ticket no Redmine; "Entregue" só aparece com PR mesclado e nenhum outro aberto. "Precisa de você" é a fila do Início. Ela só leva ao destino; nada muda sem a confirmação da tela de lá. Os cinco recentes ficam no navegador, só com tipo e número. Desligada a flag, vale a paleta de antes. | Chegar a qualquer run pelo teclado, inclusive a que saiu da lista. |

## Invariantes

- DASHBOARD-I01: o painel não tem estado próprio da Run; as escritas passam pelos escritores das outras capacidades.
- DASHBOARD-I02: com `PRISMA_DASHBOARD_READONLY=1`, toda escrita é recusada.
- DASHBOARD-I03: dado que não foi gravado aparece como "sem medição", nunca como zero.
- DASHBOARD-I04: segredo nunca sai em resposta, URL ou log; a API passa pela redação. Exceção: o SQL do pedido de autorização sai inteiro, porque quem aprova precisa ler o que vai rodar.

## Flags

`PRISMA_DASHBOARD_READONLY` (desligada) bloqueia as escritas. `PRISMA_RUN_FLOW` (desligada) liga as
telas Run, Decisão e portões, a janela das etapas, o Início, Runs, a Busca e as rotas de critérios, plano, versões da spec e tickets parados. `PRISMA_NEW_SHELL` (ligada) é a moldura nova. Prazos em [`docs/flags.md`](../flags.md).

## Por onde começar

1. [`dashboard/server.js`](../../dashboard/server.js): as rotas da API e a regra de somente leitura.
2. [`dashboard/public/runs-main.js`](../../dashboard/public/runs-main.js): a lista de Runs e o detalhe antigo.
3. [`dashboard/public/flow-model.js`](../../dashboard/public/flow-model.js): portões, espera e perguntas das telas novas; o desenho fica em `flow.js`, o terminal em `flow-term.js`, a moldura em `flow-shell.js`, o Início em `home-model.js` (contas) e `home.js`, Runs em `runs-screen-model.js` (contas) e `runs-screen.js` e a Busca em `busca-model.js` (contas) e `busca.js`.
4. [`dashboard/README.md`](../../dashboard/README.md): como subir o painel e o que cada tela faz.
5. [`scripts/preview-manager.js`](../../scripts/preview-manager.js): o preview de ambiente e seus processos.
