import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { parseCsv } from '../../lib/csv.ts';
import { knownBug, onlyOn } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, signIn } from '../app/auth.ts';
import { openPage } from '../app/ui.ts';
import { DISABLED_STATUS, IAM_CONTEXT, IAM_SCIM_USER_EMAIL, IAM_SESSION, INVITE_BY_EMAIL, iamNames, ownersProfileName, poolUser } from './iam.ts';

/**
 * Provisioning and source of truth: email invitation, allowed domains, matching an email, moving someone to
 * Manual, CSV import.
 * Brief: BEH-IAM-06, 09, 10, 11 · BEH-IAM-15 (the Invited row) · SIT-IAM-01 steps 3-4 · SIT-IAM-10 · EX-IAM-06.1 ·
 * EX-IAM-10.1
 *
 * Test addresses are Mailosaur's and outside the tenant's allowed domains (iam.ts, INVITE_BY_EMAIL), so nothing
 * reaches a real person and every invite or import of them needs the admin's choice to allow them.
 *
 * Import files are written by the test under tmp/iam-import/ (gitignored for these files). Not under .e2e/: the
 * runner refuses to upload a file under a hidden directory (e2e docs, reference/agent → upload).
 * The import's own columns are first_name, last_name, email and access_profile (this tenant is the MSP
 * organisation), plus a "note" column that no field takes: it carries cells that a spreadsheet would run as
 * formulas, to check the results file.
 */
type Agent = TestFixtures['agent'];

const data = iamNames();

const PEOPLE = z.object({ people: z.array(z.object({ email: z.string(), name: z.string(), status: z.string() })) });

/**
 * The Users list keeps its last search. On 27 Nov 2026 "search the list for {email}" with another address still in
 * "Search users" was taken as done, and the list read was of the other person (run 2). Told to "empty the box and
 * type", the agent saw the earlier address in the box at its first look and reported the step failed without acting
 * (run 7). So the instruction says that an earlier search may be there and is what this step replaces.
 */
const SEARCH_USERS = 'open "Users" from the left navigation. The "Search users" box may still hold an earlier search: that is expected, and replacing it is this step. Clear the box, type {search} in it, and stop when the list shows the result of the search for {search}';

/** The Users row of one person, read by the agent and picked by code; `undefined` when the list does not show them. */
async function userRow(agent: Agent, email: string) {
  await agent.act(SEARCH_USERS, { params: { search: unique(email) } });
  const { people } = await agent.extract('the email, the name and the status of every person in the Users table, each exactly as written; an empty list when none is shown', { schema: PEOPLE });
  return people.find((person) => person.email.trim().toLowerCase() === email);
}

/** Every email the Users list shows for a search, lower-cased by code. */
async function emailsFound(agent: Agent, search: string) {
  await agent.act(SEARCH_USERS, { params: { search: unique(search) } });
  return (await namesShown(agent, 'the email of every person in the Users table')).map((email) => email.trim().toLowerCase());
}

/** An invite whose right result is that nothing is sent: it fills the form and stops, so a refusal is not the agent's failure. */
const INVITE_NOT_ALLOWED = 'open "Users" from the left navigation and start inviting people by email addresses, not by a file. Type these addresses, separated by commas: {emails}. Do not allow addresses outside the allowed domains. Try once to send the invitations and stop at whatever the form shows next; if they cannot be sent, stop there. Send nothing else';

const CLOSE_INVITE = 'close the invite form without sending anything and stop when the Users list is shown';

/**
 * Where an import starts: "Invite users" → "Import users" (27 Nov 2026). "Invitations & imports" only lists earlier
 * imports and their results; started from there, the agent found no way to upload and stopped.
 */
/**
 * An earlier import's "Import of <file> is complete: …" stays on the Users page. On a re-upload of the same file the
 * agent took that message for this step's result and did nothing (27 Nov 2026, run 7), and the wait after it would
 * pass on it too. So the step dismisses it first.
 */
