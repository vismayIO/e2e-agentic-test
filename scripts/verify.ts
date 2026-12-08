/**
 * Suite hygiene — without the app, without a model. The same rules for every module; a new module needs no shared change.
 *
 *   node scripts/verify.ts            # all modules   (npm run verify)
 *   node scripts/verify.ts iam        # only these module(s)
 *
 * Takes every test from `e2e list --reporter json` (it counts tests, it does not open the app) and checks:
 *   tags     — only lib/suites.ts tags or an id from some module's brief; exactly one priority per test; a smoke
 *              test has no `bug` and either no session or the light `admin` one; a `bug` test is not in a serial group.
 *   smoke    — at least one `smoke` test per module on every tenant it is tested on (otherwise that module is
 *              outside the smoke gate there).
 *   tenant   — tests/<module>/coverage.ts maps every configuration of the brief to a tenant (`TENANT_OF`); a test
 *              in one tenant's file (`<name>.<tenant>.e2e.ts`, lib/tenant.ts) does not carry a situation that is
 *              only on the other one.
 *   brief    — every id in docs/<module>/acceptance-brief.md is a tag on some test (of any module), or is in
 *              tests/<module>/coverage.ts (`GAPS`) with a reason; both = "partial". An id in GAPS that is not
 *              in the brief is a problem. In an agent-only module every clause of every id is also accounted
 *              for in `CLAUSES`, quoted from the brief word for word, with a test or a reason (lib/brief.ts).
 *   agent    — an agent-only module (every module but the ones in lib/agent-only.ts) has no locator, no static id
 *              or HTML tag, no fixed wait, no unconditional skip, no retries override and no hand-written `fail`.
 *   charters — tests/<module>/charters.ts: ids unique and slug-shaped, persona from lib/charters.ts, maxSteps 1–100,
 *              goal starts with "Starting at /"; every monkey form's route starts with "/" and its form is not
 *              empty; the final goal of every charter and every possible monkey charter is within e2e's limit.
 *   scripts  — a shortcut in package.json for every runnable name in lib/suites.ts.
 * Problems are printed by group; one or more → exit 1 (2 on an unknown module). Strategy: docs/testing.md.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { agentOnly, violations } from '../lib/agent-only.ts';
import { type BriefItem, type ClauseMap, clauseProblems, idCodes, parseBrief, parseConfigs, situationConfigs } from '../lib/brief.ts';
import { PERSONAS, charters, moduleCharters, monkeyCharters } from '../lib/charters.ts';
import { moduleFile, modules, resolveModules } from '../lib/modules.ts';
import { ALONE, BUG, PRIORITIES, RUNNABLE, SANITY, SMOKE } from '../lib/suites.ts';
import { type Tenant, TENANTS, isTenant } from '../lib/tenant.ts';
import { ADMIN_SESSION } from '../tests/app/auth.ts';

/** One test-target pair from `e2e list --reporter json` (e2e docs: reference/cli → e2e list). */
interface Pair {
  file: string;
  titlePath: string[];
  kind: 'test' | 'setup';
  tags: string[];
  session?: string;
  /** Only on tests in a serial group. */
  serialId?: string;
  disposition: 'run' | 'skip' | 'filtered';
  /** The tenants whose run discovers this test: its file's tenant (`<name>.<tenant>.e2e.ts`), or every tenant. */
  tenants: Tenant[];
}

const FIXED_TAGS: readonly string[] = [SMOKE, SANITY, BUG, ALONE, ...PRIORITIES];
/** e2e docs (reference/runner): "goal is at most 2,000 characters". */
const GOAL_LIMIT = 2000;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const briefPath = (module: string) => `docs/${module}/acceptance-brief.md`;

const name = (p: Pair) => `${p.file} › ${p.titlePath.join(' › ')}`;

/** The items of the module's brief (lib/brief.ts: the id convention and the clauses); none when there is no brief. */
function briefItems(module: string): BriefItem[] {
  const brief = briefPath(module);
  return existsSync(brief) ? parseBrief(readFileSync(brief, 'utf8'), module) : [];
}

/** The tenants a test runs on: those whose run discovers it (its file's name, lib/tenant.ts). */
const runsOn = (p: Pair): Tenant[] => p.tenants;

/**
 * Which tenants each situation of a module belongs to: its "Where:" configurations, each mapped to a tenant by
 * `TENANT_OF` in tests/<module>/coverage.ts. Returns the problems with that map as well.
 */
