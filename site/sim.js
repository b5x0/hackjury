// The simulator's page code. Visitor text only ever goes into textContent or value.
import { LIMITS, compare, ordinal, parseScore, parseTable, toCsv } from './lib.js';

// scripts/demo.js, each ballot as its 0-100 score.
const DEMO = {
  judges: ['Amira', 'Karim', 'Sofia'],
  projects: ['BusWatch', 'مدرستي', 'Récolte', 'LeakFinder', 'SafeStreet', 'QuietHours'],
  cells: [[90, 70, null], [89, 60, 80], [80, null, 71], [null, 70, null], [69, null, 61], [null, 39, null]],
};

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let data;
let max = 100;
let result;

// Cells hold what the visitor typed, so a typo stays visible until fixed.
const asText = (grid) => ({
  judges: [...grid.judges],
  projects: [...grid.projects],
  cells: grid.cells.map((row) => row.map((v) => (v === null ? '' : String(v)))),
});

function drawGrid() {
  const head = el('tr', {}, el('th', { scope: 'col' }, 'Project'));
  data.judges.forEach((name, j) => {
    const input = el('input', { value: name, className: 'name', ariaLabel: `Name of judge ${j + 1}` });
    input.addEventListener('input', () => { data.judges[j] = input.value; update(); });
    const remove = el('button', { type: 'button', className: 'remove', textContent: '\u00d7', title: 'Remove judge', ariaLabel: `Remove judge ${j + 1}`, disabled: data.judges.length < 2 });
    remove.addEventListener('click', () => {
      data.judges.splice(j, 1);
      data.cells.forEach((row) => row.splice(j, 1));
      drawGrid(); update(); $('add-judge').focus();
    });
    head.append(el('th', { scope: 'col' }, el('div', { className: 'head' }, input, remove)));
  });
  const body = el('tbody');
  data.projects.forEach((title, p) => {
    const input = el('input', { value: title, className: 'name', dir: 'auto', ariaLabel: `Name of project ${p + 1}` });
    input.addEventListener('input', () => { data.projects[p] = input.value; update(); });
    const remove = el('button', { type: 'button', className: 'remove', textContent: '\u00d7', title: 'Remove project', ariaLabel: `Remove project ${p + 1}`, disabled: data.projects.length < 2 });
    remove.addEventListener('click', () => {
      data.projects.splice(p, 1);
      data.cells.splice(p, 1);
      drawGrid(); update(); $('add-project').focus();
    });
    const row = el('tr', {}, el('th', { scope: 'row' }, el('div', { className: 'head' }, input, remove)));
    data.judges.forEach((judge, j) => {
      const cell = el('input', { value: data.cells[p][j], inputMode: 'decimal', autocomplete: 'off', className: 'score' });
      cell.dataset.p = p;
      cell.dataset.j = j;
      cell.addEventListener('input', () => { data.cells[p][j] = cell.value; update(); });
      row.append(el('td', {}, cell));
    });
    body.append(row);
  });
  $('grid').replaceChildren(el('thead', {}, head), body);
}

