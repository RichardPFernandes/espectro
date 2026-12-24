'use strict';
// Leitura do plano para quem mostra a run (dashboard). Porta pública: o dashboard não importa scripts/lib.
const fs = require('fs');
const path = require('path');
const planScorer = require('./lib/plan-scorer');
const { declaredPaths, declaredAcIds } = require('./lib/plan-paths');

// O plano que o portão avaliou: plan.md; em run antiga, handoff.md ou context.md. Mesma escolha de
// readPlanArtifacts (readmine-watcher.js), para a assinatura bater.
function readPlan(dir) {
    // Só arquivo ausente vira vazio: erro de leitura chega à tela como erro.
    const read = f => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; throw e; } };
    const files = ['plan.md', 'handoff.md', 'context.md'].map(file => ({ file, text: read(file) }));
    return files.find(f => planScorer.extractSteps(f.text).steps.length) || files[1];
}

// Passos com os arquivos e critérios que cada um declara.
function planSteps(text) {
    return planScorer.extractSteps(text).steps.map(step => {
        const { paths } = declaredPaths(step);
        return { step, paths: Array.isArray(paths) ? paths : [], acs: [...declaredAcIds(step)] };
    });
}

module.exports = { readPlan, planSteps, planSignature: planScorer.planSignature, scorePlan: planScorer.scorePlan };