async function situationTenants(module: string): Promise<{ tenants: Map<string, Set<Tenant>>; problems: string[] }> {
  const brief = briefPath(module);
  const text = existsSync(brief) ? readFileSync(brief, 'utf8') : '';
  const configs = parseConfigs(text, module);
  const coverage = moduleFile(module, 'coverage.ts');
  const { TENANT_OF: of = {} } = coverage
    ? ((await import(pathToFileURL(coverage).href)) as { TENANT_OF?: Readonly<Record<string, string>> })
    : {};
  const problems = [
    ...configs.filter((cfg) => !(cfg in of)).map((cfg) => `tenant: ${cfg} of ${brief} is not in TENANT_OF in tests/${module}/coverage.ts — say which tenant (${TENANTS.join(' / ')}) that kind of customer is on`),
    ...Object.entries(of).filter(([cfg]) => !configs.includes(cfg)).map(([cfg]) => `tenant: TENANT_OF has ${cfg}, which is not a configuration of ${brief}`),
    ...Object.entries(of).filter(([, t]) => !isTenant(t)).map(([cfg, t]) => `tenant: TENANT_OF gives ${cfg} the tenant "${t}"; it must be one of ${TENANTS.join(', ')}`),
  ];
  const tenants = new Map([...situationConfigs(text, module)].map(([sit, cfgs]) => [sit, new Set(cfgs.map((cfg) => of[cfg]).filter(isTenant))]));
  return { tenants, problems };
}

/**
 * Tenants (lib/tenant.ts): a test in one tenant's file does not carry a situation that is not on that tenant (its
 * "Where:" configurations), and the module has a smoke test on every tenant it is tested on. Which file a test
 * goes in follows the product, not the story: a situation is told in one kind of customer, while most of what it
 * checks (people, roles, sessions) exists in both — only what one kind of tenant does not have (client
 * organizations, access profiles) goes in a `<name>.msp.e2e.ts` file.
 */
function checkTenants(module: string, own: readonly Pair[], sitTenants: ReadonlyMap<string, ReadonlySet<Tenant>>, moduleTenants: readonly Tenant[]): string[] {
  const tests = own.filter((p) => p.kind === 'test');
  return [
    ...tests.flatMap((p) => p.tags.flatMap((tag) => {
      const allowed = sitTenants.get(tag);
      const on = runsOn(p);
      return allowed?.size && !on.some((t) => allowed.has(t))
        ? [`tenant: the test is in a ${on.join(', ')} file, and carries ${tag}, which is on the ${[...allowed].join(' and ')} tenant only (its "Where:" configurations) — move the test or remove the tag: ${name(p)}`]
        : [];
    })),
    ...moduleTenants.filter((t) => !tests.some((p) => p.tags.includes(SMOKE) && runsOn(p).includes(t)))
      .map((t) => `smoke: the module has no \`${SMOKE}\` test that runs on the ${t} tenant — write one in tests/${module}/smoke.e2e.ts or smoke.${t}.e2e.ts`),
  ];
}

function checkTags(pairs: readonly Pair[], validIds: ReadonlySet<string>): string[] {
  return pairs.flatMap((p) => {
    const unknown = p.tags.filter((t) => !FIXED_TAGS.includes(t) && !validIds.has(t));
    const priorities = p.tags.filter((t) => (PRIORITIES as readonly string[]).includes(t));
    const smoke = p.tags.includes(SMOKE);
    const bug = p.tags.includes(BUG);
    return [
      ...unknown.map((t) => isTenant(t)
        ? `tenant: the tag "${t}" — a test for one tenant goes in a file named for it, tests/<module>/<name>.${t}.e2e.ts, with no tenant tag — ${name(p)}`
        : `tag: unknown tag "${t}" (neither a lib/suites.ts tag nor an id from a brief) — ${name(p)}`),
      ...(p.kind === 'test' && priorities.length !== 1
        ? [`tag: exactly one priority (${PRIORITIES.join(' / ')}) is needed, found ${priorities.length} — ${name(p)}`]
        : []),
      ...(smoke && bug ? [`tag: a smoke test cannot have \`${BUG}\` — ${name(p)}`] : []),
      // The alone suite runs a serial group whole as well, so its other members would leave the regression.
      ...(p.tags.includes(ALONE) && (smoke || p.serialId !== undefined)
        ? [`tag: an \`${ALONE}\` test cannot be ${smoke ? 'a smoke test' : 'in a serial group'}: it runs on its own, after every other test — ${name(p)}`]
        : []),
      ...(smoke && p.session !== undefined && p.session !== ADMIN_SESSION
        ? [`tag: smoke test is on session "${p.session}"; smoke runs with no session or on the light "${ADMIN_SESSION}" session — ${name(p)}`]
        : []),
      // A serial group runs whole when any member is selected: the smoke gate would also run its untagged tests.
      ...(smoke && p.serialId !== undefined
        ? [`tag: smoke test is in a serial group; \`--tag ${SMOKE}\` runs every test of that group — write it outside the group: ${name(p)}`]
        : []),
    ];
  });
}

