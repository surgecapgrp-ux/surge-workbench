// The hashes exparsed pins for downloaded code, and the Content Security Policy of each page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const exparsed = read('../exparsed/index.html');
const standalone = read('../../exparsed/exparsed.html');
const parsers = [['workbench exparsed', exparsed], ['standalone exparsed', standalone]];
const shell = read('../index.html');
const desk = read('../desk/index.html');
const sha256 = s => 'sha256-' + createHash('sha256').update(s, 'utf8').digest('base64');
const csp = html => html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];

test('Pyodide pins match docs/pyodide-0.27.2.sha256', () => {
  const manifest = read('../../docs/pyodide-0.27.2.sha256').trim().split('\n').map(l => l.split(/\s+/));
  assert.equal(manifest.length, 5);
  for (const [page, html] of parsers)
    for (const [hex, name] of manifest) {
      const want = 'sha256-' + Buffer.from(hex, 'hex').toString('base64');
      const pin = html.match(new RegExp(`PINNED\\[PYODIDE_URL\\+'${name.replace('.', '\\.')}'\\]='([^']+)'`))?.[1];
      assert.equal(pin, want, `${page}: ${name}`);
    }
});

test('both copies of exparsed pin the same files and set the same policy', () => {
  const pins = html => html.match(/var PINNED=[\s\S]*?\n\s*PINNED\[PYODIDE_URL\+'pyodide-lock\.json'\]='[^']+';/)?.[0];
  assert.ok(pins(exparsed), 'workbench PINNED table found');
  assert.equal(pins(standalone), pins(exparsed));
  assert.equal(csp(standalone), csp(exparsed));
});

test('every script exparsed loads from another site carries a hash', () => {
  for (const [page, html] of parsers) {
    const tags = html.match(/<script\b[^>]*\bsrc="https?:[^>]*>/g) || [];
    assert.ok(tags.length >= 1, page);
    for (const tag of tags) {
      assert.match(tag, /\bintegrity="sha(256|384|512)-/, `${page}: ${tag}`);
      assert.match(tag, /\bcrossorigin="anonymous"/, `${page}: ${tag}`);
    }
  }
});

test('each page sets its policy before it loads anything', () => {
  for (const [name, html] of [['shell', shell], ...parsers, ['desk', desk]]) {
    const policy = csp(html);
    assert.ok(policy, name + ' has a policy');
    const at = html.indexOf('Content-Security-Policy');
    for (const tag of ['<script', '<link', '<style']) {
      const first = html.indexOf(tag);
      if (first >= 0) assert.ok(at < first, `${name}: policy comes before the first ${tag}`);
    }
    for (const directive of ["default-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"])
      assert.ok(policy.includes(directive), `${name}: ${directive}`);
  }
});

test("the shell's policy allows exactly its own inline script and style", () => {
  const policy = csp(shell);
  const script = shell.match(/<script>([\s\S]*?)<\/script>/)[1];
  const style = shell.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.ok(policy.includes(`script-src '${sha256(script)}'`), 'script hash ' + sha256(script));
  assert.ok(policy.includes(`style-src '${sha256(style)}'`), 'style hash ' + sha256(style));
  assert.ok(!policy.includes('unsafe-inline'));
});
