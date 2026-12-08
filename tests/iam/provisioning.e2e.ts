import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { mailsSince } from '../../lib/mailosaur.ts';
import { ALONE, knownBug } from '../../lib/suites.ts';
import { tenantVar } from '../../lib/tenant.ts';
import { ADMIN_NAME, adminSignIn, signIn } from '../app/auth.ts';
import { openPage } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { namesShown } from '../app/agent.ts';
import { IAM_ALLOWED_DOMAIN, IAM_CONTEXT, IAM_SCIM_USER_EMAIL, IAM_SESSION, INVITE_BY_EMAIL, iamNames, poolUser } from './iam.ts';
import {
  ADD_DEPARTMENT_AND_SITE, CLOSE_INVITE, CREATED, MAPPING_ONLY, OPEN_IMPORT, REMOVE_DEPARTMENT_AND_SITE, HEADER, INVITE_NOT_ALLOWED, IMPORT_END, SEARCH_USERS, UPLOAD_WAIT, allowedDomains, allowingOutside,
  auditEntriesSince, detailShown, emailsFound, importCounts, importStart, mapTo, outcome, overrideFor, personRow, quote, resultsFile, sampleColumns, upload,
  withAllowedDomain, writeCsv,
} from './imports.ts';

/**
 * Provisioning and source of truth on every tenant: email invitation, allowed domains, matching an email, moving
 * someone to Manual, CSV import. What an import gives through an access profile is in provisioning.msp.e2e.ts; what
 * a direct customer's import offers instead, in provisioning.direct.e2e.ts.
 * Brief: BEH-IAM-06, 09, 10, 11 · BEH-IAM-15 (the Invited row) · SIT-IAM-01 steps 3-4 · SIT-IAM-10 · EX-IAM-06.1
 *
 * Test addresses are Mailosaur's and outside any allowed domain of the tenant (iam.ts, INVITE_BY_EMAIL), so nothing
 * reaches a real person. The import's columns here are first_name, last_name and email, which every tenant's import
 * maps, plus a "note" column that no field takes: it carries cells that a spreadsheet would run as formulas, to check
 * the results file.
 */
const data = iamNames();

/** An allowed domain of the test's own (imports.ts, withAllowedDomain): no test inbox is on it. */
const testDomain = (label: string) => `${data.name(label)}.example.com`;

const csv = (label: string, rows: string[][]) => writeCsv(data.name(label), rows);
const IMPORT_ALLOWING_OUTSIDE = allowingOutside(importStart());

/** A cell a spreadsheet runs as a formula: it starts with = + - @, a tab or a carriage return. */
const FORMULA = /^[=+\-@\t\r]/;

/**
 * The one file of the serial group, written on first use: two new people, a duplicate of the first, and an address
 * that is not one. The "note" and "comment" cells, which no field takes, start with each character that makes a
 * spreadsheet run a cell (= @ + - and a tab): a results file that echoes them as they are would run them.
 * Not named "import": the agent mixed "iam-e2e-<id>-import.csv" up with the pool user "iam-e2e-<setup id>-import@…"
 * shown on the screen, and asked to upload files that do not exist (27 Nov 2026).
 */
function groupFile() {
  const fresh = data.address('new');
  const rows = [
    [...HEADER, 'comment'],
    ['E2E', `new-${data.id}`, fresh, '=1+1', '\t=1+1'],
    ['E2E', `second-${data.id}`, data.address('second'), '@SUM(1+1)', ''],
    ['E2E', `duplicate-${data.id}`, fresh, '+1+1', ''],
    ['E2E', `invalid-${data.id}`, 'not-an-email', '-1+1', ''],
  ];
  const file = csv('hr-file', rows);
  return { file, name: basename(file), rows, fresh, at: { fresh: 1, duplicate: 3, invalid: 4 } };
}
let shared: ReturnType<typeof groupFile> | undefined;
const importFile = () => (shared ??= groupFile());

