'use strict';
// F4.3: o painel não tem login, então só sobe em loopback e nenhuma rota aceita pedido forjado
// por outra página. As rotas vêm do próprio Express: rota nova entra na conferência sozinha.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'local-only-')));
const memoryDir = path.join(base, 'memory', 'runs');
fs.mkdirSync(memoryDir, { recursive: true });
fs.mkdirSync(path.join(base, 'worktrees'));
const { createDashboard } = require('./server');
const dash = createDashboard({ memoryDir, worktreesDir: path.join(base, 'worktrees') });
let port;
test.before(async () => {
    await new Promise(r => dash.server.listen(0, '127.0.0.1', r));
    port = dash.server.address().port;
});
test.after(async () => {
    await dash.close();
    fs.rmSync(base, { recursive: true, force: true });
});

function request(method, url, headers = {}) {
    return new Promise((resolve, reject) => {
        const r = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: `localhost:${port}`, ...headers } },
            res => { res.resume(); resolve({ status: res.statusCode, headers: res.headers }); });
        r.on('error', e => reject(new Error(`${method} ${url} ${JSON.stringify(headers)}: ${e.message}`)));
        r.end();
    });
}

function routes() {
    const found = [];
    for (const { route } of dash.app._router.stack) {
        if (!route) continue;
        for (const m of Object.keys(route.methods)) {
            if (m === 'connect') continue; // app.all lista CONNECT, que o node fecha antes do Express
            found.push({ method: m.toUpperCase(), url: route.path.replace(/:\w+/g, 'x').replace('*', 'x') });
        }
    }
    return found;
}

test('toda rota, menos /api/status, recusa Host de fora, Origin de fora e pedido embutido', async () => {
    const all = routes().filter(r => r.url !== '/api/status');
    assert.ok(all.filter(r => r.method === 'GET').length > 40 && all.filter(r => r.method !== 'GET').length > 20, `rotas lidas: ${all.length}`);
    const forged = [
        { Host: 'evil.example' },
        { Origin: 'https://evil.example' },
        { Origin: 'null' },
        { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'image' },
        { 'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'empty' },
        { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' },
    ];
    for (const { method, url } of all) {
        for (const headers of forged) {
            assert.equal((await request(method, url, headers)).status, 403, `${method} ${url} ${JSON.stringify(headers)}`);
        }
    }
});

test('janela de outra página na API é recusada também com maiúsculas no caminho', async () => {
    assert.equal((await request('GET', '/API/runs', { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'document' })).status, 403);
});

test('abrir por link, a própria página e cliente sem navegador continuam funcionando', async () => {
    const link = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' };
    assert.equal((await request('GET', '/', link)).status, 200);
    assert.equal((await request('GET', '/api/runs', { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'empty' })).status, 200);
    assert.equal((await request('GET', '/api/runs')).status, 200);
});

test('o painel não abre dentro de iframe', async () => {
    const { headers } = await request('GET', '/');
    assert.equal(headers['x-frame-options'], 'DENY');
    assert.match(headers['content-security-policy'], /frame-ancestors 'none'/);
});

test('WebSocket: Origin de fora é recusado, o da página entra', async () => {
    const open = (origin, headers = {}) => new Promise(resolve => {
        const ws = new WebSocket(`ws://localhost:${port}`, { origin, headers });
        ws.on('open', () => { ws.terminate(); resolve(true); });
        ws.on('error', () => resolve(false));
    });
    assert.equal(await open('https://evil.example'), false);
    assert.equal(await open(`http://localhost:${port === 5173 ? 5174 : 5173}`), false);
    assert.equal(await open(undefined, { Host: 'evil.example' }), false);
    assert.equal(await open(`http://localhost:${port}`), true);
});

function freePort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.once('error', reject);
        srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    });
}

function bootEnv(consumer, bootPort, host) {
    return {
        PATH: process.env.PATH, HOME: consumer, TMPDIR: process.env.TMPDIR || os.tmpdir(),
        NODE_OPTIONS: process.env.NODE_OPTIONS || '', REPO_PATH: consumer, PORT: String(bootPort),
        ...(host ? { HOST: host } : {}),
    };
}

test('HOST fora de loopback: não sobe, sai com 2 e diz como corrigir', async () => {
    for (const from of ['ambiente', '.env']) {
        for (const host of ['0.0.0.0', '::', '192.0.2.10', 'minha-maquina.local']) {
            const consumer = fs.mkdtempSync(path.join(base, 'consumer-'));
            if (from === '.env') {
                fs.mkdirSync(path.join(consumer, 'dashboard'));
                fs.writeFileSync(path.join(consumer, 'dashboard', '.env'), `HOST=${host}\n`);
            }
            const r = spawnSync(process.execPath, [path.join(__dirname, 'server.js')], {
                cwd: consumer, env: bootEnv(consumer, await freePort(), from === 'ambiente' ? host : null),
                encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL',
            });
            assert.equal(r.status, 2, `${from} ${host}: ${r.signal}\n${r.stdout}\n${r.stderr}`);
            assert.ok(r.stderr.includes(`HOST=${host} recusado`), r.stderr);
            assert.doesNotMatch(r.stdout, /\[dashboard\] http:\/\//);
        }
    }
});

test('HOST ausente ou localhost: sobe', async () => {
    for (const host of [null, 'localhost']) {
        const consumer = fs.mkdtempSync(path.join(base, 'consumer-'));
        const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
            cwd: consumer, env: bootEnv(consumer, await freePort(), host), stdio: ['ignore', 'pipe', 'pipe'],
        });
        const exited = new Promise(resolve => child.once('exit', resolve));
        let log = '';
        child.stderr.on('data', d => { log += d; });
        try {
            await new Promise((resolve, reject) => {
                const t = setTimeout(() => reject(new Error(`sem listen em 20s\n${log}`)), 20000);
                child.stdout.on('data', d => { log += d; if (log.includes('[dashboard] http://localhost:')) { clearTimeout(t); resolve(); } });
                child.once('exit', code => { clearTimeout(t); reject(new Error(`saiu antes do listen: ${code}\n${log}`)); });
            });
        } finally {
            if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
            await exited;
        }
    }
});
