# Adding a module

How tests for a new module (Tickets, Discovery, …) get into this repo. The shared code does not change: once `tests/<module>/` exists, the suites, charters, `verify` and the nightly find it by themselves.

Two people are involved:

| Who | Has | Does |
|---|---|---|
| **Brief author** — the module's PM, business analyst or domain expert | The business logic. No access to this repo. | Writes the acceptance brief, following [writing-an-acceptance-brief.md](writing-an-acceptance-brief.md). |
| **QA engineer** — with this repo and Claude Code | The brief, the repo, the deployed app | Turns the brief into tests, following this page. |

## 1. What the brief author sends

Send them [writing-an-acceptance-brief.md](writing-an-acceptance-brief.md) and, as a full example, [iam/acceptance-brief.md](iam/acceptance-brief.md). Both are self-contained; neither needs the repo. Agree the module's short code first (`TICKETS`): it is the folder name in upper case and the middle of every ID.

They send back:

1. **`acceptance-brief.md`** — what the module must do, with an ID on every item.
2. **Where the module is in the app** — its pages, as named in the navigation.
3. **Data rules** — what tests may create and remove, and what must never be touched.
4. **What cannot be created on demand** — records that exist only through another system or over time.

## 2. Taking the brief in

Save it as `docs/<module>/acceptance-brief.md`.

`npm run verify` reads the IDs from it. A line defines an ID when it is a heading (`### SIT-TICKETS-03 — …`) or the first cell of a table row (`| BEH-TICKETS-07 | … |`), and the ID has the shape `<KIND>-<MODULE>-<n>[.<n>]` with `<MODULE>` being the folder name in upper case.

- Every `SIT`, `BEH` and `EX` ID then needs a test tagged with it, or an entry in `tests/<module>/coverage.ts` (`GAPS`) with the reason it cannot be automated. An ID with neither is `MISSING` and `verify` fails.
- Every **clause** of an ID — each step of a situation's story, its "Success looks like", each "Watch for" entry; a behaviour's rule; an example's "Then" — is accounted for in `CLAUSES` in the same file: quoted from the brief word for word, with the title of the test that checks it or the reason no test can ([testing.md → "Agent-only modules"](testing.md#agent-only-modules)). `verify` fails on a clause with neither, and on a quote the brief does not contain.
- `CFG` IDs end in a letter, so they are not tracked.
- If `verify` reports that the brief has no IDs, the headings or table rows do not match the shape above — fix the brief with its author, do not work around it in the tests.
- When the author changes the brief later, they say which IDs changed; rewrite those tests. A removed ID that a test still carries is reported by `verify` as an unknown tag.

