import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { openAuditLog } from '../app/organizations.ts';
import { LEAVE } from '../app/access.ts';
import { ADMIN_NAME } from '../app/auth.ts';
import { type Ctx, openPage } from '../app/ui.ts';

/**
 * An organisation's audit log, for BEH-IAM-24 ("Every change to identity, access or sign-in writes an audit event naming
 * who or what made it, with before and after; an import writes one event per row grouped by its job, a bulk assignment
 * one event with a count"): audit.direct.e2e.ts reads My Organization's, audit.msp.e2e.ts a client's of the test's own.
 * The log is the organisation module's: "Organization actions" → "View audit log", newest first, ten rows at a time with
 * "Load more", each row's time written like "12/1/2026, 12:32:37 PM" (1 Dec 2026). The rows seen that day showed who,
 * what and when ("msp admin Org-suspended · Organization"), and no from, to or reason: the words of an IAM entry have
 * not been seen, so the agent says which kind each entry is and copies what it shows, and code decides.
 */
type Agent = TestFixtures['agent'];

const ENTRY = z.object({
  who: z.string(),
  what: z.string(),
  about: z.string(),
  from: z.string(),
  to: z.string(),
  job: z.string(),
  details: z.string(),
  count: z.number().nullable(),
  at: z.string(),
  kind: z.enum(['grant', 'edit', 'import', 'clash', 'other']),
});
export type AuditEntry = z.infer<typeof ENTRY>;

const READ = 'every entry the audit log shows, each part exactly as written: who did it; what was done; the person or record it is about (an email or a name), empty when it names none; the value before the change (from) and the value after it (to), each empty when the entry shows none; the import job, batch or request it belongs to, empty when it names none; every other text of the entry, such as a role\'s name or a number; the number the entry writes as how many people or records it covers (a count written on the screen, not one you work out from names it lists), null when it writes no such number; its time written as YYYY-MM-DDTHH:MM:SS in the time the screen shows; and its kind: "grant" when it records a role being given to people, "edit" when it records a role or a person being changed, "import" when it records a person brought in by an import, "clash" when it records a field whose label another field already has (a label clash), "other" for anything else';

async function readOpenLog(agent: Agent, close: string): Promise<AuditEntry[]> {
  const { entries } = await agent.extract(READ, { schema: z.object({ entries: z.array(ENTRY) }) });
  await agent.act(close);
  return entries;
}

const OPEN_MY_LOG = 'open "My Organization" from the left navigation, open its "Organization actions" menu and choose "View audit log". The log lists the newest entries first: press "Load more" until it shows an entry older than {since}, or until it is no longer offered, and stop';
const CLOSE_MY_LOG = 'close the audit log and stop when the My Organization page is shown';
const openMyLog = (agent: Agent, since: number) => agent.act(OPEN_MY_LOG, { params: { since: unique(new Date(since).toLocaleString('en-US')) } });

/** My Organization's audit log (a direct customer), from `since` (ms) on. */
export async function myOrganizationAudit(agent: Agent, since: number): Promise<AuditEntry[]> {
  await openMyLog(agent, since);
  const entries = await readOpenLog(agent, CLOSE_MY_LOG);
  return entries.filter((entry) => new Date(entry.at).getTime() >= since);
}

const STEP = z.object({ about: z.string(), what: z.string(), at: z.string(), kind: z.enum(['disable', 'enable', 'delete', 'other']) });
export type LifecycleEntry = z.infer<typeof STEP>;

/**
 * My Organization's audit log (the MSP's own organisation on the MSP tenant, the one organisation on a direct one),
 * from `since` (ms) on, in the order the log shows it (newest first): who each entry is about, what was done, when,
 * and whether it records a person disabled, a person deleted, or something else. For the order of EX-IAM-12.1's
 * "disabled first" in a bulk delete. The words of a disable or a delete entry have not been seen: the agent says which
 * kind each is, and code decides the order.
 */
export async function lifecycleEntries(agent: Agent, since: number): Promise<LifecycleEntry[]> {
  await openMyLog(agent, since);
  const { entries } = await agent.extract('every entry the audit log shows, in the order shown: the person it is about (an email or a name, exactly as written; empty when it names none); what was done, exactly as written; its time written as YYYY-MM-DDTHH:MM:SS in the time the screen shows; and its kind: "disable" when it records a person being disabled (switched off), "enable" when it records a person being enabled (switched back on), "delete" when it records a person being deleted, "other" for anything else', {
    schema: z.object({ entries: z.array(STEP) }),
  });
  await agent.act(CLOSE_MY_LOG);
  return entries.filter((entry) => new Date(entry.at).getTime() >= since);
}

