import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { mailsSince } from '../../lib/mailosaur.ts';
import { ALONE, knownBug } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { createFromEssentials, currentOrganization, inOrganization } from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';
import { CREATE_PROFILE_OVER, GIVE_UNTIL, LEAVE, REVOKE_HOLDER } from '../app/access.ts';
import { SEARCH_PROFILES, removeProfile } from './clients.ts';
import { CREATE_EMPTY_TEAM, GIVE_TEAM_UNTIL, INVITE_INTO_TEAM, isMember, removeTeams } from './teams.ts';
import { IAM_CONTEXT, IAM_SESSION, iamNames, ownersProfileName, poolUser, setupRoles } from './iam.ts';
import {
  CLOSE_INVITE, HEADER as BASE, MAPPING_ONLY, OPEN_IMPORT, UPLOAD_WAIT, allowingOutside, detailShown, emailsFound, fieldsAskedAfterImport,
  MSP_ORG_ONLY, expectAFewAtATime, manyFieldsAskedAfterImport, removeOwedFields, importCounts, importStart, mapTo, outcome, personRow, removeFields, resultsFile, sampleColumns, upload, writeCsv,
} from './imports.ts';
import { CREATE_FIELDS_ROLE, CREATE_PEOPLE_ROLE, DESCRIPTION } from './roles.ts';

/**
 * Importing people in the MSP organisation, where the import gives access profiles: "In the MSP organisation the same
 * flow offers an access-profile column instead of a role column" (SIT-IAM-10). A direct customer has no access
 * profiles; its import is in provisioning.direct.e2e.ts, the rest of the import in provisioning.e2e.ts.
 * Brief: SIT-IAM-10 · BEH-IAM-10 (EX-IAM-10.1 is told of a direct customer: provisioning.direct.e2e.ts)
 */
type Agent = TestFixtures['agent'];
const data = iamNames();

/** The import's columns here: those of every tenant (imports.ts HEADER) and access_profile. */
const HEADER = ['first_name', 'last_name', 'email', 'access_profile', 'note'];
const IMPORT_WITH_PROFILES = allowingOutside(importStart(', and access_profile to the access profile field'));
const ORGANISATION = 'MSP owner organization';
/** A new phone number in the file: digits only, so that no cell starts with + (a formula in a spreadsheet). */
const PHONE = '02079460123';
const digits = (text: string) => text.replace(/\D/g, '');
const OPEN_PERSON_PROFILES = 'open the profile of the person with the email {email} from the Users list now shown, show the access profiles this person holds, and stop when they are shown';

/** Gives `person` a profile of the test's own over the MSP organisation, carrying `role`, until tomorrow. */
async function grantUntilTomorrow(agent: Agent, profile: string, role: string, person: { email: string; name: string }) {
  await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(role), organisation: ORGANISATION } });
  await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(person.email), person: unique(person.name), date: unique(shortDate(daysFromNow(1))) } });
  expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'the test person holds the profile').toEqual([person.name]);
}
async function revoke(agent: Agent, profile: string, person: { name: string }) {
  await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(person.name) } });
  expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'the test person holds the profile no longer').not.toContain(person.name);
}

/** The invitations that reached `email` since `since` (BEH-IAM-10: an import "never sends a second invitation"). */
const invitationsSince = async (email: string, since: Date) =>
  (await mailsSince(email, since)).filter((mail) => /invit/i.test(`${mail.subject} ${mail.text}`)).map((mail) => mail.subject);

