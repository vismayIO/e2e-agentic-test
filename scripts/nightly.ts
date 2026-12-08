/**
 * Nightly QA pipeline — docs/testing.md → "Nightly pipeline"
 *
 *   node scripts/nightly.ts               # every tenant, one after the other: smoke → regression (+ known bugs)
 *                                         #   → explore + monkey → that tenant's report → notify; then the overview
 *   node scripts/nightly.ts -- --headed   # flags after `--` go to every stage's e2e (as in scripts/suite.ts)
 *   npm run regression:all                # both tenants, smoke → regression → alone, no exploration, no time limits
 *
 * Tenants (lib/tenant.ts): msp and direct, each its own deployment and admin. Both are required: a night that tested
 * one of them is not reported as a night. A tenant whose smoke fails runs nothing else, and the next tenant still
 * runs — they are separate deployments. The night's exploration budget is split between them.
 * Which stages and how much: nightly.config.ts. One suite or module: scripts/suite.ts. Run from the repo root (npm run nightly).
 *
 * Every stage has its own time limit (nightly.config.ts), so the night ends by itself. The report is always written:
 * when interrupted with Ctrl-C, for the stages that finished, and the next tenant does not start.
 *
 * Output:  nightly-report/index.html  (the overview: one verdict per tenant) + summary.md, summary.json
 *          nightly-report/<tenant>/index.html  (that tenant's full report, + summary.md, summary.json, raw/)
 * History: .nightly-history/<tenant>.json  (keep the folder in the CI cache → one trend per tenant)
 * Exit:    130 if interrupted, 1 if any tenant's verdict is RED (and failPipelineOn = 'red'), 2 if a tenant is not
 *          configured, otherwise 0
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import config from '../nightly.config.ts';
import { charters, exploreArgs, monkeyCharters, pick, seedOfTheDay, type PlannedCharter } from '../lib/charters.ts';
import { env } from '../lib/env.ts';
import { type NightlySummary, rawBase, summarize } from '../lib/e2e-report.ts';
import { renderHtml, renderMarkdown, renderOverview } from '../lib/html.ts';
import { modelLabel } from '../lib/model.ts';
import { modules } from '../lib/modules.ts';
import { notify } from '../lib/notify.ts';
import { INTERRUPTED, runE2E } from '../lib/run-e2e.ts';
import { runArgs } from '../lib/suites.ts';
import { type Tenant, TENANTS, tenantEnv, tenantVar } from '../lib/tenant.ts';
import type { HistoryEntry, NightlyRunMeta, PhaseRun } from '../lib/types.ts';

/** Every tenant gets the same three stages under these, in a folder of its own: `<RAW>/<tenant>`, `<OUT>/<tenant>`. */
const RAW = '.e2e/nightly';
const OUT = 'nightly-report';
/** One trend per tenant: `<HISTORY>/<tenant>.json`. */
const HISTORY = '.nightly-history';

type StageRuns = Pick<NightlyRunMeta, 'phases' | 'monkeySeed'>;
type Stage = Omit<PhaseRun, 'exitCode' | 'durationMs' | 'skipped'>;

function ciRunUrl(): string | undefined {
  if (env('GITHUB_RUN_ID')) {
    return `${env('GITHUB_SERVER_URL') ?? 'https://github.com'}/${env('GITHUB_REPOSITORY')}/actions/runs/${env('GITHUB_RUN_ID')}`;
  }
  if (env('BUILD_BUILDID') && env('SYSTEM_COLLECTIONURI')) {
    return `${env('SYSTEM_COLLECTIONURI')}${encodeURIComponent(env('SYSTEM_TEAMPROJECT') ?? '')}/_build/results?buildId=${env('BUILD_BUILDID')}`;
  }
  return undefined;
}

/**
 * Tonight's charters for this run's tenant: its share of `explore.charters` written charters (picked by the seed),
 * then its share of monkey — same seed. All modules. The night's exploration budget is split between the tenants,
 * so testing two of them does not double it.
 */
async function plan(seed: number): Promise<PlannedCharter[]> {
  const { charters: count, monkey } = config.explore;
  const share = (n: number) => Math.ceil(n / TENANTS.length);
  const mods = modules();
  return [...pick(await charters(mods), share(count), seed), ...await monkeyCharters(mods, share(monkey.count), seed, monkey.maxSteps)];
}

