#!/usr/bin/env node
/**
 * quote.mjs (Kit addition): estimate mode steps 4 and 5 in one call, so the
 * agent reads a dozen lines instead of tasks.ndjson.
 *
 * Usage:
 *   node quote.mjs --type feature [--repo Kit] [--novelty adaptation]
 *                  [--verify tests] [--spec clear] [--slice] [--k 3] [--json]
 *
 *   --type     bugfix|feature|refactor|migration|infra|investigation|script
 *   --repo     repo(s) the change lands in, comma-separated
 *   --novelty  pattern-copy|adaptation|novel
 *   --verify   tests|typecheck-only|human-eyes|prod-only
 *   --spec     clear|medium|vague
 *   --slice    the ask is one piece of a bigger task: also print the epic-slice class
 *
 * Prints the k nearest past tasks with their three axes, the task_type class and
 * population quantiles from calibration.json (with their sample gates), and the
 * estimator's own scored bias from score.mjs. It never prints a final number:
 * the one-bucket adjustment and the quote stay with the agent, per SKILL.md.
 *
 * Read-only. Never writes the ledger.
 */
import fs from 'node:fs';
import path from 'node:path';
import { readJsonl, parseArgs, resolveLedger, ts, round2 } from './lib.mjs';
import { scoreLedger, AXES } from './score.mjs';
import { isEntryPoint } from './lib.mjs';

const DAY = 86400000;
const HALF_LIFE_DAYS = 90;
const MIN_SCORE = 3; // a neighbour has to share more than one weak field

const list = (v) => (typeof v === 'string' && v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

/** Similarity on the fields the classifier fills. Precedent (repo) and verifiability weigh most. */
export function similarity(task, want) {
  let s = 0;
  const why = [];
  if (want.type && task.task_type === want.type) { s += 3; why.push('type'); }
  if (want.repos.length && (task.repos || []).some((r) => want.repos.includes(r))) { s += 3; why.push('repo'); }
  if (want.verify && task.self_verifiable === want.verify) { s += 2; why.push('verify'); }
  if (want.novelty && task.novelty === want.novelty) { s += 1; why.push('novelty'); }
  if (want.spec && task.spec_ambiguity === want.spec) { s += 1; why.push('spec'); }
  return { s, why };
}

const usable = (t) => !t.noise && t.no_work !== true && Number(t.agent_hours) > 0;

export function neighbours(tasks, want, k, nowMs) {
  return tasks
    .filter(usable)
    .map((t) => {
      const { s, why } = similarity(t, want);
      const at = ts(t.ended_at) ?? ts(t.started_at);
      const recency = at == null ? 0.5 : 0.5 ** (Math.max(0, nowMs - at) / DAY / HALF_LIFE_DAYS);
      return { t, s, why, rank: s + recency };
    })
    .filter((x) => x.s >= MIN_SCORE)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, k);
}

const fmtAxes = (o) => (o ? AXES.map((a) => {
  const q = o[a] || {};
  const parts = ['p50', 'p80', 'p95'].filter((p) => q[p] != null).map((p) => `${p} ${q[p]}`);
  return `${a.replace('_', '-')} ${parts.length ? parts.join(' / ') : 'n/a'}`;
}).join('; ') : 'n/a');

