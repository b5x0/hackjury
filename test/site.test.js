import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const out = mkdtempSync(join(tmpdir(), 'hackjury-site-'));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync('sh', [fileURLToPath(new URL('../site/build.sh', import.meta.url)), out]);
const { compare, parseTable, toCsv } = await import(pathToFileURL(join(out, 'lib.js')));

test('the website example matches what the scoring code says', () => {
  const table = parseTable('Project;Amira;Karim;Sofia\nBusWatch;90;70;\nمدرستي;89;60;80\nRécolte;80;;71\nLeakFinder;;70;\nSafeStreet;69;;61\nQuietHours;;39;', 100);
  const { plain, corrected } = compare(table, 100);
  const find = (rows) => rows.find((r) => r.project.name === 'LeakFinder');
  assert.deepEqual([find(plain).rank, find(plain).score.toFixed(1)], [4, '70.0']);
  assert.deepEqual([find(corrected).rank, find(corrected).score.toFixed(1)], [2, '79.0']);
  const page = readFileSync(join(out, 'index.html'), 'utf8');
  for (const row of corrected.slice(0, 4)) assert.ok(page.includes(`>${row.score.toFixed(1)}<`), row.project.name);
});

test('pasted sheets: blanks are not zeros, bad cells are named, formulas are defused', () => {
  assert.deepEqual(parseTable('Project,A,B\nOne,0,', 10).cells, [[0, null]]);
  assert.throws(() => parseTable('Project,A\nOne,11', 10), /"11" \(One, A\) is not a score/);
  assert.match(toCsv(compare({ judges: ['A'], projects: ['=1+1'], cells: [[5]] }, 10)), /'=1\+1/);
});

test('every local link on the website has a file', () => {
  for (const page of ['index.html', 'guide/index.html']) {
    const html = readFileSync(join(out, page), 'utf8');
    for (const [, link] of html.matchAll(/(?:href|src)="(?!https?:|#)([^"#]+)/g)) {
      const path = join(out, dirname(page), link);
      assert.ok(existsSync(link.endsWith('/') ? join(path, 'index.html') : path), `${page}: ${link}`);
    }
  }
});
