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

module.exports = { gitZ, changedFilesSince, plainJavaCheck };