const classLine = (label, c) => (c
  ? `${label}: n=${c.n}, gate ${c.gate}. ${fmtAxes(c)}`
  : `${label}: no rows`);

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = resolveLedger();
  const ledgerDir = path.join(root, 'ledger');
  const calFile = path.join(root, 'calibration.json');
  const tasksFile = path.join(ledgerDir, 'tasks.ndjson');
  if (!fs.existsSync(calFile) || !fs.existsSync(tasksFile)) {
    process.stdout.write(`No calibrated ledger at ${root}. Run setup first (references/setup.md), or quote prior-only and say so.\n`);
    process.exit(3);
  }
  const want = {
    type: typeof args.type === 'string' ? args.type : null,
    repos: list(args.repo),
    novelty: typeof args.novelty === 'string' ? args.novelty : null,
    verify: typeof args.verify === 'string' ? args.verify : null,
    spec: typeof args.spec === 'string' ? args.spec : null,
  };
  const k = Math.max(1, Math.min(5, Number(args.k ?? 3) || 3));
  const nowMs = Date.now();
  const cal = JSON.parse(fs.readFileSync(calFile, 'utf8'));
  const tasks = readJsonl(tasksFile).records.filter((t) => t.task_id);
  const near = neighbours(tasks, want, k, nowMs);
  const estFile = path.join(ledgerDir, 'estimates.ndjson');
  const est = fs.existsSync(estFile) ? readJsonl(estFile).records : [];
  const score = scoreLedger(est, tasks);

  const cls = want.type ? cal.by_task_type?.[want.type] : null;
  const slice = cal.reference_classes?.['epic-slice'];
  const rel = cal.field_reliability?.fields?.task_type ?? cal.field_reliability?.task_type ?? null;

  if (args.json) {
    process.stdout.write(JSON.stringify({
      ledger: { quotable: cal.n_tasks, in_ledger: cal.n_tasks_in_ledger, calibrated_at: cal.generated_at },
      neighbours: near.map(({ t, s, why }) => ({
        task_id: t.task_id, summary: t.summary ?? null, repos: t.repos, task_type: t.task_type, outcome: t.outcome,
        agent_hours: t.agent_hours, human_rounds: t.human_rounds, calendar_days: t.calendar_days, score: s, matched: why,
      })),
      class: cls ?? null, population: cal.overall, epic_slice: args.slice ? (want.type ? slice?.by_task_type?.[want.type] : slice) : undefined,
      task_type_reliability: rel,
      estimator: { gate: score.gate, n_scored: score.n_scored, n_awaiting: score.n_awaiting_actuals, per_axis: Object.fromEntries(AXES.map((a) => [a, { gm: score.per_axis[a].geometric_mean_ratio, bias: score.per_axis[a].bias, coverage: score.per_axis[a].coverage }])) },
    }, null, 2) + '\n');
    return;
  }

  const L = [];
  L.push(`Ledger: ${cal.n_tasks} quotable of ${cal.n_tasks_in_ledger} tasks, calibrated ${String(cal.generated_at).slice(0, 10)}.`);
  if (near.length) {
    L.push(`Nearest ${near.length} (want ${JSON.stringify(Object.fromEntries(Object.entries(want).filter(([, v]) => v && (!Array.isArray(v) || v.length))))}):`);
    const hrs = [];
    for (const { t, s, why } of near) {
      hrs.push(Number(t.agent_hours));
      L.push(`  ${t.task_id}  [${why.join('+')}, ${s}]  ${t.task_type ?? '?'}  ${round2(t.agent_hours)} agent-h, ${t.human_rounds} rounds, ${t.calendar_days} d, ${t.outcome ?? 'unknown'}${t.summary ? `  "${String(t.summary).slice(0, 70)}"` : ''}`);
    }
    if (hrs.length > 1) L.push(`  spread: ${round2(Math.max(...hrs) / Math.max(0.01, Math.min(...hrs)))}x between fastest and slowest neighbour`);
  } else {
    L.push('Nearest: none share enough fields. Use the class or the priors, and say so.');
  }
  if (want.type) L.push(classLine(`Class task_type=${want.type}`, cls));
  if (rel && rel.reliable === false) L.push(`  task_type label is unreliable (audit agreement ${rel.agreement ?? rel.rate ?? '?'}); prefer the neighbours.`);
  if (args.slice && slice) L.push(classLine(`Class epic-slice${want.type ? `/${want.type}` : ''}`, want.type ? slice.by_task_type?.[want.type] : slice));
  L.push(classLine('Population', cal.overall));
  if (score.gate === 'too-early') {
    L.push(`Estimator: TOO EARLY TO CALL (${score.n_scored} scored, ${score.n_awaiting_actuals} awaiting actuals). Quote the class straight, no bias correction.`);
  } else {
    L.push(`Estimator (${score.n_scored} scored): ${AXES.map((a) => `${a.replace('_', '-')} ${score.per_axis[a].bias}`).join('; ')}`);
  }
  process.stdout.write(L.join('\n') + '\n');
}

if (isEntryPoint(import.meta.url)) main();