/** The three stages on the tenant in APP_TENANT, under `raw`. `seed` picks the charters (undefined: no exploration). */
async function runStages(raw: string, seed: number | undefined): Promise<StageRuns> {
  /** A stage's time limit, unless NIGHTLY_TIME_LIMITS=off (a run that must finish every test, such as one being timed). */
  const limit = (minutes: number) => (env('NIGHTLY_TIME_LIMITS') === 'off' ? [] : ['--max-duration', String(minutes * 60_000)]);
  // Charters first: catch an error in a charters.ts here, not after two stages have run
  const planned = seed === undefined ? [] : await plan(seed);
  rmSync(raw, { recursive: true, force: true });
  mkdirSync(raw, { recursive: true });

  const runs: StageRuns = { phases: [], monkeySeed: seed };
  /** Why the later stages will not run: smoke failed, or the run was interrupted. */
  let stopped: string | undefined;
  const record = (p: PhaseRun) => runs.phases.push(p);
  const skip = (p: Stage) => record({ ...p, exitCode: null, durationMs: 0, skipped: stopped });
  /** Flags after `--` (such as --headed), for every stage's e2e. */
  const extra = process.argv.slice(2).filter((a) => a !== '--');
  /** One e2e process. An interrupted stage (exit 130) is incomplete: it is recorded as "did not run" and the next one does not start. */
  const stage = async (p: Stage, argv: string[]): Promise<number | null> => {
    const { code, ms } = await runE2E([...argv, ...extra]);
    if (code === INTERRUPTED) stopped = 'the run was interrupted (Ctrl-C / CI cancel)';
    record({ ...p, exitCode: code, durationMs: ms, skipped: code === INTERRUPTED ? stopped : undefined });
    return code;
  };

  // 1) Smoke — gate
  if (config.smoke.enabled) {
    const outputDir = join(raw, 'smoke');
    const code = await stage({ kind: 'smoke', id: 'smoke', label: 'Smoke tests', outputDir }, [...runArgs('smoke'), '--output', outputDir, ...limit(config.smoke.maxMinutes)]);
    if (code !== 0) stopped ??= `smoke did not pass (exit ${code ?? 'signal'})`;
  }

  // 2) Regression — all tests in one run; known bugs (knownBug) are split out of this same report
  if (config.regression.enabled) {
    const outputDir = join(raw, 'regression');
    const p: Stage = { kind: 'regression', id: 'regression', label: 'Regression tests', outputDir };
    if (stopped) skip(p);
    else await stage(p, [...runArgs('regression'), '--output', outputDir, ...limit(config.regression.maxMinutes)]);
  }

  // 2b) The `alone` tests — one at a time, nothing else running; their results join the regression's in the report
  if (config.alone.enabled) {
    const outputDir = join(raw, 'alone');
    const p: Stage = { kind: 'regression', id: 'alone', label: 'Tests that run alone', outputDir };
    if (stopped) skip(p);
    else await stage(p, [...runArgs('alone'), '--output', outputDir, ...limit(config.alone.maxMinutes)]);
  }

  // 3) Exploration — the night's charters one after another (less load on the shared tenant, clean logs)
  if (config.explore.enabled) {
    if (stopped) skip({ kind: 'explore', id: 'explore', label: 'Exploratory and monkey charters', outputDir: join(raw, 'explore') });
    else {
      for (const c of planned) {
        const outputDir = join(raw, 'explore', c.id);
        await stage({ kind: 'explore', id: c.id, label: c.goal, outputDir, module: c.module, persona: c.persona, charter: c.kind },
          exploreArgs(c, outputDir, config.explore));
        if (stopped) break;
      }
    }
  }
  return runs;
}

/** copy the raw outputs into the tenant's report folder — never sessions (login state) or ai-trace */
function copyRaw(phases: PhaseRun[], out: string): void {
  for (const p of phases) {
    if (p.skipped || !existsSync(p.outputDir)) continue;
    cpSync(p.outputDir, join(out, rawBase(p)), {
      recursive: true,
      filter: (src) => !/[\\/](sessions)([\\/]|$)/.test(src) && !src.endsWith('ai-trace.json'),
    });
  }
}

function loadHistory(file: string): HistoryEntry[] {
  if (!existsSync(file)) return [];
  try {
    const h = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(h) ? h : [];
  } catch {
    return [];
  }
}