/**
 * BEH-IAM-12 "deleting an active person disables them first", in a log read by lifecycleEntries (newest first): the
 * person's delete is there, and of the entries older than it that switch them off or on, the nearest is a disable, at a
 * time not later than the delete. An earlier disable that an enable then undid does not count.
 */
export function expectDisabledBeforeDeleted(log: readonly LifecycleEntry[], isPerson: (about: string) => boolean, person: string) {
  const shown = log.map((e) => `${e.about}: ${e.what} (${e.at}, ${e.kind})`).join(' | ');
  const theirs = log.filter((e) => isPerson(e.about));
  const deletedAt = theirs.findIndex((e) => e.kind === 'delete');
  expect(deletedAt, `the log has ${person}'s delete: ${shown}`).toBeGreaterThanOrEqual(0);
  const before = theirs.slice(deletedAt + 1).find((e) => e.kind === 'disable' || e.kind === 'enable');
  expect(before?.kind, `${person} was disabled before the delete, not after it: ${shown}`).toBe('disable');
  expect(new Date(before?.at ?? NaN).getTime(), `${person}'s disable is not later than their delete`).toBeLessThanOrEqual(new Date(theirs[deletedAt].at).getTime());
}

/** A client's whole audit log (an MSP's client of the test's own), from `since` (ms) on. */
export async function clientAudit(agent: Agent, client: string, since: number): Promise<AuditEntry[]> {
  await openAuditLog(agent, client);
  const entries = await readOpenLog(agent, 'close the audit log and stop when the organization\'s page is shown');
  return entries.filter((entry) => new Date(entry.at).getTime() >= since);
}

/** The whole text of an entry, lower-cased, for code to find names in. */
export const said = (e: AuditEntry) => `${e.what} ${e.about} ${e.from} ${e.to} ${e.job} ${e.details}`.toLowerCase();
/** Every entry, one line each, for a failure's message. */
export const listed = (entries: readonly AuditEntry[]) => entries.map((e) => `${e.who}: ${e.what} ${e.about} [${e.from} → ${e.to}] ${e.job} ${e.details} count=${e.count} (${e.at}, ${e.kind})`).join(' | ');
/** The moment a test starts, less two minutes for the server's clock. */
export const startedAt = () => Date.now() - 2 * 60_000;

/** A role's description, changed and read on the role itself (the words of client.msp.e2e.ts's edit, 1 Dec 2026). */
export const EDIT_DESCRIPTION = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role, change its description to exactly {text} and change nothing else, save once, and stop when the role shows the saved description';

/** Two people given one role together, in one action, from the Users list's selection. The bar's words have not been seen. */
export const BULK_GIVE = LEAVE + 'open "Users" from the left navigation and select exactly these two people, and nobody else: {emails}. Search the list for each whole email in turn and tick that person, keeping the people already ticked. Then, from the bar that appears for selected people, give them both the role {role} together, in one action, with no end date. Confirm once if asked, and stop when the app says the role was given';

/**
 * Two saves of one role that each change two things of it, its name and its description, in one edit: "nothing is left
 * half-changed" is read as the role showing exactly the last save's pair. The role is found by the start of its name
 * ({role}), which each new name keeps.
 */
export const EDIT_NAME_AND_DESCRIPTION = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open the one role whose name begins with {role}, and change two things of it in one edit, saved once: its name to exactly {name} and its description to exactly {text}. Change nothing else, and stop when the role shows the saved name and description';
/**
 * Two saves of one role that overlap, by the admin in two tabs of one browser (BEH-IAM-24 "when two admins save the same
 * record, the last save wins, nothing is left half-changed"): the first tab opens the role's edit and types its pair
 * without saving; a second tab opens the console, `inSecond` (if given) puts it in the right organisation, and it saves
 * the other pair; then the first tab, its form still the one opened before that save, saves its pair: the last save.
 * Ends on the first tab. Two people signed in at once cannot be driven this way: the tabs share one login.
 */
export async function overlappingSaves(fx: Ctx, agent: Agent, role: string, last: { name: string; description: string }, other: { name: string; description: string }, inSecond?: () => Promise<void>) {
  const first = fx.browser.tabs().find((tab) => tab.isActive())!;
  await agent.act(START_EDIT_NAME_AND_DESCRIPTION, { params: { role: unique(role), name: unique(last.name), text: unique(last.description) } });
  await fx.browser.newTab();
  await openPage(fx, '/');
  await inSecond?.();
  await agent.act(EDIT_NAME_AND_DESCRIPTION, { params: { role: unique(role), name: unique(other.name), text: unique(other.description) } });
  await first.activate();
  await agent.act('on this edit of the role, which was opened before another tab saved the role, without reloading or opening another page, save once, and stop when the page answers the save');
}
const START_EDIT_NAME_AND_DESCRIPTION = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open the one role whose name begins with {role}, and start one edit of it: change its name to exactly {name} and its description to exactly {text}, and change nothing else. Do not save: stop with both changes typed and the edit still open';
export const NAME_AND_DESCRIPTION = z.object({ name: z.string(), description: z.string() });
export const READ_NAME_AND_DESCRIPTION = 'the name and the description of the role now open, each exactly as written';

