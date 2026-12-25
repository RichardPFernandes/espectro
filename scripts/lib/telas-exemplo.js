'use strict';
// Dados de exemplo de scripts/comparar-telas.js: as runs da situação desenhada no canvas (a 4120 parada
// nos Testes, com três critérios; a 4100 parada numa mudança de spec). Nada aqui vem de run real.
// Horas contam para trás a partir de agora, para "há 4 min" sair igual em qualquer dia.
const fs = require('node:fs');
const path = require('node:path');
const { writeTranscriptSync } = require('./transcript-writer');

const MIN = 60000;
const TAREFAS = { inicio: '4110-frete-por-faixa-de-cep', runs: '4130-checkout-com-pix', busca: '4110-frete-por-faixa-de-cep', run: '4120-filtro-de-pedidos-por-status', decisao: '4100-desconto-progressivo-no-carrinho', gates: '4120-filtro-de-pedidos-por-status' };
const ORDEM = ['fetch_ticket', 'plan', 'implement', 'review', 'test', 'verify', 'commit'];

const SPEC_FILTRO = `# Filtro de pedidos por status

## Problema
Quem atende não acha os pedidos enviados sem abrir um por um.

## Critérios de aceite
- [ ] AC-1: Filtrar por um status
- [ ] AC-2: Combinar status e período
- [ ] AC-3: Manter o filtro na URL
`;
const SPEC_DESCONTO = `# Desconto progressivo no carrinho

## Critérios de aceite
- [ ] AC-1: Aplicar a faixa pelo valor do carrinho
- [ ] AC-2: Mostrar o desconto na linha do total
- [ ] AC-3: Cupom e faixa somam
`;

const diz = content => ({ role: 'assistant', content });
const usa = (nome, input) => ({ role: 'assistant', content: `[tool_use ${nome}] ${JSON.stringify(input)}` });
const volta = (texto, erro = false) => ({ role: 'tool', content: `[tool_result${erro ? ' ERRO' : ''}] ${texto}` });

const passou = (ac, nomes) => nomes.map(n => ` ✓ ${ac} › ${n}`).join('\n');
const CONVERSA_TESTES = [
    diz('Vou escrever os testes do filtro e rodar a pasta de pedidos.'),
    usa('Read', { file_path: 'src/orders/filter.ts' }), volta('export function filterOrders() {}'),
    usa('Write', { file_path: 'src/orders/filter.spec.ts', content: 'linha\n'.repeat(84) }), volta('ok'),
    usa('Bash', { command: 'pnpm vitest run src/orders/filter.spec.ts --reporter=verbose', description: 'Rodar os testes do filtro por status' }),
    volta(`${passou('AC-1', ['filtra por um status', 'status desconhecido devolve 400', 'lista vazia mostra a mensagem', 'troca de status volta para a página 1'])}\n Test Files  1 passed (1)\n      Tests  14 passed (14)`),
    usa('Edit', { file_path: 'src/orders/period.spec.ts', old_string: 'a\nb', new_string: 'a\nb\nc\nd\ne' }), volta('ok'),
    usa('Bash', { command: 'pnpm vitest run src/orders/period.spec.ts --reporter=verbose', description: 'Rodar os testes de status com período' }),
    volta(`${passou('AC-2', ['combina "pago" com os últimos 7 dias', 'período vazio mantém só o status', 'fuso no fim do dia', 'período de 90 dias pagina no servidor'])}\n Test Files  1 passed (1)\n      Tests  17 passed (17)`),
    usa('Bash', { command: 'pnpm vitest run src/orders/url-state.spec.ts', description: 'Rodar os testes do filtro na URL' }),
    volta('Exit code 1\nNo test files found: src/orders/url-state.spec.ts does not exist', true),
    diz('## Resultado\n- `filter.spec.ts` cobre o AC-1\n- `period.spec.ts` cobre o AC-2\n- O AC-3 ainda não tem teste: a tela não grava o filtro na URL'),
    usa('Bash', { command: 'pnpm vitest run src/orders --coverage', description: 'Medir a cobertura da pasta de pedidos' }),
    volta(' Test Files  2 passed (2)\n      Tests  31 passed (31)\n⚠ Coverage parcial: linhas 74,1% (meta 80%)'),
    diz('Parei aqui: faltam os testes do **AC-3**.'),
];

