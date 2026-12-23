// Leitura do diff do ticket no worktree, em nomes de arquivo. Usada pelos sinais do Implement
// (PRI-222) e pelo nível da Run (F2.10).
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// git para os sinais: saída NUL-delimitada, sem aspas/escape octal em nomes com acento ou
// espaço (core.quotepath=false + -z) e com timeout, para não travar o fechamento do run.
function gitZ(cwd, args) {
    return execFileSync('git', ['-c', 'core.quotepath=false', ...args],
        { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024, timeout: 30000 })
        .split('\0').filter(Boolean);
}

// Arquivos mudados desde o merge-base: os que o git já segue mais os novos.
function changedFilesSince(worktreePath, mergeBase) {
    return [...new Set([
        ...gitZ(worktreePath, ['diff', '--name-only', '-z', '--no-renames', mergeBase]),
        ...gitZ(worktreePath, ['ls-files', '--others', '--exclude-standard', '-z']),
    ])];
}

// Pastas que a ferramenta enche. As do segundo grupo só contam na raiz ou ao lado do manifesto de um
// módulo: em `src/adapter/out/` o mesmo nome é código.
const TOOL_DIRS = new Set(['node_modules', '.claude', '.gradle', '.idea', '.vscode', '.venv', '__pycache__', '.pytest_cache', '.next', '.cache']);
const BUILD_DIRS = new Set(['memory', 'target', 'build', 'dist', 'out', 'bin', 'coverage', 'venv']);
const MANIFESTS = ['pom.xml', 'build.gradle', 'build.gradle.kts', 'package.json', 'pyproject.toml'];

function isGenerated(root, rel) {
    const parts = rel.split('/').filter(Boolean);
    return parts.some((part, i) => TOOL_DIRS.has(part) || (BUILD_DIRS.has(part)
        && !(part === 'bin' && fs.existsSync(path.join(root, ...parts.slice(0, i), 'package.json'))) // CLI em Node mora em bin/
        && (i === 0 || MANIFESTS.some(m => fs.existsSync(path.join(root, ...parts.slice(0, i), m))))));
}

// Mudança mais nova entre os arquivos de `rel`. ctime também: arquivo movido ou copiado chega com o mtime antigo.
function newestChange(root, rel) {
    if (isGenerated(root, rel)) return 0;
    const abs = path.join(root, rel);
    const st = fs.lstatSync(abs, { throwIfNoEntry: false });
    if (!st) return 0;
    const own = Math.max(st.mtimeMs, st.ctimeMs);
    if (!st.isDirectory()) return own;
    let names;
    try { names = fs.readdirSync(abs); } catch { return own; } // sem permissão (volume de container) ou removida agora
    return names.reduce((max, n) => Math.max(max, newestChange(root, path.posix.join(rel, n))), 0);
}

/** Arquivo ou pasta ignorado pelo git e mexido desde `since` (ms): existe no disco, mas não vai ao commit. */
function ignoredSince(worktreePath, since) {
    return gitZ(worktreePath, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'])
        .filter(f => newestChange(worktreePath, f) >= since);
}

// Mapeamento JPA/Hibernate ou DDL no texto: o `.java` mexe em schema.
const PERSISTENCE_RE = /@(Entity|Table|SecondaryTable|Column|JoinColumn|JoinTable|Embeddable|MappedSuperclass|Id)\b|(javax|jakarta)\.persistence|org\.hibernate|\b(CREATE|ALTER|DROP)\s+(TABLE|INDEX|SEQUENCE|VIEW)\b/i;

// true só quando o conteúdo atual e o do merge-base foram lidos e nenhum tem marca de persistência.
function plainJavaCheck(worktreePath, mergeBase) {
    return file => {
        try {
            const abs = path.join(worktreePath, file);
            const now = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
            const existed = gitZ(worktreePath, ['ls-tree', '-z', '--name-only', mergeBase, '--', file]).length > 0;
            const before = existed ? execFileSync('git', ['show', `${mergeBase}:${file}`],
                { cwd: worktreePath, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024, timeout: 30000 }) : '';
            return !PERSISTENCE_RE.test(now) && !PERSISTENCE_RE.test(before);
        } catch { return false; }
    };
}

module.exports = { gitZ, changedFilesSince, ignoredSince, plainJavaCheck };
