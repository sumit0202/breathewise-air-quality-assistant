import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { lintText } from './lintLib.ts';

const root = join(import.meta.dirname, '..');
const TARGETS = ['src', 'scripts', 'public', 'types'];
const EXTENSIONS = /\.(ts|html|css|json|md|svg)$/;

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = await Promise.all(
    entries.map((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory()
        ? walk(path)
        : Promise.resolve(EXTENSIONS.test(entry.name) ? [path] : []);
    }),
  );
  return files.flat();
}

const files = [
  ...(await Promise.all(TARGETS.map((target) => walk(join(root, target))))).flat(),
  join(root, 'README.md'),
  join(root, 'package.json'),
];

let count = 0;
for (const file of files) {
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) continue;
  for (const finding of lintText(relative(root, file).split(sep).join('/'), text)) {
    count += 1;
    console.error(`${finding.file}:${finding.line}  ${finding.rule}  ${finding.message}`);
  }
}

if (count > 0) {
  console.error(`\n${count} problem(s) found.`);
  process.exitCode = 1;
} else {
  console.log(`Lint passed for ${files.length} files.`);
}
