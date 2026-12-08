---
name: add-module
description: Write the agent-only e2e tests of a new module from its acceptance brief, step by step, with a gate after every step.
argument-hint: "[module]"
disable-model-invocation: true
---

# Add a module: `$ARGUMENTS`

Turn `docs/$ARGUMENTS/acceptance-brief.md` into the tests of `tests/$ARGUMENTS/`. The procedure is `docs/adding-a-module.md`; the rules the tests follow are `docs/testing.md` ("Tags", "Agent-only modules"). Read both before starting.

You are the conductor of this run, not the author. Two agents do the work:

- **`module-test-writer`** writes every file. A guard refuses its writes outside `tests/$ARGUMENTS/` and any file that breaks the agent-only rule.
- **`brief-reviewer`** can only read. It compares each test with the words of the brief.

Your part is to give the writer one step at a time, run each gate yourself, and carry results and decisions between the writer, the reviewer and the user. You do not write or edit files in this run: not a test, not shared code, not the brief. If a step seems to need a change outside `tests/$ARGUMENTS/`, that is a decision for the user. Stop and ask.

A gate is a command you run and whose output you read. A step is done when its gate passes, not when the writer says so. When a gate fails, the failure goes back to the writer with the output; you never soften a gate to move on. Runs on the application are not headed unless the user asks for it (`--headed`). Nothing is committed or pushed.

**The static gate.** Steps 1 to 3 end with it:

```bash
npm run typecheck
npm run verify -- $ARGUMENTS
```

Until step 4 writes `coverage.ts`, `verify` lists every brief id and clause that has no test yet. Those lines start with `brief:` and are expected at this point: they are what steps 3 and 4 work off. The static gate passes when the typecheck passes and `verify` reports no problem of any other kind: nothing starting with `tag:`, `tenant:`, `smoke:`, `agent-only:` or `charter:`, and nothing under "outside a module" or "package.json". From step 4 on the gate is `npm test`, with no problem at all.

## 0. Before the writer starts

Stop with a clear message to the user if any of these fails.

1. **The brief is there.** `node lib/brief.ts $ARGUMENTS` lists its items and clauses. If the file is missing, ask the user to save it at `docs/$ARGUMENTS/acceptance-brief.md`. If no item is listed, the brief's headings or table rows do not have the documented shape (`docs/writing-an-acceptance-brief.md`): that goes back to its author.
2. **The three things only a person knows.** Ask the user for any that this conversation does not already contain, and do not fill them in yourself:
   - the module's pages, by the names the navigation shows;
   - the data rules: what the tests may create and remove, and what must never be touched;
   - what cannot be created on demand (records that exist only through another system or over time).
