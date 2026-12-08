import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Reads an acceptance brief (docs/<module>/acceptance-brief.md, format: docs/writing-an-acceptance-brief.md).
 *
 * An item is defined by a `### <id> …` heading or by a table row whose first cell is the id (`| <id> | … |`);
 * id = <KIND>-<CODE>-<n>[.<n>] (SIT-IAM-01, EX-IAM-07.2); CODE is the module folder name in upper case, or one of
 * the codes ID_CODES gives the module (organisation: OM, IEI). `CFG-…-A` ends in a letter and is not an item.
 *
 * The clauses of an item are the sentences a test can check, word for word as the brief has them:
 *   situation — each numbered step of "The story", the "Success looks like" sentence, each "Watch for" entry
 *               (they are separated by `;`)
 *   behaviour — the "expected behaviour" cell of its row
 *   example   — its "Then" line
 */
export interface BriefItem { id: string; clauses: string[] }

/**
 * How a clause is accounted for: the title of the test (tagged with the item's id) that checks it; the titles of the
 * tests that check it together; or why no test can. `gap` next to `tests` names the part of the clause no test can
 * check, and why — the clause then counts as partly covered.
 */
export type ClauseCover = { test: string } | { tests: readonly string[]; gap?: string } | { gap: string };
/** `CLAUSES` in tests/<module>/coverage.ts: item id → clause, quoted from the brief → cover. */
export type ClauseMap = Readonly<Record<string, Readonly<Record<string, ClauseCover>>>>;

/** The test titles a cover names (none for a reason alone). */
export const coverTitles = (cover: ClauseCover): readonly string[] => ('test' in cover ? [cover.test] : 'tests' in cover ? cover.tests : []);

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** A module whose brief keeps the product's own module codes instead of its folder name. */
const ID_CODES: Readonly<Record<string, readonly string[]>> = { organisation: ['OM', 'IEI'] };
export const idCodes = (module: string): readonly string[] => ID_CODES[module] ?? [module.toUpperCase()];

export function parseBrief(text: string, module: string): BriefItem[] {
  const id = `[A-Z]+-(?:${idCodes(module).join('|')})-\\d+(?:\\.\\d+)?`;
  const heading = new RegExp(`^### (${id})(?= |$)`);
  const row = new RegExp(`^\\| (${id}) \\|([^|]*)\\|`);
  const items = new Map<string, BriefItem>();
  const item = (key: string) => items.get(key) ?? items.set(key, { id: key, clauses: [] }).get(key)!;
  let open: BriefItem | undefined;
  for (const line of text.split('\n')) {
    const cells = line.match(row);
    if (cells) {
      item(cells[1]).clauses.push(oneLine(cells[2]));
    } else if (line.startsWith('#')) {
      const m = line.match(heading);
      open = m ? item(m[1]) : undefined;
    } else if (open) {
      const one = line.match(/^\d+\. (.+)$/) ?? line.match(/^\*\*Success looks like:\*\* (.+)$/) ?? line.match(/^- \*\*Then\*\* (.+)$/);
      const watch = line.match(/^\*\*Watch for:\*\* (.+)$/);
      if (one) open.clauses.push(oneLine(one[1]));
      if (watch) open.clauses.push(...watch[1].split(';').map((w) => oneLine(w).replace(/\.$/, '')).filter(Boolean));
    }
  }
  return [...items.values()].map((i) => ({ ...i, clauses: i.clauses.filter(Boolean) }));
}

/**
 * The configurations of a brief (`CFG-<CODE>-<letter>`, part 5): every id that heads a `### ` section or a table
 * row. Each is a kind of customer set-up, so it belongs to one kind of tenant (`TENANT_OF` in coverage.ts).
 */
export function parseConfigs(text: string, module: string): string[] {
  const cfg = new RegExp(`^(?:### |\\| )(CFG-(?:${idCodes(module).join('|')})-[A-Z])(?= |$)`, 'gm');
  return [...new Set([...text.matchAll(cfg)].map((m) => m[1]))];
}

