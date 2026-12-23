// Leitura do diff do ticket no worktree, em nomes de arquivo. Usada pelos sinais do Implement
// (PRI-222) e pelo nível da Run (F2.10).
const { execFileSync } = require('child_process');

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

module.exports = { gitZ, changedFilesSince };
