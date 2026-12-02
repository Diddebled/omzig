#!/usr/bin/env node
/**
 * log-estimate.mjs (Kit addition): append one estimate.v1 row, in the canonical
 * shape record.mjs and score.mjs read, without hand-writing JSON.
 *
 * Usage:
 *   node log-estimate.mjs --task csv-export --type feature \
 *     --hours 1.5,3,9 --rounds 6,12,30 --days 1,1,4 \
 *     [--ticket KEY] [--repo Kit] [--neighbors a,b] [--n 7] [--gate p50-only] \
 *     [--source class-p50+one-bucket] [--dry-run]
 *
 * Each axis is lo,p50,hi (or lo,hi when you quoted no centre). Log the band you
 * told the user, never a widened one. Prints the estimate_id record.mjs links on.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, resolveLedger } from './lib.mjs';
import { isEntryPoint } from './lib.mjs';

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

export function band(spec, name) {
  if (spec == null || spec === true) return null;
  const v = String(spec).split(',').map((x) => (x.trim() === '' ? null : Number(x)));
  if (v.some((x) => x !== null && !(Number.isFinite(x) && x >= 0))) throw new Error(`--${name}: numbers only, got ${spec}`);
  const [lo, p50, hi] = v.length === 2 ? [v[0], null, v[1]] : v;
  if (lo == null || hi == null || hi < lo) throw new Error(`--${name}: need lo,p50,hi or lo,hi with lo <= hi`);
  return { p50: p50 ?? null, lo, hi };
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (typeof a.task !== 'string') {
    process.stderr.write('usage: log-estimate.mjs --task <slug> --hours lo,p50,hi [--rounds ...] [--days ...]\n');
    process.exit(2);
  }
  const date = new Date().toISOString().slice(0, 10);
  const task = slug(a.task);
  const quoted = { agent_hours: band(a.hours, 'hours'), human_rounds: band(a.rounds, 'rounds'), calendar_days: band(a.days, 'days') };
  if (!Object.values(quoted).some(Boolean)) { process.stderr.write('quote at least one axis\n'); process.exit(2); }
  const row = {
    schema: 'estimate.v1',
    estimate_id: `${date}-${task}`,
    date,
    task: typeof a.ticket === 'string' ? a.ticket : task,
    ticket: typeof a.ticket === 'string' ? a.ticket : null,
    task_desc_hash: null,
    features: {
      task_type: typeof a.type === 'string' ? a.type : null,
      repos: typeof a.repo === 'string' ? a.repo.split(',') : [],
    },
    class: {
      neighbors: typeof a.neighbors === 'string' ? a.neighbors.split(',') : [],
      n: a.n != null ? Number(a.n) : null,
      gate: typeof a.gate === 'string' ? a.gate : null,
    },
    quoted,
    source: typeof a.source === 'string' ? a.source : 'quote.mjs',
  };
  if (a['dry-run']) { process.stdout.write(JSON.stringify(row) + '\n'); return; }
  const file = path.join(resolveLedger(), 'ledger', 'estimates.ndjson');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n');
  process.stdout.write(`logged ${row.estimate_id}\n`);
}

if (isEntryPoint(import.meta.url)) main();