const OPEN_IMPORT = 'open "Users" from the left navigation. If the Users page shows a message about an earlier import, it is not this step\'s: press its "Dismiss" first. Then press "Invite users", choose "Import users", and upload there the file whose path, exactly as given, is {file}';
const IMPORT_START = `${OPEN_IMPORT}. On the step that maps the file's columns to fields, map first_name, last_name, email and access_profile to the first name, last name, email and access profile fields, and leave every other column unmapped.`;
/**
 * The end is the Users list, which the screen shows: "the import has been started" is said only by a toast that goes
 * away, and on 27 Nov 2026 (run 5) the agent, not seeing it, went on into "Invitations & imports" and failed there.
 */
const IMPORT_END = 'press "Finish" once, and stop when the import form has closed and the Users list is shown again';
/** SIT-IAM-10 step 2: "leaves "allow users outside the allowed domains" off". */
const IMPORT_WITHOUT_OUTSIDE = `${IMPORT_START} Leave "allow users outside the allowed domains" off, ${IMPORT_END}`;
/** SIT-IAM-10 step 5: "allows the two contractors' outside addresses". These test inboxes are outside the allowed domains. */
const IMPORT_ALLOWING_OUTSIDE = `${IMPORT_START} The addresses are test inboxes made for this run: allow users outside the allowed domains for this import, ${IMPORT_END}`;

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
const UPLOAD_WAIT = 2 * 60_000;

async function noImportRunning(agent: Agent) {
  await agent.act('open "Users" from the left navigation, press "Invitations & imports", open its "Imports" tab, and stop when that tab is shown');
  await agent.waitFor('no import listed on the Imports tab is still running, queued, in progress or "Processing"', { timeout: UPLOAD_WAIT });
  await agent.act('close "Invitations & imports" and stop when the Users page is shown');
}

async function upload(agent: Agent, instruction: string, file: string) {
  await noImportRunning(agent);
  await agent.act(instruction, { params: { file: unique(file) } });
}

const COUNTS = z.object({ invited: z.number(), updated: z.number(), notImported: z.number() });

/**
 * SIT-IAM-10 step 3: "The Users page then says: 331 invited, 12 updated, 9 not imported." Read as three numbers.
 * The wait is only for the import to be complete: the message leaves out a kind with no rows (27 Nov 2026: "Import
 * of <file> is complete: 2 users were invited and 3 rows were not imported."), so waiting for all three never held.
 */
async function importComplete(agent: Agent, file: string) {
  await agent.waitFor('the Users page says that the import of {file} is complete', { params: { file: unique(file) }, timeout: 120_000 });
}

const NONE_IMPORTED = /none of the file.s rows could be imported/;

/**
 * `rows`: how many rows the file has below its header, known by code. When no row is imported the message has no
 * numbers ("Import of <file> is complete: none of the file’s rows could be imported.", 27 Nov 2026): code reads its
 * words and counts every row of the file as not imported.
 */
async function importCounts(agent: Agent, file: string, rows: number): Promise<z.infer<typeof COUNTS>> {
  await importComplete(agent, file);
  // extract takes no params: the wait above has tied the message on the screen to this file
  const { message } = await agent.extract('the message that the import is complete, exactly as written', { schema: z.object({ message: z.string() }) });
  if (NONE_IMPORTED.test(message)) return { invited: 0, updated: 0, notImported: rows };
  return agent.extract('from the message that the import is complete: how many people were invited, how many were updated, and how many rows were not imported, as numbers; 0 for a kind the message does not mention', { schema: COUNTS });
}

const quote = (cell: string) => `"${cell.replaceAll('"', '""')}"`;

/** Writes `rows` (the first is the header) to tmp/iam-import/; returns the project-relative path the agent uploads. */
function writeCsv(label: string, rows: string[][]) {
  mkdirSync('tmp/iam-import', { recursive: true });
  const file = `tmp/iam-import/${data.name(label)}.csv`;
  writeFileSync(file, `${rows.map((row) => row.map(quote).join(',')).join('\n')}\n`);
  return file;
}

