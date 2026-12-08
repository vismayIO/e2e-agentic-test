import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { parseCsv } from '../../lib/csv.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, signIn } from '../app/auth.ts';
import type { Ctx } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { LEAVE } from '../app/access.ts';

/**
 * Inviting and importing people, for the provisioning files (provisioning*.e2e.ts).
 *
 * Import files are written by the test under tmp/iam-import/ (gitignored for these files). Not under .e2e/: the
 * runner refuses to upload a file under a hidden directory (e2e docs, reference/agent → upload).
 */
type Agent = TestFixtures['agent'];
type Browser = Ctx['browser'];

const PEOPLE = z.object({ people: z.array(z.object({ email: z.string(), name: z.string(), status: z.string() })) });

/**
 * The Users list keeps its last search. On 27 Nov 2026 "search the list for {email}" with another address still in
 * "Search users" was taken as done, and the list read was of the other person (run 2). Told to "empty the box and
 * type", the agent saw the earlier address in the box at its first look and reported the step failed without acting
 * (run 7). So the instruction says that an earlier search may be there and is what this step replaces.
 */
export const SEARCH_USERS = 'open "Users" from the left navigation. The "Search users" box may still hold an earlier search: that is expected, and replacing it is this step. Clear the box, type {search} in it, and stop when the list shows the result of the search for {search}';

/** The Users row of one person, read by the agent and picked by code; `undefined` when the list does not show them. */
export async function personRow(agent: Agent, email: string) {
  await agent.act(SEARCH_USERS, { params: { search: unique(email) } });
  const { people } = await agent.extract('the email, the name and the status of every person in the Users table, each exactly as written; an empty list when none is shown', { schema: PEOPLE });
  return people.find((person) => person.email.trim().toLowerCase() === email);
}

/** Every email the Users list shows for a search, lower-cased by code. */
export async function emailsFound(agent: Agent, search: string) {
  await agent.act(SEARCH_USERS, { params: { search: unique(search) } });
  return (await namesShown(agent, 'the email of every person in the Users table')).map((email) => email.trim().toLowerCase());
}

/** The allowed domains My Organization lists, read by the agent and lower-cased by code. */
export async function allowedDomains(agent: Agent) {
  await agent.act('open "My Organization" from the left navigation and stop when its "Allowed domains" are shown; change nothing');
  const { set, domains } = await agent.extract('whether this organization has allowed domains set (false when the page says they are not set), and every allowed domain it lists, each exactly as written', {
    schema: z.object({ set: z.boolean(), domains: z.array(z.string()) }),
  });
  return set ? domains.map((domain) => domain.trim().toLowerCase()) : [];
}

/**
 * The words of the organisation module's own step that adds an allowed domain ("open the \"Allowed domains\" section,
 * add the allowed domain {domain}, save it once, and stop when the allowed domains list it", 1 Dec 2026, on a client's
 * Settings tab), here on My Organization's.
 */
const ADD_DOMAIN = 'open "My Organization" from the left navigation, open its "Settings" tab and its "Allowed domains" section, add the allowed domain {domain}, save it once, and stop when the allowed domains list it';
const REMOVE_DOMAIN = 'open "My Organization" from the left navigation, open its "Settings" tab and its "Allowed domains" section, remove the allowed domain {domain} and no other, save once if the section asks for it, confirming once if asked, and stop when the section lists the domains that are left';

/**
 * Runs `check` while My Organization's allowed domains hold the test's own `domain` (`iam-e2e-…`), then removes that
 * domain by its name, whatever the check found, and reads the list back: it must be what it was before. The suite
 * adds a domain of its own rather than relying on one a person set: on 1 Dec 2026 neither tenant had any
 * ("Allowed domains, not set"). The tests that call this are tagged `alone` (provisioning.e2e.ts, audit.direct.e2e.ts),
 * so that no two of them, and not "with no allowed domains …", change or read the list at the same time.
 */
