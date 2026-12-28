/**
 * Scoring. Pure functions, no I/O.
 *
 * @typedef {{id: number, max: number, weight: number}} Criterion
 * @typedef {{judgeId: number, projectId: number, values: Record<string, number>}} Ballot
 */

/**
 * Turn one ballot into a 0-100 score.
 * Every criterion is first scaled to 0-1, so its importance comes only from
 * its weight and never from how many points it happens to be marked out of.
 * @param {Criterion[]} criteria
 * @param {Record<string, number>} values
 */
export function ballotScore(criteria, values) {
  let sum = 0;
  let weights = 0;
  for (const c of criteria) {
    sum += (values[c.id] / c.max) * c.weight;
    weights += c.weight;
  }
  return weights > 0 ? (sum / weights) * 100 : 0;
}

/**
 * Estimate how generous (+) or strict (-) each judge is, in points.
 *
 * Model: score = project quality + judge bias. The two are solved in turns
 * until they settle. A judge is only compared with others who scored the same
 * projects, so seeing a weak set of projects does not make a judge "strict".
 * SHRINK pulls estimates towards zero when a judge has few ballots.
 * @param {{judgeId: number, projectId: number, score: number}[]} scored
 * @returns {Map<number, number>}
 */
export function judgeBias(scored) {
  const SHRINK = 1;
  const bias = new Map(scored.map((s) => [s.judgeId, 0]));
  const byJudge = Map.groupBy(scored, (s) => s.judgeId);
  const byProject = Map.groupBy(scored, (s) => s.projectId);

  for (let round = 0; round < 200; round++) {
    const quality = new Map();
    for (const [project, list] of byProject) {
      quality.set(project, mean(list.map((s) => s.score - bias.get(s.judgeId))));
    }
    let change = 0;
    for (const [judge, list] of byJudge) {
      const gap = list.reduce((t, s) => t + s.score - quality.get(s.projectId), 0);
      const next = gap / (list.length + SHRINK);
      change = Math.max(change, Math.abs(next - bias.get(judge)));
      bias.set(judge, next);
    }
    if (change < 1e-6) break;
  }
  return bias;
}

/**
 * Rank projects. Projects with no ballots come last with a null score.
 * Equal scores share a rank (1, 2, 2, 4).
 * @param {{projects: {id: number}[], criteria: Criterion[], ballots: Ballot[], adjust?: boolean}} input
 */
export function rank({ projects, criteria, ballots, adjust = false }) {
  const scored = ballots.map((b) => ({ ...b, score: ballotScore(criteria, b.values) }));
  const bias = adjust ? judgeBias(scored) : new Map();
  const byProject = Map.groupBy(scored, (s) => s.projectId);

  const rows = projects.map((project) => {
    const list = byProject.get(project.id) ?? [];
    const exact = list.length ? round2(mean(list.map((s) => s.score - (bias.get(s.judgeId) ?? 0)))) : -Infinity;
    return {
      project,
      judges: list.length,
      raw: list.length ? round2(mean(list.map((s) => s.score))) : null,
      // Correcting for a strict judge can push a near-perfect score past the scale.
      score: list.length ? Math.min(100, Math.max(0, exact)) : null,
      exact,
      rank: null,
    };
  });

  // Order by the score before it was cut off at 0 or 100, or the best projects could tie by accident.
  rows.sort((a, b) => (a.exact === b.exact ? a.project.id - b.project.id : b.exact - a.exact));
  rows.forEach((row, i) => {
    if (row.score !== null) row.rank = i > 0 && rows[i - 1].exact === row.exact ? rows[i - 1].rank : i + 1;
  });
  return rows.map(({ exact, ...row }) => row);
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
// The nudge keeps equal averages equal when floating point lands a hair either side of .005.
const round2 = (n) => Math.round((n + 1e-9) * 100) / 100;
