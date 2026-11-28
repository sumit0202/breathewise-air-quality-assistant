import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  collectModules,
  findRuntimeImports,
  injectModulePreloads,
  rewriteImports,
  toPublicPath,
} from './buildLib.ts';
import { lintText } from './lintLib.ts';

describe('build helpers', () => {
  it('rewrites relative .ts imports to .js and leaves others alone', () => {
    const code = `import { a } from './a.ts';\nimport "../b.ts";\nconst c = await import('./c.ts');\nimport x from 'node:fs';`;
    assert.equal(
      rewriteImports(code),
      `import { a } from './a.js';\nimport "../b.js";\nconst c = await import('./c.js');\nimport x from 'node:fs';`,
    );
  });

  it('ignores type-only imports when walking the graph', () => {
    const code = `import type { T } from './types.ts';\nimport {\n  run,\n} from './run.ts';\nexport { x } from './x.ts';`;
    assert.deepEqual(findRuntimeImports(code), ['./run.ts', './x.ts']);
  });

  it('collects reachable modules and refuses to ship server code to the browser', () => {
    const root = join('/repo', 'src');
    const files: Record<string, string> = {
      [join(root, 'client', 'main.ts')]: `import { a } from '../shared/a.ts';`,
      [join(root, 'shared', 'a.ts')]: `export const a = 1;`,
    };
    const read = (path: string) => files[path] ?? '';
    const modules = collectModules(join(root, 'client', 'main.ts'), read, [
      join(root, 'client'),
      join(root, 'shared'),
    ]);
    assert.equal(modules.length, 2);

    files[join(root, 'shared', 'a.ts')] = `import { k } from '../server/config.ts';`;
    assert.throws(
      () =>
        collectModules(join(root, 'client', 'main.ts'), read, [
          join(root, 'client'),
          join(root, 'shared'),
        ]),
      /may not include/,
    );
    assert.equal(toPublicPath(join(root, 'shared', 'a.ts'), root), '/js/shared/a.js');
  });

  it('injects modulepreload links', () => {
    assert.equal(
      injectModulePreloads('<!-- modulepreload -->', ['/js/a.js']),
      '<link rel="modulepreload" href="/js/a.js" />',
    );
  });
});

describe('lint rules', () => {
  const rules = (file: string, text: string) => lintText(file, text).map((finding) => finding.rule);

  it('flags unsafe DOM and code patterns', () => {
    assert.deepEqual(rules('src/client/x.ts', 'el.inner' + 'HTML = s;'), ['no-html-injection']);
    assert.deepEqual(rules('src/client/x.ts', 'ev' + 'al(code)'), ['no-eval']);
    assert.deepEqual(rules('src/server/x.ts', 'const a: an' + 'y = 1;'), ['no-explicit-any']);
    assert.deepEqual(rules('src/client/x.ts', 'console.log(1)'), ['no-console-in-browser']);
    assert.deepEqual(rules('src/server/x.ts', 'console.log(1)'), []);
    assert.deepEqual(rules('src/a.test.ts', 'it.on' + "ly('x', () => {})"), ['no-focused-tests']);
    assert.deepEqual(rules('src/a.ts', "import { x } from './x';"), ['relative-imports-use-ts']);
    assert.deepEqual(rules('src/a.test.ts', 'const fixture = "import { x } from \'./x\';";'), []);
    assert.deepEqual(rules('README.md', 'key = AI' + 'za' + 'A'.repeat(35)), ['no-secrets']);
    assert.deepEqual(rules('README.md', 'trailing '), ['no-trailing-whitespace']);
  });

  it('passes clean code', () => {
    assert.deepEqual(
      rules('src/client/x.ts', "import { h } from './dom.ts';\nel.textContent = s;"),
      [],
    );
  });
});