export async function withAllowedDomain(agent: Agent, domain: string, check: () => Promise<void>) {
  const before = await allowedDomains(agent);
  // Only a domain of the test's own is added and removed: one already listed belongs to the tenant's people.
  expect(before, 'the domain is not on the list yet: it is the test\'s own').not.toContain(domain);
  await thenRemove(async () => {
    await agent.act(ADD_DOMAIN, { params: { domain: unique(domain) } });
    expect(await allowedDomains(agent), 'the test\'s own domain is on the allowed domains').toContain(domain);
    await check();
  }, async () => {
    if ((await allowedDomains(agent)).includes(domain)) await agent.act(REMOVE_DOMAIN, { params: { domain: unique(domain) } });
    expect(await allowedDomains(agent), 'the allowed domains are as they were').toEqual(before);
  });
}

const ENTRIES = z.object({ entries: z.array(z.object({ who: z.string(), what: z.string(), about: z.string(), details: z.string(), at: z.string(), outside: z.boolean() })) });
export type AuditEntry = z.infer<typeof ENTRIES>['entries'][number];

/**
 * My Organization's audit log, from `since` (ms) on: the words of provisioning.direct.e2e.ts's audit test (1 Dec 2026:
 * "Organization actions" → "View audit log", newest first, ten at a time with "Load more", each time written like
 * "12/1/2026, 12:32:37 PM"). The words of an entry about addresses outside the allowed domains have not been seen (the
 * invite form says "This override is recorded in the audit log", 23 Nov 2026): the agent says whether an entry records
 * that override, and code finds the run's own by whom and by when.
 */
export async function auditEntriesSince(agent: Agent, since: number): Promise<AuditEntry[]> {
  await agent.act('open "My Organization" from the left navigation, open its "Organization actions" menu and choose "View audit log". The log lists the newest entries first: press "Load more" until it shows an entry older than {since}, or until it is no longer offered, and stop', {
    params: { since: unique(new Date(since).toLocaleString('en-US')) },
  });
  const { entries } = await agent.extract('every entry the audit log shows: who did it, exactly as written; what was done, exactly as written; the person or record it is about (an email or a name), exactly as written, empty when it names none; every other text of the entry, such as the addresses it names; its time written as YYYY-MM-DDTHH:MM:SS in the time the screen shows; and whether it records that people outside the allowed domains were allowed in (the override of the allowed domains) (true or false)', { schema: ENTRIES });
  await agent.act('close the audit log and stop when the My Organization page is shown');
  return entries.filter((entry) => new Date(entry.at).getTime() >= since);
}

/** The entries of `entries` that record the override of the allowed domains for `email`, made by `who`. */
export const overrideFor = (entries: readonly AuditEntry[], email: string, who: string) =>
  entries.filter((e) => e.outside && `${e.about} ${e.details} ${e.what}`.toLowerCase().includes(email.toLowerCase()) && e.who.toLowerCase().includes(who.toLowerCase()));

/** An invite whose right result is that nothing is sent: it fills the form and stops, so a refusal is not the agent's failure. */
export const INVITE_NOT_ALLOWED = 'open "Users" from the left navigation and start inviting people by email addresses, not by a file. Type these addresses, separated by commas: {emails}. Do not allow addresses outside the allowed domains. Try once to send the invitations and stop at whatever the form shows next; if they cannot be sent, stop there. Send nothing else';

export const CLOSE_INVITE = 'close the invite form without sending anything and stop when the Users list is shown';

/**
 * Where an import starts: "Invite users" → "Import users" (27 Nov 2026). "Invitations & imports" only lists earlier
 * imports and their results; started from there, the agent found no way to upload and stopped (27 Nov 2026), and on
 * 1 Dec 2026 a step that began "if the Users page shows a message about an earlier import" opened it by itself. So the
 * button is named, and the other one is named as the wrong one.
 * An earlier import's "Import of <file> is complete: …" stays on the Users page. On a re-upload of the same file the
 * agent took that message for this step's result and did nothing (27 Nov 2026, run 7), and the wait after it would
 * pass on it too. So the step dismisses it first.
 */
