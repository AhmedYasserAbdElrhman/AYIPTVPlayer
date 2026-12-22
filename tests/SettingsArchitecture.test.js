import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const core = 'src/settings/';
const adapters = 'src/integrations/settings/';
const entry = core + 'index.js';

function modules(root) {
    return readdirSync(root, { recursive: true })
        .filter(file => file.endsWith('.js')).map(file => root + file);
}

function dependencies(source) {
    const imports = /\bimport\s*\(\s*(['"\x60])([^'"\x60]+)\1\s*(?=[,)])|\b(?:import|export)\s*(?:[^;'"\x60]*?\bfrom\s*)?['"]([^'"]+)['"]/g;
    return [...source.matchAll(imports)].map(match => match[2] ?? match[3]);
}

test('dependency scanning includes literal dynamic imports from an outside consumer', () => {
    const source = [
        "import internal from './settings/domain/definitions.js';",
        "const loader = () => import('./settings/application/Preferences.js');",
        'const lazy = import(`./settings/domain/migrations.js`);',
    ].join('\n');
    assert.deepEqual(dependencies(source), [
        './settings/domain/definitions.js',
        './settings/application/Preferences.js',
        './settings/domain/migrations.js',
    ]);
});

test('outside consumers enter through the public facade', () => {
    for (const file of modules('src/')) {
        if (file.startsWith(core)) continue;
        for (const path of dependencies(readFileSync(file, 'utf8'))) {
            const target = normalize(join(dirname(file), path));
            if (target.startsWith(core)) assert.equal(target, entry, file);
        }
    }
});

test('the public entry exists and all core and adapter imports point inward without cycles', () => {
    assert.ok(existsSync(entry), 'missing Settings public entry');
    const files = [...modules(core), ...modules(adapters)];
    const seen = new Set();
    function visit(file, parents = []) {
        assert.ok(!parents.includes(file), 'cycle through ' + file);
        if (seen.has(file)) return;
        const source = readFileSync(file, 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '');
        assert.doesNotMatch(source, /\b(?:import|require)\s*\(/);
        if (file.startsWith(core)) {
            assert.doesNotMatch(source, /\b(window|document|globalThis|fetch|XMLHttpRequest|localStorage|sessionStorage|setTimeout|setInterval|Date|process|navigator|console)\b/);
        }
        for (const path of dependencies(source)) {
            const target = normalize(join(dirname(file), path));
            const edge = file + ' -> ' + path;
            assert.ok(path.startsWith('.') && files.includes(target), edge);
            if (file.startsWith(core + 'domain/')) assert.ok(target.startsWith(core + 'domain/'), edge);
            else if (file.startsWith(core)) assert.ok(target.startsWith(core) && target !== entry, edge);
            else assert.ok(target === entry || target.startsWith(adapters), edge);
            visit(target, [...parents, file]);
        }
        seen.add(file);
    }
    for (const file of files) visit(file);
});

test('importing every module has no browser, storage, timer or network effects', async () => {
    assert.ok(existsSync(entry), 'missing Settings public entry');
    const names = ['window', 'document', 'localStorage', 'sessionStorage', 'fetch', 'setTimeout', 'setInterval'];
    const previous = Object.getOwnPropertyDescriptors(globalThis);
    const reads = [];
    try {
        for (const name of names) Object.defineProperty(globalThis, name, {
            configurable: true,
            get() { reads.push(name); throw new Error('unexpected global'); },
        });
        for (const file of [...modules(core), ...modules(adapters)]) await import('../' + file);
    } finally {
        for (const name of names) {
            if (previous[name]) Object.defineProperty(globalThis, name, previous[name]);
            else delete globalThis[name];
        }
    }
    assert.deepEqual(reads, []);
});
