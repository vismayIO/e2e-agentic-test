import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ALONE } from '../../lib/suites.ts';
import { mailsSince } from '../../lib/mailosaur.ts';
import { namesShown } from '../app/agent.ts';
import { ADMIN_NAME, adminSignIn, completeWelcome, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, iamNames, poolUser, setupRoles } from './iam.ts';
import {
  CLOSE_INVITE, MAPPING_ONLY, OPEN_IMPORT, UPLOAD_WAIT, allowingOutside, detailShown, fieldsAskedAfterImport, importCounts, manyFieldsAskedAfterImport, removeOwedFields, expectAFewAtATime, importStart, mapTo,
  outcome, personRow, removeFields, resultsFile, sampleColumns, upload, writeCsv,
} from './imports.ts';
import { CREATE_FIELDS_ROLE, CREATE_PEOPLE_ROLE, DESCRIPTION, GIVE_ROLE_UNTIL, REVOKE_ALL_ROLES, onlyRoleName, roleCount } from './roles.ts';
import { CREATE_ROLE, GIVE_ROLE } from '../app/access.ts';
import { CREATE_EMPTY_TEAM, GIVE_ROLE_TO_TEAM, INVITE_INTO_TEAM, isMember, removeTeams } from './teams.ts';

/**
 * Importing people on a direct customer, a single organisation that uses role assignments (brief, "Points to note"):
 * the import's mapping offers a role column (SIT-IAM-10 step 1: "names, email, role, department and site"), and no
 * access-profile column ("\"Access profile\" does not appear on single-organisation screens"); for people who already
 * exist, it updates their details and adds the role in the file. The MSP's counterpart is in provisioning.msp.e2e.ts.
 * Brief: SIT-IAM-10 (CFG-IAM-B, Lighthouse) · BEH-IAM-10 · EX-IAM-10.1 · SIT-IAM-11 (Watch for: "a single-organisation
 * screen says \"access profile\"")
 *
 * What a person holds is counted on their "Roles" tab (roles.ts, roleCount): its rows did not name the role on 1 Dec
 * 2026, and a pool person holds only what its tests give it.
 *
 * Also SIT-IAM-01 step 6 and its "Success looks like" (CFG-IAM-A, a direct customer, who gives access by a role): the
 * deputy is a new person this run invites, not a pool user, so that the admin's invite of her is one of the run's own.
 */
const data = iamNames();

/** The import's columns here: those of every tenant (imports.ts HEADER) and role. */
const HEADER = ['first_name', 'last_name', 'email', 'role', 'note'];
const IMPORT_WITH_ROLES = allowingOutside(importStart(', and role to the role field'));
/** A new phone number in the file: digits only, so that no cell starts with + (a formula in a spreadsheet). */
const PHONE = '02079460123';
const digits = (text: string) => text.replace(/\D/g, '');
const tomorrow = () => shortDate(daysFromNow(1));
/** Eight required fields of the test's own, numbered 01 to 08 so that no name is the start of another. */
const OWED_EIGHT = () => Array.from({ length: 8 }, (_, i) => data.name(`many-owed-${String(i + 1).padStart(2, '0')}`));

/** The invitations that reached `email` since `since` (BEH-IAM-10: an import "never sends a second invitation"). */
const invitationsSince = async (email: string, since: Date) =>
  (await mailsSince(email, since)).filter((mail) => /invit/i.test(`${mail.subject} ${mail.text}`)).map((mail) => mail.subject);

