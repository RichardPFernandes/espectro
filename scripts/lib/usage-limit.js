'use strict';
// Espera pelo limite de uso da conta (F1.3, AC-05). Só com WATCHER_LIMIT_WAIT=on; desligada,
// nada aqui roda. Origem: roadmap/DADOS.md, "Falhas de despacho em rajada" (F1.8): 779 das 786
// saídas com erro eram a conta no limite, e cada tick redespachava o nó até a janela abrir.
//
// Quem vê a mensagem é a saída do agente (node-lease.js release, ou o --follow do watcher). Ela
// grava a espera num arquivo por conta, em memory/runs/ do checkout principal, e o watcher não
// despacha nenhum ticket enquanto o prazo não passar. Trocar de conta no painel vale na hora: a
// espera é da conta que bateu no limite.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MARGIN_MS = 60 * 1000; // a mensagem arredonda o horário para o minuto
const FALLBACK_MS = 30 * 60 * 1000; // sem horário legível, tenta de novo a cada meia hora
const JUST_RESET_MS = 60 * 60 * 1000; // "resets 3pm" lido às 15:01 é o reset que acabou de passar, não o de amanhã
const MAX_WAIT_MS = 8 * 24 * 60 * 60 * 1000; // a maior janela é a semanal; acima disso o horário foi mal lido
const SESSION_MAX_MS = (5 * 60 + 10) * 60 * 1000; // a janela da sessão tem 5 horas; prazo maior é horário vencido lido como o de amanhã
const TAIL_LINES = 6;

function limitWaitEnabled(env = process.env) {
    const mode = (env.WATCHER_LIMIT_WAIT || 'off').toLowerCase();
    if (!['on', 'off'].includes(mode)) {
        console.error(`[limite] WATCHER_LIMIT_WAIT deve ser on ou off (veio "${env.WATCHER_LIMIT_WAIT}"): segue desligada.`);
        return false;
    }
    return mode === 'on';
}

// ── Leitura da mensagem ──────────────────────────────────────────────────────────

// A frase tem de abrir a linha: o texto do agente pode citar um limite sem ter batido nele.
// Ficam de fora o limite de gasto mensal (não renova sozinho em horas) e o de um só modelo (a conta segue
// livre para os outros modelos, e a espera pararia todos os tickets por dias).
const LIMIT_RES = [
    /^You['’]ve hit your (?:(session|weekly|5-hour|usage) )?limit\b/i,
    /^(?:Claude )?(session|weekly|5-hour) limit reached\b/i,
    /^Claude (?:AI )?(usage) limit reached\b/i,
];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const SESSION = 'sessão de 5 horas';
function kindOf(word) {
    const w = (word || '').toLowerCase();
    if (w === 'session' || w === '5-hour') return SESSION;
    if (w === 'weekly') return 'semanal';
    return 'de uso';
}

function wallParts(ms, timeZone) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(new Date(ms));
    return Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
}

// Horário de parede num fuso → epoch. Duas passadas acertam a virada do horário de verão.
function wallToMs({ year, month, day, hour, minute }, timeZone) {
    const wanted = Date.UTC(year, month - 1, day, hour, minute);
    let ms = wanted;
    for (let i = 0; i < 2; i++) {
        const p = wallParts(ms, timeZone);
        ms += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    }
    return ms;
}

