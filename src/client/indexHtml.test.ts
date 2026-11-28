import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const html = readFileSync(join(import.meta.dirname, '..', '..', 'public', 'index.html'), 'utf8');
const css = readFileSync(join(import.meta.dirname, '..', '..', 'public', 'styles.css'), 'utf8');

/** Static accessibility and safety checks on the HTML shell that main.ts hydrates. */
describe('index.html', () => {
  it('declares a language, viewport and a single h1', () => {
    assert.match(html, /<html lang="en">/);
    assert.match(html, /name="viewport" content="width=device-width, initial-scale=1"/);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
  });

  it('has a skip link that targets the main landmark', () => {
    assert.match(html, /<a class="skip-link" href="#main">/);
    assert.match(html, /<main id="main"/);
    assert.match(html, /<header/);
    assert.match(html, /<footer/);
  });

  it('labels every text input, select and textarea', () => {
    const ids = [...html.matchAll(/<(?:input|textarea|select)\b[^>]*\bid="([^"]+)"[^>]*>/g)].map(
      (m) => m[1]!,
    );
    const textual = ids.filter((id) => !/consent/.test(id));
    assert.ok(textual.length >= 2);
    for (const id of textual) assert.match(html, new RegExp(`<label for="${id}"`), id);
  });

  it('gives every button an explicit type', () => {
    for (const button of html.match(/<button\b[^>]*>/g) ?? [])
      assert.match(button, /type="(button|submit)"/);
  });

  it('provides polite status regions and a conversation log', () => {
    for (const id of ['form-status', 'aq-status', 'plan-status']) {
      assert.match(html, new RegExp(`id="${id}"[^>]*role="status"`), id);
    }
    assert.match(html, /role="log"/);
  });

  it('shows the medical and emergency disclaimer', () => {
    assert.match(html, /not medical advice/);
    assert.match(html, /emergency services/);
  });

  it('loads no third-party scripts, styles or fonts and no inline scripts', () => {
    for (const tag of html.match(/<(script|link)\b[^>]*>/g) ?? []) {
      assert.doesNotMatch(tag, /(src|href)="(https?:)?\/\//, tag);
    }
    assert.equal(html.match(/<script(?![^>]*\bsrc=)[^>]*>/g), null);
  });
});

describe('styles.css', () => {
  it('respects reduced motion and shows a visible focus ring', () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /:focus-visible\s*\{[^}]*outline: 3px solid/);
  });

  it('keeps touch targets at least 44px tall', () => {
    assert.match(css, /\.button \{[^}]*min-height: 44px/);
    assert.match(css, /\.chip \{[^}]*min-height: 44px/);
  });
});
