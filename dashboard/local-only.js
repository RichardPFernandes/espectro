'use strict';
// Fronteira do painel (DASHBOARD-R01): sem login, ele só sobe em loopback e só atende a própria página.

// Sem auth, então bloqueia DNS rebinding / páginas de terceiros falando com a porta.
function isLocalHost(value) {
    if (!value) return false;
    let host = value;
    try { host = new URL(value.includes('://') ? value : `http://${value}`).hostname; } catch { return false; }
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}
// Sem aprovador (decisão de 2026-11-06), este filtro é a única fronteira das ações:
// - Origin, quando vier, tem de ser local E na MESMA porta do Dashboard. Outra página
//   do localhost (ex.: dev server em :5173) não fala com ele (revisão do Checkpoint B,
//   MAJOR-1: POST "simples" sem preflight escrevia).
// - Escrita com Sec-Fetch-Site diferente de same-origin/none é recusada. GET não, para
//   não quebrar abrir o Dashboard por um link (navegação cross-site).
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const readOnlyMode = () => process.env.PRISMA_DASHBOARD_READONLY === '1';
function sameDashboardPort(origin, req) {
    let u;
    try { u = new URL(origin); } catch { return false; }
    const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
    return Number.isInteger(req.socket?.localPort) && port === req.socket.localPort;
}
function isLocalRequest(req) {
    if (!isLocalHost(req.headers.host)) return false;
    // PRI-355: servidor subido pela verificação de UI nunca escreve (nem same-origin).
    // Allowlist de método: qualquer coisa além de GET/HEAD/OPTIONS é recusada.
    if (readOnlyMode() && !READ_METHODS.has(req.method)) return false;
    const origin = req.headers.origin;
    if (origin && (!isLocalHost(origin) || !sameDashboardPort(origin, req))) return false;
    const site = req.headers['sec-fetch-site'];
    if (WRITE_METHODS.has(req.method) && site && site !== 'same-origin' && site !== 'none') return false;
    return true;
}

// Leitura disparada por outra página (img, iframe, fetch no-cors, janela aberta na API) chega
// sem Origin, e há GET com efeito (cota do Claude, git fetch). Abrir a tela por link segue valendo.
// Fica fora do isLocalRequest porque o WebSocket já exige Origin local.
function isForeignEmbed(req) {
    const site = req.headers['sec-fetch-site'];
    const dest = req.headers['sec-fetch-dest'];
    const opensScreen = dest === 'document' && !/^\/api(\/|$)/i.test(req.path);
    return (site === 'cross-site' || site === 'same-site') && !!dest && !opensScreen;
}

// Dentro de um iframe de terceiro, o clique da pessoa sairia como same-origin e passaria no filtro.
function denyFraming(req, res, next) {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    next();
}

// Fora de loopback, o filtro de Host e Origin é contornável por qualquer cliente que não seja navegador (F4.3).
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
function exitIfExposed(host) {
    if (LOOPBACK_HOSTS.has(host)) return;
    console.error(`[dashboard] HOST=${host} recusado: o painel não tem login e só abre nesta máquina. Tire HOST do ambiente e do dashboard/.env, ou use 127.0.0.1.`);
    process.exit(2);
}

module.exports = { isLocalRequest, isForeignEmbed, denyFraming, exitIfExposed, readOnlyMode, READ_METHODS };