/** A person's phone number set by the admin, from the Users list, in the organisation the console works in. */
export const SET_PHONE = LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, edit their details, set their phone number to {phone}, leave every other field as it is, the empty ones included, save once, and stop when the profile shows the saved details';
/** The two phone numbers a test sets in turn, so that the second change has a before. */
export const PHONES = ['02079460177', '02079460178'] as const;
const digits = (text: string) => text.replace(/\D/g, '');

/**
 * BEH-IAM-24 for identity and sign-in, read in `entries` (the test's own, since it began): one entry by the admin for
 * each phone number set in turn on `person`, the second with the first as its before; one for `domain` added (after:
 * it; before: not it) and one for it removed (before: it; after: not it).
 */
export function expectIdentityAndSignIn(entries: readonly AuditEntry[], person: string, domain: string) {
  const shown = listed(entries);
  const about = entries.filter((e) => said(e).includes(person));
  const [first, second] = PHONES.map((phone) => about.filter((e) => digits(e.to).includes(phone)));
  expect(first, `one entry for the phone number first set: ${shown}`).toHaveLength(1);
  expect(first[0]?.who, 'who set it').toContain(ADMIN_NAME);
  expect(second, `one entry for the phone number changed: ${shown}`).toHaveLength(1);
  expect(second[0]?.who, 'who changed it').toContain(ADMIN_NAME);
  expect(digits(second[0]?.from ?? ''), `before: the number it replaced: ${shown}`).toContain(PHONES[0]);
  const lower = (text: string) => text.toLowerCase();
  const added = entries.filter((e) => lower(e.to).includes(domain) && !lower(e.from).includes(domain));
  expect(added, `one entry for the allowed domain added, with it after and not before: ${shown}`).toHaveLength(1);
  expect(added[0]?.who, 'who added it').toContain(ADMIN_NAME);
  const removed = entries.filter((e) => lower(e.from).includes(domain) && !lower(e.to).includes(domain));
  expect(removed, `one entry for the allowed domain removed, with it before and not after: ${shown}`).toHaveLength(1);
  expect(removed[0]?.who, 'who removed it').toContain(ADMIN_NAME);
}

/** BEH-IAM-24 "naming who or what made it", for an import's row: the admin who imported, or the import itself. */
export const madeTheRow = (e: AuditEntry) => e.who.includes(ADMIN_NAME) || /import/i.test(e.who) || (e.job.trim() !== '' && e.who.includes(e.job.trim()));

/**
 * BEH-IAM-24 "with before and after", on a bulk assignment's entry: after, the role is held; before, it was not (as a
 * single assignment's entry is read).
 */
export function expectGrantChange(entry: AuditEntry | undefined, role: string, shown: string) {
  expect(entry?.to.toLowerCase(), `after: the role is held: ${shown}`).toContain(role.toLowerCase());
  expect(entry?.from.toLowerCase(), `before: the role was not held: ${shown}`).not.toContain(role.toLowerCase());
}

/**
 * BEH-IAM-24 "with before and after", on an import row's entry for a new person: the after names the person brought in
 * (their email or the last name the file gave them), the before does not, since they did not exist.
 */
export function expectRowChange(entry: AuditEntry | undefined, person: { email: string; last: string }, shown: string) {
  const names = (text = '') => text.toLowerCase().includes(person.email.toLowerCase()) || text.toLowerCase().includes(person.last.toLowerCase());
  expect(names(entry?.to), `after: ${person.email} brought in: ${shown}`).toBe(true);
  expect(names(entry?.from), `before: no ${person.email} yet: ${shown}`).toBe(false);
}

/** BEH-IAM-24 "both saves are audited", for `overlappingSaves`: one entry by the admin for each save, found by its after. */
export function expectBothSaves(edits: readonly AuditEntry[], saves: readonly { description: string }[]) {
  for (const save of saves) {
    const theirs = edits.filter((e) => e.who.includes(ADMIN_NAME) && e.to.toLowerCase().includes(save.description.toLowerCase()));
    expect(theirs, `one entry for the save of "${save.description}": ${listed(edits)}`).toHaveLength(1);
  }
}