/**
 * The configurations each situation runs under: the CFG ids on its "Where:" line (up to the next `·`), such as
 * `Where: CFG-IAM-C, CFG-IAM-B` or `Where: CFG-IAM-B; variant CFG-IAM-C`. Situations without one are absent.
 */
export function situationConfigs(text: string, module: string): Map<string, string[]> {
  const codes = idCodes(module).join('|');
  const heading = new RegExp(`^### (SIT-(?:${codes})-\\d+)(?= |$)`);
  const cfg = new RegExp(`CFG-(?:${codes})-[A-Z]\\b`, 'g');
  const where = new Map<string, string[]>();
  let open: string | undefined;
  for (const line of text.split('\n')) {
    if (line.startsWith('#')) open = line.match(heading)?.[1];
    else if (open && !where.has(open) && /Where:/.test(line)) where.set(open, [...new Set(line.split('Where:')[1].split('·')[0].match(cfg) ?? [])]);
  }
  return where;
}

/**
 * Brief → test traceability at clause level. Every clause of every item is in `clauses` with a test or a reason —
 * except an item that is in `gaps` and has no test at all (the whole item cannot be automated). A key of
 * `clauses` must be a clause of the brief, word for word: requirements are quoted, never rewritten.
 * `titles(id)` = the titles of the tests tagged with that id.
 */
export function clauseProblems(items: readonly BriefItem[], gaps: Readonly<Record<string, string>>, clauses: ClauseMap, titles: (id: string) => readonly string[]): string[] {
  const known = new Set(items.map((i) => i.id));
  return [
    ...Object.keys(clauses).filter((id) => !known.has(id)).map((id) => `${id} is in CLAUSES and not in the brief`),
    ...items.flatMap(({ id, clauses: wanted }) => {
      const given = clauses[id] ?? {};
      const tests = titles(id);
      const wholeGap = gaps[id] !== undefined && !tests.length;
      return [
        ...(wholeGap ? [] : wanted.filter((c) => !(c in given)).map((c) => `${id}: no test and no reason in CLAUSES for "${c}"`)),
        ...Object.entries(given).flatMap(([clause, cover]) => [
          ...(wanted.includes(clause) ? [] : [`${id}: CLAUSES quotes "${clause}", which the brief does not say in these words`]),
          ...coverTitles(cover).filter((t) => !tests.includes(t)).map((t) => `${id}: CLAUSES names the test "${t}", and no test tagged ${id} has that title`),
          ...('tests' in cover && !cover.tests.length ? [`${id}: CLAUSES gives "${clause}" an empty list of tests`] : []),
          ...('gap' in cover && !cover.gap?.trim() ? [`${id}: the reason for "${clause}" is empty`] : []),
        ]),
      ];
    }),
  ];
}