const signed = (n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;

function board(rows, extra) {
  return rows.map((r) => {
    const li = el('li', { className: r.rank === 1 ? 'first' : '' },
      el('span', { className: 'rank', textContent: r.rank ?? '-' }),
      el('span', { className: 'who' }, el('bdi', { textContent: r.project.name || 'Unnamed' })),
      el('span', { className: 'points', textContent: r.score === null ? 'no score' : r.score.toFixed(1) }));
    extra?.(li, r);
    return li;
  });
}

function update() {
  // Names and cells are read afresh, then validated.
  const problems = [];
  const cells = data.cells.map((row, p) => row.map((text, j) => {
    const value = parseScore(text, max);
    const input = $('grid').querySelector(`input[data-p="${p}"][data-j="${j}"]`);
    const judge = data.judges[j] || `Judge ${j + 1}`;
    const project = data.projects[p] || `Project ${p + 1}`;
    input.setAttribute('aria-label', `Score from ${judge} for ${project}`);
    input.setAttribute('aria-invalid', String(value === undefined));
    if (value === undefined) problems.push(`${project}, ${judge}: "${text}" is not a score from 0 to ${max}.`);
    return value ?? null;
  }));
  $('grid-error').textContent = problems.length
    ? `${problems[0]}${problems.length > 1 ? ` (${problems.length - 1} more)` : ''} It is counted as blank.`
    : '';

  result = compare({ judges: data.judges, projects: data.projects, cells }, max);
  $('plain').replaceChildren(...board(result.plain));
  $('corrected').replaceChildren(...board(result.corrected, (li, r) => {
    if (r.score === null) return;
    const where = r.places === 0 ? 'Same place'
      : `${r.places > 0 ? 'Up' : 'Down'} ${Math.abs(r.places)} from ${ordinal(r.rank + r.places)}`;
    if (r.places > 0) li.classList.add('up');
    if (r.places < 0) li.classList.add('down');
    li.querySelector('.who').append(el('small', { textContent: `${where}, ${signed(r.points)} points` }));
  }));

  $('judges').replaceChildren(...result.strictness.map((j) => {
    let text = 'has not scored anything';
    if (j.bias !== null) {
      const size = Math.abs(j.bias).toFixed(1);
      text = size === '0.0' ? 'in line with the others' : `${j.bias < 0 ? 'strict' : 'generous'}: ${size} points ${j.bias < 0 ? 'below' : 'above'}`;
      text += ` (${j.count} scored)`;
    }
    return el('li', {}, el('strong', {}, el('bdi', { textContent: j.name || 'Unnamed judge' })), ` ${text}`);
  }));

  const warnings = [];
  if (result.groups.length > 1) {
    const groups = result.groups.map((g) => g.map((j) => data.judges[j] || `Judge ${j + 1}`).join(', '));
    warnings.push(`These groups of judges share no project, so the correction cannot compare one group with another: ${groups.join(' | ')}. Do not rank across them on the corrected score. Give at least one project to judges from two groups.`);
  }
  const few = (names) => names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '');
  if (result.single.length) warnings.push(`Scored by one judge only, so their place rests on one opinion and one estimate: ${few(result.single)}.`);
  if (result.unscored.length) warnings.push(`Not scored yet, so not ranked: ${few(result.unscored)}.`);
  $('warnings').replaceChildren(...warnings.map((w) => el('p', { className: 'notice', textContent: w })));

  const moved = result.corrected.filter((r) => r.places);
  const top = [...moved].sort((a, b) => b.places - a.places)[0];
  const summary = !result.corrected.some((r) => r.rank) ? 'Enter some scores to see a ranking.'
    : !moved.length ? 'The correction does not change any place here.'
      : `${moved.length === 1 ? '1 project changes' : `${moved.length} projects change`} place. ${top.project.name} goes from ${ordinal(top.rank + top.places)} to ${ordinal(top.rank)}.`;
  if ($('summary').textContent !== summary) $('summary').textContent = summary;
  $('copied').textContent = '';
  $('csv-out').hidden = true;
}

function show(grid, scale) {
  data = asText(grid);
  max = scale;
  $('max').value = scale;
  drawGrid();
  update();
}

function load(text) {
  const scale = Number($('paste-max').value);
  try {
    if (!(scale > 0 && scale <= 1000)) throw new Error('Set the highest possible score to a number from 1 to 1000.');
    show(parseTable(text, scale), scale);
    $('load-status').className = 'status';
    $('load-status').textContent = `Loaded ${data.projects.length} projects and ${data.judges.length} judges. The grid and rankings above are updated.`;
  } catch (error) {
    $('load-status').className = 'status bad';
    $('load-status').textContent = error.message;
  }
}

$('max').addEventListener('input', () => {
  const n = Number($('max').value);
  if (n > 0 && n <= 1000) { max = n; $('paste-max').value = n; update(); }
});
$('add-judge').addEventListener('click', () => {
  if (data.judges.length >= LIMITS.judges) return;
  data.judges.push(`Judge ${data.judges.length + 1}`);
  data.cells.forEach((row) => row.push(''));
  drawGrid(); update();
  $('grid').querySelector('thead th:last-child input').select();
});
$('add-project').addEventListener('click', () => {
  if (data.projects.length >= LIMITS.projects) return;
  data.projects.push(`Project ${data.projects.length + 1}`);
  data.cells.push(data.judges.map(() => ''));
  drawGrid(); update();
  $('grid').querySelector('tbody tr:last-child th input').select();
});
$('reset').addEventListener('click', () => { show(DEMO, 100); $('paste-max').value = 100; });
$('clear').addEventListener('click', () => {
  data.cells = data.cells.map((row) => row.map(() => ''));
  drawGrid(); update();
});
$('load').addEventListener('click', () => load($('paste').value));
$('file').addEventListener('change', async () => {
  const file = $('file').files[0];
  if (!file) return;
  // Anything past the limit is refused by the parser, without reading a huge file.
  const text = await file.slice(0, LIMITS.chars * 4).text();
  $('paste').value = text.slice(0, LIMITS.chars + 1);
  $('file').value = '';
  load(text);
});
$('copy').addEventListener('click', async () => {
  const csv = toCsv(result);
  try {
    await navigator.clipboard.writeText(csv);
    $('copied').textContent = 'Copied.';
  } catch {
    $('csv-out').hidden = false;
    $('csv-out').value = csv;
    $('csv-out').select();
    $('copied').textContent = 'Your browser blocked copying. The text is selected below.';
  }
});

show(DEMO, 100);
$('app').hidden = false;
$('fallback').hidden = true;