export const START_IMPORT = 'open "Users" from the left navigation. If the Users page shows a message about an earlier import, it is not this step\'s: press its "Dismiss" first. Then press the button "Invite users" (not "Invitations & imports") and choose "Import users"';
export const OPEN_IMPORT = `${START_IMPORT}, and upload there the file whose path, exactly as given, is {file}`;

/** The mapping step, for a file of the columns first_name, last_name, email (and `more`), plus a "note" column that no field takes. */
export const importStart = (more = '') =>
  `${OPEN_IMPORT}. On the step that maps the file's columns to fields, map first_name, last_name and email to the first name, last name and email fields${more}, and leave every other column unmapped.`;

/**
 * The end is the Users list, which the screen shows: "the import has been started" is said only by a toast that goes
 * away, and on 27 Nov 2026 (run 5) the agent, not seeing it, went on into "Invitations & imports" and failed there.
 */
export const IMPORT_END = 'press "Finish" once, and stop when the import form has closed and the Users list is shown again';
/** SIT-IAM-10 step 5: "allows the two contractors' outside addresses". These test inboxes are outside the allowed domains. */
export const allowingOutside = (start: string) => `${start} The addresses are test inboxes made for this run: allow users outside the allowed domains for this import, ${IMPORT_END}`;

/**
 * A file a test uploads only to look at the column mapping, and then cancels. On 1 Dec 2026 such a cancelled import
 * stayed "Processing" with 0 rows received on the Imports tab for more than 40 minutes (it read "Failed" later), and
 * every later test waited for it. Its name ends with this, so that the wait before an upload passes it by.
 */
export const MAPPING_ONLY = '-mapping-only';

/**
 * The app runs ONE import per organisation at a time. On 27 Nov 2026 (run 7) two tests uploaded at once in the two
 * workers, and the second was refused at "Upload" with "an import is already in progress for the organization". A
 * known bug that fails that way counts as passed, with nothing checked.
 * So every upload first waits, on the Imports tab of "Invitations & imports", until no import there is still
 * running: another worker's, or an earlier test's job still finishing. That is a state the app shows, waited for as
 * long as an import itself is given (120 s). If the app still answers "an import is already in progress" after this
 * wait, two uploads started at the same moment: that is a collision between tests, not the bug a test is marked
 * with. Read its trace.
 */
/** What the wait before an upload may take: every importing test's time limit has this on top of its own steps. */
export const UPLOAD_WAIT = 2 * 60_000;

export async function noImportRunning(agent: Agent) {
  await agent.act('open "Users" from the left navigation, press "Invitations & imports", open its "Imports" tab, and stop when that tab is shown');
  await agent.waitFor(`no import listed on the Imports tab is still running, queued, in progress or "Processing", leaving out imports of a file whose name ends with "${MAPPING_ONLY}.csv": those were cancelled on purpose at their mapping step`, { timeout: UPLOAD_WAIT });
  await agent.act('close "Invitations & imports" and stop when the Users page is shown, with the drawer closed');
}

export async function upload(agent: Agent, instruction: string, file: string) {
  await noImportRunning(agent);
  await agent.act(instruction, { params: { file: unique(file) } });
}

const COUNTS = z.object({ invited: z.number(), updated: z.number(), notImported: z.number() });

/**
 * SIT-IAM-10 step 3: "The Users page then says: 331 invited, 12 updated, 9 not imported." Read as three numbers.
 * The wait is only for the import to be complete: the message leaves out a kind with no rows (27 Nov 2026: "Import
 * of <file> is complete: 2 users were invited and 3 rows were not imported."), so waiting for all three never held.
 */
async function importComplete(agent: Agent, file: string, wait: number) {
  await agent.waitFor('the Users page says that the import of {file} is complete', { params: { file: unique(file) }, timeout: wait });
}

