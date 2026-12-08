# Testing strategy — which kind of testing, when and how

This repo tests the deployed Motadata console with the [`e2e`](https://e2e.com/docs) runner. The tests are **agent-driven**: the action under test is performed by the agent (`agent.act`), and the outcome is checked twice (a code `expect`, then `agent.assert`). This page gives one answer for every testing type: *which tests, which command, when, and what happens on failure*. How to run the repo, its layout and the rules for writing tests are in the [README](../README.md).

Everything is built from four things, and each one is a documented e2e feature:

| Thing | In e2e | In this repo |
|---|---|---|
| **Suite** — a subset of the written tests | tags + `e2e run --tag / --last-failed` | `lib/suites.ts` (the single definition) |
| **Known bug** — a test that is expected to fail for now | the `fail` option (`test.fail`): expected failure | `knownBug()` in `lib/suites.ts` |
| **Module** — one part of the console | positional path `e2e run tests/<module>` | the `tests/<module>/` folder |
| **Charter** — a goal for the agent, with no test file | `e2e explore '<goal>' --agent <persona> --session <s>` | `tests/<module>/charters.ts` |

## Testing types

| Type | Question | What runs | Command | When |
|---|---|---|---|---|
| **Smoke** | Is the build alive? | The `smoke` tag: the most important pages of every module, on the light `admin` session, read-only (creates and changes nothing) | `npm run smoke` | Right after every deploy; the first gate of the nightly |
| **Sanity** | Do this module's main jobs work? | The `sanity` tag, one module | `npm run sanity -- iam` | After a fix or small release, on that module |
| **Regression** | Did anything else break? | Every test. Known bugs run too — when they fail they count as passed (expected failure) | `npm run regression` (or `-- iam`) | Before a release; every night (second stage of the nightly) |
| **Retesting** | Is the fix really in? | (a) whatever did not pass in the previous run · (b) only the known defects (`bug` tag) | `npm run retest` · `npm run bugs` | After a fix is deployed |
| **Exploratory** | What did nobody think of? | The module's written charters, each with a persona | `npm run explore -- iam` | On a new feature; a few every night (within the budget) |
| **Ad-hoc** | "Just have a look at this" | Any single goal, right now | `npx e2e explore --session admin --agent explorer --output .e2e/explore/adhoc '<goal>'` | Whenever you like — no file needed |
| **Monkey** | Does careless input break the app? | The `fuzzer` persona on randomly picked create forms of the modules, with a seed | `npm run monkey` (or `-- iam`) | A little every night; more before a release |

`npm run suite -- <suite> [module…] [-- e2e flags]` is the real entry point for all of these (`scripts/suite.ts`); the names above are shortcuts for it (`npm run verify` checks that every one has a shortcut in `package.json`). Any e2e flag can be passed along, for example to watch the browser: `npm run sanity -- iam -- --headed`.

- **The "previous run" for retest** is the last run in the same output folder (`--last-failed` reads that folder's `report.json`). `npm run retest` reads the default folder `.e2e`, where suites started by hand write. The nightly's regression runs in `.e2e/nightly/regression`, so for its failures use `npm run retest -- -- --output .e2e/nightly/regression`. If nothing failed, retest passes with no tests.
- **`npm run bugs`**: everything passing means every known bug is still there; `UNEXPECTED_PASS` means that bug has been fixed.

To pick one screen or one test, use a path, not a tag: `npx e2e run tests/iam/roles.e2e.ts`, `npx e2e run tests/iam/roles.e2e.ts:31`.

## Tags — only these four kinds

| Tag | Meaning | Rule |
|---|---|---|
| `smoke`, `sanity` | The test is also in this small suite | Regression is every test, so it has no tag. A smoke test runs on the `admin` session and changes nothing. Every module has at least one smoke test. |
| `bug` | Known defect: behaviour the brief asks for that the app does not have yet | Always through `knownBug(...)` (below), never by hand. Not on a smoke test. |
| `alone` | Changes what the whole tenant sees for a while: an attribute or user field for all clients, the direct organization's own sign-in setup | Every suite leaves it out; `npm run alone` (and the nightly, after the regression) runs these one at a time with nothing else on the tenant. Not on a smoke test, not in a serial group. The test undoes its change itself. |
| `P0` / `P1` / `P2` | Priority | Exactly one per test (it may come from the `describe`). |
| `SIT-IAM-01`, `EX-IAM-07.2`, … | An ID from the brief | Must be defined in some module's brief (below). |

No other tags. The names live in `lib/suites.ts` (`SMOKE`, `SANITY`, `BUG`, `PRIORITIES`).

A **known bug** is written with `knownBug(reason, ...tags)` from `lib/suites.ts`. It is e2e's own expected-failure mark (the `fail` option, docs: reference/test → `test.fail`) plus the `bug` tag:

```ts
test('a custom role cannot move on without a description',
  knownBug('23 Nov 2026: "Next" is enabled with only a name — the description is optional', 'SIT-IAM-11', 'P2'),
  async ({ agent, screen, roles }) => { … });
```

- The bug is present → the test fails → the runner counts it as **passed** (the reason and the real failure stay in the report) and does not retry it. So known bugs never turn smoke / sanity / regression red.
- The bug is fixed → the test passes → the runner fails it with **`UNEXPECTED_PASS`**: remove `knownBug(...)` and write plain tags.
- Put the date and what was seen in `reason` — that text is what the report shows.
- The runner itself refuses the mark inside a serial group (collection error).

A **brief ID** has the shape `<KIND>-<MODULE>-<n>[.<n>]`, where `<MODULE>` is the module's folder name in upper case (`tests/iam` → `SIT-IAM-01`, `BEH-IAM-12`, `EX-IAM-07.2`). An ID is whatever appears in `docs/<module>/acceptance-brief.md` as a `### <id>` heading or as the first cell of a table row (`| <id> | … |`). A test may carry an ID from any module's brief (a Tickets test can cover IAM's `SIT-IAM-07`); a brief ID is covered once any test carries it.

`npm run verify` checks all of this without opening the app (a misspelled tag would silently drop a test from its suite): tags, a smoke test per module, brief coverage, the agent-only rule, charters, and the `package.json` shortcuts. `npm test` = typecheck + verify; CI runs it before every run and on every push / pull request.

## Life of a bug: exploratory → retest → regression

1. **Found** — an explore/monkey finding, or behaviour from the brief that the app does not have.
2. **Proven** — write a test for the finding: the steps as `agent.act`, the expected behaviour at the end as a code `expect` + `agent.assert`. The test is only a bug report if it fails *for that reason* (e2e docs: bug bash → "Verify"). Mark it `knownBug('<date>: <what was seen>', …)`.
3. **Tracked** — the nightly report's "Known bugs" section (and `npm run bugs`) says which bugs are still present, with the reason.
4. **Fixed** — the same test starts passing: the runner reports `UNEXPECTED_PASS`, and the nightly report lists it under "Fixed" in its Known bugs section.
5. **Regression** — replace `knownBug(...)` with plain tags. It is now an ordinary regression test.

## Nightly pipeline (`npm run nightly`)

```
smoke ──fail──▶ RED, the other stages do not run (a broken build must not burn model calls)
  │pass
regression (every test but `alone`, one run)  → regression result  +  known bugs (still present / fixed)
  │
alone (the `alone` tests, one at a time)  → joined to the regression result
  │
exploration: a few written charters  →  monkey (random create forms)
  │
report (HTML + summary) → verdict → Slack/Teams
```

- The nightly always runs on all modules and on **every tenant**, one after the other (`lib/tenant.ts`): each tenant has its own smoke gate, regression and exploration, its own report (`nightly-report/<tenant>/`), trend and message, and `nightly-report/index.html` shows both verdicts. A tenant whose smoke fails stops only itself. Both tenants' settings are required: without them the nightly does not start. For one module, one suite or one tenant use `npm run suite -- …` with `APP_TENANT`.
- **RED**: smoke fails, any setup fails, any regression test fails, a run errors (config / engine / model / a stage's time limit), or exploration reports a high/critical issue.
- **YELLOW**: flaky tests (passed on retry), small issues / warnings, blocked or incomplete exploration, a run stopped with Ctrl-C, or a known bug that got fixed (the mark still has to be removed — good news about the app, so not RED).
- A known bug that is still present does not change the verdict — it is already known.
- All tests run in a single run because every `e2e` run executes its setups again (and so rebuilds each module's test data).
- **Every stage has its own time limit** (`nightly.config.ts`: smoke, regression, each charter), so the night ends by itself and the report is always written. Keep the CI job timeout above the sum of those limits — when CI kills the job, no report is written.
- **The exploration budget is fixed**, so the night does not get longer as modules are added — and it is split between the tenants: each night runs `explore.charters` of the written charters across all modules (picked by seed, so different every night) plus `explore.monkey.count` monkey forms. The seed is today's date (`YYYYMMDD`) and is printed in the report.
- Flags after `--` go to every stage's e2e run: `npm run nightly -- --headed`.

What runs and how much is set in `nightly.config.ts`. Charters come from the modules; the config only holds the budget.

## Exploratory, ad-hoc, monkey

`e2e explore` gives the agent a goal, not a test file: it plans the steps, drives the app and reports every defect with evidence (an `issue` fails the run, a `warning` does not).

- A **charter** = one area + one posture + one sentence, with a start route. The postures and their personas (`lib/charters.ts` → `PERSONAS`; each one's stance is in `e2e.config.ts` → `agents`):

  | Persona | Posture | Shape of the charter |
  |---|---|---|
  | `explorer` | A new user; state (after reload/back); error paths | `Starting at /users, invite a person and follow the invitation list like a first-time admin; report anything confusing, broken or inconsistent` |
  | `skeptic` | Numbers and copy | `Starting at /users, compare every count, status and date on the page with the same fact elsewhere; report any that disagree` |
  | `fuzzer` | Edge input | `Starting at /roles, open Create role and try as the role name: left empty, 300 characters, unicode, leading spaces; report validation that is missing or wrong` |

- **Monkey** = the same `fuzzer`, but with a random target: a few **create forms** (`{ route, form }`) are picked from the modules' `monkey` lists, and the agent works only inside that form. Not the whole screen — the forms of existing records hold real people's data. The seed is in the report: `MONKEY_SEED=<seed> npm run monkey` picks the same forms again.
- **Ad-hoc** needs no code: `npx e2e explore --session admin --agent explorer --output .e2e/explore/adhoc 'Starting at /roles, …'`. Without `--agent` the `default` agent runs, whose stance is written for a single test step, not for exploration; without `--output` the report is written to `.e2e/report.json`, and the next `npm run retest` takes it for the "previous run". Say in the goal that nothing should be changed, or that anything created must have a name starting with `<module>-e2e-x-` (only then does the module's cleanup remove it).
- The shared-tenant rules are in every agent's `context` (never the admin's own account/sessions, the Tenant Owner or the SSO settings; no mail to real people) and at the end of every charter (`lib/charters.ts`): whatever you save gets a name starting with `<module>-e2e-x-<run id>-`; a record you did not create may only be opened to read it.
- Findings are the agent's claims. Before filing a bug, do the "Proven" step above.

## Adding a module

Create `tests/<module>/` — that is all. Suites, charters, verify and the nightly find it by themselves; nothing in the shared code changes. Step by step: [adding-a-module.md](adding-a-module.md). The guide for whoever writes the acceptance brief: [writing-an-acceptance-brief.md](writing-an-acceptance-brief.md).

```
tests/<module>/
  <module>.ts            session name, data prefix, agent context
  <module>.setup.e2e.ts  adminSignIn → remove its own old data → create its test data → session.save
  smoke.e2e.ts           `smoke` tests on the `admin` session (at least one — required)
  charters.ts            exploratory charters + the create forms for monkey
  coverage.ts            `GAPS`: brief IDs that cannot be automated, with the reason · `CLAUSES`: every clause of the brief → its test or a reason · `TENANT_OF`: each configuration → its tenant
  *.e2e.ts               tests — some tagged `sanity`
docs/<module>/acceptance-brief.md   IDs `<KIND>-<MODULE>-<n>` (see "brief ID" above)
```

A new module is **agent-only** (next section): no page objects. `tests/iam/` was written earlier, on page objects (`pages/`, `fixtures.ts`), and has no `CLAUSES`.

- **Data:** its own prefix (`<module>-e2e`) and its own session name. Names come from `freshNames(prefix)` — new for every attempt, and the name carries its creation time.
- **Cleanup:** the setup removes old data with its prefix by calling the module's sweep in the kit (`tests/app/cleanup-<module>.ts`, built on `sweep()` in `tests/app/cleanup.ts`). That is code with the console's test ids, like sign-in: cleanup is destructive, repeats the same clicks for every record, and is not what any test asks. It leaves anything younger than 3 hours alone — it may belong to a run in progress (the nightly, a run on another machine, an explorer). If something cannot be removed, the setup fails. Do not start two runs at the same time in one checkout: they would share `.e2e/` and the module's saved session.
- **Login:** `adminSignIn` (`tests/app/auth.ts`). Login is required: without the tenant's admin email (`APP_ADMIN_EMAIL_MSP` / `_DIRECT`) and the Mailosaur settings the admin setup fails and the run is red — nothing is skipped silently.
- **Shared code:** login, the UI kit, naming, cleanup and the console's own smoke tests are in `tests/app/`. It is code with locators on purpose (sign-in must not depend on a model) and is not a module's to change.
- Finish with `npm run verify -- <module>`.

## Tenants

The console serves two kinds of tenant, each a deployment of its own with its own admin (`lib/tenant.ts`):

| Tenant | What it is |
|---|---|
| `msp` | A managed service provider: its own organization and the client organizations it serves (a client of an MSP lives in the MSP's tenant) |
| `direct` | A direct customer: one organization, no clients |

Which configuration of a brief is on which tenant is that module's `TENANT_OF` (`tests/<module>/coverage.ts`): the letters differ between briefs (IAM's direct customers are CFG-IAM-A and B, organisation's is CFG-OM-A).

- **One run tests one tenant:** `APP_TENANT` (`msp` when unset). `APP_TENANT=direct npm run smoke -- -- --output .e2e/direct` runs the smoke on the direct tenant.
- **What belongs to a tenant** is read from `<NAME>_<TENANT>`: `APP_URL_MSP`, `APP_ADMIN_EMAIL_DIRECT`, `APP_ADMIN_NAME_MSP`. The admin's saved login is `.auth/<tenant>-admin.json`; the replay cache keeps each tenant apart by its URL.
- **A test file is for every tenant, unless its name says otherwise:** `tests/<module>/<name>.msp.e2e.ts` holds what only the MSP tenant has, `<name>.direct.e2e.ts` what only a direct customer has. A run does not discover the other tenant's files (the config's `tests`, `testGlobs` in `lib/tenant.ts`), so a direct run neither runs nor reports the MSP's tests — nothing shows as skipped. A setup that makes data only one tenant has is named the same way (`organisation.setup.msp.e2e.ts`).
- **Which file a test goes in follows the product, not the story.** A situation is told in one kind of customer, while most of what it checks (people, roles, sessions, service accounts) exists in both. What a direct customer does not have — client organizations, and access profiles (the MSP's way of giving roles, brief "Words used here") — goes in an `.msp.` file, including a test that only *uses* one along the way (an access profile to give a person access, a client to edit). What only a direct customer has goes in a `.direct.` file. Where both have the thing but reach it differently (access given by a role on a direct customer, by an access profile on an MSP), the test has one version in each tenant's file.
- **A test assumes nothing the tenant may not hold.** A new tenant has no service accounts, teams or attributes: a smoke test checks that a page opens and shows its list or its empty state, and a test that needs a record creates it (its module's prefix) or names the variable of an existing one.
- **Each configuration of a brief belongs to a tenant:** `TENANT_OF` in `tests/<module>/coverage.ts` (a client of an MSP lives in the MSP's tenant). `npm run verify` checks that every configuration is in it, that a test in one tenant's file carries no situation that is only on the other, and that a module has a `smoke` test on every tenant it is tested on. Its table shows, for every brief ID, the tenants it is tested on (`msp + direct`).
- **Charters and monkey forms** take `tenant` when they are about something only one tenant has (`tests/<module>/charters.ts`).
- **The nightly runs both tenants**, one after the other ([below](#nightly-pipeline-npm-run-nightly)).
- **A saved login can end during a run.** The tenant ends a login after its session lifetime (about an hour on 1 Dec 2026), and a setup's session lasts the whole run. The kit's `openPage` signs the admin in again when the app asks for it (the login another test has already renewed, otherwise one code), so a long regression does not fail on time alone.

## Agent-only modules

Every module except `app` (the console kit) is agent-only: **its files name nothing of the page's markup** — no test id, no HTML tag, no selector, no locator. The list of exceptions is `CODE_MODULES` in `lib/agent-only.ts`.

| To | Use | Model |
|---|---|---|
| do something | `agent.act('create a queue named {name} …', { params })` | yes; a passing step is replayed from the cache |
| wait for a state | `agent.waitFor('the Queues list has loaded')` | when the screen changes |
| check a meaning | `agent.assert('the list shows {name} with no members', { params })` | yes |
| check an exact value, name or count | `agent.extract(…)` → a code `expect` on the value read; for a list of names, `namesShown()` from `tests/app/agent.ts` | reads; **code compares** |

```ts
import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { namesShown } from '../app/agent.ts';
import { openPage } from '../app/ui.ts';
import { TICKETS_CONTEXT, TICKETS_SESSION, ticketsNames } from './tickets.ts';

const data = ticketsNames(); // at the file's module scope: new names for every attempt

describe('Tickets queues', { session: TICKETS_SESSION, agentContext: TICKETS_CONTEXT }, () => {
  test('a new queue is listed', { tags: ['sanity', 'BEH-TICKETS-02', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const name = data.name('queue');
    await openPage({ app, browser, screen }, '/'); // the kit: a clear failure here if the saved login was not accepted
    await agent.act('open "Queues" from the left navigation and stop when that page is shown');

    // When: one atomic goal that says where to stop
    await agent.act('create a queue named {name} and stop when the Queues list is shown again', { params: { name: unique(name) } });

    await agent.act('search the Queues list for {name}', { params: { name: unique(name) } });
    // Then, first exactly: the agent reads, code compares
    expect(await namesShown(agent, 'every queue name in the Queues table')).toContain(name);
    // Then, by the agent: one look at the screen
    await agent.assert('the Queues list shows {name} with no members', { params: { name: unique(name) } });
  });
});
```

- **The words in an instruction are the words on the screen** — the name of a page, a button, a field as a user reads it — and the words of the brief. Never an id, a tag or a position in the markup.
- **A value that changes every run goes in `params` with `unique()`**, not into the instruction text: the instruction stays the same, so the recorded step is replayed (e2e docs: cache).
- **An exact thing the brief states** (a name in a list, a count, a status, a limit) is checked with `agent.extract` + `expect`; the agent reads the value and code decides. `agent.assert` alone is for a meaning that several wordings would satisfy.
- **The setup creates its data through the agent; it removes old data through code.** `adminSignIn` (the kit) signs in and data is created with `agent.act`. Old data is removed by `sweep<Module>()` from `tests/app/cleanup-<module>.ts` — the one place where a module's test ids are written down, and not a test. Asked to delete one record out of a list, the agent deleted another one, and at about 30 seconds and 400k tokens a record it could not clear 145 old test users (26 Nov 2026). Never ask the agent to choose what to delete.
- **No workaround makes a test pass:** no fixed wait, no unconditional skip, no raised retries, no hand-written `fail`, no assertion made weaker than the brief. Where the app does not do what the brief says, the test asserts the brief and is marked `knownBug('<date>: <what was seen>', …)`.
- **Every clause of the brief is accounted for** in `CLAUSES` (`tests/<module>/coverage.ts`): each step of a situation's story, its "Success looks like" and each "Watch for" entry; each behaviour; each example's "Then" — quoted from the brief word for word, with the title of the test that checks it or the reason no test can. `lib/brief.ts` lists the clauses; `npm run verify` fails on a clause with neither, and on a quote the brief does not contain.

  ```ts
  import type { ClauseMap } from '../../lib/brief.ts';

  export const GAPS: Readonly<Record<string, string>> = {
    'SIT-TICKETS-04': 'needs a mailbox the test can send from', // the whole item: no test at all
  };

  export const CLAUSES: ClauseMap = {
    'BEH-TICKETS-01': {
      'A ticket is in exactly one queue at a time; moving it removes it from the old queue at once.': { test: 'a moved ticket leaves the old queue' },
    },
    'SIT-TICKETS-01': {
      'An email arrives and becomes a ticket in the Inbox queue.': { gap: 'needs a mailbox the test can send from' },
      'Asha opens it, sets the category and assigns it to the Network team.': { test: 'an agent assigns a ticket to a team' },
      // checked by two tests together; `gap` (optional) names the part neither can check, and the clause counts as partial
      'the ticket in two queues at once': { tests: ['a moved ticket leaves the old queue', 'a ticket shows one queue'], gap: 'two agents at the same moment need two browsers' },
    },
  };
  ```

`npm run verify` enforces the rule on every file of the module (`agent-only:` problems). `/add-module <module>` in Claude Code writes a module this way; its write guard refuses a file that breaks the rule before it is saved ([adding-a-module.md](adding-a-module.md)).

## Cost and the replay cache

- A passing `agent.act` step is recorded in `.e2e/cache/` and replayed next time without a model call; if the screen has changed, the agent takes over from that point (self-healing). `agent.assert` and exploration call the model every time.
- The e2e docs recommend committing the cache; in CI it is read-only.
- `npm run cost` shows what one run cost (`.e2e/report.json`, or `npm run cost -- <report.json>`): tokens, replays and USD for every agent step. The rates are in `lib/pricing.ts`, with their date — before using a new model, add its rate there.
- Smoke and sanity are small for this reason — running them often has to stay cheap. Exploration's cost is bounded by the budget in `nightly.config.ts`: (`charters` × `maxSteps`) + (`monkey.count` × `monkey.maxSteps`) steps per night.

## CI

- **Every push / pull request:** `npm test` (typecheck + verify) — the app is not opened, no model calls.
- **Nightly** (schedule): `npm test`, then `npm run nightly`.
- **By hand** (workflow dispatch): `suite` (nightly / smoke / sanity / regression / bugs / explore / monkey) + `module`. This is how smoke is run after a deploy.
- `retest` is not among the CI choices: it needs the previous run's `report.json` on the same machine, and a CI runner is new every time. In CI, re-run the failed job.

Setup (variables, secrets, where the report ends up): [README → CI](../README.md#ci).