/** Epoch em ms do reset que a mensagem informa, ou null se ela não traz horário que se entenda. */
function parseReset(line, now) {
    const epoch = /\|\s*(\d{10})(?:\d{3})?\b/.exec(line);
    if (epoch) return Number(epoch[1]) * 1000;
    const inSpan = /\bresets in (?:(\d+)\s*d\w*\s*)?(?:(\d+)\s*h\w*\s*)?(?:(\d+)\s*m\w*)?/i.exec(line);
    if (inSpan && (inSpan[1] || inSpan[2] || inSpan[3])) {
        return now + (((Number(inSpan[1]) || 0) * 24 + (Number(inSpan[2]) || 0)) * 60 + (Number(inSpan[3]) || 0)) * 60 * 1000;
    }
    const m = /\bresets (?:at |on )?(?:([a-z]{3})[a-z]* (\d{1,2})(?:,? (\d{4}))?(?:,? at |, | |$))?(?:(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?\s*(?:\(([^)]+)\))?/i.exec(line);
    if (!m || (!m[1] && !m[4])) return null;
    if (m[4] && !m[5] && !m[6]) return null; // número solto não é horário
    const month = m[1] ? MONTHS.indexOf(m[1].toLowerCase()) + 1 : null;
    if (month === 0) return null;
    let hour = Number(m[4] || 0);
    const minute = Number(m[5] || 0);
    if (m[6]) {
        if (hour < 1 || hour > 12) return null;
        hour = (hour % 12) + (m[6].toLowerCase() === 'pm' ? 12 : 0);
    }
    if (hour > 23 || minute > 59) return null;
    try {
        const timeZone = m[7] || Intl.DateTimeFormat().resolvedOptions().timeZone;
        const today = wallParts(now, timeZone);
        const at = (extraDays, year) => wallToMs({ year, month: month || today.month, day: (month ? Number(m[2]) : today.day) + extraDays, hour, minute }, timeZone);
        if (month) {
            const ms = at(0, Number(m[3]) || today.year);
            return !m[3] && ms < now - MAX_WAIT_MS ? at(0, today.year + 1) : ms; // dezembro lendo "Jan 2"
        }
        // O primeiro horário que não ficou para trás. Ontem entra na conta: "resets 11:59pm" lido às 00:01.
        return [-1, 0, 1].map(day => at(day, today.year)).find(ms => ms > now - JUST_RESET_MS);
    } catch {
        return null; // fuso desconhecido
    }
}

// Últimas linhas que o agente escreveu, sem o carimbo do log. O resultado em JSON
// (WATCHER_CLI_RESULT_JSON) traz a mensagem dentro de `result`.
function lastAgentLines(text) {
    const lines = String(text || '').split('\n').map(l => l.trim());
    const stamped = lines.map(l => /^\d{4}-\d{2}-\d{2}T[\d:.]+Z \[claude\] ?(.*)$/.exec(l)).filter(Boolean).map(m => m[1].trim());
    return (stamped.length ? stamped : lines).filter(Boolean).slice(-TAIL_LINES).flatMap(l => {
        if (!l.startsWith('{')) return [l];
        try {
            const obj = JSON.parse(l);
            return obj.type === 'result' && obj.is_error === true ? String(obj.result || '').split('\n').map(s => s.trim()) : [];
        } catch { return []; }
    });
}

/**
 * A saída do agente é a conta no limite de uso?
 * @returns {null | {kind: string, until: string, source: 'mensagem'|'intervalo'}}
 */
function detectLimit({ code, output, now = Date.now() }) {
    if (code === 0) return null;
    for (const line of lastAgentLines(output).reverse()) {
        const m = LIMIT_RES.map(re => re.exec(line)).find(Boolean);
        if (!m) continue;
        const reset = parseReset(line, now);
        const kind = kindOf(m[1]);
        const usable = reset !== null && reset > now - JUST_RESET_MS && reset <= now + (kind === SESSION ? SESSION_MAX_MS : MAX_WAIT_MS);
        const until = usable ? Math.max(reset, now) + MARGIN_MS : now + FALLBACK_MS;
        return { kind, until: new Date(until).toISOString(), source: usable ? 'mensagem' : 'intervalo' };
    }
    return null;
}

// ── Espera gravada, uma por conta ────────────────────────────────────────────────

function holdFile(runsDir, accountDir, home = os.homedir()) {
    const id = crypto.createHash('sha256').update(path.resolve(accountDir || path.join(home, '.claude'))).digest('hex').slice(0, 12);
    return path.join(runsDir, `_limite-da-conta-${id}.json`);
}

/** Espera em vigor, ou null. Arquivo ausente, ilegível ou vencido não segura nada. */
function activeHold(file, now = Date.now()) {
    let hold;
    try { hold = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
    const until = Date.parse(hold?.until);
    return until > now && until <= now + MAX_WAIT_MS + MARGIN_MS ? hold : null;
}

// Duas Runs batem no mesmo limite quase juntas: um palpite não encurta nem estica o horário informado.
function recordHold(file, hit, now = Date.now()) {
    const current = activeHold(file, now);
    if (current && (current.source === hit.source ? current.until >= hit.until : current.source === 'mensagem')) return current;
    const hold = { ...hit, since: new Date(now).toISOString() };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(hold, null, 2));
    fs.renameSync(tmp, file);
    return hold;
}

/**
 * Na saída do agente: se foi o limite, grava a espera e a devolve. Nunca lança.
 * @param o.outputs stdout e stderr em separado: juntos, o pedaço de um pode cortar a linha do outro.
 */
function holdOnExit(file, { code, outputs }) {
    try {
        const hit = file ? outputs.map(output => detectLimit({ code, output })).find(Boolean) : null;
        return hit && recordHold(file, hit);
    } catch (e) {
        console.error(`[limite] falha gravando a espera da conta (segue sem ela): ${e.message}`);
        return null;
    }
}

const EVENT = 'usage_limit_wait';

/**
 * Evento na Run, depois do node_error da saída. Task nova sem state.json não tem onde gravar.
 * @param role papel do Attempt na Run decomposta: com arquivo já editado, a regra da PRI-311 bloqueia a Run.
 */
function recordWait(dir, hold, role = null) {
    if (!dir || !hold) return;
    let node;
    try { ({ node } = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))); } catch { return; }
    require('./node-events').appendEvent(dir, {
        type: EVENT, node, agent: 'watcher',
        detail: `A conta do Claude bateu no limite ${hold.kind}. A Run espera até ${hold.until}` +
            `${hold.source === 'mensagem' ? '' : ' (a mensagem não trouxe horário; é um intervalo fixo)'} e segue sozinha deste nó. Não conta como tentativa.` +
            (role ? ' Se a subtarefa já tinha editado arquivos, a Run para para revisão humana em vez de seguir.' : ''),
    });
}

/** Nota para o prompt do redespacho: o despacho anterior parou no meio, sem culpa do nó. */
function resumeNote(state) {
    const last = Array.isArray(state?.events) ? state.events.at(-1) : null;
    if (last?.type !== EVENT || last.node !== state.node) return '';
    return ' RETOMADA: o despacho anterior deste nó parou porque a conta do Claude bateu no limite de uso. ' +
        'Pode haver trabalho parcial no worktree: confira git status/diff antes de recomeçar. ' +
        'Não é falha do nó: não incremente state.json.retries por causa dela.';
}

module.exports = { limitWaitEnabled, parseReset, detectLimit, holdFile, activeHold, recordHold, holdOnExit, recordWait, resumeNote, EVENT, FALLBACK_MS, MARGIN_MS };