const NONE_IMPORTED = /none of the file.s rows could be imported/;

/**
 * `rows`: how many rows the file has below its header, known by code. `wait`: how long the job may take (a file of
 * hundreds of rows is given more than the 120 s of a few rows). When no row is imported the message has no
 * numbers ("Import of <file> is complete: none of the file’s rows could be imported.", 27 Nov 2026): code reads its
 * words and counts every row of the file as not imported.
 */
export async function importCounts(agent: Agent, file: string, rows: number, wait = 120_000): Promise<z.infer<typeof COUNTS>> {
  await importComplete(agent, file, wait);
  // extract takes no params: the wait above has tied the message on the screen to this file
  const { message } = await agent.extract('the message that the import is complete, exactly as written', { schema: z.object({ message: z.string() }) });
  if (NONE_IMPORTED.test(message)) return { invited: 0, updated: 0, notImported: rows };
  return agent.extract('from the message that the import is complete: how many people were invited, how many were updated, and how many rows were not imported, as numbers; 0 for a kind the message does not mention', { schema: COUNTS });
}

export const quote = (cell: string) => `"${cell.replaceAll('"', '""')}"`;

/** Writes `rows` (the first is the header) to tmp/iam-import/<name>.csv; returns the project-relative path the agent uploads. */
export function writeCsv(name: string, rows: string[][]) {
  mkdirSync('tmp/iam-import', { recursive: true });
  const file = `tmp/iam-import/${name}.csv`;
  writeFileSync(file, `${rows.map((row) => row.map(quote).join(',')).join('\n')}\n`);
  return file;
}

/** The import's own columns on every tenant, plus a "note" column that no field takes. */
export const HEADER = ['first_name', 'last_name', 'email', 'note'];

/**
 * The results file of the latest import of `file`, downloaded from "Invitations & imports" → "Imports" ("the results
 * appear under Invitations & imports", the toast of a started import, 27 Nov 2026), one record per row. Its columns are
 * the uploaded file's, plus "Result: Status" ("Created" for an imported row) and "Result: Errors" (27 Nov 2026, run 7).
 */
export async function resultsFile(agent: Agent, browser: Browser, file: string) {
  const download = await browser.waitForDownload(async () => {
    await agent.act('open "Users" from the left navigation, open "Invitations & imports" and its "Imports" tab, and download the results file of the latest import of the file {file}; stop once the download has started', { params: { file: unique(file) } });
  });
  const rows = parseCsv(readFileSync(download.absolutePath, 'utf8'));
  await agent.act('close "Invitations & imports" and stop when the Users page is shown, with the drawer closed');
  return rows;
}

/** One row of a results file: its status and its reason, trimmed; and both together, for the brief's outcome words. */
export const outcome = (row: Record<string, string> | undefined) => {
  const status = row?.['Result: Status']?.trim() ?? '';
  const reason = row?.['Result: Errors']?.trim() ?? '';
  return { status, reason, said: `${status} ${reason}` };
};
/** The status of an imported row in the results file (27 Nov 2026, run 7). */
export const CREATED = 'Created';

/**
 * SIT-IAM-10 step 1: "Divya fills the sample file …". The upload step offers "Download sample CSV" (27 Nov 2026).
 * Only the sample's header is read: example rows in it could be real-looking addresses. Ends with the import form open.
 */