/** Brief → test traceability: prints the per-id table and summary, returns the problems. `pairs` = the tests of all modules. */
async function checkBrief(module: string, items: readonly BriefItem[], pairs: readonly Pair[]): Promise<string[]> {
  const brief = briefPath(module);
  const defined = new Set(items.map((i) => i.id));
  const gapsFile = moduleFile(module, 'coverage.ts');
  const { GAPS: gaps = {}, CLAUSES: clauses = {} } = gapsFile
    ? ((await import(pathToFileURL(gapsFile).href)) as { GAPS?: Readonly<Record<string, string>>; CLAUSES?: ClauseMap })
    : {};
  const tagged = (id: string) => pairs.filter((p) => p.tags.includes(id));
  /** A clause of this id that is in CLAUSES with a reason instead of a test. */
  const clauseGap = (id: string) => Object.values(clauses[id] ?? {}).some((cover) => 'gap' in cover && Boolean(cover.gap));

  const rows = [...defined].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map((id) => {
    const tests = tagged(id);
    const gap = gaps[id];
    const status = tests.length && (gap || clauseGap(id)) ? 'partial' : tests.length ? 'covered' : gap ? 'not automated' : 'MISSING';
    const on = TENANTS.filter((t) => tests.some((p) => p.tenants.includes(t)));
    return { id, status, tests: tests.length, runnable: tests.filter((t) => t.disposition === 'run').length, gap, on };
  });
  if (rows.length) {
    console.log(`\n${module} — ${brief}`);
    for (const r of rows) {
      console.log(`${r.id.padEnd(15)} ${r.status.padEnd(14)} tests ${String(r.tests).padStart(2)}${r.tests ? ` (${r.on.join(' + ')}${r.runnable ? '' : ', skipped here'})` : ''}${r.gap ? `  — ${r.gap}` : ''}`);
    }
    const count = (s: string) => rows.filter((r) => r.status === s).length;
    console.log(`\n${rows.length} brief ids: ${count('covered')} covered, ${count('partial')} partial, ${count('not automated')} not automated, ${count('MISSING')} missing`);
  }

  return [
    ...(existsSync(brief) && !defined.size
      ? [`brief: no id found in ${brief} — an id is <KIND>-${idCodes(module).join('|')}-<n>[.<n>], in a \`### <id>\` heading or the first cell of a table row`]
      : []),
    ...rows.filter((r) => r.status === 'MISSING').map((r) => `brief: ${r.id} has neither a test nor a reason in tests/${module}/coverage.ts (GAPS)`),
    ...Object.keys(gaps).filter((id) => !defined.has(id)).map((id) => `brief: ${gapsFile} has ${id}, which is not in ${brief}`),
    ...(agentOnly(module)
      ? clauseProblems(items, gaps, clauses, (id) => tagged(id).map((p) => p.titlePath.at(-1)!)).map((problem) => `brief: ${problem}`)
      : []),
  ];
}

/** The agent-only rule (lib/agent-only.ts) on every file of the module: the tests, their helpers, the setup. */
function checkAgentOnly(module: string): string[] {
  if (!agentOnly(module)) return [];
  return readdirSync(`tests/${module}`, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .flatMap((file) => violations(readFileSync(`tests/${module}/${file}`, 'utf8')).map((v) => `agent-only: tests/${module}/${file} ${v}`));
}

async function checkCharters(module: string): Promise<string[]> {
  const written = await moduleCharters(module);
  if (!written) return [];
  const ids = written.charters.map((c) => c.id);
  // Count = all forms, so the pick includes every form: the final goal of every possible monkey charter (seed and steps do not matter here).
  const everyMonkey = await monkeyCharters([module], written.monkey.length, 0, 1);
  return [
    ...ids.filter((id) => !SLUG.test(id)).map((id) => `charter: id "${id}" is not a slug (a-z, 0-9, -)`),
    ...[...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))].map((id) => `charter: id "${id}" appears more than once`),
    ...written.charters.flatMap((c) => [
      ...((PERSONAS as readonly string[]).includes(c.persona) ? [] : [`charter: ${c.id} has persona "${c.persona}", which does not exist — ${PERSONAS.join(' / ')}`]),
      ...(c.maxSteps === undefined || (Number.isInteger(c.maxSteps) && c.maxSteps >= 1 && c.maxSteps <= 100)
        ? []
        : [`charter: ${c.id} has maxSteps ${c.maxSteps}; it must be a whole number from 1 to 100`]),
      ...(c.goal.startsWith('Starting at /') ? [] : [`charter: the goal of ${c.id} does not start with "Starting at /<route>, …"`]),
    ]),
    ...written.monkey.flatMap((f) => [
      ...(f.route.startsWith('/') ? [] : [`charter: monkey route "${f.route}" does not start with "/"`]),
      ...(f.form.trim() ? [] : [`charter: the form of monkey route "${f.route}" is empty`]),
    ]),
    ...[...(await charters([module])), ...everyMonkey]
      .filter((c) => c.goal.length > GOAL_LIMIT)
      .map((c) => `charter: the goal of ${c.id} is ${c.goal.length} characters (including the rules sentence); e2e's limit is ${GOAL_LIMIT}`),
  ];
}