describe('IAM provisioning with access profiles', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // SIT-IAM-10 step 7, for the sample file of step 1 as well as for the mapping.
  test('the import in the MSP organisation offers an access-profile column instead of a role column', {
    tags: ['SIT-IAM-10', 'P2'],
    timeout: 5 * 60_000 + 2 * UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const file = writeCsv(data.name(`columns${MAPPING_ONLY}`), [['first_name', 'last_name', 'email', 'role', 'access_profile'], ['E2E', `columns-${data.id}`, data.address('columns'), setupRoles().main, '']]);
    await openPage({ app, browser, screen }, '/');
    const columns = await sampleColumns(agent, browser);
    expect(columns.filter((column) => /access.?profile/i.test(column)), 'the sample has an access-profile column').not.toEqual([]);
    expect(columns.filter((column) => /\broles?\b/i.test(column) && !/access.?profile/i.test(column)), 'and no role column').toEqual([]);
    await agent.act('cancel this import without importing anything and stop when the Users list is shown');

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
  test('an import updates an existing person, who stays disabled and gains the profile in the file', {
    ...knownBug('27 Nov 2026 (run 7): a one-row file for an existing, disabled person (a new last name and an access profile) is not imported: "Import of <file> is complete: none of the file’s rows could be imported.", so the person is not updated ({ invited: 0, updated: 0, notImported: 1 })', 'SIT-IAM-10', 'BEH-IAM-10', 'P1'),
    retries: 0,
    timeout: 8 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const member = poolUser('import');
    const renamed = `E2E renamed-${data.id}`;
    const file = writeCsv(data.name('member'), [HEADER, ['E2E', `renamed-${data.id}`, member.email, ownersProfileName(), '']]);
    await openPage({ app, browser, screen }, '/');

    // Given: the existing member is disabled. The word the list uses for it is the lifecycle known bug's (iam.ts,
    // DISABLED_STATUS): here the state is neither Active nor Invited, and is the same after the import.
    await agent.act('open "Users" from the left navigation, empty the "Search users" box and type {email} in it, disable the person with that email, confirm the disable, and stop when the Users list is shown again', { params: { email: unique(member.email) } });
    const disabled = (await personRow(agent, member.email))?.status;
    expect(['', 'Active', 'Invited'], 'switched off: listed, and neither Active nor Invited').not.toContain(disabled ?? '');

    // When
    const uploadAt = new Date();
    await upload(agent, IMPORT_WITH_PROFILES, file);

    // Then: one row, updated. The results file is read first, so that a refused row says why (the profile, or the person)
    const counts = await importCounts(agent, basename(file), 1);
    const [row] = (await resultsFile(agent, browser, basename(file))).map(outcome);
    expect(counts, `one row, updated; the results file says: "${row?.said}"`).toEqual({ invited: 0, updated: 1, notImported: 0 });
    // "updates their details": the detail is the last name, the one the file plainly carries for this person (Points to
    // note give a phone number as an example; the import's phone field has not been seen in a trace).
    // Under the new name, still disabled and not invited again
    expect(await personRow(agent, member.email)).toEqual({ email: member.email, name: renamed, status: disabled });
    // "never sends a second invitation": none has reached their inbox since the upload
    expect(await invitationsSince(member.email, uploadAt), 'no invitation is sent to them again').toEqual([]);
    // And holding the access profile in their row
    await agent.act('open the profile of the person with the email {email} from the Users list now shown, show the access profiles this person holds, and stop when they are shown', { params: { email: unique(member.email) } });
    expect(await namesShown(agent, 'the name of every access profile this person holds')).toContain(ownersProfileName());
    // SIT-IAM-10 step 4: the results file says so too: "a disabled person updated"
    expect(row?.said, 'the results file says the person was updated').toMatch(/updat/i);
  });

  /**
   * BEH-IAM-10: "adds the role or profile in the file; it never removes access" · SIT-IAM-10 step 4: "A colleague
   * already in Lighthouse gets her new phone number, and the role in her row is added to the roles she already had".
   * The person holds the setup's owners profile; the test makes a second profile (in the words the setup used on 27 Nov
   * 2026), and the file carries only that second one, and a new phone number for the "Phone number" field (the
   * direct tenant's mapping, 1 Dec 2026; the MSP's has not been seen).
   * Not marked: an existing person's row was not imported in "an import updates an existing person …" (run 7); if
   * this fails at the counts the same way, it is that bug, with no profile left out of the file.
   * retries 0: it gives its pool user a profile and renames them.
   */
  test('an import adds the profile in the file to the ones the person holds and removes none', {
    tags: ['SIT-IAM-10', 'BEH-IAM-10', 'P1'],
    retries: 0,
    timeout: 10 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('import-holder');
    const held = ownersProfileName();
    const extra = data.name('extra');
    await openPage({ app, browser, screen }, '/');

    // Given: the person holds the owners profile, and a second profile exists that they do not hold
    await agent.act('open "Access profiles" from the left navigation, open the access profile {profile}, and give it directly, with no end date, to exactly this one person: {name} (email {email}). Give it to nobody else, and stop when that person is listed among the people who hold the profile', {
      params: { profile: unique(held), name: unique(person.name), email: unique(person.email) },
    });
    expect(await namesShown(agent, 'the name of every person who holds this access profile directly')).toContain(person.name);
    await agent.act('open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for the MSP owner organization. In the form, choose {role} in the list of roles and close that list before you choose the organization; choose "MSP owner organization" and close that list too, then create the profile once. Stop when the profile has been created', {
      params: { profile: unique(extra), role: unique(setupRoles().second) },
    });

    // When: a row for the person, under a new last name, that carries only the second profile
    const file = writeCsv(data.name('holder'), [[...HEADER, 'phone'], ['E2E', `kept-${data.id}`, person.email, extra, '', PHONE]]);
    await upload(agent, allowingOutside(importStart(`, and access_profile to the access profile field${mapTo('phone', 'Phone number')}`)), file);

    // Then: updated, and holding both profiles
    expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 0, updated: 1, notImported: 0 });
    expect(await personRow(agent, person.email)).toMatchObject({ name: `E2E kept-${data.id}` });
    await agent.act('open the profile of the person with the email {email} from the Users list now shown, show the access profiles this person holds, and stop when they are shown', { params: { email: unique(person.email) } });
    expect(await namesShown(agent, 'the name of every access profile this person holds')).toEqual(expect.arrayContaining([held, extra]));
    expect(digits(await detailShown(agent, person.email, 'phone number')), 'the new phone number').toBe(PHONE);
  });

  /**
   * BEH-IAM-10 in the MSP organisation (EX-IAM-10.1 is told of a direct customer, provisioning.direct.e2e.ts): "an import's role column (access-profile column in the MSP
   * organisation) is offered only with the permission to assign it" · SIT-IAM-10 Watch for: "the role column works for
   * an admin without the permission to assign". The admin is a test person given, until tomorrow, a profile of the
   * test's own over the MSP organisation whose role lets them invite and manage people only; the row is revoked at the
   * end, whatever the checks found. retries 0: names are new on a retry.
   */
  test('an admin who may invite and manage people but not assign access profiles or manage teams is offered no access-profile column and no team on an invitation, and the people the import creates hold none', {
    tags: ['SIT-IAM-10', 'BEH-IAM-10', 'P1'],
    retries: 0,
    timeout: 20 * 60_000 + 2 * UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const admin = poolUser('import-admin');
    const role = data.name('people-role');
    const profile = data.name('people-profile');
    const fresh = data.address('limited-new');
    const row = ['E2E', `limited-${data.id}`, fresh, ownersProfileName(), ''];
    await openPage(fx, '/');
    await agent.act(CREATE_PEOPLE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      await grantUntilTomorrow(agent, profile, role, admin);

      await app.clearState();
      await signIn(fx, admin.email);

      // BEH-IAM-10: "an email invitation can place the person in a team only with the permission to manage teams": the
      // invite form, read by the limited admin signed in above (who may not manage teams), offers no team to put people
      // in (the form's "Choose teams for access", 23 Nov 2026)
      await agent.act('open "Users" from the left navigation, press "Invite users" and choose to invite by email addresses, and stop with that form open; type nothing and send nothing');
      const { teams } = await agent.extract('whether the invite form now open offers a choice of teams to put the invited people in (such as "Choose teams for access") that can be used now: false when there is none, or it is disabled', { schema: z.object({ teams: z.boolean() }) });
      await agent.act(CLOSE_INVITE);
      expect(teams, 'no team can be chosen without the permission to manage teams').toBe(false);

      // When: they map a file with an access-profile column
      await upload(agent, `${OPEN_IMPORT}, and go on to the step that maps the file's columns to fields. Stop there and import nothing`, writeCsv(data.name(`limited${MAPPING_ONLY}`), [HEADER, row]));
      const fields = await namesShown(agent, 'every field the column mapping offers to map a column of the file to');
      expect(fields.filter((field) => /access.?profile/i.test(field)), 'no access-profile field is offered').toEqual([]);
      await agent.act('cancel this import without importing anything and stop when the Users list is shown');

      // When: they import it, mapping the profile only if such a field is offered after all
      const file = writeCsv(data.name('limited'), [HEADER, row]);
      await upload(agent, allowingOutside(importStart(', and access_profile to the access profile field if the mapping offers one')), file);
      expect(await importCounts(agent, basename(file), 1)).toEqual({ invited: 1, updated: 0, notImported: 0 });

      // Then, as the admin: the new person holds no access profile
      await adminSignIn(fx);
      expect(await personRow(agent, fresh), 'the new person is listed').toMatchObject({ email: fresh });
      await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(fresh) } });
      await agent.waitFor('the person\'s access profiles have finished loading');
      expect(await namesShown(agent, 'the name of every access profile this person holds'), 'the new person arrives with no access profile').toEqual([]);
    }, async () => {
      await adminSignIn(fx);
      await revoke(agent, profile, admin);
    });
  });

  /**
   * SIT-IAM-10 step 6, in the MSP organisation: "The 331 invitees sign in, skip the name page because the file carried
   * their names, and see only the fields they owe." The fields' definer holds the permission through a profile of the
   * test's own until tomorrow (imports.ts, fieldsAskedAfterImport). The fields apply to the MSP organisation only
 * (MSP_ORG_ONLY), and are removed at the end with the row. `alone`: while the two required fields exist, every first
 * sign-in in the MSP organisation meets them, and this test reads every field the page asks for.
   */
  test('a person an import creates with their names is asked at first sign-in only for the fields they owe', {
    tags: [ALONE, 'SIT-IAM-10', 'BEH-IAM-26', 'P1'],
    retries: 0,
    timeout: 22 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-admin');
    const role = data.name('fields-role');
    const profile = data.name('fields-profile');
    const fields = { fieldsAdmin: definer.email, owed: data.name('owed-field'), admins: data.name('admins-field') };
    const person = data.address('owes');
    await openPage(fx, '/');
    await agent.act(CREATE_FIELDS_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await grantUntilTomorrow(agent, profile, role, definer);
    await thenRemove(async () => {
      const file = writeCsv(data.name('owes'), [BASE, ['E2E', `owes-${data.id}`, person, '']]);
      const { asked, consoleOpened } = await fieldsAskedAfterImport(fx, agent, { ...fields, person, file, scope: MSP_ORG_ONLY });
      expect(asked, 'on every details page, only the field the person owes, and no name').toEqual([fields.owed]);
      expect(consoleOpened, 'every details page was read: they end, and the console opens').toBe(true);
    }, async () => {
      await removeFields(fx, agent, fields);
      await revoke(agent, profile, definer);
    });
  });

  /**
   * BEH-IAM-26: "every other required field is asked a few at a time", in the MSP organisation. The brief gives no
   * number for "a few" (an open question for its author, in CLAUSES), but under any reading eight required fields are
   * not all asked on one page. Eight required fields the person fills in themselves, for the MSP organisation only
   * (MSP_ORG_ONLY), defined by 'fields-admin' through a profile of the test's own until tomorrow; one new person
   * imported with their names signs in. Code reads, page by page, which of the eight are asked: at least one is, and no
   * page asks all eight. The fields and the profile's row are removed at the end. `alone`: while the fields exist,
   * every first sign-in in the MSP organisation meets them.
   */
  test('a new person owing eight required fields is not asked for all of them at once', {
    tags: [ALONE, 'BEH-IAM-26', 'P2'],
    retries: 0,
    timeout: 32 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-admin');
    const role = data.name('many-fields-role');
    const profile = data.name('many-fields-profile');
    const owed = Array.from({ length: 8 }, (_, i) => data.name(`many-owed-${String(i + 1).padStart(2, '0')}`));
    const person = data.address('owes-many');
    await openPage(fx, '/');
    await agent.act(CREATE_FIELDS_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await grantUntilTomorrow(agent, profile, role, definer);
    await thenRemove(async () => {
      const file = writeCsv(data.name('owes-many'), [BASE, ['E2E', `owes-many-${data.id}`, person, '']]);
      const { pages } = await manyFieldsAskedAfterImport(fx, agent, { fieldsAdmin: definer.email, owed, person, file, scope: MSP_ORG_ONLY });
      expectAFewAtATime(pages, owed);
    }, async () => {
      await removeOwedFields(fx, agent, { fieldsAdmin: definer.email, owed });
      await revoke(agent, profile, definer);
    });
  });

  /**
   * SIT-IAM-10 Watch for: "the import writes into another organisation". A client of the test's own (clients.ts); the
   * admin works in it through the switcher and comes back, imports two new people in the MSP organisation, finds both
   * there, then works in the client again and finds neither (and switches back). The client stays until a sweep removes such clients.
   */
  test('an import in the MSP organisation writes its people there and into no client organisation', {
    tags: ['SIT-IAM-10', 'P0'],
    timeout: 14 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const client = data.name('import-client');
    const people = [data.address('here-a'), data.address('here-b')];
    const file = writeCsv(data.name('here'), [BASE, ...people.map((email, at) => ['E2E', `here-${at}-${data.id}`, email, ''])]);
    await openPage({ app, browser, screen }, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, data.address('import-client'));
    // The console works in the client first and comes back, so that an import that wrote into the organisation last
    // worked in (a stale context) would write into the client read below
    await inOrganization(agent, client, own, async () => {});

    await upload(agent, allowingOutside(importStart()), file);
    expect(await importCounts(agent, basename(file), 2)).toEqual({ invited: 2, updated: 0, notImported: 0 });
    for (const email of people) expect(await personRow(agent, email), `${email} is in the MSP organisation`).toMatchObject({ email });

    const inClient = await inOrganization(agent, client, own, () => emailsFound(agent, data.name('here-')));
    expect(inClient, 'the client organisation has none of them').toEqual([]);
  });

  /**
   * BEH-IAM-10: "an email invitation can place the person in a team only with the permission to manage teams (which
   * brings the team's access)", in the MSP organisation, where a team's access is an access profile. The suite's admin
   * may manage teams. The team is the test's own and holds, until tomorrow, a profile of the test's own over the MSP
   * organisation; the person is invited into it from the invite form. Code reads that the person is a member, and that
   * their Access profiles tab lists that profile, through that team, and nothing else: the team's access came with the
   * invitation. The other half, an admin without the permission, is the limited admin's test in this file. The team and
   * the profile are removed at the end.
   */
  test('an email invitation by an admin who may manage teams places the person in the team chosen, and the person holds the team\'s access profile through it', {
    tags: ['BEH-IAM-10', 'P2'],
    retries: 0,
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const team = data.name('invite-team');
    const profile = data.name('invite-team-profile');
    const email = data.address('team-invitee');
    const ROWS = z.object({ rows: z.array(z.object({ profile: z.string(), team: z.string() })) });
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      // Given: the team, holding the profile
      await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
      await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(setupRoles().second), organisation: ORGANISATION } });
      await agent.act(GIVE_TEAM_UNTIL, { params: { profile: unique(profile), team: unique(team), date: unique(shortDate(daysFromNow(1))) } });
      expect(await namesShown(agent, 'the name of every team that holds this access profile'), 'the team holds the profile').toEqual([team]);

      // When: the admin invites the person into the team
      await agent.act(INVITE_INTO_TEAM, { params: { email: unique(email), team: unique(team) } });
      expect(await personRow(agent, email), 'invited').toMatchObject({ status: 'Invited' });

      // Then: a member of the team, holding the team's profile through it
      expect(await isMember(agent, team, email), 'the invited person is a member of the team').toBe(true);
      await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its Access profiles tab, and stop when that tab is shown; change nothing', { params: { email: unique(email) } });
      await agent.waitFor('the person\'s access profiles have finished loading');
      const { rows } = await agent.extract('every access profile listed on this Access profiles tab: its name exactly as written, and the name of the team it comes through, exactly as written, or an empty text when it is given to the person directly', { schema: ROWS });
      expect(rows.map((row) => ({ profile: row.profile.trim(), team: row.team.trim() })), 'the team\'s profile, through the team, and nothing else').toEqual([{ profile, team }]);
    }, async () => {
      await removeTeams(agent, [team]);
      await removeProfile(agent, profile);
    });
  });
});