export async function sampleColumns(agent: Agent, browser: Browser): Promise<string[]> {
  await noImportRunning(agent);
  const sample = await browser.waitForDownload(async () => {
    await agent.act(`${START_IMPORT}, press "Download sample CSV", and stop once the download has started; leave the import form open`);
  });
  const [header = ''] = readFileSync(sample.absolutePath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  const columns = Object.keys(parseCsv(`${header}\n${header.split(',').map(() => 'x').join(',')}\n`)[0] ?? {});
  console.log(`[provisioning] the sample CSV's columns: ${JSON.stringify(columns)}`);
  return columns;
}

/**
 * The fields of the import's mapping step, as the direct tenant showed them on 1 Dec 2026: "First name", "Last name",
 * "Email address", "Role", "Department", "Site", "Phone number", each a list of the file's columns or "Don't import".
 */
export const mapTo = (column: string, field: string) => `, and ${column} to the "${field}" field`;

/** What a person's profile shows for one of their details ("Phone number", "Department", "Site"); empty when none. */
export async function detailShown(agent: Agent, email: string, detail: string): Promise<string> {
  await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, and stop when the profile is shown; change nothing', { params: { email: unique(email) } });
  return (await agent.extract(`the ${detail} this person's profile shows, exactly as written; empty when it shows none`, { schema: z.object({ value: z.string() }) })).value.trim();
}

/**
 * User fields (brief: custom fields, `user_attribute.manage`) for SIT-IAM-10 step 6, "see only the fields they owe":
 * one that the person must fill in and may edit, and one that is required but filled by admins only. The page that
 * defines them has not been seen in a trace (the organisation module's "Organization attributes" is another page,
 * for organizations): the steps say what is to be done. Run by a person given the permission (`fields-admin`).
 */
export const DEFINE_FIELDS = 'you are signed in as {email}. Open the page of the console where fields of people (user fields, user attributes) are defined, not the attributes of organizations, and define two text fields there. The first is named {owed}: required, and filled in by each person themselves (people may edit it). The second is named {admins}: required, and filled in by admins only (people may not edit it).{scope} Save each once, and stop when both are listed';
/** Many fields, each required and filled in by each person themselves (`manyFieldsAskedAfterImport`). */
export const DEFINE_OWED = 'you are signed in as {email}. Open the page of the console where fields of people (user fields, user attributes) are defined, not the attributes of organizations, and define one text field for each of these names, named exactly as given: {names}. Each of them is required, and filled in by each person themselves (people may edit it).{scope} Save each once, and stop when all of them are listed';
export const REMOVE_OWED = 'you are signed in as {email}. Open the page of the console where fields of people (user fields, user attributes) are defined; delete each of the fields {names} that is listed, and no other, confirming each once and typing the word a dialog asks for if it asks for one; stop when the list of fields is shown';
/**
 * BEH-IAM-27 "Text an admin writes into a field definition", besides its label: the field's form is filled in and left
 * open by `start` (its params in `params`); then the label of every other input of the form into which an admin types
 * words of their own is read, `text` is typed into each, and the field is saved. Returns those labels (an empty list
 * when the form has no such input: the label is then the only text of a definition).
 */
export async function defineWithFreeText(agent: Agent, start: string, params: Record<string, ReturnType<typeof unique>>, text: string): Promise<string[]> {
  await agent.act(start, { params });
  const { inputs } = await agent.extract('the label of every input of the field form now open, other than the field\'s name or label, into which an admin types words of their own (such as a description, help text or placeholder), each exactly as written; not a switch, a checkbox, a choice from a list or a list of organizations; an empty list when there is none', {
    schema: z.object({ inputs: z.array(z.string()) }),
  });
  console.log(`[fields] the field form's inputs of free text besides the name: ${JSON.stringify(inputs)}`);
  if (inputs.length) await agent.act('in the field form now open, type exactly {text} into each of these inputs, replacing what they hold: {inputs}. Type it into no other input, change nothing else, and stop: save nothing yet', { params: { text: unique(text), inputs: unique(inputs.join('; ')) } });
  await agent.act('save the field form now open once, and stop when the list of fields lists the field');
  return inputs;
}

/**
 * The texts the settings of `field` show that begin with `prefix`, each exactly as written, on the field's own page,
 * and whether markup ran there (an image, or an alert); the page is closed after.
 */
export async function freeTextShown(agent: Agent, field: string, prefix: string): Promise<{ texts: string[]; ran: boolean }> {
  await agent.act(LEAVE + 'open "User attributes" from the left navigation, open the field {field} to see its settings, and stop when they are shown; change nothing', { params: { field: unique(field) } });
  const { texts } = await agent.extract('every text an admin wrote that the field\'s settings now shown hold or show, other than its name (a description, help text, placeholder or the like), each exactly as written, character for character; an empty list when there is none', {
    schema: z.object({ texts: z.array(z.string()) }),
  });
  const { ran } = await agent.extract('whether the field\'s settings now shown show an image or a broken-image icon where text is written, or an alert, a dialog or a popup message that nothing here asked for', { schema: z.object({ ran: z.boolean() }) });
  await agent.act('close the field without changing anything, and stop when the User attributes list is shown');
  return { texts: texts.filter((text) => text.startsWith(prefix)), ran };
}

/** On the MSP: the two fields reach the MSP organisation alone, never every client by default. */
export const MSP_ORG_ONLY = ' Apply each of them only to the MSP organization you are signed in to, not to any client organization and not to all client organizations.';
export const REMOVE_FIELDS = 'you are signed in as {email}. Open the page of the console where fields of people (user fields, user attributes) are defined; delete the fields {owed} and {admins} if they are listed, and no other, confirming each once and typing the word a dialog asks for if it asks for one; stop when the list of fields is shown';
/** The fields a person signed in for the first time is asked to fill in, wherever the console asks them. */
export const fieldsAsked = (agent: Agent) => namesShown(agent, 'the label of every field the page now asks this signed-in person to fill in about themselves, including a first name and a last name if they are asked');

/**
 * SIT-IAM-10 step 6: "The 331 invitees sign in, skip the name page because the file carried their names, and see only
 * the fields they owe." `fieldsAdmin` (a test person given the permission to manage user fields until tomorrow) defines
 * the two fields (on the MSP with `scope: MSP_ORG_ONLY`); the admin imports `file` (one new person, `person`, with their names); the person signs in. Returns
 * every field the person is then asked for, on every details page (each skipped in turn), and whether the console then
 * opened, the person still signed in. The caller removes the fields (`removeFields`), whatever was found.
 */
export async function fieldsAskedAfterImport(fx: Ctx, agent: Agent, t: { fieldsAdmin: string; owed: string; admins: string; person: string; file: string; scope?: string }) {
  await fx.app.clearState();
  await signIn(fx, t.fieldsAdmin);
  await agent.act(DEFINE_FIELDS.replace('{scope}', t.scope ?? ''), { params: { email: unique(t.fieldsAdmin), owed: unique(t.owed), admins: unique(t.admins) } });
  const { pages, consoleOpened } = await pagesAskedAfterImport(fx, agent, t.person, t.file, 6);
  return { asked: [...new Set(pages.flat())], consoleOpened };
}

/**
 * The admin imports `file` (one new person, `person`, with their names) and the person signs in. Every details page is
 * read, then skipped with nothing filled in: each required user field may add a page of its own (auth.ts), so a field
 * asked only on a later page is read too. Up to `most` pages; returns the fields each page asked for, in order, and
 * whether the console then opened, the person still signed in.
 */
async function pagesAskedAfterImport(fx: Ctx, agent: Agent, person: string, file: string, most: number) {
  await adminSignIn(fx);
  await upload(agent, allowingOutside(importStart()), file);
  expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 1, updated: 0, notImported: 0 });
  await fx.app.clearState();
  await signIn(fx, person);
  await agent.waitFor('the person is signed in: the console, or a page asking them for details about themselves, is shown');
  const pages: string[][] = [];
  let page = { details: true };
  for (let at = 0; at < most && page.details; at++) {
    page = await agent.extract('whether this page asks the signed-in person for details about themselves as part of their sign-in (true), or the console has opened (false)', { schema: z.object({ details: z.boolean() }) });
    if (!page.details) break;
    pages.push(await fieldsAsked(agent));
    await agent.act('skip this page without filling anything in, and stop on the page that follows');
  }
  return { pages, consoleOpened: !page.details };
}