describe('IAM provisioning', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // SIT-IAM-01 step 4: "Pratik invites Ananya and Divya by email address only." Before anything is sent, code checks
  // that the form needs nothing but the addresses (the allowed-domains choice of BEH-IAM-11 is another rule, and is not
  // counted); then both are sent in one invite, filling in nothing more, and both are Invited.
  test('two people are invited by their email addresses alone, and both are Invited', {
    tags: ['SIT-IAM-01', 'BEH-IAM-15', 'P1'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const ananya = data.address('only-email-a');
    const divya = data.address('only-email-b');
    await openPage({ app, browser, screen }, '/');

    await agent.act('open "Users" from the left navigation and start inviting people by email addresses, not by a file. Type these addresses, separated by commas: {emails}. They are test inboxes made for this run. Fill in and choose nothing else, send nothing, and stop with the invite form open', { params: { emails: unique(`${ananya}, ${divya}`) } });
    const { required } = await agent.extract('every field or choice of the invite form now open that must be filled in or made before the invitations can be sent, apart from the field that holds the email addresses and apart from a choice to allow addresses outside the allowed domains: its label exactly as written; an empty list when there is none', {
      schema: z.object({ required: z.array(z.string()) }),
    });
    expect(required, 'nothing but the email addresses is needed to invite').toEqual([]);

    await agent.act('in the invite form now open, send the invitations once, filling in and choosing nothing more. If the form warns that the addresses are outside the allowed domains (the warning can take a moment to appear), allow them for this invite first. If the form will not send without something more, stop there and send nothing. Then close the invite form, and stop when the Users list is shown');
    expect(await personRow(agent, ananya)).toMatchObject({ status: 'Invited' });
    expect(await personRow(agent, divya)).toMatchObject({ status: 'Invited' });
  });

  /**
   * Allowed domains: each test adds a domain of its own to My Organization and removes it again at its end, whatever it
   * found (imports.ts, withAllowedDomain). The allowed domains are the organisation's own sign-in setup, which every
   * invite of the tenant meets, and the run "with no allowed domains" (CFG-IAM-A: "plus one run with none set") reads
   * the list empty, while the organisation module's tests add domains of their own: so each test here is `alone`, run
   * with nothing else on the tenant, one at a time (lib/suites.ts), and none of them meets another's domain.
   * retries 0: names are new on a retry, and a first attempt's domain would be another domain on the list.
   */
  describe('allowed domains', { retries: 0, tags: [ALONE] }, () => {
    // SIT-IAM-01 step 3: "A Gmail address Pratik adds by mistake gets a warning, and he removes it." The brief does not
    // say what the form shows once it is removed: code reads that the form holds no address any more, and that it was never sent.
    test('an address outside the allowed domains gets a warning, and the admin removes it from the invite', {
      tags: ['SIT-IAM-01', 'BEH-IAM-11', 'P2'],
      timeout: 6 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const email = data.address('mistake');
      await openPage({ app, browser, screen }, '/');
      await withAllowedDomain(agent, testDomain('domain-warn'), async () => {
        await agent.act('open "Users" from the left navigation, start inviting people by email addresses, not by a file, type {email} as the one address, and stop without sending anything', { params: { email: unique(email) } });
        await agent.waitFor('the invite form warns that {email} is outside the allowed domains', { params: { email: unique(email) } });

        await agent.act('remove {email} from the addresses, so that no address is left, send nothing, and stop', { params: { email: unique(email) } });
        const held = await namesShown(agent, 'every email address the invite form now open still holds in its addresses field');
        expect(held.map((address) => address.trim().toLowerCase()), 'the address is removed from the invite').toEqual([]);

        await agent.act(CLOSE_INVITE);
        expect(await emailsFound(agent, email), 'the removed address was never invited').toEqual([]);
      });
    });

    // Time limit: a domain added and removed, two invites and three readings of the Users list.
    test('people outside the allowed domains are invited by email only once the admin allows it', {
      tags: ['SIT-IAM-01', 'BEH-IAM-11', 'BEH-IAM-15', 'P1'], // not `sanity`: every suite but `alone` leaves an `alone` test out
      timeout: 14 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const ananya = data.address('ananya');
      const divya = data.address('divya');
      const emails = `${ananya}, ${divya}`;
      await openPage({ app, browser, screen }, '/');
      await withAllowedDomain(agent, testDomain('domain-allow'), async () => {
        // Without the choice: nothing is sent
        await agent.act(INVITE_NOT_ALLOWED, { params: { emails: unique(emails) } });
        await agent.assert('the invite form warns that the addresses are outside the allowed domains, and it does not say that any invitation was sent');
        await agent.act(CLOSE_INVITE);
        expect(await emailsFound(agent, ananya), 'no outside address is invited without the choice').toEqual([]);
        expect(await emailsFound(agent, divya), 'no outside address is invited without the choice').toEqual([]);

        // With the choice, for this invite: both by email address only, and Invited until they sign in
        const allowedAt = Date.now() - 2 * 60_000; // two minutes for the server's clock
        await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(emails) } });
        expect(await personRow(agent, ananya)).toMatchObject({ status: 'Invited' });
        expect(await personRow(agent, divya)).toMatchObject({ status: 'Invited' });

        // BEH-IAM-11: "only when the admin allows it for that invite": the next invite starts without the choice
        const next = data.address('after-allow');
        await agent.act('open "Users" from the left navigation, start inviting people by email addresses, not by a file, type {email} as the one address, and stop without sending anything; tick nothing', { params: { email: unique(next) } });
        await agent.waitFor('the invite form warns that {email} is outside the allowed domains', { params: { email: unique(next) } });
        const { allowed } = await agent.extract('whether the choice to allow addresses outside the allowed domains is ticked (on) in the invite form now open', { schema: z.object({ allowed: z.boolean() }) });
        expect(allowed, 'the choice of the last invite is not carried over to this one').toBe(false);
        await agent.act(CLOSE_INVITE);
        expect(await emailsFound(agent, next), 'nothing was sent for the next invite').toEqual([]);

        // BEH-IAM-11: "and the audit log records it": the admin's override, for each outside address
        const entries = await auditEntriesSince(agent, allowedAt);
        const seen = entries.map((e) => `${e.who}: ${e.what} ${e.about} ${e.details}`).join(' | ');
        for (const email of [ananya, divya]) expect(overrideFor(entries, email, ADMIN_NAME), `the override for ${email} is in the audit log: ${seen}`).not.toEqual([]);
      });
    });

    /**
     * SIT-IAM-10 steps 2 to 5 with one small file under an allowed domain of the test's own: one person on that domain
     * (an address of the test's own domain, with no inbox: an import sends no email, "Imported users don't receive an
     * email", 27 Nov 2026) and two contractors outside it (test inboxes). The mapping step's own words for the choice:
     * "Allow users outside the allowed domains — Leave this off to skip any address that isn't on an allowed domain"
     * (1 Dec 2026). retries 0: names are new on a retry, and the first attempt's domain would be another on the list.
     */
    test('an import with the outside-domain choice off leaves out the outside addresses, and the same file again with the choice on brings them in and updates the rest', {
      tags: ['SIT-IAM-10', 'BEH-IAM-10', 'BEH-IAM-11', 'P1'],
      timeout: 20 * 60_000 + 3 * UPLOAD_WAIT,
    }, async ({ app, browser, screen, agent }) => {
      const domain = testDomain('domain-import');
      const staff = `${data.name('staff')}@${domain}`;
      const contractors = [data.address('outside-a'), data.address('outside-b')];
      const file = csv('outside', [HEADER, ['E2E', `staff-${data.id}`, staff, ''], ...contractors.map((email, at) => ['E2E', `outside-${at}-${data.id}`, email, ''])]);
      const name = basename(file);
      await openPage({ app, browser, screen }, '/');
      await withAllowedDomain(agent, domain, async () => {
        // Step 2: "She maps the columns, leaves "allow users outside the allowed domains" off, and finishes."
        await upload(agent, `${importStart()} Leave "allow users outside the allowed domains" off, ${IMPORT_END}`, file);

        // Step 2-3: "The import runs as a job while she does other work. The Users page then says: …"
        await agent.act('open "Roles" from the left navigation and stop when the Roles page is shown');
        await agent.act('open "Users" from the left navigation and stop when the Users page is shown');
        expect(await importCounts(agent, name, 3)).toEqual({ invited: 1, updated: 0, notImported: 2 });
        expect(await emailsFound(agent, data.name('outside-')), 'no outside address is invited without the one choice').toEqual([]);
        const before = await personRow(agent, staff);
        expect(before, 'the person on the allowed domain is imported').toBeDefined();

        // Step 4: "two outside addresses excluded", each with its reason
        const first = (await resultsFile(agent, browser, name)).map(outcome);
        expect(first.map((row) => row.status), 'the person on the allowed domain is created').toEqual([CREATED, expect.anything(), expect.anything()]);
        for (const row of first.slice(1)) {
          expect(row.said, 'an outside address is excluded').toMatch(/exclu/i);
          expect(row.reason, 'and says why').not.toBe('');
        }

        // Step 5: "She …, allows the two contractors' outside addresses, and uploads the same file again. Created rows
        // now come back as updated"
        const allowedAt = Date.now() - 2 * 60_000; // two minutes for the server's clock
        await upload(agent, allowingOutside(importStart()), file);
        expect(await importCounts(agent, name, 3)).toEqual({ invited: 2, updated: 1, notImported: 0 });
        for (const email of contractors) expect(await personRow(agent, email), `${email} is invited with the choice`).toMatchObject({ email });
        expect(await personRow(agent, staff), 'the created person is updated, in the state they were in').toMatchObject({ status: before?.status });

        // BEH-IAM-11: "and the audit log records it": the override, for each outside address the import brought in
        const entries = await auditEntriesSince(agent, allowedAt);
        const seen = entries.map((e) => `${e.who}: ${e.what} ${e.about} ${e.details}`).join(' | ');
        for (const email of contractors) expect(overrideFor(entries, email, ADMIN_NAME), `the override for ${email} is in the audit log: ${seen}`).not.toEqual([]);

        // BEH-IAM-11: "only when the admin allows it for that import": the next import starts with the choice off. Its
        // file is only mapped, then the import is cancelled (MAPPING_ONLY).
        const next = csv(`outside-next${MAPPING_ONLY}`, [HEADER, ['E2E', `outside-next-${data.id}`, data.address('outside-next'), '']]);
        await upload(agent, `${OPEN_IMPORT}, and go on to the step that maps the file's columns to fields. Stop there and import nothing`, next);
        const { allowed } = await agent.extract('whether the choice "Allow users outside the allowed domains" is on in the import\'s mapping step now open', { schema: z.object({ allowed: z.boolean() }) });
        await agent.act('cancel this import without importing anything and stop when the Users list is shown');
        expect(allowed, 'the choice of the last import is not carried over to this one').toBe(false);
      });
    });

    // BEH-IAM-11: "with no allowed domains, no check applies", to an invite and to an import. `alone`: every test that adds
    // a domain removes it itself, and its Given reads from My Organization that the list is empty. The import
    // leaves the outside-domain choice off, and its one row, a test inbox, is still brought in. Skipped on a tenant that
    // keeps an allowed domain of its own (IAM_ALLOWED_DOMAIN_<TENANT> set): it is not a tenant "with no allowed domains".
    test('with no allowed domains, an address of any domain is invited with no warning and no choice, and imported without the choice', {
      tags: ['BEH-IAM-11', 'BEH-IAM-15', 'P2'],
      skip: !!IAM_ALLOWED_DOMAIN && `${tenantVar('IAM_ALLOWED_DOMAIN')} is set: this tenant keeps an allowed domain of its own, so it is not one with no allowed domains`,
      timeout: 9 * 60_000 + UPLOAD_WAIT,
    }, async ({ app, browser, screen, agent }) => {
      const email = data.address('any-domain');
      const imported = data.address('any-domain-import');
      const file = csv('any-domain', [HEADER, ['E2E', `any-domain-${data.id}`, imported, '']]);
      await openPage({ app, browser, screen }, '/');
      expect(await allowedDomains(agent), 'the organization has no allowed domains').toEqual([]);

      await agent.act('open "Users" from the left navigation, start inviting people by email addresses, not by a file, type {email} as the one address, and stop without sending anything', { params: { email: unique(email) } });
      await agent.assert('the invite form shows no warning about allowed domains and asks for no choice about addresses outside them');
      await agent.act('send the invitation once, choosing nothing about allowed domains, and stop when the invite form has closed and the Users list is shown');
      expect(await personRow(agent, email)).toMatchObject({ status: 'Invited' });

      await upload(agent, `${importStart()} Leave "allow users outside the allowed domains" off, ${IMPORT_END}`, file);
      expect(await importCounts(agent, basename(file), 1), 'the row is brought in without the choice').toEqual({ invited: 1, updated: 0, notImported: 0 });
      expect(await personRow(agent, imported), 'the imported person is listed').toMatchObject({ email: imported });
    });
  });

  // BEH-IAM-09: "trimmed and lower-cased before any match": an email invitation and an import row, each with the address
  // of a person already invited typed in capitals with spaces around it. The file's writer quotes every cell, so the
  // spaces stay in the row.
  test('an email is matched however it is typed', { tags: ['BEH-IAM-09', 'P1'], timeout: 8 * 60_000 + UPLOAD_WAIT }, async ({ app, browser, screen, agent }) => {
    const email = data.address('match');
    await openPage({ app, browser, screen }, '/');
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(email) } });
    expect(await personRow(agent, email), 'the first invitation').toMatchObject({ status: 'Invited' });

    // When: the same address, in capitals and with spaces around it
    await agent.act('start inviting people by email addresses again, not by a file, and type exactly {typed} as the one address, keeping its capital letters and the spaces before and after it. Allow addresses outside the allowed domains for this invite if the form asks, press send once, and stop at whatever the form shows next; do not send again', {
      params: { typed: unique(`  ${email.toUpperCase()}  `) },
    });
    // Then, first: the address was taken as the one already invited, not refused as malformed. The form's own refusal of
    // an address reads "One address is not valid: <address>" (23 Nov 2026): such a refusal would leave one person too,
    // without anything having been matched.
    const { said } = await agent.extract('every error, warning or notice the invite form or the screen now shows, each exactly as written; an empty list when none is shown', { schema: z.object({ said: z.array(z.string()) }) });
    expect(said.filter((text) => /not valid|invalid|malformed/i.test(text)), `the address is not refused as invalid: ${said.join(' | ')}`).toEqual([]);
    await agent.act(CLOSE_INVITE);

    // Then: one person for that address
    expect((await emailsFound(agent, email)).filter((found) => found === email), 'one person per email').toHaveLength(1);

    // When: an import row for the same address, in capitals and with spaces around it
    const file = csv('match', [HEADER, ['E2E', `match-${data.id}`, `  ${email.toUpperCase()}  `, '']]);
    await upload(agent, IMPORT_ALLOWING_OUTSIDE, file);

    // Then: the row is the person already there, updated; nobody new
    expect(await importCounts(agent, basename(file), 1), 'the row matches the person already invited').toEqual({ invited: 0, updated: 1, notImported: 0 });
    expect((await emailsFound(agent, email)).filter((found) => found === email), 'still one person per email').toHaveLength(1);
  });

  // On a real directory-managed person: the warning is read and cancelled, never confirmed (IAM_CONTEXT).
  test('moving a directory-managed person to Manual warns that offboarding them is now the admins\' job', {
    tags: ['BEH-IAM-06', 'EX-IAM-06.1', 'P1'],
    skip: !IAM_SCIM_USER_EMAIL && 'IAM_SCIM_USER_EMAIL is not set for this tenant',
  }, async ({ app, browser, screen, agent }) => {
    const SOURCE = z.object({ source: z.string() });
    const sourceShown = async () => (await agent.extract('the source of truth this profile shows for the person, exactly as written', { schema: SOURCE })).source.trim();
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email, and stop when the profile is shown', { params: { email: unique(IAM_SCIM_USER_EMAIL) } });
    const directory = await sourceShown();
    expect(directory, 'IAM_SCIM_USER_EMAIL is a directory-managed person').toMatch(/SCIM|LDAP/);

    await agent.act('start changing this person\'s source of truth to Manual and stop at the confirmation that asks about it; do not confirm it');
    // Then: the confirmation is read as written, and code finds the brief's word in it
    const { heading, sentences } = await agent.extract('the confirmation now shown: its heading and every sentence of it, each exactly as written', { schema: z.object({ heading: z.string(), sentences: z.array(z.string()) }) });
    expect([heading, ...sentences].join(' '), 'the confirmation speaks of offboarding the person').toMatch(/offboard/i);
    await agent.assert('a confirmation says that offboarding this person is now the admins\' job');

    await agent.act('cancel that confirmation and stop when the profile is shown again');
    expect(await sourceShown(), 'cancelling leaves the person with their directory').toBe(directory);
  });

  /**
   * BEH-IAM-06: "only that source changes its details" · SIT-IAM-04 step 1: directory people arrive "with their names
   * and mapped fields". On the directory-managed person, the profile's "Edit" form is opened, read and closed with
   * nothing saved (IAM_CONTEXT: such a person is never changed). On 23 Nov 2026 the form said "Identity fields are
   * read-only while … owns this user. Change Source of truth to Manual to edit them." Each field is read with whether the
   * form marks it as the directory's (filled or owned by it); code checks that none of those can be edited, and, as a
   * floor whatever the form marks, that the names and the email cannot. Whether "switches it off and on" means that an
   * admin is offered no Disable for such a person is an open question for the brief's author (SIT-IAM-04 step 3: an
   * admin enables a SCIM-owned person, with a warning), so it is not checked.
   */
  test('a directory-managed person\'s names, email and the fields the directory fills cannot be changed by an admin', {
    tags: ['BEH-IAM-06', 'P1'],
    skip: !IAM_SCIM_USER_EMAIL && 'IAM_SCIM_USER_EMAIL is not set for this tenant',
  }, async ({ app, browser, screen, agent }) => {
    const FIELDS = z.object({ fields: z.array(z.object({ label: z.string(), editable: z.boolean(), directory: z.boolean() })) });
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email, press "Edit", and stop when the edit form is shown; change nothing', { params: { email: unique(IAM_SCIM_USER_EMAIL) } });
    const { fields } = await agent.extract('every field of the edit form now open: its label exactly as written; whether it can be edited now (false when it is read-only or disabled); and whether the form or the profile marks it as the directory\'s, filled, synced or owned by the directory or identity provider (by a note, a badge, a lock or a sentence that names it or the group it is in)', { schema: FIELDS });
    await agent.act('close the edit form without saving anything, discarding unsaved changes if asked, and stop when the profile is shown');

    const identity = fields.filter((field) => /first|given|last|surname|family|e-?mail/i.test(field.label));
    expect(identity.length, `the form shows the person's names: ${fields.map((field) => field.label).join(', ')}`).toBeGreaterThanOrEqual(2);
    const directory = fields.filter((field) => field.directory || identity.includes(field));
    expect(directory.filter((field) => field.editable).map((field) => field.label), 'no name, email or field the directory fills can be edited by an admin').toEqual([]);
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
      expect(row?.sources.map((source) => source.trim()), `${label} has exactly one source of truth`).toEqual([expect.stringMatching(/^(Manual|SCIM|LDAP)\b/)]);
    }
  });

  // BEH-IAM-09: "never joined on a name". Two rows with one name and two new addresses: two people, nobody updated.
  test('an import never joins people on a name: one name with two emails is two people', {
    tags: ['BEH-IAM-09', 'SIT-IAM-10', 'P1'],
    timeout: 5 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const first = data.address('twin-a');
    const second = data.address('twin-b');
    const file = csv('twins', [HEADER, ['E2E', `twin-${data.id}`, first, ''], ['E2E', `twin-${data.id}`, second, '']]);
    await openPage({ app, browser, screen }, '/');

    await upload(agent, IMPORT_ALLOWING_OUTSIDE, file);

    expect(await importCounts(agent, basename(file), 2)).toEqual({ invited: 2, updated: 0, notImported: 0 });
    expect(await personRow(agent, first), 'the first address is a person').toMatchObject({ email: first });
    expect(await personRow(agent, second), 'the second address is another person').toMatchObject({ email: second });
  });

  /**
   * SIT-IAM-10 step 1: "Divya fills the sample file from the HR export, with names, email, role, department and site".
   * Code finds the columns in the sample's header by their names; the upload step's rules say the CSV "must include the
   * columns: First name, Last name, Email address". The role column (an access-profile column in the MSP organisation)
   * is each tenant's file's (provisioning.direct / provisioning.msp). Only names and an email are filled in here.
   */
  test('the sample CSV has the columns of an HR file and, filled in, imports its people', {
    tags: ['SIT-IAM-10', 'P2'],
    timeout: 5 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    const columns = await sampleColumns(agent, browser);
    const at = (name: RegExp) => columns.findIndex((column) => name.test(column));
    const where = { first: at(/first/i), last: at(/last/i), email: at(/e-?mail/i), department: at(/department/i), site: at(/\bsite/i) };
    expect(Object.entries(where).filter(([, index]) => index < 0).map(([column]) => column), 'the sample has names, email, department and site columns').toEqual([]);

    const email = data.address('sample');
    const row = columns.map((_, index) => (index === where.first ? 'E2E' : index === where.last ? `sample-${data.id}` : index === where.email ? email : ''));
    const file = csv('sample', [columns, row]);
    await agent.act('in the import form now open, upload there the file whose path, exactly as given, is {file}. On the step that maps the file\'s columns to fields, keep each column on the field of the same name and leave a column with no such field unmapped. The address is a test inbox made for this run: allow users outside the allowed domains for this import, press "Finish" once, and stop when the import form has closed and the Users list is shown again', {
      params: { file: unique(file) },
    });

    expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 1, updated: 0, notImported: 0 });
    expect(await personRow(agent, email), 'the person in the sample file').toMatchObject({ email });
  });

  /**
   * SIT-IAM-10 step 1: "Divya fills the sample file from the HR export, with names, email, role, department and site" ·
   * Depends on: "departments and sites exist (JOURNEY-OM-02)". A department and a site of the test's own, removed at the
   * end whatever the checks found; one new person imported with both, mapped to the "Department" and "Site" fields (the
   * mapping step, 1 Dec 2026). The role in a row is each tenant's file's (provisioning.direct / provisioning.msp).
   */
  test('an imported row with a department and a site gives the person that department and site', {
    tags: ['SIT-IAM-10', 'P1'],
    timeout: 12 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const department = data.name('dept');
    const site = data.name('site');
    const email = data.address('placed');
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(ADD_DEPARTMENT_AND_SITE, { params: { department: unique(department), site: unique(site) } });
      const file = csv('placed', [[...HEADER, 'department', 'site'], ['E2E', `placed-${data.id}`, email, '', department, site]]);
      await upload(agent, allowingOutside(importStart(`${mapTo('department', 'Department')}${mapTo('site', 'Site')}`)), file);

      expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 1, updated: 0, notImported: 0 });
      expect(await detailShown(agent, email, 'department'), 'the department in the file').toBe(department);
      expect(await detailShown(agent, email, 'site'), 'the site in the file').toBe(site);
    }, () => agent.act(REMOVE_DEPARTMENT_AND_SITE, { params: { department: unique(department), site: unique(site) } }));
  });

  /**
   * SIT-IAM-10 step 4: "an unknown department left blank with a note". The file's department is a name of the test's
   * own that no organization has; the row is still imported, the person's department is blank, and the results file
   * says why. A second row, the same but with an empty department cell, shows that the note comes from the department:
   * its reason differs, and the note names the department (its name or the word). The mapping offers "Department"
   * (1 Dec 2026, direct tenant).
   */
  test('an imported row with an unknown department is imported with its department left blank and a note', {
    tags: ['SIT-IAM-10', 'P2'],
    timeout: 7 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const email = data.address('no-dept');
    const control = data.address('no-dept-control');
    const department = data.name('no-such-dept');
    const file = csv('no-dept', [[...HEADER, 'department'], ['E2E', `no-dept-${data.id}`, email, '', department], ['E2E', `no-dept-control-${data.id}`, control, '', '']]);
    await openPage({ app, browser, screen }, '/');

    await upload(agent, allowingOutside(importStart(mapTo('department', 'Department'))), file);

    expect(await importCounts(agent, basename(file), 2)).toEqual({ invited: 2, updated: 0, notImported: 0 });
    const [row, plain] = (await resultsFile(agent, browser, basename(file))).map(outcome);
    expect(row?.status, 'the row is imported').toBe(CREATED);
    expect(row?.reason, 'with a note the row without a department does not have').not.toBe(plain?.reason);
    expect(row?.reason.toLowerCase().includes(department.toLowerCase()) || /department/i.test(row?.reason ?? ''), `the note is about the department: "${row?.reason}"`).toBe(true);
    expect(await detailShown(agent, email, 'department'), 'the department is left blank').toBe('');
  });

  /**
   * SIT-IAM-10 "Success looks like: about 350 people handled in one pass, every row explained in one file". 350 new
   * people in one file, on example.com (a domain reserved for examples, so that nothing can reach anyone); the setup's
   * sweep removes them in a later run (their emails start with the prefix). The job is given 10 minutes.
   * SIT-IAM-10 step 2: "The import runs as a job while she does other work": right after "Finish", the Imports tab
   * lists this file's import still running, and another page of the console works before the import is complete.
   */
  test('an import of 350 people handles every row in one pass and explains each in the results file', {
    tags: ['SIT-IAM-10', 'P2'],
    timeout: 20 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const emails = Array.from({ length: 350 }, (_, n) => `${data.name('bulk')}-${String(n + 1).padStart(3, '0')}@example.com`);
    const file = csv('bulk', [HEADER, ...emails.map((email, n) => ['E2E', `bulk-${n + 1}-${data.id}`, email, ''])]);
    const name = basename(file);
    await openPage({ app, browser, screen }, '/');

    await upload(agent, IMPORT_ALLOWING_OUTSIDE, file);

    // "runs as a job": the import is listed with its own status, not yet finished
    await agent.act('open "Users" from the left navigation, press "Invitations & imports", open its "Imports" tab, and stop when that tab is shown; change nothing');
    const { imports } = await agent.extract('every import the Imports tab lists: its file name and its status, each exactly as written', {
      schema: z.object({ imports: z.array(z.object({ file: z.string(), status: z.string() })) }),
    });
    const job = imports.filter((listed) => listed.file.trim() === name);
    expect(job.length, `the import of ${name} is listed as a job of its own after "Finish": ${JSON.stringify(imports)}`).toBe(1);
    // "while she does other work": the job must still be going when the other work starts. First run: confirm that the
    // 350 rows are not done before the agent reaches this tab
    expect(job[0].status.trim(), `with a status of its own: ${JSON.stringify(imports)}`).not.toBe('');
    expect(job[0].status, `and not finished yet: ${JSON.stringify(imports)}`).not.toMatch(/complete|fail|done|finished/i);
    // "while she does other work": another page is used while the job runs
    await agent.act('close "Invitations & imports", open "Roles" from the left navigation, and stop when the Roles page has loaded');
    expect(await namesShown(agent, 'the name of every role the Roles page lists'), 'the Roles page works while the import runs').not.toEqual([]);
    await agent.act('open "Users" from the left navigation and stop when the Users page is shown');

    expect(await importCounts(agent, name, emails.length, 10 * 60_000)).toEqual({ invited: 350, updated: 0, notImported: 0 });
    const rows = await resultsFile(agent, browser, name);
    expect(rows.map((row) => row.email), 'one results row per row of the file, in its order').toEqual(emails);
    expect(rows.map(outcome).filter((row) => row.status !== CREATED), 'every row is explained: created').toEqual([]);
  });

  // Points to note: "People it creates start as Invited." · BEH-IAM-15: "a person becomes Active only on first sign-in"
  test('a person an import creates starts as Invited', {
    ...knownBug('27 Nov 2026 (run 5): right after the import, before any sign-in, the person it created is listed with status "Active" (iam-e2e-mwytp8mx4v-new@…); the upload step says "Imported users don\'t receive an email — share the sign-in link with them."', 'SIT-IAM-10', 'BEH-IAM-15', 'P1'),
    timeout: 5 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const email = data.address('created');
    const file = csv('created', [HEADER, ['E2E', `created-${data.id}`, email, '']]);
    await openPage({ app, browser, screen }, '/');

    await upload(agent, IMPORT_ALLOWING_OUTSIDE, file);

    expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 1, updated: 0, notImported: 0 });
    expect(await personRow(agent, email)).toMatchObject({ status: 'Invited' });
  });

  /** One file of new people, in this order: import → its results file → the same file again → a new person signs in. */
  describe('one import file', { serial: true, tags: ['SIT-IAM-10', 'BEH-IAM-10'] }, () => {
    test('an import invites the new people, counts every row, and one bad row stops none of the others', {
      tags: ['sanity', 'P1'],
      timeout: 6 * 60_000 + UPLOAD_WAIT,
    }, async ({ app, browser, screen, agent }) => {
      const file = importFile();
      await openPage({ app, browser, screen }, '/');

      await upload(agent, IMPORT_ALLOWING_OUTSIDE, file.file);

      // Two invited; the duplicate and the bad address not imported, and they stopped nothing
      expect(await importCounts(agent, file.name, file.rows.length - 1)).toEqual({ invited: 2, updated: 0, notImported: 2 });
      // Their status is "a person an import creates starts as Invited": a known bug cannot be marked in a serial group
      expect(await personRow(agent, file.fresh), 'the first new person is listed').toMatchObject({ email: file.fresh });
    });

    test('the results file is the uploaded file with one outcome per row and no cell that runs as a formula', {
      tags: ['P1'],
    }, async ({ app, browser, screen, agent }) => {
      const file = importFile();
      await openPage({ app, browser, screen }, '/');
      const rows = await resultsFile(agent, browser, file.name);

      // Her own file: every row and every column of it, in its order. A cell that would run as a formula is kept as
      // text: whatever the file does to make it safe, its text is still there.
      const [header = [], ...input] = file.rows;
      expect(rows, 'one results row per row of the file').toHaveLength(input.length);
      input.forEach((cells, at) => header.forEach((column, index) => {
        const given = cells[index] ?? '';
        const shown = rows[at]?.[column];
        if (FORMULA.test(given)) expect(shown, `row ${at + 1}, ${column}: the cell is kept`).toContain(given.trim());
        else expect(shown, `row ${at + 1}, ${column}`).toBe(given);
      }));

      // Plus a status and reason per row (SIT-IAM-10: "her own file plus a status and reason per row", "a duplicate …
      // skipped"): every row, created or not, has both. The brief does not fix the words of a bad address: code checks
      // that it was not created.
      const result = rows.map(outcome);
      const at = (row: number) => result[row - 1];
      expect(result.filter((row) => !row.status), 'every row has a status').toEqual([]);
      expect(result.filter((row) => !row.reason), 'every row has a reason, a created row too').toEqual([]);
      expect([at(file.at.fresh)?.status, at(2)?.status], 'the two new people are created').toEqual([CREATED, CREATED]);
      expect(at(file.at.duplicate)?.status, 'the duplicate was not created').not.toBe(CREATED);
      expect(at(file.at.duplicate)?.said, 'the duplicate is skipped').toMatch(/skip/i);
      expect(at(file.at.invalid)?.status, 'the bad address was not created').not.toBe(CREATED);

      // No cell may start with = + - @, a tab or a carriage return: a spreadsheet would run it as a formula
      expect(rows.flatMap((row) => Object.values(row)).filter((cell) => FORMULA.test(cell))).toEqual([]);
    });

    // SIT-IAM-10 step 5: "She fixes the cells, …, and uploads the same file again. Created rows now come back as updated,
    // and nobody gets a second email." · BEH-IAM-10: "never sends a second invitation". The two people the first upload
    // created (test inboxes) are read for any email since the second upload began, after the counts and rows are read.
    test('uploading the same file again with its bad address fixed updates the created people and invites only the fixed row', {
      tags: ['P1'],
      timeout: 6 * 60_000 + UPLOAD_WAIT,
    }, async ({ app, browser, screen, agent }) => {
      const file = importFile();
      const fixed = data.address('fixed');
      // The same file, its bad address cell fixed: the created rows are unchanged, the duplicate stays a duplicate
      writeFileSync(file.file, `${file.rows.map((row, at) => (at === file.at.invalid ? [...row.slice(0, 2), fixed, ...row.slice(3)] : row).map(quote).join(',')).join('\n')}\n`);
      await openPage({ app, browser, screen }, '/');
      const before = await personRow(agent, file.fresh);
      expect(before, 'the first import created this person').toBeDefined();

      const uploadAt = new Date();
      await upload(agent, IMPORT_ALLOWING_OUTSIDE, file.file);

      // The two created rows come back as updated, only the fixed row is invited, and their state is as it was
      expect(await importCounts(agent, file.name, file.rows.length - 1)).toEqual({ invited: 1, updated: 2, notImported: 1 });
      expect(await personRow(agent, file.fresh)).toMatchObject({ status: before?.status });
      expect(await personRow(agent, fixed), 'the fixed row is imported').toMatchObject({ email: fixed });

      // Nobody the first upload created gets a second email
      for (const email of [file.fresh, data.address('second')]) {
        expect((await mailsSince(email, uploadAt)).map((mail) => mail.subject), `no email reached ${email} after the second upload`).toEqual([]);
      }
    });

    // Time limit: a sign-in by email code (the kit tries up to 3 times), the admin's sign-in and a reading of the list.
    test('an imported person signs in without being asked for a name', {
      tags: ['P1'],
      timeout: 6 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      const file = importFile();

      // A different person signs in, in a browser with no login
      await app.clearState();
      await signIn(fx, file.fresh);
      await agent.assert('the person is signed in, and the page does not ask for a first or a last name');

      // Back as the admin: Active, under the name the file carried
      await adminSignIn(fx);
      expect(await personRow(agent, file.fresh)).toEqual({ email: file.fresh, name: `E2E new-${data.id}`, status: 'Active' });
    });
  });
});