Where the brief is unclear or contradicts the app, ask the author. A test asserts what the brief says; if the app does something else, that is a known-bug test ([testing.md → "Tags"](testing.md#tags--only-these-four-kinds)), not a reason to change the brief.

## 3. What gets created

```
docs/<module>/acceptance-brief.md   the brief, as received
tests/<module>/
  <module>.ts            session name, data prefix, agent context
  <module>.setup.e2e.ts  admin sign-in → remove its own old data → create its test data → save the session
  smoke.e2e.ts           required: each page opens and shows real data; changes nothing
  *.e2e.ts               the tests; the main jobs are also tagged `sanity`
  charters.ts            exploratory charters + the create forms for monkey
  coverage.ts            `GAPS` (IDs that cannot be automated), `CLAUSES` (every clause → its test or a reason),
                         `TENANT_OF` (each configuration of the brief → msp or direct)
```

A new module is **agent-only**: its files name no test id, no HTML tag, no selector and no locator. The agent acts and reads; code compares what was read. The rule, the test pattern and the helpers are in [testing.md → "Agent-only modules"](testing.md#agent-only-modules). `tests/iam/` shows the file layout, the tags, `charters.ts` and `GAPS`; its page objects (`pages/`, `fixtures.ts`) are the older style and are not copied. Login, naming and cleanup are shared and live in `tests/app/` and `lib/`.

- The author's **data rules** become the module's data prefix (`<module>-e2e`), its setup and cleanup, and the "never touch" sentences in its agent context.
- **Cleanup is the one piece written by hand, outside the module:** `tests/app/cleanup-<module>.ts` exports `sweep<Module>(fx, prefix)`, which removes the module's old test data from each of its lists with `sweep()` (`tests/app/cleanup.ts`). It is code with the console's test ids for those lists and their delete dialogs — `tests/app/cleanup-iam.ts` is the example — and the module's setup calls it. The agent does not delete old data: it is slow and costly per record, and it has deleted the wrong one. Until that file exists the setup has no cleanup and old test data stays on the console.
- **Records that cannot be created on demand** become environment variables naming an existing record. A test that needs one is skipped when the variable is not set. New variables go into `.env.example` and the two CI files (`.github/workflows/nightly.yml`, `azure-pipelines.yml`) — the only change outside the module's folders.
- Each tenant's admin (`APP_ADMIN_EMAIL_MSP`, `APP_ADMIN_EMAIL_DIRECT`) must be able to open the module.
- **Two tenants** ([testing.md → "Tenants"](testing.md#tenants)): the module is tested on the MSP tenant and on the direct customer's. Whatever only one of them has goes in a file named for it (`<name>.msp.e2e.ts`, `<name>.direct.e2e.ts`), and the module needs a smoke test on each tenant it is tested on.

## 4. Order of work

1. Save the brief and run `node lib/brief.ts <module>` — every ID should be listed with its clauses. (`npm run verify -- <module>` knows the module once `tests/<module>/` has its first test file.)
2. `<module>.ts`: the session name, the data prefix, and the agent context — the module's pages by the names the navigation shows, and its vocabulary.
3. `smoke.e2e.ts` first, and run it.
4. The setup, then the tests, one brief area per file. Run each file on the app as it is written.
5. `coverage.ts`: `GAPS` for the IDs that cannot be automated — the reason must say what is missing (data, a permission, infrastructure), not "hard to test" — and `CLAUSES` for every clause.
6. `charters.ts`: a few exploratory goals and the module's create forms.

When a test fails on the app there are three answers and no fourth: the test was wrong (make it say what the brief says); the app does not do what the brief says (keep the assertion, mark the test `knownBug('<date>: <what was seen>', …)`); or the brief is unclear (ask its author). An assertion is never made weaker to pass.

## 5. Checking it

```bash
npm run verify -- <module>                  # tags, smoke, brief coverage, charters — without opening the app
npm run smoke -- <module> -- --headed
npm run sanity -- <module> -- --headed
npm run regression -- <module> -- --headed
npm run monkey -- <module> -- --headed
```

`verify` prints one row per brief ID: `covered`, `partial`, `not automated` or `MISSING`. The module is done when nothing is `MISSING` and regression is green apart from known bugs. The next `npm run nightly` includes it; nothing has to be registered.

Send the author the `verify` table and the list of known bugs: it shows them, per ID, what is tested, what is not and why.

## 6. Having Claude Code write the tests

In Claude Code, in this repo:

```
/add-module <module>
```

It asks for the three things the brief author sent with the brief (the pages, the data rules, what cannot be created on demand), then goes through the order of work above. Every step ends at a gate it cannot skip — `npm test`, the run of that file on the app, the boundary check — and the run ends with a table built from `npm run verify` and the run's report.

- **A writing agent** (`.claude/agents/module-test-writer.md`) writes the files. A write guard (`.claude/hooks/guard-module-writes.ts`) refuses, before the file is saved, anything outside `tests/<module>/` and the three environment-variable lists, and any file that breaks the agent-only rule. The brief, `docs/`, `lib/`, `scripts/` and `tests/app/` are out of its reach.
- **A reviewing agent** (`.claude/agents/brief-reviewer.md`), which can only read, compares every test with the words of the brief it is tagged with.
- **You decide three things:** the answers to its open questions, whether each known bug it marked is a bug in the app or a misread brief, and whether each "not automated" reason is true.

The folder must be trusted in Claude Code for the guard to run; the command checks that the guard refuses a write before it lets the agent start.

The full walk-through — what to prepare, every step and its check, when it stops and asks, the report, and what to do when something goes wrong — is in the [README → "Adding a module with Claude Code"](../README.md#adding-a-module-with-claude-code-add-module).

More on the rules these tests follow: [testing.md](testing.md). Every command: [commands.md](commands.md).
