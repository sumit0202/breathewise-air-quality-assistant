export interface Finding {
  file: string;
  line: number;
  rule: string;
  message: string;
}

interface LintRule {
  id: string;
  message: string;
  pattern: RegExp;
  appliesTo: (file: string) => boolean;
}

const isSource = (file: string) => file.endsWith('.ts');
const isTest = (file: string) => file.endsWith('.test.ts');
const isBrowserOrShared = (file: string) =>
  /^src\/(client|shared)\//.test(file) && isSource(file) && !isTest(file);

// Patterns are assembled from parts so this file doesn't flag itself.
const words = (...parts: string[]) => parts.join('');

export const RULES: readonly LintRule[] = [
  {
    id: 'no-html-injection',
    message: 'Build DOM with h()/textContent instead of HTML strings.',
    pattern: new RegExp(
      `\\.(${words('inner', 'HTML')}|${words('outer', 'HTML')}|${words('insertAdjacent', 'HTML')})\\b|document\\.write\\(`,
    ),
    appliesTo: isSource,
  },
  {
    id: 'no-eval',
    message: 'Dynamic code evaluation is not allowed.',
    pattern: new RegExp(`\\b${words('ev', 'al')}\\(|new ${words('Func', 'tion')}\\(`),
    appliesTo: isSource,
  },
  {
    id: 'no-explicit-any',
    message: 'Use unknown and narrow it instead of any.',
    pattern: new RegExp(
      `(:\\s*${words('an', 'y')}\\b|\\bas ${words('an', 'y')}\\b|<${words('an', 'y')}>)`,
    ),
    appliesTo: isSource,
  },
  {
    id: 'no-console-in-browser',
    message: 'Avoid console output in browser and shared code.',
    pattern: /\bconsole\.(log|debug|info)\(/,
    appliesTo: isBrowserOrShared,
  },
  {
    id: 'no-debugger',
    message: 'Remove debugger statements.',
    pattern: new RegExp(`\\b${words('debug', 'ger')};`),
    appliesTo: isSource,
  },
  {
    id: 'no-focused-tests',
    message: 'Focused tests skip the rest of the suite.',
    pattern: new RegExp(`\\b(it|test|describe)\\.${words('on', 'ly')}\\(`),
    appliesTo: isTest,
  },
  {
    id: 'relative-imports-use-ts',
    message: 'Relative imports must include the .ts extension (required by Node type stripping).',
    pattern: /\bfrom\s+['"]\.{1,2}\/[^'"]*(?<!\.ts)['"]/,
    appliesTo: (file) => isSource(file) && !isTest(file),
  },
  {
    id: 'no-secrets',
    message: 'Possible secret committed to source.',
    pattern: new RegExp(
      `(${words('AI', 'za')}[0-9A-Za-z_-]{35}|${words('gh', '[pousr]_')}[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*${words('PRIVATE', ' KEY')}-----)`,
    ),
    appliesTo: () => true,
  },
  {
    id: 'no-trailing-whitespace',
    message: 'Trailing whitespace.',
    pattern: /[ \t]+$/,
    appliesTo: () => true,
  },
];

export function lintText(
  file: string,
  text: string,
  rules: readonly LintRule[] = RULES,
): Finding[] {
  const findings: Finding[] = [];
  const applicable = rules.filter((rule) => rule.appliesTo(file));
  text.split(/\r?\n/).forEach((lineText, index) => {
    for (const rule of applicable) {
      if (rule.pattern.test(lineText)) {
        findings.push({ file, line: index + 1, rule: rule.id, message: rule.message });
      }
    }
  });
  return findings;
}