// Log do ticket: início e fim de cada etapa e o resumo de cada agente, com as mesmas linhas de teste.
function logDoTicket(etapas, hora) {
    const testes = `$ pnpm vitest run src/orders --coverage\nsrc/orders/filter.spec.ts\n${passou('AC-1', ['filtra por um status', 'status desconhecido devolve 400'])}\n⚠ Coverage parcial: linhas 74,1% (meta 80%)`;
    return etapas.map(([no, ha, dura]) => [
        `${hora(ha)} [watcher] iniciando nó: ${no}`,
        ...(no === 'test' ? testes : 'Etapa concluída.').split('\n').map(l => `${hora(ha - dura)} [claude] ${l}`),
        `${hora(ha - dura)} [watcher] nó "${no}" finalizado (code=0)`,
    ].join('\n')).join('\n');
}

// Uma run até `ate`, com cada etapa anterior terminada. Devolve o state.json sem as transcrições.
function estado(id, titulo, agora, { ate, status, comecou, extra = {}, eventos = [] }) {
    const i = ORDEM.indexOf(ate), feitas = ORDEM.slice(0, i);
    const nos = { plan: [2, 0.42], implement: [18, 1.70], review: [4, 0.61], test: [6, 0.67] };
    const medidos = Object.fromEntries([...feitas, ate].filter(n => nos[n]).map(n => [n, { duration_ms: nos[n][0] * MIN, cost_usd: nos[n][1], models: ['modelo-grande'] }]));
    const soma = k => Object.values(medidos).reduce((a, n) => a + n[k], 0);
    const hora = min => new Date(agora - min * MIN).toISOString();
    return {
        task_id: id, redmine_ticket: { id: Number.parseInt(id, 10), subject: titulo }, status, current_node: ate, node: ate, started_at: hora(comecou), updated_at: hora(4), history: feitas,
        events: [...feitas.map((n, k) => ({ type: 'node_end', node: n, ts: hora(comecou - 4 - k * 8), detail: 'terminou' })), ...eventos.map(([type, min, detail]) => ({ type, node: ate, ts: hora(min), detail }))],
        agent_log: [{ nodes: ['review'], note: 'Spec Compliance PASS · Engineering PASS', at: hora(12) }, { nodes: [ate], note: '31 de 38 testes passaram; faltam os 6 do AC-3', at: hora(5) }],
        cost_tracking: { nodes: medidos, totals: { cost_usd: soma('cost_usd'), duration_ms: soma('duration_ms'), loop_count: 0 } },
        ...extra,
    };
}

