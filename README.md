# Agent-driven QA

This repo tests the deployed Motadata console from the outside — the app's code is not here, only its URL. The tests are **agent-driven**: the action under test is performed by an AI agent, and the outcome is checked by both code and the agent. It gives you three things:

| Part | What | How |
|---|---|---|
| **Suites** | Subsets of the written tests: smoke, sanity, regression, bugs, retest | `npm run <suite> -- [module]` |
| **Nightly pipeline** | Smoke gate → regression → exploration → HTML report, verdict, Slack/Teams | `npm run nightly` (CI, every night) |
| **Exploration** | No test file: give the agent a goal (a charter), it drives the app and reports defects | `npm run explore`, `npm run monkey`, `npx e2e explore` |

**The strategy is in [docs/testing.md](docs/testing.md)** — which kind of testing when and why, tags, the life of a bug, the nightly verdict, charters, adding a module, cost. This page is the way in: running the repo, its layout, the rules for writing tests, and the CI setup.

Engine: [e2e](https://e2e.com/docs) (`e2e` + `@e2e-dev/web`). The version is pinned exactly in `package.json` — before 1.0 the API can change in minor releases. The docs for the installed version are in `node_modules/e2e/docs/`.

## Quick start

```bash
npm ci
npx e2e-web install chromium
cp .env.example .env        # fill in the values below

npm test                    # typecheck + verify — does not open the app
npm run smoke               # is the build alive?
npm run sanity -- iam       # one module's main jobs
npm run nightly             # the whole pipeline → nightly-report/index.html
```

`.env` needs these (full list in `.env.example`; the scripts and e2e both read it through `lib/env.ts`):

| Variable | What |
|---|---|
| `APP_URL_MSP`, `APP_URL_DIRECT` | The console of each tenant: an MSP and a direct customer ([Tenants](docs/testing.md#tenants)) |
| `APP_ADMIN_EMAIL_MSP`, `APP_ADMIN_EMAIL_DIRECT` | Each tenant's admin, a Mailosaur address — the sign-in code arrives in this inbox |
| `MAILOSAUR_API_KEY`, `MAILOSAUR_SERVER_ID` | To read the code from that inbox |
| One model key | `AZURE_API_KEY` + `AZURE_RESOURCE_NAME` (+ `AZURE_OPENAI_DEPLOYMENT`), or `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY`, or `AI_GATEWAY_API_KEY` |

All of these are required. `APP_TENANT` picks the tenant a run tests (`msp` when unset): `APP_TENANT=direct npm run smoke`. Without the login (the tenant's admin email / Mailosaur) the admin setup fails and the run is red — nothing is skipped silently. `APP_NAME` (default "Motadata console") is the name used in the report; `APP_ADMIN_NAME` (default "Test User") is the admin's name as the app shows it.

## Commands

```bash
npm run smoke                                 # smoke for all modules
npm run sanity -- iam                         # sanity for one module
npm run regression                            # every test; known bugs count as expected failures (or: -- iam)
npm run bugs                                  # retest the known bugs
npm run retest                                # whatever did not pass in the previous run (.e2e)
npm run retest -- -- --output .e2e/nightly/regression     # the nightly's failures
npm run explore -- iam                        # the module's exploratory charters
npm run monkey                                # fuzzer on random create forms (MONKEY_SEED=<seed> repeats the same pick)
npx e2e explore --session admin --agent explorer --output .e2e/explore/adhoc '<goal>'   # ad-hoc

npm run suite -- sanity iam -- --headed       # any suite; e2e flags go after `--`
npx e2e run tests/iam/roles.e2e.ts            # one file (pick a screen by path, not by tag)
npx e2e run tests/iam/roles.e2e.ts:31         # one test
npm run verify                                # tags, smoke, brief coverage, agent-only rule, charters, npm shortcuts (or: -- iam)
npm run cost                                  # model cost + replay cache of the last run
npm run nightly                               # the whole pipeline
npm run nightly -- --headed                   # the same, with the browser visible
```

Every command, with headed variants and runner flags: [docs/commands.md](docs/commands.md).

In the ad-hoc command, `--agent explorer` selects the exploration persona (without it the `default` agent runs, which is meant for a single test step), and its own `--output` folder protects `.e2e/report.json`, which `npm run retest` reads. When to run each type: [docs/testing.md → "Testing types"](docs/testing.md#testing-types).

## Repo layout

```
e2e.config.ts          target (the tenant's URL), model, agents (default + explorer / skeptic / fuzzer), limits, reporters
nightly.config.ts      what runs at night and how much: stages, exploration budget, verdict threshold
lib/
  suites.ts            the single definition of suites and tags: tags → e2e flags; `knownBug`
  modules.ts           modules = the folders under tests/
  charters.ts          personas; module charters → `e2e explore` arguments; monkey (seeded)
  names.ts             `freshNames(prefix)`: new names and Mailosaur addresses for every attempt
  brief.ts             reads an acceptance brief: its IDs and the clauses a test can check
  agent-only.ts        the agent-only rule: which modules it covers and what their files may not contain
  env.ts  model.ts     the single `.env` loader; model selection
  run-e2e.ts           runs the e2e CLI
  e2e-report.ts  html.ts  notify.ts  types.ts     nightly report: parsing, HTML/markdown, Slack/Teams
  mailosaur.ts  csv.ts  pricing.ts                the sign-in code inbox, CSV, model list prices
scripts/
  suite.ts             one suite or exploration: `npm run suite -- <suite> [module…] [-- e2e flags]`
  nightly.ts           pipeline: smoke → regression → charters → monkey → report → notify
  verify.ts            checks the suite without the app: tags, smoke, brief coverage, the agent-only rule, charters, npm shortcuts
  cost-report.ts       model cost and replay cache of one run
tests/
  app/                 what is the same for every module (below)
  <module>/            one module of the console — currently: iam/
docs/
  testing.md           strategy
  commands.md          every command you can run
  adding-a-module.md   from a brief to a module's tests: who does what, and the steps
  writing-an-acceptance-brief.md   for the brief's author (PM / BA) — needs no repo access
  <module>/acceptance-brief.md    what is expected of the module; test tags are its IDs
.github/workflows/nightly.yml  ·  .github/workflows/test.yml  ·  azure-pipelines.yml     CI
.claude/               Claude Code: the `/add-module` command (below)
  skills/add-module/SKILL.md      the command: the steps and the gate after each one
  agents/module-test-writer.md    the agent that writes a module's files, behind a write guard
  agents/brief-reviewer.md        the agent that checks the tests against the brief; it can only read
  hooks/guard-module-writes.ts    the write guard and the end-of-run boundary check
  settings.json                   registers the write guard for the whole project (it acts only on the writing agent)
```

`tests/app/` — every module builds on this; do not rewrite it:

| File | What |
|---|---|
| `auth.ts` | Admin login: email code from Mailosaur (`lib/mailosaur.ts`). The login is saved in `.auth/admin.json`, so a new code is only needed when the saved login has expired — no matter how many modules there are. |
| `admin.setup.e2e.ts` | The light `admin` session: login only, no test data. Smoke tests and exploration run on it. |
| `smoke.e2e.ts` | The console's own smoke: the sign-in page, and signed-in navigation. |
| `ui.ts` | UI kit: `openPage`, `pageLoaded`, `toast`, `Dialog`, a row's "⋯" menu, `ListPage` (search + rows), dates. Locators use the app's test ids. |
| `cleanup.ts` | `sweep()`: removes old data with the module's prefix one by one (nothing younger than 3 hours — it may belong to a run in progress). `thenRemove()`: a check, then always the removal of the test's own records. |
| `organizations.ts` | Agent-only steps shared by IAM and Organisation: create, search and open a client organization, the organization switcher (`switchTo`, `inOrganization`), the security policy, `INVITE`, a client's audit log. |
| `access.ts` | Agent-only instructions shared by IAM and Organisation: `LEAVE`, roles (`CREATE_ROLE`, `CREATE_FULL_ROLE`, `GIVE_ROLE`), access profiles and holders, the switcher, `clientLink`. |
| `sign-in.ts` | Agent-only sign-in of another person, shared by IAM and Organisation: by emailed code, through a client's link, and `expectNotSignedIn`. |
| `agent.ts` | For agent-only modules, no locators: `namesShown()` — the agent reads a list, code compares. |
| `cleanup-iam.ts` | `sweepIam()`: IAM's old test data, list by list, in code with the console's test ids. One such file per module: cleanup is not left to the agent. |

## Writing a test

There is one rule: **the agent does the work, the outcome is checked twice.**

A **new module is agent-only**: its files name no test id, no HTML tag and no locator, and the exact check is `agent.extract` + `expect` instead of a locator. That pattern and its rules are in [docs/testing.md → "Agent-only modules"](docs/testing.md#agent-only-modules); `/add-module <module>` in Claude Code writes a module that way ([docs/adding-a-module.md](docs/adding-a-module.md)). The example below is `tests/iam`, written earlier on page objects.

```ts
const data = iamNames(); // at the file's module scope: new names for every attempt

test('a new custom role is listed as Custom', { tags: ['sanity', 'SIT-IAM-11', 'P1'] }, async ({ agent, roles }) => {
  const name = data.name('release-engineer');
  const description = 'Edits tickets owned by the person’s teams';
  await roles.open(); // Given: exact code

  // When: the agent, one atomic goal that says where to stop
  await agent.act('create a custom role named {name} with the description {description}; on the permissions step tick only the "Read Role" permission, then save the role', {
    params: { name: unique(name), description },
  });

  await roles.open();
  await roles.search(name);
  // Then, first in code: the real state (expect waits until the list has loaded)
  await expect(roles.row(name).getByTestId('type-chip')).toHaveText('Custom');
  await expect(roles.row(name).getByTestId('permission-count')).toHaveText('1 permission');
  // Then, by the agent: one look at the screen
  await agent.assert('the roles list shows {name} as a Custom role with the description {description} and 1 permission', { params: { name: unique(name), description } });
});
```

- **When — `agent.act`:** one atomic goal in the admin's own words, which says where to stop ("…and stop at the form that opens; do not save"). Two outcomes means two goals with a check in between. Every agent call has a ceiling set in `e2e.config.ts`; if a goal does not fit, split the goal — do not raise the ceiling.
- **Then — twice, in this order:** first a code `expect` (page-object locators) pins down the real state — it waits until the state arrives; then `agent.assert` states only what the screen can show at that moment (nothing about the past, no dates like "tomorrow"). The test passes only if both pass: code catches an agent that wrongly says "done", and the agent catches wording that code cannot judge.
- **Exact code only where it is not what the test is asking:** the precondition (*Given* — something whose failure must not distort the result), setup / cleanup, and actions on real people (for example the source-of-truth warning for a directory-managed person: open the dialog, never confirm).
- **Tags:** exactly one priority per test (`P0` / `P1` / `P2`, it may come from the `describe`); the brief ID (`SIT-IAM-11`); `smoke` or `sanity` for the small suites. No other tags — `npm run verify` catches a wrong one. A smoke test runs on the `admin` session and changes nothing. Full rules: [docs/testing.md → "Tags"](docs/testing.md#tags--only-these-four-kinds).
- **Known bug** (behaviour the brief asks for that the app does not have yet): write it with `knownBug('<date>: <what was seen>', 'BEH-IAM-20', 'P1')` — e2e's expected-failure mark (`fail`) plus the `bug` tag. While the bug is there the test counts as passed (the reason is in the report); once it is fixed the runner reports `UNEXPECTED_PASS` — then remove the mark. The runner refuses the mark inside a serial group.
- **Data:** only with your module's prefix, names from `freshNames` (at the test file's module scope — the file is imported again on a retry, so every attempt gets new names). Destructive actions only on data you created.
- **`retries: 0`** on tests that change the state of a fixed (setup-created) user in one direction — disable, delete, end sessions (also on the serial group). A retry would find the user already changed, and its error would hide the real cause. Tests that use their own fresh data can retry.
- A brief ID that cannot be automated goes into `tests/<module>/coverage.ts` (`GAPS`) with a concrete reason — what is missing (data, permission, infrastructure), not "it is hard".

## Modules

A new module is a `tests/<module>/` folder, with no change to the shared code: [docs/adding-a-module.md](docs/adding-a-module.md). Claude Code writes one from its brief with [`/add-module`](#adding-a-module-with-claude-code-add-module). The module's PM writes the acceptance brief from [docs/writing-an-acceptance-brief.md](docs/writing-an-acceptance-brief.md), which needs no access to this repo.

### IAM (`tests/iam/`)

Brief: [docs/iam/acceptance-brief.md](docs/iam/acceptance-brief.md). The setup removes the `iam-e2e-` data of runs that have already finished (if something cannot be removed, the setup fails), then creates a pool of disposable users (each one's first sign-in uses a Mailosaur code), so that the disable, delete and sessions tests never touch real people. Teams, roles, access profiles, user fields and client organizations a test needs are made by the test itself. The suite's admin account (`APP_ADMIN_EMAIL_<TENANT>`) is only used to sign in and is never changed.

Optional env, per tenant (`_MSP` / `_DIRECT`). Without them, only those tests are skipped, with the variable's name as the reason:

| Variable | For which test |
|---|---|
| `IAM_SCIM_USER_EMAIL_MSP`, `IAM_SCIM_USER_EMAIL_DIRECT` | A directory-managed (SCIM / LDAP) person of that tenant: the warning shown when moving the source of truth to Manual (the test reads the warning and cancels) |
| `IAM_ALLOWED_DOMAIN_MSP`, `IAM_ALLOWED_DOMAIN_DIRECT` | Set only if that tenant keeps an allowed domain of its own (My Organization). The tests that need a domain add one of their own; while this is set, the test for an organization "with no allowed domains" is skipped |
| `IAM_TENANT_OWNER_EMAIL_MSP`, `IAM_TENANT_OWNER_EMAIL_DIRECT` | The tenant's Tenant Owner: the owner guards (disable, delete, end date, bulk, CSV) are tried on them and must be refused. Never the suite's admin account: if it is the same, those tests stop with an error |

### Organisation (`tests/organisation/`)

Brief: [docs/organisation/acceptance-brief.md](docs/organisation/acceptance-brief.md). Tests make their own client organizations (`organisation-e2e-…`, MSP tenant) and may offboard them. acme is never changed.

| Variable | For which test |
|---|---|
| `ORGANISATION_PORTAL_HOST_DIRECT` | The default address the direct tenant's portal should have, as in "lighthouse.motadata.com" |

### Tests that run alone (`alone` tag)

Some tests change what the whole tenant sees for a while: a required field or attribute for all clients (acme included, for a few minutes), the direct organization's own sign-in setup, the sign-in rate limit. They are tagged `alone`. Every suite leaves them out, and `npm run alone` (and the nightly, after the regression) runs them one at a time, with nothing else on the tenant.

## Adding a module with Claude Code: `/add-module`

`/add-module <module>` turns a module's acceptance brief into its tests: smoke, setup, the tests themselves, the coverage map and the charters. It works in steps, runs a check after every step, and cannot write outside the module's folder. You stay in charge of three decisions (at the end of this section).

It does **not** write or change the brief, change shared code (`lib/`, `scripts/`, `tests/app/`), commit, or push.

### 1. What you need before you start

| | |
|---|---|
| **This repo, working** | `npm ci`, `npx e2e-web install chromium`, a filled `.env` ([Quick start](#quick-start)). `npm test` passes and `npm run smoke` passes — if smoke fails, fix that first: the command cannot test a module on a console it cannot sign in to. |
| **Claude Code** | Started in this folder, and the folder trusted (Claude Code asks the first time). The write guard is a hook, and Claude Code does not run a project's hooks in a folder that is not trusted. |
| **The brief** | Saved as `docs/<module>/acceptance-brief.md`, in the format of [docs/writing-an-acceptance-brief.md](docs/writing-an-acceptance-brief.md). `<module>` is one lower-case word (`tickets`); it is the folder name, and in upper case the middle of every ID (`BEH-TICKETS-07`). Check it: `node lib/brief.ts tickets` must list every ID with its clauses. |
| **Three things from the brief's author** | They are not in the brief, and the command asks for them: |

1. **The module's pages**, by the names the navigation shows — "Queues and Tickets, under Service Desk".
2. **The data rules** — what tests may create and remove, and what must never be touched: "may create and delete queues and tickets named `tickets-e2e-…`; never change a queue or ticket that is not named so; never send email to a real customer".
3. **What cannot be created on demand** — "a ticket older than 30 days; a queue synced from the mail server. Existing ones the tests may read: queue `Legacy`".

Each tenant's admin (`APP_ADMIN_EMAIL_MSP`, `APP_ADMIN_EMAIL_DIRECT`) must be able to open the module's pages.

**Cleanup code, written by a person:** `tests/app/cleanup-<module>.ts`, which removes the module's old test data (`tests/app/cleanup-iam.ts` is the example). It holds the test ids of the module's lists and delete dialogs, so it is the one thing the command cannot write. Without it the command still works, and says so: the setup then removes nothing, and old test data stays on the console until the file is written.

### 2. Run it

In Claude Code:

```
/add-module tickets
```

Give the three things when it asks, in your own words. A browser window opens for every run on the console: leave it open.

### 3. What it does, step by step

| Step | What is written | The check that must pass before the next step |
|---|---|---|
| 0. Start | nothing | The brief has IDs; the three things are known; the write guard refuses a test write (if it does not, the run stops) |
| 1. Smoke | `tests/<module>/<module>.ts`, `smoke.e2e.ts` | typecheck + `verify` with nothing but not-yet-covered brief IDs left, then `npm run smoke -- <module> -- --headed` |
| 2. Setup | `<module>.setup.e2e.ts`: sign-in, removal of the module's own old data (a call to the kit's `sweep<Module>`), its test data | the same static check |
| 3. Tests | one `*.e2e.ts` per area of the brief | the same static check, then that file on the console, headed |
| 4. Coverage | `coverage.ts`: `GAPS` and `CLAUSES` | `npm test` passes: `verify` ends with `all good` |
| 5. Charters | `charters.ts` | `npm test` |
| 6. Review | fixes to the tests | the reviewing agent has no finding left (three rounds at most) |
| 7. Boundary | nothing | `node .claude/hooks/guard-module-writes.ts --check <module>` prints `boundary: ok` |
| 8. Whole module | nothing | `npm run regression -- <module> -- --headed` |
| 9. Report | nothing | — |

Until step 4 the brief's IDs are not all covered yet, so `verify` still lists them (`brief:` lines); any other kind of problem stops the step.

**A module that already has tests** in the older style (locators, page objects) is converted by the same command. First take it off `CODE_MODULES` in `lib/agent-only.ts` — that is your decision, and the command stops and asks if you have not. The old files stay readable in git as the record of what was tested; the writing agent removes them from the working tree and writes the module anew.

When a test fails on the console it has three possible answers, and it is held to them:

- **the test was wrong** → the test is changed to say what the brief says;
- **the console does not do what the brief says** → the assertion stays as the brief has it and the test is marked as a known bug, with the date and what was seen;
- **the brief is unclear** → an open question for the brief's author.

An assertion is never weakened, a wait is never lengthened and a test is never skipped to get past a failure.

### 4. When it stops and asks you

- **A question only you can answer** — one of the three things is missing, or the brief can be read two ways.
- **It needs something outside the module** — a helper that does not exist in `tests/app/`, a rule that does not fit. It reports what it needed; whether shared code changes is your decision, made outside this run.
- **The boundary check lists a file** — something outside `tests/<module>/` changed during the run. Look at the file before going on.

### 5. The report, and your three decisions

The report is built from what `npm run verify` and the run's `report.json` printed:

- the per-ID table: `covered`, `partial`, `not automated` for every ID of the brief;
- how many tests ran, passed, failed, failed as expected (known bugs), were flaky or skipped, and what the run cost;
- reviewer findings that are still open, and anything that was not run.

Then decide:

1. **Each known bug** — is it a bug in the console, or did the test misread the brief? The reason text and the trace path are in the report. A wrong one is fixed by correcting the test, not by keeping the mark.
2. **Each "not automated" reason** — is it true that this cannot be tested (missing data, a permission, another system, time that must pass)?
3. **The open questions** — send them to the brief's author. When the brief changes, the tests and the `CLAUSES` entries of the changed IDs are rewritten; `npm run verify` names every clause that no longer matches.

After that: read the diff (`git status` shows only `tests/<module>/`, the brief you saved, and perhaps new variable names in `.env.example` and the two CI files), set any new variables in `.env` and in CI, and commit. The next `npm run nightly` includes the module by itself. Send the per-ID table and the list of known bugs back to the brief's author.

### 6. The rules it works under

| Rule | Enforced by |
|---|---|
| Writes only under `tests/<module>/`, plus new variable names in `.env.example`, `.github/workflows/nightly.yml`, `azure-pipelines.yml` | the write guard, before the file is saved; the boundary check at the end |
| The brief is never changed | the write guard; the boundary check compares it with the copy taken at the start |
| **Agent-only:** no test id, no HTML tag, no selector, no locator in the module's files. The agent acts and reads the screen; an exact value is read with `agent.extract` and compared in code | the write guard; `npm run verify` (`agent-only:` problems), which also runs in CI |
| No fixed wait, no unconditional skip, no raised retries, no hand-written expected failure | the same two |
| Every test carries a brief ID and exactly one priority | `npm run verify` |
| **Depth:** every clause of the brief — each step of a situation, its "Success looks like", each "Watch for" entry, each behaviour, each example's "Then" — is quoted word for word in `CLAUSES` with the test that checks it or the reason no test can | `npm run verify`; the reviewing agent reads each test next to its clauses |
| Old test data is removed by code, never by the agent: `sweep<Module>()` in `tests/app/cleanup-<module>.ts` picks each record by its exact name, prefix and age | written by a person, outside the module; the setup only calls it |

The write guard sees files written with Claude Code's Write and Edit tools. A file changed through a shell command is caught afterwards, by the boundary check and by `npm run verify`. The test pattern itself is in [docs/testing.md → "Agent-only modules"](docs/testing.md#agent-only-modules).

### 7. If something goes wrong

| What you see | Why, and what to do |
|---|---|
| `/add-module` is not offered | Claude Code was not started in this folder, or `.claude/skills/add-module/SKILL.md` is missing. Start it here; `/reload-skills` if the file was just added. |
| "The guard is not running" at step 0 | The folder is not trusted in Claude Code, or `node` is not on the PATH Claude Code runs hooks with. Trust the folder, check `node -v`, start again. Do not go on without the guard. |
| `node lib/brief.ts <module>` lists nothing | The brief's headings or table rows do not have the documented shape (`### SIT-TICKETS-01 — …`, `\| BEH-TICKETS-01 \| … \|`). That goes back to its author. |
| `npm run verify -- <module>` says the module is not found | The module exists for `verify` once `tests/<module>/` holds its first `*.e2e.ts` — after step 1. |
| Sign-in fails in the first run | `.env`: the tenant's `APP_URL_*` and `APP_ADMIN_EMAIL_*`, the Mailosaur settings, the model key. `npm run smoke` shows the same failure without the command. |
| A write is refused with "outside the boundary" | The guard is working. The agent reports what it needed; decide whether the shared code should change. |
| `verify` reports `CLAUSES quotes "…", which the brief does not say in these words` | The quote was retyped, or the brief changed. Clauses are copied from `node lib/brief.ts <module>`. |
| The same step fails again and again | Stop the run. The trace of the failing test is `.e2e/results/<test>/trace.md`. A step that cannot pass is reported as failing — that is an answer, not something to work around. |

### 8. Time and cost

Every action and every check in an agent-only module is a model call the first time; a passing `agent.act` step is replayed from the cache on later runs, a check is a model call every time. The setup creates its data through the agent, so it costs more than code would; cleanup is code and costs nothing. `npm run cost` shows what the last run cost. A whole module has not been timed yet; for scale, one regression run of IAM's 54 older-style tests took about 16 minutes, and writing a module runs every file at least once and a failing one again — plan for hours, not minutes, and keep the machine awake.

## Nightly report

`npm run nightly` → every tenant, one after the other (`msp`, then `direct`). `nightly-report/index.html` is the overview: one verdict per tenant, the night's verdict the worst of them. Each tenant's full report is `nightly-report/<tenant>/index.html` (+ `summary.md`, `summary.json`, and `raw/` with every stage's e2e output and screenshots), with its own trend over the last 30 nights from `.nightly-history/<tenant>.json`, and its own Slack/Teams message. The verdict rules (RED / YELLOW / GREEN): [docs/testing.md → "Nightly pipeline"](docs/testing.md#nightly-pipeline-npm-run-nightly). On RED, `npm run nightly` exits 1 (not with `NIGHTLY_FAIL_ON=never`); the threshold is in `nightly.config.ts → verdict`.

## CI

- **GitHub Actions:** `.github/workflows/nightly.yml` (the nightly + any suite by hand) and `.github/workflows/test.yml` (`npm test` on every push / pull request). Add the variables and secrets in Settings — the list is at the top of `nightly.yml`.
- **Azure DevOps:** create a pipeline from `azure-pipelines.yml` and a `nightly-qa` variable group in Library (the steps are at the top of the file).

Both run the nightly pipeline every day at **20:17 UTC (1:47 AM IST)**; to change the time, edit the `cron` line (UTC). A manual run takes two inputs: `suite` and `module` (empty = all) — this is how smoke is run after a deploy. Every run starts with `npm test`.

- Nightly result: download **Artifacts → nightly-report** from the run and open `index.html` (keep the `raw/` folder next to it). On RED the job fails, so the GitHub/Azure failure email is sent too; for Slack/Teams add the webhook secret.
- Result of the other suites: the **e2e-\<suite\>** artifact — e2e's `report.json`, `junit.xml`, and each test's trace and screenshots under `results/`.

## Things to keep in mind

- **Shared tenant:** the console is a deployed, shared tenant. The agent fills in forms and presses buttons — do not point it at production. Runs on different machines may overlap (cleanup leaves data younger than 3 hours alone); do not start two runs at the same time in one checkout. CI runs its jobs one after another (`concurrency`).
- **Leave real people alone:** tests only create and remove data with their own prefix. The shared-tenant rules are in every agent's `context` (never the admin's own account / sessions, the Tenant Owner or the SSO settings), and at the end of every charter: whatever you create starts with `<module>-e2e-x-<run id>-`. The Tenant Owner guards are not automated (reason: `tests/iam/coverage.ts`).
- **Findings are claims:** an exploration finding is the agent's claim plus a screenshot. Prove it with a test before filing a bug ([docs/testing.md → "Life of a bug"](docs/testing.md#life-of-a-bug-exploratory--retest--regression)).
- **Tokens:** `.auth/` holds saved logins and `.env` holds keys — both are gitignored; never commit them.
- **Replay cache:** commit `.e2e/cache/` — in CI it is read-only.
- **Long runs on a laptop:** if the machine goes to sleep mid-run, saved logins expire and the remaining tests fail. Keep it awake, e.g. `systemd-inhibit --what=idle:sleep npm run nightly`.
- On GitHub, scheduled workflows in a **public** repo are disabled after 60 days without a commit.