/** One tenant's night: its stages, its report under `nightly-report/<tenant>/`, its trend, its notification. */
async function night(of: Tenant, seed: number | undefined): Promise<{ meta: NightlyRunMeta; summary: NightlySummary; md: string }> {
  process.env.APP_TENANT = of; // this process (tenant()) and every e2e it starts (they inherit it; .env does not override it)
  const startedAt = new Date().toISOString();
  const out = join(OUT, of);
  console.log(`\n=== ${of} tenant ===`);
  const { phases, monkeySeed } = await runStages(join(RAW, of), seed);

  const summary = summarize(phases, config);
  const meta: NightlyRunMeta = {
    appName: `${config.appName} · ${of} tenant`, appUrl: tenantEnv('APP_URL', of)!, tenant: of, startedAt, finishedAt: new Date().toISOString(),
    ciRunUrl: ciRunUrl(), model: modelLabel(), monkeySeed, phases,
  };

  // History (trend), one per tenant
  const historyFile = join(HISTORY, `${of}.json`);
  const history = loadHistory(historyFile);
  history.push({
    date: startedAt, verdict: summary.verdict,
    passed: summary.regression.passed, failed: summary.regression.failed, flaky: summary.regression.flaky,
    issues: summary.issues, warnings: summary.warnings,
    durationMs: phases.reduce((n, p) => n + p.durationMs, 0), runUrl: meta.ciRunUrl,
  });
  const trimmed = history.slice(-config.historyLimit);
  mkdirSync(HISTORY, { recursive: true });
  writeFileSync(historyFile, JSON.stringify(trimmed, null, 2));

  mkdirSync(out, { recursive: true });
  copyRaw(phases, out);
  writeFileSync(join(out, 'index.html'), renderHtml(meta, summary, trimmed));
  const md = renderMarkdown(meta, summary);
  writeFileSync(join(out, 'summary.md'), md);
  writeFileSync(join(out, 'summary.json'), JSON.stringify({ meta, summary }, null, 2));
  writeFileSync(join(out, 'history.json'), JSON.stringify(trimmed, null, 2));

  // GitHub Actions job summary
  if (env('GITHUB_STEP_SUMMARY')) writeFileSync(env('GITHUB_STEP_SUMMARY')!, md, { flag: 'a' });
  console.log(`\n${md}`);
  await notify(meta, summary);
  return { meta, summary, md };
}

async function main() {
  // Every tenant must be configured before anything runs: testing one of them and calling it the night is the
  // silent gap the nightly exists to prevent.
  const missing = TENANTS.filter((t) => !tenantEnv('APP_URL', t)).map((t) => tenantVar('APP_URL', t));
  if (missing.length) {
    console.error(`Set ${missing.join(' and ')} — the nightly tests every tenant (lib/tenant.ts, see .env.example)`);
    process.exit(2);
  }
  // A bad MONKEY_SEED fails here, before any stage. Each tenant gets its own pick from the same night's seed.
  const seed = config.explore.enabled ? seedOfTheDay() : undefined;
  const startedAt = new Date().toISOString();
  rmSync(OUT, { recursive: true, force: true });

  const nights: Awaited<ReturnType<typeof night>>[] = [];
  for (const [i, of] of TENANTS.entries()) {
    const done = await night(of, seed === undefined ? undefined : seed + i);
    nights.push(done);
    if (done.meta.phases.some((p) => p.exitCode === INTERRUPTED)) break; // Ctrl-C / CI cancel: the next tenant does not start
  }

  writeFileSync(join(OUT, 'index.html'), renderOverview(config.appName, startedAt, nights.map(({ meta, summary }) => ({
    tenant: meta.tenant, verdict: summary.verdict, reasons: summary.reasons, href: `${meta.tenant}/index.html`, appUrl: meta.appUrl,
  })), ciRunUrl()));
  writeFileSync(join(OUT, 'summary.md'), nights.map((n) => n.md).join('\n\n'));
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify(nights.map(({ meta, summary }) => ({ meta, summary })), null, 2));
  console.log(`Report: ${resolve(OUT, 'index.html')}`);

  if (nights.some((n) => n.meta.phases.some((p) => p.exitCode === INTERRUPTED))) process.exit(INTERRUPTED);
  if (config.failPipelineOn === 'red' && nights.some((n) => n.summary.verdict === 'red')) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(4);
});