// `iniciarEstado(pasta, estado)` vem de quem chama: a lib não importa o state-writer (regra no-lib-upward).
function gravar(repo, iniciarEstado, agora = Date.now()) {
    const runs = path.join(repo, 'memory', 'runs'), specs = path.join(repo, 'memory', 'spec');
    fs.mkdirSync(specs, { recursive: true });
    const grava = (id, state) => iniciarEstado(path.join(runs, id), state);
    fs.writeFileSync(path.join(specs, '4120-spec.md'), SPEC_FILTRO);
    fs.writeFileSync(path.join(specs, '4100-spec.md'), SPEC_DESCONTO);

    // Paradas já respondidas nesta run e na de baixo: alimentam "Seu tempo por gate".
    grava(TAREFAS.run, estado(TAREFAS.run, 'Filtro de pedidos por status', agora, {
        ate: 'test', status: 'blocked', comecou: 48, extra: { blocked_reason: 'Faltam os 6 testes do AC-3: a tela ainda não grava o filtro na URL.' },
        eventos: [['plan_escalation', 44, 'nota 58 de 60'], ['node_start', 42, ''], ['escalation', 4, 'faltam os testes do AC-3']],
    }));
    const prova = (n, ok) => Array.from({ length: n }, (_, i) => ({ description: `teste ${i + 1}`, type: 'unit_test', result: i < ok ? 'PASS' : 'FAIL' }));
    fs.writeFileSync(path.join(runs, TAREFAS.run, 'acceptance-evidence.json'), JSON.stringify({
        generated_at: new Date(agora - 5 * MIN).toISOString(), validity: { status: 'VALID' },
        coverage: {
            'AC-1': { status: 'PASS', evidence: prova(14, 14) },
            'AC-2': { status: 'PASS', evidence: prova(17, 17) },
            'AC-3': { status: 'BLOCKED', justification: 'os 6 testes da URL ainda não existem', evidence: [] },
        },
    }));
    const etapas = [['plan', 40, 2, 0.42], ['implement', 36, 18, 1.70], ['review', 16, 4, 0.61], ['test', 11, 6, 0.67]];
    for (const [no, ha, dura, custo] of etapas) {
        const conversa = no === 'test' ? CONVERSA_TESTES : [diz('Etapa concluída.')];
        writeTranscriptSync(TAREFAS.run, no, 1, conversa, {
            model: 'modelo-grande', status: 'success', tokenUsage: { input_tokens: 1000, output_tokens: 500, cost_usd: custo },
            startedAt: new Date(agora - ha * MIN).toISOString(), finishedAt: new Date(agora - (ha - dura) * MIN).toISOString(),
        }, { taskDir: path.join(runs, TAREFAS.run) });
    }

    fs.writeFileSync(path.join(runs, '4120.log'), `${logDoTicket(etapas, min => new Date(agora - min * MIN).toISOString())}\n`);

    grava(TAREFAS.decisao, estado(TAREFAS.decisao, 'Desconto progressivo no carrinho', agora, {
        ate: 'implement', status: 'spec-change-pending-approval', comecou: 60,
        eventos: [['spec_change_proposed', 50, 'SC-1'], ['spec_change_approved', 38, 'SC-1'], ['spec_change_proposed', 4, 'SC-2']],
        extra: { spec_change_pending: {
            id: 'SC-2', timestamp: new Date(agora - 4 * MIN).toISOString(), posted_at: new Date(agora - 4 * MIN).toISOString(), ac_affected: ['AC-3'],
            rationale: 'O AC-3 diz que cupom e faixa somam, e a política de descontos diz que vale só o maior.',
            proposed_behavior: 'Com cupom ativo, vale o maior desconto. O cliente do exemplo paga R$ 279.',
            previous_behavior: 'Cupom e faixa somam. O cliente do exemplo paga R$ 259.',
        } },
    }));
    grava('4130-checkout-com-pix', estado('4130-checkout-com-pix', 'Checkout com Pix', agora, { ate: 'implement', status: 'running', comecou: 90, eventos: [['churn_escalation', 80, ''], ['churn_accepted', 45, '']] }));
    grava('4140-paginacao-de-clientes', estado('4140-paginacao-de-clientes', 'Paginação de clientes', agora, { ate: 'review', status: 'running', comecou: 70 }));

    // Só na fila do Início: um PR esperando o merge e um ticket que parou antes de a run começar.
    const entregue = estado(TAREFAS.inicio, 'Frete por faixa de CEP', agora, { ate: 'commit', status: 'committed', comecou: 120, extra: { pull_request: { 'app-exemplo': { url: 'https://bitbucket.org/exemplo/app-exemplo/pull-requests/241', status: 'OPEN', opened_at: new Date(agora - 11 * MIN).toISOString() } } } });
    grava(TAREFAS.inicio, entregue);
    fs.writeFileSync(path.join(runs, '4150-spec-gate.json'), JSON.stringify({ status: 'spec-invalid', subject: 'Exportação de relatórios em CSV', errors: [{ code: 'NO_ACCEPTANCE_CRITERIA' }] }));
    fs.writeFileSync(path.join(runs, '4150-spec-gate.notified.json'), JSON.stringify({ notified_at: new Date(agora - 65 * MIN).toISOString() }));
}

module.exports = { TAREFAS, gravar };