const HEADER = ['first_name', 'last_name', 'email', 'access_profile', 'note'];

/**
 * The one file of the serial group, written on first use: two new people, a duplicate of the first, and an address
 * that is not one. The note cells start with = and @: a results file that echoes them as they are would run them.
 * The existing member is in a test of its own ("an import updates an existing person …"): a known bug cannot be
 * marked inside a serial group, and its failure skipped the whole group three runs in a row (27 Nov 2026).
 * Not named "import": the agent mixed "iam-e2e-<id>-import.csv" up with the pool user "iam-e2e-<setup id>-import@…"
 * shown on the screen, and asked to upload files that do not exist (27 Nov 2026).
 */
function groupFile() {
  const fresh = data.address('new');
  const rows = [
    HEADER,
    ['E2E', `new-${data.id}`, fresh, '', '=1+1'],
    ['E2E', `second-${data.id}`, data.address('second'), '', '@SUM(1+1)'],
    ['E2E', `duplicate-${data.id}`, fresh, '', ''],
    ['E2E', `invalid-${data.id}`, 'not-an-email', '', ''],
  ];
  const file = writeCsv('hr-file', rows);
  return { file, name: basename(file), rows, fresh, at: { fresh: 1, duplicate: 3, invalid: 4 } };
}
let shared: ReturnType<typeof groupFile> | undefined;
const importFile = () => (shared ??= groupFile());