// node lib/brief.ts <module>   the items and clauses of that module's brief, as JSON — copy clauses from here, never retype them
// node lib/brief.ts            self-check
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2]) {
  const module = process.argv[2];
  const items = parseBrief(readFileSync(`docs/${module}/acceptance-brief.md`, 'utf8'), module);
  console.log(JSON.stringify(Object.fromEntries(items.map((i) => [i.id, i.clauses])), null, 2));
  console.error(`${items.length} items, ${items.reduce((n, i) => n + i.clauses.length, 0)} clauses`);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const brief = [
    '## 1. Situations (1)',
    '### SIT-TICKETS-01 — "A customer emailed us."',
    '**The story:**',
    '',
    '1. An email arrives and becomes a ticket.',
    '2. Asha assigns it to  the Network team.',
    '',
    '**Success looks like:** the ticket is with the right team.',
    '**Watch for:** the ticket in two queues at once; the move missing from the history.',
    '**Related behaviours:** BEH-TICKETS-01.',
    '## 2. Expected behaviours (1)',
    '1. not a clause: no item is open here',
    '| id | expected behaviour | priority | why it matters |',
    '|---|---|---|---|',
    '| BEH-TICKETS-01 | A ticket is in exactly one queue. | P0 | Two teams work one ticket. |',
    '### EX-TICKETS-01.1 — BEH-TICKETS-01: a moved ticket leaves the old queue',
    '- **Given** a ticket in Inbox',
    '- **When** Asha assigns it',
    '- **Then** Inbox no longer lists it.',
    '| CFG-TICKETS-A | Single team | one queue |',
  ].join('\n');
  const items = parseBrief(brief, 'tickets');
  assert.deepEqual(items, [
    { id: 'SIT-TICKETS-01', clauses: ['An email arrives and becomes a ticket.', 'Asha assigns it to the Network team.', 'the ticket is with the right team.', 'the ticket in two queues at once', 'the move missing from the history'] },
    { id: 'BEH-TICKETS-01', clauses: ['A ticket is in exactly one queue.'] },
    { id: 'EX-TICKETS-01.1', clauses: ['Inbox no longer lists it.'] },
  ]);
  const titles = (id: string) => (id === 'BEH-TICKETS-01' ? ['a ticket is in one queue'] : []);
  assert.deepEqual(clauseProblems(items, { 'SIT-TICKETS-01': 'needs a mailbox' }, {
    'BEH-TICKETS-01': { 'A ticket is in exactly one queue.': { test: 'a ticket is in one queue' } },
    'EX-TICKETS-01.1': { 'Inbox no longer lists it.': { gap: 'needs two queues' } },
  }, titles), []);
  // an id that is not in the brief (1), a situation with no entry at all (5 clauses), a rewritten quote
  // (the original unaccounted + the quote + its unknown test = 3), an empty reason (1)
  assert.equal(clauseProblems(items, {}, {
    'BEH-TICKETS-01': { 'A ticket is in one queue.': { test: 'no such test' } },
    'EX-TICKETS-01.1': { 'Inbox no longer lists it.': { gap: ' ' } },
    'BEH-TICKETS-09': {},
  }, titles).length, 1 + 5 + 3 + 1);
  // several tests for one clause, with the part none checks: fine; an unknown one among them and an empty list are not
  const several = { 'BEH-TICKETS-01': { 'A ticket is in exactly one queue.': { tests: ['a ticket is in one queue'], gap: 'two queues at once need two mailboxes' } } };
  assert.deepEqual(clauseProblems(items, { 'SIT-TICKETS-01': 'x', 'EX-TICKETS-01.1': 'x' }, several, titles), []);
  assert.equal(clauseProblems(items, { 'SIT-TICKETS-01': 'x', 'EX-TICKETS-01.1': 'x' }, {
    'BEH-TICKETS-01': { 'A ticket is in exactly one queue.': { tests: ['a ticket is in one queue', 'no such test'] } },
  }, titles).length, 1);
  assert.equal(clauseProblems(items, { 'SIT-TICKETS-01': 'x', 'EX-TICKETS-01.1': 'x' }, {
    'BEH-TICKETS-01': { 'A ticket is in exactly one queue.': { tests: [] } },
  }, titles).length, 1);
  assert.deepEqual(parseConfigs(brief, 'tickets'), ['CFG-TICKETS-A']);
  const where = situationConfigs([
    '### SIT-TICKETS-01 — "one"', '**Who:** Asha  ·  Where: CFG-TICKETS-A  ·  Journeys: T-1',
    '### SIT-TICKETS-02 — "two"', '**Who:** Ravi  ·  Where: CFG-TICKETS-B; variant CFG-TICKETS-C  ·  Journeys: CFG-TICKETS-D',
    '### BEH-TICKETS-01 — not a situation', 'Where: CFG-TICKETS-A',
  ].join('\n'), 'tickets');
  assert.deepEqual([...where], [['SIT-TICKETS-01', ['CFG-TICKETS-A']], ['SIT-TICKETS-02', ['CFG-TICKETS-B', 'CFG-TICKETS-C']]]);
  console.log('brief ok');
}
