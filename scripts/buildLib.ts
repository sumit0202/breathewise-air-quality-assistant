import { dirname, join, normalize, relative, sep } from 'node:path';

const RELATIVE_IMPORT = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"\n]+?)\.ts\2/g;

/** Rewrites relative `.ts` import specifiers to `.js` for the browser. */
export function rewriteImports(code: string): string {
  return code.replace(RELATIVE_IMPORT, (_match, prefix: string, quote: string, path: string) => {
    return `${prefix}${quote}${path}.js${quote}`;
  });
}

/** Relative `.ts` specifiers in runtime (non type-only) imports. */
export function findRuntimeImports(code: string): string[] {
  const specifiers: string[] = [];
  const pattern = /^\s*(import|export)\s+(?!type\b)[^;]*?\bfrom\s*(['"])(\.{1,2}\/[^'"]+\.ts)\2/gm;
  for (const match of code.matchAll(pattern)) specifiers.push(match[3]!);
  return specifiers;
}

/**
 * Walks the runtime import graph from an entry file. Only reachable modules are shipped, and any
 * import that escapes the allowed roots (e.g. client code importing server code) fails the build.
 */
export function collectModules(
  entry: string,
  read: (path: string) => string,
  allowedRoots: readonly string[],
): string[] {
  const seen = new Set<string>();
  const queue = [normalize(entry)];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    if (!allowedRoots.some((root) => file.startsWith(normalize(root) + sep))) {
      throw new Error(`Browser bundle may not include ${file}`);
    }
    seen.add(file);
    for (const specifier of findRuntimeImports(read(file))) {
      queue.push(normalize(join(dirname(file), specifier)));
    }
  }
  return [...seen];
}

export function toPublicPath(file: string, srcRoot: string): string {
  return `/js/${relative(srcRoot, file).split(sep).join('/').replace(/\.ts$/, '.js')}`;
}

export function injectModulePreloads(html: string, paths: readonly string[]): string {
  const links = paths.map((path) => `<link rel="modulepreload" href="${path}" />`).join('\n    ');
  return html.replace('<!-- modulepreload -->', links);
}
