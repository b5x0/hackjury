// Parsing and comparison for the simulator. No DOM here.
// scoring.js is the app's own src/scoring.js, copied in by build.sh.
import { judgeBias, rank } from './scoring.js';

export const LIMITS = { projects: 300, judges: 50, chars: 200000 };

/** A score cell: null when blank, a number in 0..max, or undefined when invalid. */
export function parseScore(text, max, decimalComma = true) {
  let t = String(text).trim();
  if (t === '' || t === '-') return null;
  if (decimalComma) t = t.replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return undefined;
  const n = Number(t);
  return n <= max ? n : undefined;
}

function delimiterOf(text) {
  let quoted = false;
  const seen = new Set();
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted) seen.add(ch);
  }
  return seen.has('\t') ? '\t' : seen.has(';') ? ';' : ',';
}

function splitRows(text, sep) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (ch === sep) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (quoted) throw new Error('A quoted cell is never closed. Check for a stray " character.');
  row.push(cell.trim());
  rows.push(row);
  return rows.filter((r) => r.some((c) => c !== ''));
}

/**
 * Read a wide table: first column project, one column per judge.
 * Returns {judges, projects, cells} with cells[project][judge], or throws an
 * Error whose message can be shown to the visitor.
 */
export function parseTable(text, max) {
  if (text.length > LIMITS.chars) throw new Error('That is too much text for this page.');
  text = text.replace(/^\uFEFF/, '');
  const sep = delimiterOf(text);
  const rows = splitRows(text, sep);
  if (!rows.length) throw new Error('There is nothing to read. Paste some rows first.');

  const first = rows[0];
  const hasHeader = /^(project|projects|projet|team|équipe|name)$/i.test(first[0])
    || first.slice(1).some((c) => parseScore(c, Infinity, sep !== ',') === undefined);
  const header = hasHeader ? rows.shift() : [];
  let width = 0;
  for (const r of [header, ...rows]) {
    for (let i = r.length - 1; i >= width; i--) if (r[i] !== '') { width = i + 1; break; }
  }
  if (width < 2) throw new Error('Each row needs a project name, then one score column per judge.');
  if (!rows.length) throw new Error('There is a header row but no projects under it.');
  if (width - 1 > LIMITS.judges) throw new Error(`This page handles up to ${LIMITS.judges} judges.`);
  if (rows.length > LIMITS.projects) throw new Error(`This page handles up to ${LIMITS.projects} projects.`);

  const columns = Array.from({ length: width - 1 }, (_, j) => j + 1);
  const judges = columns.map((i) => header[i] || `Judge ${i}`);
  const projects = rows.map((r, p) => r[0] || `Project ${p + 1}`);
  const cells = rows.map((r, p) => columns.map((i) => {
    const value = parseScore(r[i] ?? '', max, sep !== ',');
    if (value === undefined) {
      throw new Error(`"${r[i].slice(0, 20)}" (${projects[p].slice(0, 40)}, ${judges[i - 1].slice(0, 40)}) is not a score from 0 to ${max}.`);
    }
    return value;
  }));
  return { judges, projects, cells };
}

/** Groups of judges who are linked to each other through shared projects. */
export function judgeGroups(cells, judgeCount) {
  const parent = Array.from({ length: judgeCount }, (_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const active = new Set();
  for (const row of cells) {
    const seen = row.flatMap((v, j) => (v === null ? [] : [j]));
    for (const j of seen) {
      active.add(j);
      parent[find(j)] = find(seen[0]);
    }
  }
  return [...Map.groupBy([...active].sort((a, b) => a - b), find).values()];
}

/** Rank the same grid with and without the correction. */
export function compare({ judges, projects, cells }, max) {
  const criteria = [{ id: 's', max, weight: 1 }];
  const list = projects.map((name, id) => ({ id, name }));
  const ballots = cells.flatMap((row, projectId) => row.flatMap((v, judgeId) => (v === null ? [] : [{ judgeId, projectId, values: { s: v } }])));
  const plain = rank({ projects: list, criteria, ballots });
  const corrected = rank({ projects: list, criteria, ballots, adjust: true });
  const before = new Map(plain.map((r) => [r.project.id, r]));
  const moves = corrected.map((r) => {
    const old = before.get(r.project.id);
    return {
      ...r,
      places: r.rank === null ? 0 : old.rank - r.rank,
      points: r.score === null ? 0 : Math.round((r.score - old.raw) * 100) / 100,
    };
  });
  const bias = judgeBias(ballots.map((b) => ({ judgeId: b.judgeId, projectId: b.projectId, score: (b.values.s / max) * 100 })));
  return {
    plain,
    corrected: moves,
    strictness: judges.map((name, j) => ({ name, bias: bias.get(j) ?? null, count: cells.filter((row) => row[j] !== null).length })),
    groups: judgeGroups(cells, judges.length),
    single: plain.filter((r) => r.judges === 1).map((r) => r.project.name),
    unscored: plain.filter((r) => r.judges === 0).map((r) => r.project.name),
  };
}

export function ordinal(n) {
  const tail = n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${tail}`;
}

/** CSV of a comparison. Cells that a spreadsheet would run as a formula are defused. */
export function toCsv({ plain, corrected }) {
  const safe = (v) => {
    let s = String(v ?? '');
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const before = new Map(plain.map((r) => [r.project.id, r]));
  const rows = [['Project', 'Judges', 'Plain rank', 'Plain score', 'Corrected rank', 'Corrected score', 'Places moved up', 'Points changed']];
  for (const r of corrected) {
    const old = before.get(r.project.id);
    rows.push([r.project.name, r.judges, old.rank, old.score, r.rank, r.score, r.rank === null ? null : r.places, r.score === null ? null : r.points]);
  }
  return rows.map((row) => row.map(safe).join(',')).join('\r\n') + '\r\n';
}
