import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ballotScore, judgeBias, rank } from '../src/scoring.js';

const criteria = [
  { id: 1, max: 10, weight: 1 },
  { id: 2, max: 20, weight: 1 },
];
const one = [{ id: 1, max: 100, weight: 1 }];
const ballot = (judgeId, projectId, v) => ({ judgeId, projectId, values: { 1: v } });

test('a criterion marked out of more points does not count for more', () => {
  assert.equal(ballotScore(criteria, { 1: 10, 2: 0 }), 50);
  assert.equal(ballotScore(criteria, { 1: 0, 2: 20 }), 50);
});

test('weights change importance', () => {
  const c = [{ id: 1, max: 10, weight: 3 }, { id: 2, max: 10, weight: 1 }];
  assert.equal(ballotScore(c, { 1: 10, 2: 0 }), 75);
});

test('ties share a rank and the next rank is skipped', () => {
  const rows = rank({
    projects: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
    criteria: one,
    ballots: [ballot(1, 1, 90), ballot(1, 2, 80), ballot(1, 3, 80), ballot(1, 4, 70)],
  });
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 2, 4]);
});

test('unscored projects are unranked and last, below a real zero', () => {
  const rows = rank({ projects: [{ id: 1 }, { id: 2 }], criteria: one, ballots: [ballot(1, 2, 0)] });
  assert.deepEqual(rows.map((r) => [r.project.id, r.rank, r.score]), [[2, 1, 0], [1, null, null]]);
});

test('adjustment stops a strict judge from sinking the projects they saw', () => {
  // Both judges saw projects 1-4. Judge 2 marks 30 lower. Only the strict
  // judge saw 5 (as good as project 1); only the generous one saw 6 (weaker).
  const ballots = [];
  [90, 80, 70, 60].forEach((v, i) => ballots.push(ballot(1, i + 1, v), ballot(2, i + 1, v - 30)));
  ballots.push(ballot(2, 5, 60), ballot(1, 6, 70));
  const input = { projects: [1, 2, 3, 4, 5, 6].map((id) => ({ id })), criteria: one, ballots };
  const place = (rows, id) => rows.findIndex((r) => r.project.id === id);

  const raw = rank(input);
  const fair = rank({ ...input, adjust: true });
  assert.ok(place(raw, 6) < place(raw, 5), 'raw averages get it wrong');
  assert.ok(place(fair, 5) < place(fair, 6), 'adjusted scores get it right');
});

test('judges who share no projects are not treated as strict or generous', () => {
  const bias = judgeBias([
    { judgeId: 1, projectId: 1, score: 90 },
    { judgeId: 2, projectId: 2, score: 40 },
  ]);
  assert.ok([...bias.values()].every((b) => Math.abs(b) < 1e-6));
});

test('adjusted scores stay between 0 and 100', () => {
  const ballots = [ballot(1, 1, 100), ballot(2, 1, 40), ballot(2, 2, 100), ballot(1, 3, 0)];
  const rows = rank({ projects: [{ id: 1 }, { id: 2 }, { id: 3 }], criteria: one, ballots, adjust: true });
  assert.ok(rows.every((r) => r.score >= 0 && r.score <= 100));
});