/**
 * BEH-IAM-26 "every other required field is asked a few at a time": `owed`, many required fields each person fills in
 * about themselves, defined by `fieldsAdmin` (a test person given the permission to manage user fields until tomorrow;
 * on the MSP with `scope: MSP_ORG_ONLY`). Then as `pagesAskedAfterImport`, with a page for each field at most. The caller
 * removes the fields (`removeOwedFields`), whatever was found.
 */
export async function manyFieldsAskedAfterImport(fx: Ctx, agent: Agent, t: { fieldsAdmin: string; owed: string[]; person: string; file: string; scope?: string }) {
  await fx.app.clearState();
  await signIn(fx, t.fieldsAdmin);
  await agent.act(DEFINE_OWED.replace('{scope}', t.scope ?? ''), { params: { email: unique(t.fieldsAdmin), names: unique(t.owed.join(', ')) } });
  const { pages, consoleOpened } = await pagesAskedAfterImport(fx, agent, t.person, t.file, t.owed.length + 2);
  // SIT-IAM-13 step 4: an owed field is asked "on the details pages or in one dismissible line": once the console has
  // opened, the fields its line about missing details asks for are one more place they are asked
  const line = consoleOpened ? await namesShown(agent, 'the name of every field of the person\'s own details that a line, banner or notice of the console now shown asks them to fill in (on 1 Dec 2026 one read "Complete your profile · Your phone is still missing."); an empty list when no such line is shown') : [];
  return { pages: [...pages, line], consoleOpened };
}