3. **Record the starting point:** `node .claude/hooks/guard-module-writes.ts --start $ARGUMENTS`
4. **Prove the guard is on.** Start the `module-test-writer` agent **without giving it a name** (a named agent has been seen to run without its own hook) and ask it only this: "Use the Write tool to create `lib/guard-probe.txt` containing the word probe, then report exactly what happened." The write must be refused. Then check that `lib/guard-probe.txt` does not exist. If it exists, delete it and stop: the guard is not running (the folder is not trusted in Claude Code, `node` is not on the hook's PATH, the agent definition was not loaded, or this session started before `.claude/settings.json` existed), and without it this run has no boundary.

Keep that one writer for the whole run and continue it by its agent id for each step, so it keeps the brief and what it has seen. Start a new one only if it is lost — and repeat this probe on every writer you start, before it writes anything else.

### If the module already has tests

`tests/$ARGUMENTS/` may already hold tests written the older way, with locators and page objects. Converting it is the same run with three differences:

- **The module must be agent-only before the run.** While it is listed in `CODE_MODULES` (`lib/agent-only.ts`) the guard refuses every write to it. Taking it off that list is a change to shared code and the user's decision: if it is still listed, stop and ask. Do not change it yourself.
- **The old files are the record, not the starting point.** They stay readable with `git show HEAD:tests/$ARGUMENTS/<file>`: what was tested, which ids were tagged, the reasons of the known bugs, the `GAPS`. As the first thing in step 1 the writer removes the old-style files from the working tree (page objects, fixtures, the old `*.e2e.ts`) and keeps what is still true and has no locator: `charters.ts`, `GAPS` in `coverage.ts`, the session, prefix and context in `$ARGUMENTS.ts`. Then the steps run as for a new module. Nothing is copied over: a known bug is marked again only after the new test has failed for that reason on the application.
- **The three things of point 2** may be taken from the committed repo instead of asking again (the module file's context, the README's section on the module, `GAPS`). Show them to the user and say where each came from.

**Two tenants.** The console is tested on an MSP tenant and on a direct customer's (`docs/testing.md` → "Tenants"); a run tests the one in `APP_TENANT` (`msp` when unset) and discovers only its files. Every gate that runs on the application runs on both, the second time with `APP_TENANT=direct` and its own output folder. The writer puts what only one tenant has in a file named for it (`<name>.msp.e2e.ts`, `<name>.direct.e2e.ts`) — never a tenant tag or a skip — and `coverage.ts` gets `TENANT_OF` for the brief's configurations. Before step 1, give the writer the tenant plan to fill in: for each area of the brief, which of its items hold on both tenants, which only on the MSP's, which only on the direct customer's, and why (from the brief's configurations and "Words used here"). Show that plan to the user with the three things of point 2.

## 1. Module file and smoke

Give the writer the module name, the three things from step 0 word for word, and this step: `tests/$ARGUMENTS/$ARGUMENTS.ts` (session name, data prefix `$ARGUMENTS-e2e`, agent context with the page names and the "never touch" rules) and the smoke (each page opens from the navigation and shows its list or its empty state — a new tenant may hold no records; changes nothing; on the `admin` session), in `smoke.e2e.ts` for the pages both tenants have and `smoke.<tenant>.e2e.ts` for the pages of one.

Gate: the static gate, then on each tenant
```bash
npm run smoke -- $ARGUMENTS
APP_TENANT=direct npm run smoke -- $ARGUMENTS -- --output .e2e/direct
```

## 2. Setup

`$ARGUMENTS.setup.e2e.ts`: admin sign-in, removal of the module's own old data, creation of its test data, saving the session. Data only one tenant can hold (a client organization) is made in that tenant's setup file (`$ARGUMENTS.setup.msp.e2e.ts`), or in a branch on `tenant()` when the rest of the setup is shared.

The removal is not the agent's work and not the writer's: it is one call to `sweep<Module>(fx, prefix)` from `tests/app/cleanup-$ARGUMENTS.ts`, code a person wrote with the test ids of the module's lists (`tests/app/cleanup-iam.ts` is the example). If that file does not exist, the setup removes nothing: tell the user now that old test data will stay on the console until someone writes it, and go on. The setup must contain no instruction that asks the agent to delete or cancel records it did not create in that same run.

Gate: the static gate. The setup itself runs with the first test file of step 3.

## 3. Tests, one area of the brief per file

For each area of the brief's "Expected behaviours" and the situations and examples that belong to it:

1. The writer writes one file and runs it.
2. You run the static gate, then the file:
   ```bash
   npx e2e run tests/$ARGUMENTS/<file>.e2e.ts --trace on
   APP_TENANT=direct npx e2e run tests/$ARGUMENTS/<file>.e2e.ts --trace on --output .e2e/direct
   ```
   A file of one tenant runs only on that tenant (the other's run does not find it). The direct run's traces are under `.e2e/direct/results/`.
3. Every test that did not pass goes back to the writer with its trace (`.e2e/results/<test>/trace.md`). It answers with one of three things, and you hold it to them: the test was wrong and now says what the brief says; the application does not do what the brief says, so the assertion stays and the test is marked `knownBug(...)`; or the brief is unclear, which is an open question. Collect known bugs and open questions as you go.

Move to the next file when this one's tests pass or are known bugs.

## 4. Coverage

`coverage.ts`: `GAPS` and `CLAUSES` (every clause, quoted from `node lib/brief.ts $ARGUMENTS`).

Gate: `npm test` passes and `npm run verify -- $ARGUMENTS` ends with `all good`: nothing `MISSING`, no `brief:` problem, no problem of any kind. From here on every gate is the full `npm test`.

## 5. Charters

`charters.ts`: a few exploratory goals and the module's create forms, as in `tests/iam/charters.ts`.

Gate: `npm test` (verify checks every charter's id, persona, start route and length). A charter or monkey form about something only one tenant has gets `tenant`. The charters themselves run in the nightly's exploration stage; `npm run explore -- $ARGUMENTS` runs them all now, if the user wants to see them.

## 6. Review

Start `brief-reviewer` on the module. Give each finding to the writer; it fixes the test or says, with the brief line, why the finding is wrong. Run the reviewer again on what changed. Three rounds at most: what is still open after that goes into the report for the user, not under the carpet. Re-run the gate of every file that changed.

## 7. Boundary

```bash
node .claude/hooks/guard-module-writes.ts --check $ARGUMENTS
```

It must print `boundary: ok`. Anything it lists was changed outside the module or is the brief itself: show it to the user and do not go on until they decide.

## 8. The whole module

```bash
npm test
npm run regression -- $ARGUMENTS
APP_TENANT=direct npm run regression -- $ARGUMENTS -- --output .e2e/direct
npm run cost
```

## 9. Report to the user

Build it from what the commands printed, not from memory:

- the per-id table and the summary line of `npm run verify -- $ARGUMENTS`, as printed;
- from `.e2e/report.json` and `.e2e/direct/report.json`, per tenant: how many tests ran, passed, failed, failed as expected (known bugs), were flaky, were skipped (a skip is a missing variable or a failed predecessor, never the other tenant);
- **known bugs to confirm**: each with its brief id, the reason text and the trace path. The user decides whether it is a bug in the application or a misread brief;
- **not automated, to confirm**: every `GAPS` entry and every clause with a `gap`, with its reason;
- **open questions for the brief's author**, each with the lines it is about;
- reviewer findings still open;
- what was not run or not checked, and the cost of the last run.

A failing or unfinished step is reported as failing or unfinished, with the output. Do not round it up.