describe('IAM provisioning with roles', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // SIT-IAM-10 step 1: the sample has a role column ("names, email, role, department and site"), and the mapping takes it.
  test('the import on a direct customer offers a role column and no access-profile column', {
    tags: ['SIT-IAM-10', 'SIT-IAM-11', 'P2'],
    timeout: 5 * 60_000 + 2 * UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const file = writeCsv(data.name(`role-column${MAPPING_ONLY}`), [['first_name', 'last_name', 'email', 'role', 'access_profile'], ['E2E', `role-column-${data.id}`, data.address('role-column'), setupRoles().main, '']]);
    await openPage({ app, browser, screen }, '/');
    const columns = await sampleColumns(agent, browser);
    expect(columns.filter((column) => /\broles?\b/i.test(column)), 'the sample has a role column').not.toEqual([]);
    expect(columns.filter((column) => /access.?profile/i.test(column)), 'and no access-profile column').toEqual([]);
    await agent.act('cancel this import without importing anything and stop when the Users list is shown');

    await upload(agent, `${OPEN_IMPORT}, and go on to the step that maps the file's columns to fields. Stop there and import nothing`, file);

    const fields = await namesShown(agent, 'every field the column mapping offers to map a column of the file to');
    console.log(`[provisioning] the import's mapping fields: ${JSON.stringify(fields)}`);
    expect(fields.filter((field) => /\broles?\b/i.test(field)), 'a role field is offered').not.toEqual([]);
    expect(fields.filter((field) => /access profile/i.test(field)), 'no access-profile field is offered').toEqual([]);

    await agent.act('cancel this import without importing anything and stop when the Users list is shown');
  });

  /**
   * SIT-IAM-10 step 4: "a disabled person updated and still disabled" (imported by the suite's admin: EX-IAM-10.1's
   * limited admin is the next-but-one test's) · BEH-IAM-10: an import "updates their details and adds the role … in the file; it …
   * never changes their state and never sends a second invitation". The detail is the last name, which the file plainly
   * carries. On the MSP tenant the same row was not imported (a known bug of provisioning.msp.e2e.ts, 27 Nov 2026);
   * here it is not marked until a run shows it. retries 0: it disables its pool user.
   * The word the list uses for a disabled person is the lifecycle known bug's to read (iam.ts, DISABLED_STATUS): here
   * the state read before the import is neither Active nor Invited, and is the same after it.
   */
  test('an import updates an existing person with a role in the file, who stays disabled', {
    tags: ['SIT-IAM-10', 'BEH-IAM-10', 'P1'],
    retries: 0,
    timeout: 9 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const member = poolUser('import');
    const renamed = `E2E renamed-${data.id}`;
    const file = writeCsv(data.name('member'), [HEADER, ['E2E', `renamed-${data.id}`, member.email, setupRoles().main, '']]);
    await openPage({ app, browser, screen }, '/');

    // Given: the existing member, holding no role, is disabled
    expect(await roleCount(agent, member.email), 'no role before the import').toBe(0);
    await agent.act('close the profile now shown. Open "Users" from the left navigation, empty the "Search users" box and type {email} in it, disable the person with that email, confirm the disable, and stop when the Users list is shown again', { params: { email: unique(member.email) } });
    const disabled = (await personRow(agent, member.email))?.status;
    expect(['', 'Active', 'Invited'], 'switched off: listed, and neither Active nor Invited').not.toContain(disabled ?? '');

    // When
    const uploadAt = new Date();
    await upload(agent, IMPORT_WITH_ROLES, file);

    // Then: one row, updated; under the new name, still disabled and not invited again; and holding the role in the file
    expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 0, updated: 1, notImported: 0 });
    expect(await personRow(agent, member.email)).toEqual({ email: member.email, name: renamed, status: disabled });
    // "never sends a second invitation": none has reached their inbox since the upload
    expect(await invitationsSince(member.email, uploadAt), 'no invitation is sent to them again').toEqual([]);
    expect(await roleCount(agent, member.email), 'the role in the file is added').toBe(1);
    // SIT-IAM-10 step 4: the results file says so too: "a disabled person updated"
    const [row] = (await resultsFile(agent, browser, basename(file))).map(outcome);
    expect(row?.said, 'the results file says the person was updated').toMatch(/updat/i);
  });

  /**
   * SIT-IAM-10 step 4: "A colleague already in Lighthouse gets her new phone number, and the role in her row is added
   * to the roles she already had" · BEH-IAM-10: "adds the role … in the file; it never removes access". The person holds
   * the setup's main role, given here; the file carries only the setup's second role, and a new phone number, mapped to
   * the "Phone number" field (1 Dec 2026). retries 0: it gives its pool user a role and renames them.
   */
  test('an import adds the role in the file to the role the person already holds and removes none', {
    tags: ['SIT-IAM-10', 'BEH-IAM-10', 'P1'],
    retries: 0,
    timeout: 10 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('import-holder');
    const { main, second } = setupRoles();
    await openPage({ app, browser, screen }, '/');

    // Given: the person holds one role, given directly
    await agent.act(GIVE_ROLE, { params: { email: unique(person.email), role: unique(main) } });
    expect(await roleCount(agent, person.email), 'one role before the import').toBe(1);

    // When: a row for the person, under a new last name, that carries only the other role
    const file = writeCsv(data.name('holder'), [[...HEADER, 'phone'], ['E2E', `kept-${data.id}`, person.email, second, '', PHONE]]);
    await upload(agent, allowingOutside(importStart(`, and role to the role field${mapTo('phone', 'Phone number')}`)), file);

    // Then: updated, and holding both roles: the one in the file is added, the one held is kept
    expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 0, updated: 1, notImported: 0 });
    expect(await personRow(agent, person.email)).toMatchObject({ name: `E2E kept-${data.id}` });
    expect(await roleCount(agent, person.email), 'both roles: added, none removed').toBe(2);
    expect(digits(await detailShown(agent, person.email, 'phone number')), 'the new phone number').toBe(PHONE);
  });

  /**
   * EX-IAM-10.1: "Given a Lighthouse admin may invite and manage people but has no permission to assign roles, and the
   * file has a role column … Then the role column is not offered for mapping, every new person arrives with no role, and a
   * disabled person in the file is updated but stays disabled" ('import-limited', disabled by the admin first) ·
   * SIT-IAM-10 Watch for: "the role column works for an admin without the permission to assign". The admin is a test
   * person given, until tomorrow, a role of the test's own that lets them invite and manage people only; the row is
   * revoked at the end, whatever the checks found. retries 0: names are new on a retry.
   */
  test('an admin who may invite and manage people but not assign roles or manage teams is offered no role column and no team on an invitation, the people the import creates hold no role, and a disabled person it updates stays disabled', {
    tags: ['SIT-IAM-10', 'BEH-IAM-10', 'EX-IAM-10.1', 'P1'],
    retries: 0,
    timeout: 22 * 60_000 + 2 * UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const admin = poolUser('import-admin');
    const role = data.name('people-role');
    const fresh = data.address('limited-new');
    const member = poolUser('import-limited'); // disabled by the admin, then updated by the limited admin's import
    const renamed = `E2E limited-kept-${data.id}`;
    const rows = [['E2E', `limited-${data.id}`, fresh, setupRoles().main, ''], ['E2E', `limited-kept-${data.id}`, member.email, setupRoles().main, '']];
    await openPage(fx, '/');
    await agent.act(CREATE_PEOPLE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });

    // Given: a person of the file, holding no role, is disabled (EX-IAM-10.1: "a disabled person in the file")
    expect(await roleCount(agent, member.email), 'no role before the import').toBe(0);
    await agent.act('close the profile now shown. Open "Users" from the left navigation, empty the "Search users" box and type {email} in it, disable the person with that email, confirm the disable, and stop when the Users list is shown again', { params: { email: unique(member.email) } });
    const disabled = (await personRow(agent, member.email))?.status;
    expect(['', 'Active', 'Invited'], 'switched off: listed, and neither Active nor Invited').not.toContain(disabled ?? '');

    await thenRemove(async () => {
      // Given: the admin holds that one role, until tomorrow
      await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(admin.email), role: unique(role), date: unique(tomorrow()) } });
      expect(await roleCount(agent, admin.email), 'the limited admin holds the one role').toBe(1);

      await app.clearState();
      await signIn(fx, admin.email);

      // BEH-IAM-10: "an email invitation can place the person in a team only with the permission to manage teams": the
      // invite form, read by the limited admin signed in above (who may not manage teams), offers no team to put people
      // in (the form's "Choose teams for access", 23 Nov 2026)
      await agent.act('open "Users" from the left navigation, press "Invite users" and choose to invite by email addresses, and stop with that form open; type nothing and send nothing');
      const { teams } = await agent.extract('whether the invite form now open offers a choice of teams to put the invited people in (such as "Choose teams for access") that can be used now: false when there is none, or it is disabled', { schema: z.object({ teams: z.boolean() }) });
      await agent.act(CLOSE_INVITE);
      expect(teams, 'no team can be chosen without the permission to manage teams').toBe(false);

      // When: they map a file with a role column
      await upload(agent, `${OPEN_IMPORT}, and go on to the step that maps the file's columns to fields. Stop there and import nothing`, writeCsv(data.name(`limited${MAPPING_ONLY}`), [HEADER, ...rows]));
      const fields = await namesShown(agent, 'every field the column mapping offers to map a column of the file to');
      expect(fields.filter((field) => /\broles?\b/i.test(field)), 'no role field is offered').toEqual([]);
      await agent.act('cancel this import without importing anything and stop when the Users list is shown');

      // When: they import it, mapping the role only if a role field is offered after all
      const file = writeCsv(data.name('limited'), [HEADER, ...rows]);
      const uploadAt = new Date();
      await upload(agent, allowingOutside(importStart(', and role to the role field if the mapping offers one')), file);
      expect(await importCounts(agent, basename(file), 2)).toEqual({ invited: 1, updated: 1, notImported: 0 });

      // Then, as the admin: the new person holds no role; the disabled person is updated, still disabled, with no role
      await adminSignIn(fx);
      expect(await roleCount(agent, fresh), 'the new person arrives with no role').toBe(0);
      expect(await personRow(agent, member.email), 'updated, and still disabled').toEqual({ email: member.email, name: renamed, status: disabled });
      expect(await invitationsSince(member.email, uploadAt), 'the disabled person is not invited again').toEqual([]);
      expect(await roleCount(agent, member.email), 'the disabled person gains no role either').toBe(0);
    }, async () => {
      await adminSignIn(fx);
      await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(admin.email) } });
      expect(await roleCount(agent, admin.email), 'the limited admin holds no role any more').toBe(0);
    });
  });

  /**
   * SIT-IAM-10 step 6: "The 331 invitees sign in, skip the name page because the file carried their names, and see only
   * the fields they owe." BEH-IAM-26: a required field is "asked only of people who may edit it". Two user fields of
   * the test's own, defined by a test person given the permission until tomorrow (imports.ts, fieldsAskedAfterImport):
   * one the person must fill in, one admins fill in. BEH-IAM-26 goes on: "every other required field … can be skipped":
   * the person skips every details page, the console opens, and they are Active. The fields and the role row are removed
   * at the end. retries 0.
 * `alone`: while the two required fields exist, every first sign-in on the tenant meets them, and this test reads
 * every field the page asks for, so a field another test defines at the same time would be read too.
   */
  test('a person an import creates with their names is asked at first sign-in only for the fields they owe', {
    tags: [ALONE, 'SIT-IAM-10', 'BEH-IAM-26', 'P1'],
    retries: 0,
    timeout: 20 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const fieldsAdmin = poolUser('fields-admin').email;
    const role = data.name('fields-role');
    const fields = { fieldsAdmin, owed: data.name('owed-field'), admins: data.name('admins-field') };
    const person = data.address('owes');
    await openPage(fx, '/');
    await agent.act(CREATE_FIELDS_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(fieldsAdmin), role: unique(role), date: unique(tomorrow()) } });
    await thenRemove(async () => {
      const file = writeCsv(data.name('owes'), [HEADER, ['E2E', `owes-${data.id}`, person, '']]);
      const { asked, consoleOpened } = await fieldsAskedAfterImport(fx, agent, { ...fields, person, file });
      expect(asked, 'on every details page, only the field the person owes, and no name').toEqual([fields.owed]);

      // BEH-IAM-26: "Only the name ever blocks a new person; every other required field … can be skipped". Every details
      // page was skipped with nothing filled in; then the console must be open, and the person Active
      expect(consoleOpened, 'the details pages end, and the console opens').toBe(true);
      await agent.waitFor('the console has finished loading: its navigation is shown');
      expect(await browser.url(), 'the sign-in is not stopped on a page that asks for details').not.toMatch(/\/(welcome|login)\b/);
      await adminSignIn(fx);
      expect(await personRow(agent, person), 'the person who skipped the owed field is Active').toMatchObject({ status: 'Active' });
    }, async () => {
      await removeFields(fx, agent, fields);
      await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(fieldsAdmin) } });
    });
  });

  /**
   * BEH-IAM-26: "every other required field is asked a few at a time". The brief gives no number for "a few" (an open
   * question for its author, in CLAUSES), but under any reading eight required fields are not all asked on one page.
   * Eight required fields the person fills in themselves, defined by 'fields-admin' (given the permission until
   * tomorrow); one new person imported with their names signs in. Code reads, page by page, which of the eight are
   * asked: at least one is, and no page asks all eight. The fields and the role row are removed at the end. `alone`:
   * while the fields exist, every first sign-in on the tenant meets them.
   */
  test('a new person owing eight required fields is not asked for all of them at once', {
    tags: [ALONE, 'BEH-IAM-26', 'P2'],
    retries: 0,
    timeout: 30 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const fieldsAdmin = poolUser('fields-admin').email;
    const role = data.name('many-fields-role');
    const owed = OWED_EIGHT();
    const person = data.address('owes-many');
    await openPage(fx, '/');
    await agent.act(CREATE_FIELDS_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(fieldsAdmin), role: unique(role), date: unique(tomorrow()) } });
    await thenRemove(async () => {
      const file = writeCsv(data.name('owes-many'), [HEADER, ['E2E', `owes-many-${data.id}`, person, '']]);
      const { pages } = await manyFieldsAskedAfterImport(fx, agent, { fieldsAdmin, owed, person, file });
      expectAFewAtATime(pages, owed);
    }, async () => {
      await removeOwedFields(fx, agent, { fieldsAdmin, owed });
      await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(fieldsAdmin) } });
    });
  });

  /**
   * SIT-IAM-01 step 6: "Pratik gives Ananya a role that lets her invite and manage people, and she invites the rest of
   * the team." · "Success looks like: Pratik and his deputy are working within the hour, with no IdP, and every invite
   * and role change is in the audit log." In this order: the deputy and a colleague are invited and sign in with an
   * emailed code, the deputy is given the role, invites two people and disables the colleague (the "manage people" of
   * the role, done by her and read back by the admin); then the audit log is read. retries 0: the second test reads
   * what the first did.
   * The role ends tomorrow, so the deputy, a test person the sweep removes, holds its powers for a day at most.
   */
  describe('a deputy who invites the rest of the team', { serial: true, retries: 0, tags: ['SIT-IAM-01'] }, () => {
    const role = data.name('deputy-role');
    const deputy = { email: data.address('deputy'), last: `deputy-${data.id}` };
    const team = [data.address('team-a'), data.address('team-b')];
    /** An Active person the deputy manages: she disables them. */
    const colleague = { email: data.address('managed'), last: `managed-${data.id}` };
    /** When the first test started (ms), for the audit log's test. */
    const day: { start?: number } = {};

    // Time limit: a role, an invite, four sign-ins by email code (each up to 3 tries), a role given, a second invite,
    // a disable and four readings of the Users list.
    test('a person given a role that lets them invite and manage people invites the rest of the team', {
      tags: ['P1'],
      timeout: 24 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      day.start = Date.now();
      await openPage(fx, '/');
      await agent.act(CREATE_PEOPLE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      console.log(`[provisioning] the deputy's role ${role}: ${JSON.stringify(await namesShown(agent, 'every permission the role now shown carries'))}`);

      // Given: Pratik invited her by email, and she signed in with a code and gave her name (no IdP)
      await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(deputy.email) } });
      expect(await personRow(agent, deputy.email), 'the deputy is invited').toMatchObject({ status: 'Invited' });
      await app.clearState();
      await signIn(fx, deputy.email);
      await completeWelcome(fx, 'E2E', deputy.last);
      // Given: a colleague, invited by Pratik and Active, whom she will manage
      await adminSignIn(fx);
      await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(colleague.email) } });
      await app.clearState();
      await signIn(fx, colleague.email);
      await completeWelcome(fx, 'E2E', colleague.last);

      // When: Pratik gives her the role (until tomorrow)
      await adminSignIn(fx);
      expect(await personRow(agent, colleague.email), 'the colleague is Active').toMatchObject({ status: 'Active' });
      await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(deputy.email), role: unique(role), date: unique(shortDate(daysFromNow(1))) } });
      expect(await roleCount(agent, deputy.email), 'the deputy holds the one role given').toBe(1);
      expect(await onlyRoleName(agent), 'and it is the role made to invite and manage people').toBe(role);

      // When: she signs in again and invites the rest of the team
      await app.clearState();
      await signIn(fx, deputy.email);
      await agent.act('you are signed in as {email}. ' + INVITE_BY_EMAIL, { params: { email: unique(deputy.email), emails: unique(team.join(', ')) } });
      // …and manages a person: she disables the colleague
      await agent.act('you are signed in as {me}. Open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, disable this person, {email}, and no other, confirm the disable once, and stop when the confirmation has closed', { params: { me: unique(deputy.email), email: unique(colleague.email) } });

      // Then, as the admin: both are Invited, and the colleague is no longer Active ("within the hour" runs from the
      // tenant's provisioning: see CLAUSES)
      await adminSignIn(fx);
      for (const email of team) expect(await personRow(agent, email), `${email} was invited by the deputy`).toMatchObject({ status: 'Invited' });
      const managed = await personRow(agent, colleague.email);
      expect(managed, 'the colleague is still listed').toBeDefined();
      expect(managed?.status, 'the deputy disabled the colleague').not.toBe('Active');
    });

    // My Organization's audit log, newest first, ten at a time with "Load more", each row's time written like
    // "12/1/2026, 12:32:37 PM" (organisation module, 1 Dec 2026). The
    // words of an invite's or a role's entry have not been seen: the agent says which kind each entry is, and code
    // finds the run's own entries by who made them, whom they are about and when.
    test('every invite and role change of the first day is in the audit log', {
      tags: ['P1'],
      timeout: 8 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      expect(day.start, 'the deputy test ran first in this group').toBeDefined();
      const since = (day.start ?? 0) - 2 * 60_000; // two minutes for the server's clock
      await openPage({ app, browser, screen }, '/');
      await agent.act('open "My Organization" from the left navigation, open its "Organization actions" menu and choose "View audit log". The log lists the newest entries first: press "Load more" until it shows an entry older than {since}, or until it is no longer offered, and stop', {
        params: { since: unique(new Date(since).toLocaleString('en-US')) },
      });
      const { entries } = await agent.extract('every entry the audit log shows: who did it, exactly as written; what was done, exactly as written; the person or record it is about (an email or a name), exactly as written, empty when it names none; every other text of the entry; its time written as YYYY-MM-DDTHH:MM:SS in the time the screen shows; and its kind: "invite" when it records an invitation being sent to a person, "role" when it records a role being given to a person, "other" for anything else', {
        schema: z.object({ entries: z.array(z.object({ who: z.string(), what: z.string(), about: z.string(), details: z.string(), at: z.string(), kind: z.enum(['invite', 'role', 'other']) })) }),
      });
      await agent.act('close the audit log and stop when the My Organization page is shown');

      const ours = entries.filter((e) => new Date(e.at).getTime() >= since);
      const text = (e: (typeof ours)[number]) => `${e.who} ${e.what} ${e.about} ${e.details}`.toLowerCase();
      const by = (who: string) => (e: (typeof ours)[number]) => e.who.toLowerCase().includes(who.toLowerCase());
      const about = (person: string) => (e: (typeof ours)[number]) => text(e).includes(person.toLowerCase());
      const seen = ours.map((e) => `${e.who}: ${e.what} ${e.about}`).join(' | ');

      // Pratik's invite of the deputy, and the role he gave her
      expect(ours.filter((e) => e.kind === 'invite').filter(by(ADMIN_NAME)).filter(about(deputy.email)), `the admin's invite of the deputy: ${seen}`).not.toEqual([]);
      expect(ours.filter((e) => e.kind === 'role').filter(by(ADMIN_NAME))
        .filter((e) => about(deputy.email)(e) || about(deputy.last)(e)), `the role given to the deputy: ${seen}`).not.toEqual([]);
      // The deputy's invites of the rest of the team
      for (const email of team) {
        expect(ours.filter((e) => e.kind === 'invite').filter((e) => by(deputy.last)(e) || by(deputy.email)(e)).filter(about(email)), `the deputy's invite of ${email}: ${seen}`).not.toEqual([]);
      }
    });
  });

  /**
   * BEH-IAM-10: "an email invitation can place the person in a team only with the permission to manage teams (which
   * brings the team's access)". The suite's admin may manage teams. The team is the test's own and holds a role of the
   * test's own; the person is invited into it from the invite form. Code reads that the person is a member, and that
   * their "Roles" tab holds one role, that role, through that team: the team's access came with the invitation. The other
   * half, an admin without the permission, is the limited admin's test in this file. The team is removed at the end (the role
   * stays for the shared cleanup).
   */
  test('an email invitation by an admin who may manage teams places the person in the team chosen, and the person holds the team\'s role through it', {
    tags: ['BEH-IAM-10', 'P2'],
    retries: 0,
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const team = data.name('invite-team');
    const role = data.name('invite-team-role');
    const email = data.address('team-invitee');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      // Given: the team, holding the role
      await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
      await agent.act(GIVE_ROLE_TO_TEAM, { params: { team: unique(team), role: unique(role) } });

      // When: the admin invites the person into the team
      await agent.act(INVITE_INTO_TEAM, { params: { email: unique(email), team: unique(team) } });
      expect(await personRow(agent, email), 'invited').toMatchObject({ status: 'Invited' });

      // Then: a member of the team, holding the team's role through it
      expect(await isMember(agent, team, email), 'the invited person is a member of the team').toBe(true);
      expect(await roleCount(agent, email), 'the person holds one role').toBe(1);
      const { rows } = await agent.extract('every role row on this "Roles" tab: the name of the team it comes through, exactly as written, or an empty text when it is given to the person directly', { schema: z.object({ rows: z.array(z.object({ team: z.string() })) }) });
      expect(rows.map((row) => row.team.trim()), 'held through the team').toEqual([team]);
      expect(await onlyRoleName(agent), 'the team\'s role').toBe(role);
    }, () => removeTeams(agent, [team]));
  });
});