/** package.json: a shortcut for every runnable name (except nightly-only ones), so the docs' `npm run <name>` always works. */
function checkScripts(): string[] {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
  return RUNNABLE.flatMap((suite) => {
    const want = `node scripts/suite.ts ${suite}`;
    return scripts[suite] === want ? [] : [`scripts.${suite} should be "${want}", now it ${scripts[suite] === undefined ? 'does not exist' : `is "${scripts[suite]}"`}`];
  });
}

let mods: string[];
try {
  mods = resolveModules(process.argv.slice(2));
} catch (err) {
  console.error((err as Error).message);
  process.exit(2);
}

// Always all tests, of every tenant: a brief id may also be on another module's test, and a run discovers only its
// own tenant's files (lib/tenant.ts). One listing per tenant, joined: a test of every tenant is in each.
const byTest = new Map<string, Pair>();
for (const t of TENANTS) {
  const listed = spawnSync('npx', ['e2e', 'list', '--reporter', 'json'], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, APP_TENANT: t },
  });
  // Config or collection error: e2e has printed it above, and that is this check's result.
  if (listed.status !== 0) process.exit(listed.status ?? 1);
  for (const p of (JSON.parse(listed.stdout) as { pairs: Omit<Pair, 'tenants'>[] }).pairs) {
    const key = `${p.file}\u0000${p.titlePath.join('\u0000')}`;
    const seen = byTest.get(key);
    if (seen) {
      seen.tenants.push(t);
      if (p.disposition === 'run') seen.disposition = 'run';
    } else byTest.set(key, { ...p, tenants: [t] });
  }
}
const pairs = [...byTest.values()];

const known = modules();
const briefs = new Map(known.map((module) => [module, briefItems(module)]));
const validIds = new Set([...briefs.values()].flatMap((items) => items.map((i) => i.id)));

// Every module's situations, by tenant: a test may carry another module's situation id.
const tenantMaps = new Map(await Promise.all(known.map(async (module) => [module, await situationTenants(module)] as const)));
const sitTenants = new Map([...tenantMaps.values()].flatMap(({ tenants }) => [...tenants]));

const problems = new Map<string, string[]>();
for (const module of mods) {
  const own = pairs.filter((p) => p.file.startsWith(`tests/${module}/`));
  const { tenants, problems: tenantMap } = tenantMaps.get(module)!;
  // A module is tested on the tenants its configurations are on; one without configurations, on every tenant.
  const moduleTenants = TENANTS.filter((t) => !tenants.size || [...tenants.values()].some((set) => set.has(t)));
  problems.set(module, [
    ...checkTags(own, validIds),
    ...tenantMap,
    ...checkTenants(module, own, sitTenants, moduleTenants),
    ...(await checkBrief(module, briefs.get(module)!, pairs)),
    ...checkAgentOnly(module),
    ...(await checkCharters(module)),
  ]);
}
// A test file outside a module folder is in no suite's module path, and would also escape the checks above.
const stray = [...new Set(pairs.map((p) => p.file))].filter((file) => !known.some((m) => file.startsWith(`tests/${m}/`)));
problems.set('outside a module', stray.map((file) => `${file} is not in a module folder (tests/<module>/)`));
problems.set('package.json', checkScripts());

const total = [...problems.values()].reduce((n, list) => n + list.length, 0);
if (total) {
  console.log(`\n${total} problem(s):`);
  for (const [group, list] of problems) {
    if (list.length) console.log(`\n${group} (${list.length})\n  ${list.join('\n  ')}`);
  }
  process.exitCode = 1;
} else {
  console.log(`\nverify: ${mods.join(', ')} — ${pairs.length} tests, all good`);
}