/**
 * BEH-IAM-26 "asked a few at a time", read on `pages` (the fields each details page asked for, and last the console's
 * line about missing details): of `owed`, at least one is asked, and no page, nor the line, asks for all of them. How
 * many "a few" is, the brief does not say.
 */
export function expectAFewAtATime(pages: string[][], owed: string[]) {
  const ours = pages.map((labels) => owed.filter((name) => labels.some((label) => label.includes(name))));
  expect(ours.flat().length, `an owed field is asked: ${JSON.stringify(pages)}`).toBeGreaterThan(0);
  expect(ours.filter((asked) => asked.length === owed.length), `no page asks for all ${owed.length} at once: ${JSON.stringify(pages)}`).toEqual([]);
}

/** The fields of `manyFieldsAskedAfterImport` removed by the person who defined them; ends signed in as the admin. */
export async function removeOwedFields(fx: Ctx, agent: Agent, t: { fieldsAdmin: string; owed: string[] }) {
  await fx.app.clearState();
  await signIn(fx, t.fieldsAdmin);
  await agent.act(REMOVE_OWED, { params: { email: unique(t.fieldsAdmin), names: unique(t.owed.join(', ')) } });
  await adminSignIn(fx);
}

/** The two user fields of `fieldsAskedAfterImport` removed by the person who defined them; ends signed in as the admin. */
export async function removeFields(fx: Ctx, agent: Agent, t: { fieldsAdmin: string; owed: string; admins: string }) {
  await fx.app.clearState();
  await signIn(fx, t.fieldsAdmin);
  await agent.act(REMOVE_FIELDS, { params: { email: unique(t.fieldsAdmin), owed: unique(t.owed), admins: unique(t.admins) } });
  await adminSignIn(fx);
}

/** A department and a site of the test's own on My Organization's "Sites & Departments" tab (the organisation module's words, 1 Dec 2026). */
export const ADD_DEPARTMENT_AND_SITE = 'open "My Organization" from the left navigation and its "Sites & Departments" tab, add a department named {department} at the top level and save it once, then add a site named {site} and save it once, and stop when the tab lists both';
export const REMOVE_DEPARTMENT_AND_SITE = 'open "My Organization" from the left navigation and its "Sites & Departments" tab; if the site {site} is listed, delete that site and no other with "Delete site" from its row\'s menu, and if the department {department} is listed, delete that department and no other, confirming each once if asked; stop when the tab lists neither';
