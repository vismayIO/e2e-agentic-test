/**
 * Write guard and boundary check for the agent that writes a module's tests (.claude/agents/module-test-writer.md,
 * started by /add-module).
 *
 *   node .claude/hooks/guard-module-writes.ts                    PreToolUse hook on Write / Edit: the tool call is on
 *                                                                stdin; exit 2 refuses it and the reason goes to the agent
 *   node .claude/hooks/guard-module-writes.ts --start <module>   before the agent starts: record the brief's hash and
 *                                                                every file that is already changed
 *   node .claude/hooks/guard-module-writes.ts --check <module>   after it: every file changed since --start is inside
 *                                                                the module's boundary, and the brief is untouched
 *
 * The hook is registered twice, on purpose: in the agent's own definition and in .claude/settings.json. The second
 * one runs for every Write / Edit in this repo and acts only when the call comes from the writing agent
 * (`agent_type`), so the guard does not depend on how that agent was started; everyone else's writes pass through.
 *
 * Boundary: tests/<module>/** of an agent-only module, and the three files that list environment variables.
 * A file under tests/<module>/ must also keep the agent-only rule (lib/agent-only.ts).
 * The hook sees Write and Edit only; a file changed through the shell is caught by --check and by `npm run verify`.
 * Any error in here refuses the write (exit 2): a guard that fails open is not a guard.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { agentOnly, violations } from '../../lib/agent-only.ts';

const ROOT = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
/** The `name` of .claude/agents/module-test-writer.md — the only agent the write guard applies to. */
const WRITER = 'module-test-writer';
/** A module's new environment variables are listed here (docs/adding-a-module.md) — the only files outside its folder. */
const ENV_FILES: readonly string[] = ['.env.example', '.github/workflows/nightly.yml', 'azure-pipelines.yml'];
const briefOf = (module: string) => `docs/${module}/acceptance-brief.md`;
const stateOf = (module: string) => `.e2e/add-module/${module}.json`;

interface State { brief: string; changed: Record<string, string | null> }

const sha = (file: string): string | null => (existsSync(resolve(ROOT, file)) ? createHash('sha256').update(readFileSync(resolve(ROOT, file))).digest('hex') : null);

/** Every file git sees as changed or new (ignored files are not listed), with its content hash. */
function changedFiles(): Record<string, string | null> {
  const out = execFileSync('git', ['status', '--porcelain', '-uall'], { cwd: ROOT, encoding: 'utf8' });
  return Object.fromEntries(out.split('\n').filter(Boolean).map((line) => {
    const file = line.slice(3).split(' -> ').at(-1)!;
    return [file, sha(file)];
  }));
}

/** Why `file` (relative to the repo) may not be written with `text`; undefined when it may. `only` = the one module of this run. */
function refusal(file: string, text: string, only?: string): string | undefined {
  if (ENV_FILES.includes(file)) return undefined;
  const module = file.match(/^tests\/([^/]+)\/.+/)?.[1];
  if (!module || file.split('/').includes('..')) {
    return `${file} is outside the boundary. This agent writes only tests/<module>/** and the environment-variable lists (${ENV_FILES.join(', ')}). The brief, docs/, lib/, scripts/, the config files and .claude/ are not yours to change: if the task seems to need it, stop and report what is missing.`;
  }
  if (!agentOnly(module)) return `tests/${module}/ is shared or existing code, not this agent's module. If it lacks something you need, stop and report it.`;
  if (only && module !== only) return `tests/${module}/ is another module; this run is for tests/${only}/.`;
  const broken = violations(text);
  return broken.length ? `${file} breaks the agent-only rule (lib/agent-only.ts):\n  ${broken.join('\n  ')}` : undefined;
}

function start(module: string): void {
  if (!existsSync(resolve(ROOT, briefOf(module)))) throw new Error(`${briefOf(module)} does not exist — save the brief there first`);
  const state: State = { brief: sha(briefOf(module))!, changed: changedFiles() };
  mkdirSync(resolve(ROOT, dirname(stateOf(module))), { recursive: true });
  writeFileSync(resolve(ROOT, stateOf(module)), JSON.stringify(state, null, 2));
  console.log(`boundary: recorded ${briefOf(module)} and ${Object.keys(state.changed).length} file(s) that were already changed`);
}

function check(module: string): number {
  if (!existsSync(resolve(ROOT, stateOf(module)))) throw new Error(`no record for "${module}" — run --start ${module} before the agent`);
  const before = JSON.parse(readFileSync(resolve(ROOT, stateOf(module)), 'utf8')) as State;
  const problems = [
    ...(sha(briefOf(module)) === before.brief ? [] : [`${briefOf(module)} was changed — the brief is its author's; restore it`]),
    ...Object.entries(changedFiles())
      .filter(([file, hash]) => before.changed[file] !== hash && !file.startsWith('.e2e/') && file !== briefOf(module))
      .map(([file]) => refusal(file, existsSync(resolve(ROOT, file)) ? readFileSync(resolve(ROOT, file), 'utf8') : '', module))
      .filter((r): r is string => r !== undefined),
  ];
  console.log(problems.length ? `boundary: ${problems.length} problem(s)\n  ${problems.join('\n  ')}` : `boundary: ok — only tests/${module}/ and the environment-variable lists changed, the brief is untouched`);
  return problems.length ? 1 : 0;
}

function hook(): number {
  const call = JSON.parse(readFileSync(0, 'utf8')) as { agent_type?: string; tool_input?: { file_path?: string; content?: string; new_string?: string } };
  if (call.agent_type !== WRITER) return 0; // the main conversation and every other agent: not this guard's business
  const path = call.tool_input?.file_path;
  if (!path) throw new Error('the tool call has no file_path');
  const reason = refusal(relative(ROOT, resolve(ROOT, path)), call.tool_input?.content ?? call.tool_input?.new_string ?? '');
  if (reason) console.error(reason);
  return reason ? 2 : 0;
}

const [mode, module] = process.argv.slice(2);
try {
  if (mode === undefined) process.exitCode = hook();
  else if (mode === '--start' && module) start(module);
  else if (mode === '--check' && module) process.exitCode = check(module);
  else throw new Error('usage: guard-module-writes.ts [--start <module> | --check <module>]');
} catch (err) {
  console.error(`guard: ${(err as Error).message}`);
  process.exitCode = 2;
}
