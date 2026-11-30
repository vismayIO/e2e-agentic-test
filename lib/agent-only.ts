import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

/**
 * Agent-only modules (docs/testing.md → "Agent-only modules"): a module's tests name nothing of the page's
 * markup — no test id, no HTML tag, no selector, no locator. Actions are `agent.act`, checks are `agent.assert`,
 * `agent.waitFor` and `agent.extract` + a code `expect` on the value that was read.
 *
 * Every module is agent-only except the ones listed here:
 *   app — the console kit (sign-in, saved sessions, cleanup): shared code, written with locators on purpose
 * `npm run verify` applies the rule to every other module, and the write guard of the module-writing agent
 * (.claude/hooks/guard-module-writes.ts) refuses a file that breaks it.
 */
export const CODE_MODULES: readonly string[] = ['app'];

export const agentOnly = (module: string): boolean => !CODE_MODULES.includes(module);

/** What an agent-only module's files must not contain, and what to do instead. The patterns are code-shaped, so prose in an instruction does not match. */
const BANNED: readonly { pattern: RegExp; instead: string }[] = [
  { pattern: /\bgetBy[A-Z]\w*\s*\(|\.locator\s*\(|\bscreen\.[A-Za-z_$]/, instead: 'a locator — act with agent.act, check with agent.assert / agent.waitFor / agent.extract' },
  { pattern: /querySelector|getElementBy|\.evaluate\s*\(|\bxpath\b/i, instead: 'DOM access — the test may only use what the agent sees on the screen' },
  { pattern: /data-test(id)?\b|\[data-[a-z-]+|\baria-[a-z]+=/i, instead: 'a static id or attribute of the markup — describe the control by the words a user sees' },
  { pattern: /<\/?(div|span|button|input|select|textarea|table|tr|td|th|ul|ol|li|a|form|label|h[1-6]|p|section|main|nav|header|footer)\b[^>]*>/i, instead: 'an HTML tag — describe the control by the words a user sees' },
  { pattern: /\bsetTimeout\s*\(|\bsleep\s*\(|waitForTimeout/, instead: 'a fixed wait — wait for a state with agent.waitFor' },
  { pattern: /\.skip\s*\(|\bskip\s*:\s*(true|['"`])/, instead: 'an unconditional skip — a test is skipped only on a missing environment variable (`skip: !VALUE && \'reason\'`); a brief id that cannot be automated goes into coverage.ts' },
  { pattern: /\.only\s*\(|\bonly\s*:\s*true/, instead: '`only` — it hides every other test' },
  { pattern: /\bretries\s*:\s*[1-9]/, instead: 'more retries — a test that needs retries to pass is not fixed; find the cause (`retries: 0` on a one-way state change is fine)' },
  { pattern: /\bfail\s*:\s*['"`]/, instead: 'a hand-written `fail` — a known bug is always `knownBug(reason, ...tags)` from lib/suites.ts' },
];

/** The lines of `text` that break the agent-only rule: `line 12: <what> — <the line>`. Empty when clean. */
export function violations(text: string): string[] {
  return text.split('\n').flatMap((line, i) => BANNED
    .filter(({ pattern }) => pattern.test(line))
    .map(({ instead }) => `line ${i + 1}: ${instead} — \`${line.trim().slice(0, 120)}\``));
}

// Self-check: node lib/agent-only.ts
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const clean = [
    "await agent.act('open \"Tickets\" from the left navigation and stop when that page is shown');",
    "await agent.assert('the list shows the ticket \"Printer offline\" with status Open; the screen. shows no error');",
    "const { names } = await agent.extract('every ticket title in the list', { schema: NAMES });",
    "test('the import must fail: nothing is saved', { tags: ['BEH-TICKETS-04', 'P1'], skip: !TICKETS_QUEUE && 'TICKETS_QUEUE is not set' }, async ({ agent }) => {});",
    'export const test = base.extend<{ queue: string }>({});',
    "await adminSignIn({ app, browser, screen });",
    "describe('a deleted ticket', { mode: 'serial', retries: 0 }, () => {});",
  ].join('\n');
  assert.deepEqual(violations(clean), []);
  const dirty = [
    "await screen.getByTestId('create-ticket').tap();",
    "await screen\n  .getByRole('button', 'Save').tap();",
    "await agent.act('click the element with data-testid \"save\"');",
    "await agent.act('press the <button> in the dialog');",
    'await new Promise((r) => setTimeout(r, 5000));',
    "test.skip('later', async () => {});",
    "test('x', { skip: 'flaky' }, async () => {});",
    "test('x', { retries: 3 }, async () => {});",
    "test('x', { fail: 'known', tags: ['P1'] }, async () => {});",
    "const n = await browser.evaluate(() => document.querySelectorAll('tr').length);",
  ];
  for (const line of dirty) assert.notDeepEqual(violations(line), [], line);
  assert.equal(agentOnly('tickets'), true);
  assert.equal(agentOnly('app'), false);
  console.log('agent-only ok');
}