describe('IAM provisioning', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  test('an address outside the allowed domains gets a warning, and removing it clears the warning', {
    tags: ['SIT-IAM-01', 'BEH-IAM-11', 'P2'],
  }, async ({ app, browser, screen, agent }) => {
    const email = data.address('mistake');
    await openPage({ app, browser, screen }, '/');

    await agent.act('open "Users" from the left navigation, start inviting people by email addresses, not by a file, type {email} as the one address, and stop without sending anything', { params: { email: unique(email) } });
    await agent.waitFor('the invite form warns that {email} is outside the allowed domains', { params: { email: unique(email) } });

    await agent.act('remove {email} from the addresses, so that no address is left, send nothing, and stop', { params: { email: unique(email) } });
    await agent.assert('the invite form shows no warning about the allowed domains');

    await agent.act(CLOSE_INVITE);
    expect(await emailsFound(agent, email), 'the removed address was never invited').toEqual([]);
  });

  // Time limit: two invites and three readings of the Users list are more than the 3 minutes a test gets by default.
  test('people outside the allowed domains are invited by email only once the admin allows it', {
    tags: ['sanity', 'SIT-IAM-01', 'BEH-IAM-11', 'BEH-IAM-15', 'P1'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const ananya = data.address('ananya');
    const divya = data.address('divya');
    const emails = `${ananya}, ${divya}`;
    await openPage({ app, browser, screen }, '/');

    // Without the choice: nothing is sent
    await agent.act(INVITE_NOT_ALLOWED, { params: { emails: unique(emails) } });
    await agent.assert('the invite form warns that the addresses are outside the allowed domains, and it does not say that any invitation was sent');
    await agent.act(CLOSE_INVITE);
    expect(await emailsFound(agent, ananya), 'no outside address is invited without the choice').toEqual([]);
    expect(await emailsFound(agent, divya), 'no outside address is invited without the choice').toEqual([]);

    // With the choice, for this invite: both by email address only, and Invited until they sign in
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(emails) } });
    expect(await userRow(agent, ananya)).toMatchObject({ status: 'Invited' });
    expect(await userRow(agent, divya)).toMatchObject({ status: 'Invited' });
  });

  test('an email is matched however it is typed', { tags: ['BEH-IAM-09', 'P1'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const email = data.address('match');
    await openPage({ app, browser, screen }, '/');
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(email) } });
    expect(await userRow(agent, email), 'the first invitation').toMatchObject({ status: 'Invited' });

    // When: the same address, in capitals and with spaces around it
    await agent.act('start inviting people by email addresses again, not by a file, and type exactly {typed} as the one address, keeping its capital letters and the spaces before and after it. Allow addresses outside the allowed domains for this invite if the form asks, press send once, and stop at whatever the form shows next; do not send again', {
      params: { typed: unique(`  ${email.toUpperCase()}  `) },
    });
    await agent.assert('the invite form says that this address was not invited because it already belongs to someone');
    await agent.act(CLOSE_INVITE);

    // Then: one person for that address
    expect((await emailsFound(agent, email)).filter((found) => found === email), 'one person per email').toHaveLength(1);
  });

  // On a real directory-managed person: the warning is read and cancelled, never confirmed (IAM_CONTEXT).
  test('moving a directory-managed person to Manual warns that offboarding them is now the admins\' job', {
    tags: ['BEH-IAM-06', 'EX-IAM-06.1', 'P1'],
    skip: !IAM_SCIM_USER_EMAIL && 'IAM_SCIM_USER_EMAIL is not set',
  }, async ({ app, browser, screen, agent }) => {
    const SOURCE = z.object({ source: z.string() });
    const sourceShown = async () => (await agent.extract('the source of truth this profile shows for the person, exactly as written', { schema: SOURCE })).source.trim();
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email, and stop when the profile is shown', { params: { email: unique(IAM_SCIM_USER_EMAIL) } });
    const directory = await sourceShown();
    expect(directory, 'IAM_SCIM_USER_EMAIL is a directory-managed person').toMatch(/^(SCIM|LDAP)$/);

    await agent.act('start changing this person\'s source of truth to Manual and stop at the confirmation that asks about it; do not confirm it');
    await agent.assert('a confirmation says that this person will no longer be switched off by their directory, and that offboarding them is now the admins\' job');

    await agent.act('cancel that confirmation and stop when the profile is shown again');
    expect(await sourceShown(), 'cancelling leaves the person with their directory').toBe(directory);
  });

  test('an import without the outside-domain choice invites nobody outside the allowed domains', {
    tags: ['SIT-IAM-10', 'BEH-IAM-11', 'P1'],
    timeout: 5 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const file = writeCsv('outside', [HEADER, ['E2E', `outside-a-${data.id}`, data.address('outside-a'), '', ''], ['E2E', `outside-b-${data.id}`, data.address('outside-b'), '', '']]);
    await openPage({ app, browser, screen }, '/');

    await upload(agent, IMPORT_WITHOUT_OUTSIDE, file);

    // SIT-IAM-10 step 2-3: "The import runs as a job while she does other work. The Users page then says: …"
    await agent.act('open "Roles" from the left navigation and stop when the Roles page is shown');
    await agent.act('open "Users" from the left navigation and stop when the Users page is shown');
    expect(await importCounts(agent, basename(file), 2)).toEqual({ invited: 0, updated: 0, notImported: 2 });
    expect(await emailsFound(agent, data.name('outside-'))).toEqual([]);
  });

  test('the import in the MSP organisation offers an access-profile column instead of a role column', onlyOn('msp', {
    tags: ['SIT-IAM-10', 'P2'],
    timeout: 3 * 60_000 + UPLOAD_WAIT, // the default 3 minutes, plus the wait before the upload
  }), async ({ app, browser, screen, agent }) => {
    const file = writeCsv('columns', [['first_name', 'last_name', 'email', 'role', 'access_profile'], ['E2E', `columns-${data.id}`, data.address('columns'), 'Approver', '']]);
    await openPage({ app, browser, screen }, '/');

    await upload(agent, `${OPEN_IMPORT}, and go on to the step that maps the file's columns to fields. Stop there and import nothing`, file);

    const fields = await namesShown(agent, 'every field the column mapping offers to map a column of the file to');
    console.log(`[provisioning] the import's mapping fields: ${JSON.stringify(fields)}`); // which field takes a phone number is not known yet
    expect(fields.filter((field) => /access profile/i.test(field)), 'an access-profile field is offered').not.toEqual([]);
    // Any field that names a role ("Role", "Roles", "Role name"), the access-profile field left out
    expect(fields.filter((field) => /\broles?\b/i.test(field) && !/access profile/i.test(field)), 'no role field is offered').toEqual([]);

    await agent.act('cancel this import without importing anything and stop when the Users list is shown');
  });

  // Time limit: a disable, the import job, two readings of the Users list and one of a profile.
  // retries 0: it disables its pool user; a second attempt would start from a disabled person.
  test('an import updates an existing person, who stays disabled and gains the profile in the file', onlyOn('msp', {
    ...knownBug('27 Nov 2026 (run 7): a one-row file for an existing, disabled person (a new last name and an access profile) is not imported: "Import of <file> is complete: none of the file’s rows could be imported.", so the person is not updated ({ invited: 0, updated: 0, notImported: 1 })', 'SIT-IAM-10', 'BEH-IAM-10', 'EX-IAM-10.1', 'P1'),
    retries: 0,
    timeout: 8 * 60_000 + UPLOAD_WAIT,
  }), async ({ app, browser, screen, agent }) => {
    const member = poolUser('import');
    const renamed = `E2E renamed-${data.id}`;
    const file = writeCsv('member', [HEADER, ['E2E', `renamed-${data.id}`, member.email, ownersProfileName(), '']]);
    await openPage({ app, browser, screen }, '/');

    // Given: the existing member is disabled
    await agent.act('open "Users" from the left navigation, empty the "Search users" box and type {email} in it, disable the person with that email, confirm the disable, and stop when the Users list is shown again', { params: { email: unique(member.email) } });
    expect(await userRow(agent, member.email)).toMatchObject({ status: DISABLED_STATUS });

    // When
    await upload(agent, IMPORT_ALLOWING_OUTSIDE, file);

    // Then: one row, updated
    expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 0, updated: 1, notImported: 0 });
    // "updates their details": the detail is the last name, the one the file plainly carries for this person (Points to
    // note give a phone number as an example; the import's phone field has not been seen in a trace).
    // Under the new name, still disabled and not invited again
    expect(await userRow(agent, member.email)).toEqual({ email: member.email, name: renamed, status: DISABLED_STATUS });
    // And holding the access profile in their row
    await agent.act('open the profile of the person with the email {email} from the Users list now shown, show the access profiles this person holds, and stop when they are shown', { params: { email: unique(member.email) } });
    expect(await namesShown(agent, 'the name of every access profile this person holds')).toContain(ownersProfileName());
  });

  // BEH-IAM-06: "An account has one source of truth at a time, the organisation's admins (Manual) or one directory".
  // Read-only, on named pool users that no test changes the source of: the "Source of truth" column of the Users list
  // (27 Nov 2026: "Manual" in that column). Each person's list row is read on its own, so a row that shows two
  // sources, or none, fails.
  test('each test person shows exactly one source of truth', { tags: ['BEH-IAM-06', 'P2'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const SOURCES = z.object({ people: z.array(z.object({ email: z.string(), sources: z.array(z.string()) })) });
    await openPage({ app, browser, screen }, '/');
    for (const label of ['shared', 'sessions', 'sa-owner'] as const) {
      const { email } = poolUser(label);
      await agent.act(SEARCH_USERS, { params: { search: unique(email) } });
      const { people } = await agent.extract('for every person in the Users table: their email, and every source of truth their row shows in the "Source of truth" column, each exactly as written; an empty list of sources when the column is empty', { schema: SOURCES });
      const row = people.find((person) => person.email.trim().toLowerCase() === email);
      expect(row, `${label} is listed`).toBeDefined();
      expect(row?.sources.map((source) => source.trim()), `${label} has exactly one source of truth`).toEqual([expect.stringMatching(/^(Manual|SCIM|LDAP)$/)]);
    }
  });

  // BEH-IAM-09: "never joined on a name". Two rows with one name and two new addresses: two people, nobody updated.
  test('an import never joins people on a name: one name with two emails is two people', {
    tags: ['BEH-IAM-09', 'SIT-IAM-10', 'P1'],
    timeout: 5 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const first = data.address('twin-a');
    const second = data.address('twin-b');
    const file = writeCsv('twins', [HEADER, ['E2E', `twin-${data.id}`, first, '', ''], ['E2E', `twin-${data.id}`, second, '', '']]);
    await openPage({ app, browser, screen }, '/');

    await upload(agent, IMPORT_ALLOWING_OUTSIDE, file);

    expect(await importCounts(agent, basename(file), 2)).toEqual({ invited: 2, updated: 0, notImported: 0 });
    expect(await userRow(agent, first), 'the first address is a person').toMatchObject({ email: first });
    expect(await userRow(agent, second), 'the second address is another person').toMatchObject({ email: second });
  });

  /**
   * BEH-IAM-10: "adds the role or profile in the file; it never removes access" · SIT-IAM-10 step 4: "the role in her
   * row is added to the roles she already had". The person holds the setup's owners profile; the test makes a second
   * profile (in the words the setup used on 27 Nov 2026), and the file carries only that second one.
   * Not marked: it has not run. An existing person's row was not imported in "an import updates an existing person …"
   * (run 7); if this fails at the counts the same way, it is that bug, with no profile left out of the file.
   * retries 0: it gives its pool user a profile and renames them.
   */
  test('an import adds the profile in the file to the ones the person holds and removes none', onlyOn('msp', {
    tags: ['SIT-IAM-10', 'BEH-IAM-10', 'P1'],
    retries: 0,
    timeout: 10 * 60_000 + UPLOAD_WAIT,
  }), async ({ app, browser, screen, agent }) => {
    const person = poolUser('import-holder');
    const held = ownersProfileName();
    const extra = data.name('extra');
    await openPage({ app, browser, screen }, '/');

    // Given: the person holds the owners profile, and a second profile exists that they do not hold
    await agent.act('open "Access profiles" from the left navigation, open the access profile {profile}, and give it directly, with no end date, to exactly this one person: {name} (email {email}). Give it to nobody else, and stop when that person is listed among the people who hold the profile', {
      params: { profile: unique(held), name: unique(person.name), email: unique(person.email) },
    });
    expect(await namesShown(agent, 'the name of every person who holds this access profile directly')).toContain(person.name);
    await agent.act('open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role "Approver" for the MSP owner organization. In the form, choose "Approver" in the list of roles and close that list before you choose the organization; choose "MSP owner organization" and close that list too, then create the profile once. Stop when the profile has been created', {
      params: { profile: unique(extra) },
    });

    // When: a row for the person, under a new last name, that carries only the second profile
    const file = writeCsv('holder', [HEADER, ['E2E', `kept-${data.id}`, person.email, extra, '']]);
    await upload(agent, IMPORT_ALLOWING_OUTSIDE, file);

    // Then: updated, and holding both profiles
    expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 0, updated: 1, notImported: 0 });
    expect(await userRow(agent, person.email)).toMatchObject({ name: `E2E kept-${data.id}` });
    await agent.act('open the profile of the person with the email {email} from the Users list now shown, show the access profiles this person holds, and stop when they are shown', { params: { email: unique(person.email) } });
    expect(await namesShown(agent, 'the name of every access profile this person holds')).toEqual(expect.arrayContaining([held, extra]));
  });

  /**
   * SIT-IAM-10 step 1: "Divya fills the sample file …". The upload step offers "Download sample CSV" (27 Nov 2026).
   * Only the sample's header is kept: example rows in it could be real-looking addresses. Code finds the first name,
   * last name and email columns in it by their names; the step's rules say the CSV "must include the columns: First
   * name, Last name, Email address".
   */
  test('the sample CSV, filled in, imports its people', {
    tags: ['SIT-IAM-10', 'P2'],
    timeout: 5 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await noImportRunning(agent);

    const sample = await browser.waitForDownload(async () => {
      await agent.act('If the Users page shows a message about an earlier import, it is not this step\'s: press its "Dismiss" first. Then press "Invite users", choose "Import users", press "Download sample CSV", and stop once the download has started; leave the import form open');
    });
    const [header = ''] = readFileSync(sample.absolutePath, 'utf8').replace(/^﻿/, '').split(/\r?\n/);
    const columns = Object.keys(parseCsv(`${header}\n${header.split(',').map(() => 'x').join(',')}\n`)[0] ?? {});
    console.log(`[provisioning] the sample CSV's columns: ${JSON.stringify(columns)}`);
    const at = (name: RegExp) => columns.findIndex((column) => name.test(column));
    const where = { first: at(/first/i), last: at(/last/i), email: at(/e-?mail/i) };
    expect(Object.values(where).filter((index) => index < 0), 'the sample has a first name, a last name and an email column').toEqual([]);

    const email = data.address('sample');
    const row = columns.map((_, index) => (index === where.first ? 'E2E' : index === where.last ? `sample-${data.id}` : index === where.email ? email : ''));
    const file = writeCsv('sample', [columns, row]);
    await agent.act('in the import form now open, upload there the file whose path, exactly as given, is {file}. On the step that maps the file\'s columns to fields, keep each column on the field of the same name and leave a column with no such field unmapped. The address is a test inbox made for this run: allow users outside the allowed domains for this import, press "Finish" once, and stop when the import form has closed and the Users list is shown again', {
      params: { file: unique(file) },
    });

    expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 1, updated: 0, notImported: 0 });
    expect(await userRow(agent, email), 'the person in the sample file').toMatchObject({ email });
  });

  // Points to note: "People it creates start as Invited." · BEH-IAM-15: "a person becomes Active only on first sign-in"
  test('a person an import creates starts as Invited', {
    ...knownBug('27 Nov 2026 (run 5): right after the import, before any sign-in, the person it created is listed with status "Active" (iam-e2e-mwytp8mx4v-new@…); the upload step says "Imported users don\'t receive an email — share the sign-in link with them."', 'SIT-IAM-10', 'BEH-IAM-15', 'P1'),
    timeout: 5 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const email = data.address('created');
    const file = writeCsv('created', [HEADER, ['E2E', `created-${data.id}`, email, '', '']]);
    await openPage({ app, browser, screen }, '/');

    await upload(agent, IMPORT_ALLOWING_OUTSIDE, file);

    expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 1, updated: 0, notImported: 0 });
    expect(await userRow(agent, email)).toMatchObject({ status: 'Invited' });
  });

  /** One file of new people, in this order: import → its results file → the same file again → a new person signs in. */
  describe('one import file', { serial: true, tags: ['SIT-IAM-10', 'BEH-IAM-10'] }, () => {
    test('an import invites the new people, counts every row, and one bad row stops none of the others', {
      tags: ['sanity', 'P1'],
      timeout: 6 * 60_000 + UPLOAD_WAIT,
    }, async ({ app, browser, screen, agent }) => {
      const csv = importFile();
      await openPage({ app, browser, screen }, '/');

      await upload(agent, IMPORT_ALLOWING_OUTSIDE, csv.file);

      // Two invited; the duplicate and the bad address not imported, and they stopped nothing
      expect(await importCounts(agent, csv.name, csv.rows.length - 1)).toEqual({ invited: 2, updated: 0, notImported: 2 });
      // Their status is "a person an import creates starts as Invited": a known bug cannot be marked in a serial group
      expect(await userRow(agent, csv.fresh), 'the first new person is listed').toMatchObject({ email: csv.fresh });
    });

    test('the results file is the uploaded file with one outcome per row and no cell that runs as a formula', {
      tags: ['P1'],
    }, async ({ app, browser, screen, agent }) => {
      const csv = importFile();
      await openPage({ app, browser, screen }, '/');

      const download = await browser.waitForDownload(async () => {
        // "the results appear under Invitations & imports" (the toast of a started import, 27 Nov 2026)
        await agent.act('open "Users" from the left navigation, open "Invitations & imports" and its "Imports" tab, and download the results file of the latest import of the file {file}; stop once the download has started', { params: { file: unique(csv.name) } });
      });
      const rows = parseCsv(readFileSync(download.absolutePath, 'utf8'));

      // Her own file: every row and every column of it, in its order
      const input = csv.rows.slice(1);
      expect(rows.map((row) => row.email)).toEqual(input.map((row) => row[2]));
      for (const column of HEADER) expect(Object.keys(rows[0] ?? {}), `the results keep the column ${column}`).toContain(column);

      // Plus a status and reason per row. The columns and words are the ones the results file of 27 Nov 2026 (run 7)
      // used: "Result: Status" is "Created" for an imported row and "Failed" for one that was not, and a failed row
      // says why in "Result: Errors" ("is in an earlier row of this file …", "is not a valid email address …").
      const status = (at: number) => rows[at - 1]?.['Result: Status'];
      const reason = (at: number) => rows[at - 1]?.['Result: Errors']?.trim();
      expect(input.map((_, index) => status(index + 1)), 'one status per row: the two new people created, the duplicate and the bad address not')
        .toEqual(input.map((_, index) => (index + 1 === csv.at.duplicate || index + 1 === csv.at.invalid ? 'Failed' : 'Created')));
      expect(reason(csv.at.duplicate), 'the duplicate says why').toBeTruthy();
      expect(reason(csv.at.invalid), 'the bad address says why').toBeTruthy();

      // No cell may start with = + - @ or a tab: a spreadsheet would run it as a formula
      expect(rows.flatMap((row) => Object.values(row)).filter((cell) => /^[=+\-@\t\r]/.test(cell))).toEqual([]);
    });

    // SIT-IAM-10 step 5: "She fixes the cells, …, and uploads the same file again. Created rows now come back as updated"
    test('uploading the same file again with its bad address fixed updates the created people and invites only the fixed row', {
      tags: ['P1'],
      timeout: 6 * 60_000 + UPLOAD_WAIT,
    }, async ({ app, browser, screen, agent }) => {
      const csv = importFile();
      const fixed = data.address('fixed');
      // The same file, its bad address cell fixed: the created rows are unchanged, the duplicate stays a duplicate
      writeFileSync(csv.file, `${csv.rows.map((row, at) => (at === csv.at.invalid ? [...row.slice(0, 2), fixed, ...row.slice(3)] : row).map(quote).join(',')).join('\n')}\n`);
      await openPage({ app, browser, screen }, '/');
      const before = await userRow(agent, csv.fresh);
      expect(before, 'the first import created this person').toBeDefined();

      await upload(agent, IMPORT_ALLOWING_OUTSIDE, csv.file);

      // The two created rows come back as updated, only the fixed row is invited, and their state is as it was
      expect(await importCounts(agent, csv.name, csv.rows.length - 1)).toEqual({ invited: 1, updated: 2, notImported: 1 });
      expect(await userRow(agent, csv.fresh)).toMatchObject({ status: before?.status });
      expect(await userRow(agent, fixed), 'the fixed row is imported').toMatchObject({ email: fixed });
    });

    // Time limit: a sign-in by email code (the kit tries up to 3 times), the admin's sign-in and a reading of the list.
    test('an imported person signs in without being asked for a name', {
      tags: ['P1'],
      timeout: 6 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      const csv = importFile();

      // A different person signs in, in a browser with no login
      await app.clearState();
      await signIn(fx, csv.fresh);
      await agent.assert('the person is signed in, and the page does not ask for a first or a last name');

      // Back as the admin: Active, under the name the file carried
      await adminSignIn(fx);
      expect(await userRow(agent, csv.fresh)).toEqual({ email: csv.fresh, name: `E2E new-${data.id}`, status: 'Active' });
    });
  });
});
