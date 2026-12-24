# Medida da `planejar`

Regras em [CRITERIO.md](CRITERIO.md). Seis sessões do Claude Code, três com a skill curta e três com o pedido simples, com teto de US$ 3 cada (`--max-budget-usd`).

```
cd ~/Workspace/espectro-pilot/prova-f7-5-planejar-3
node prova.js ensaio      # monta tudo e confere, sem chamar o Claude (grátis)
node prova.js rodar       # as 6 sessões, três por vez; GASTA DA CONTA
node prova.js resultado
```

Precisa do Node 20 ou mais novo. Tudo fica em `../prova-f7-5-rodadas-3`. `lacunas.json` é o gabarito: as sessões não podem ler esta pasta.
Sessão interrompida é refeita ao rodar de novo; as que terminaram não.
