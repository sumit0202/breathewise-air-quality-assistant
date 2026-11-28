import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join } from 'node:path';
import { collectModules, injectModulePreloads, rewriteImports, toPublicPath } from './buildLib.ts';

const root = join(import.meta.dirname, '..');
const src = join(root, 'src');
const out = join(root, 'dist', 'public');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(join(root, 'public'), out, { recursive: true });

const modules = collectModules(
  join(src, 'client', 'main.ts'),
  (path) => readFileSync(path, 'utf8'),
  [join(src, 'client'), join(src, 'shared')],
);

const publicPaths: string[] = [];
for (const file of modules) {
  const code = rewriteImports(
    stripTypeScriptTypes(await readFile(file, 'utf8'), { mode: 'strip' }),
  );
  const publicPath = toPublicPath(file, src);
  const target = join(out, ...publicPath.split('/').filter(Boolean));
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, code);
  publicPaths.push(publicPath);
}

const indexPath = join(out, 'index.html');
const entryPath = '/js/client/main.js';
const preloads = publicPaths.filter((path) => path !== entryPath).sort();
await writeFile(indexPath, injectModulePreloads(await readFile(indexPath, 'utf8'), preloads));

console.log(`Built ${modules.length} browser modules into dist/public.`);
