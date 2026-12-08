import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ADMIN_NAME, adminSignIn, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { ALONE } from '../../lib/suites.ts';
import { tenantEnv } from '../../lib/tenant.ts';
import { thenRemove } from '../app/cleanup.ts';
import {
  BULK_GIVE, EDIT_NAME_AND_DESCRIPTION, NAME_AND_DESCRIPTION, PHONES, READ_NAME_AND_DESCRIPTION, SET_PHONE, EDIT_DESCRIPTION, expectGrantChange, expectIdentityAndSignIn, expectRowChange, listed,
  madeTheRow, myOrganizationAudit, expectBothSaves, overlappingSaves, said, startedAt,
} from './audit-log.ts';
import { IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, iamNames, ownersGrantedOn, poolUser, setupRoles } from './iam.ts';
import { HEADER, UPLOAD_WAIT, allowingOutside, detailShown, importCounts, importStart, upload, withAllowedDomain, writeCsv } from './imports.ts';
import { DESCRIPTION, GIVE_ROLE_UNTIL, REVOKE_ALL_ROLES, roleCount } from './roles.ts';
import { CREATE_ROLE, GIVE_ROLE, LEAVE } from '../app/access.ts';

/**
 * Who gave an assignment and when, on a direct customer: the setup's role given directly. The MSP's version, on an
 * access profile, is audit.msp.e2e.ts.
 * Brief: SIT-IAM-15 ("Watch for: an assignment lacks who gave it and when"). SIT-IAM-15 is told in an MSP client
 * (CFG-IAM-E, "Where:"), so this test, in a direct customer's file, carries a priority only; the clause's mapping names it.
 * BEH-IAM-24: what a change writes in My Organization's audit log (audit-log.ts), with the MSP's version, in a client of
 * the test's own, in audit.msp.e2e.ts.
 *
 * The first test is read-only. The assignment read is the setup's: the admin gave the setup's main role directly to
 * 'shared' on the day in the pool file. The role's row on a person's "Roles" tab did not show the role's name on 1 Dec
 * 2026, so the row is opened, and its details are read. Who the admin is, is read from the Users list by the admin's
 * email (APP_ADMIN_EMAIL_DIRECT), as in the MSP's version.
 * The BEH-IAM-24 tests make their own roles and invite their own people (`iam-e2e-…`, swept by a later setup), and find
 * their entries among everyone else's by the names they made and by the time.
 */
const ADMIN_EMAIL = tenantEnv('APP_ADMIN_EMAIL') ?? '';
const data = iamNames();

const DETAILS = z.object({ role: z.string(), givenBy: z.string(), givenOn: z.string() });
const PEOPLE = z.object({ people: z.array(z.object({ email: z.string(), name: z.string() })) });
const DESCRIBED = z.object({ description: z.string() });

describe('IAM audit of a role', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  test('a role given directly shows who gave it and when', { tags: ['P1'] }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // read only
    const role = setupRoles().main;
    await openPage({ app, browser, screen }, '/');

    // The admin's name, as the console shows it
    await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, and stop when the list shows the result of that search', { params: { email: unique(ADMIN_EMAIL) } });
    const { people } = await agent.extract('the email and the name of every person in the Users table, each exactly as written; an empty list when none is shown', { schema: PEOPLE });
    const admin = people.find((person) => person.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase())?.name;
    expect(admin, 'the admin is listed with a name').toBeTruthy();

    // The setup's role: the row of 'shared' given on the setup's day, opened by the row itself
    await agent.act('empty the "Search users" box, type exactly {email} into it, open the profile of the person with that email and its "Roles" tab, open the row of the role {role} (the one granted on {day}) by clicking the row itself, not its actions menu, and stop when the details of that assignment are shown; change nothing', {
      params: { email: unique(holder.email), role: unique(role), day: unique(ownersGrantedOn()) },
    });
    const details = await agent.extract('from the details of the role assignment now shown: the name of its role, who gave or assigned it (only the name), and the date it was given or assigned (only the date), each exactly as written; an empty text for one the screen does not show', { schema: DETAILS });
    expect(details, 'who gave it and when').toEqual({ role, givenBy: admin, givenOn: ownersGrantedOn() });
  });

  /**
   * BEH-IAM-24: "Every change to identity, access or sign-in writes an audit event naming who or what made it, with
   * before and after". Two changes of access: a role of the test's own given to a person it invites, and that role's
   * description changed. Each must be one entry, by the admin, whose before and after are the change's.
   */
  test('a role given and a role changed each write one audit entry naming who did it, with the before and the after', {
    tags: ['BEH-IAM-24', 'P0'],
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const role = data.name('audited-role');
    const person = data.address('audited-person');
    const changed = `Changed by the IAM end-to-end tests ${data.id}`;
    await openPage({ app, browser, screen }, '/');
    const since = startedAt();
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(person) } });

    // When: the role is given, then its description is changed
    await agent.act(GIVE_ROLE, { params: { email: unique(person), role: unique(role) } });
    expect(await roleCount(agent, person), 'the role is given').toBe(1);
    await agent.act(EDIT_DESCRIPTION, { params: { role: unique(role), text: unique(changed) } });
    expect((await agent.extract('the description of the role now open, exactly as written', { schema: DESCRIBED })).description.trim()).toBe(changed);

    // Then: one entry for each, by the admin, with the before and the after
    const entries = (await myOrganizationAudit(agent, since)).filter((e) => said(e).includes(role.toLowerCase()));
    const given = entries.filter((e) => e.kind === 'grant' && said(e).includes(person));
    expect(given, `one entry for the role given: ${listed(entries)}`).toHaveLength(1);
    expect(given[0]?.who, 'who gave it').toContain(ADMIN_NAME);
    expect(given[0]?.to.toLowerCase(), 'after: the person holds the role').toContain(role.toLowerCase());
    expect(given[0]?.from.toLowerCase(), 'before: the person did not hold the role').not.toContain(role.toLowerCase());
    const edits = entries.filter((e) => e.kind === 'edit' && said(e).includes(changed.toLowerCase()));
    expect(edits, `one entry for the description changed: ${listed(entries)}`).toHaveLength(1);
    expect(edits[0]?.who, 'who changed it').toContain(ADMIN_NAME);
    expect({ from: edits[0]?.from.trim(), to: edits[0]?.to.trim() }, 'the description before and after').toEqual({ from: DESCRIPTION, to: changed });
  });

  /**
   * BEH-IAM-24: "Every change to identity, access or sign-in writes an audit event naming who or what made it, with
   * before and after", for identity and sign-in (access is the test above's). Identity: the phone number of a person the
   * test invites, set by the admin and then changed, so that the second change has a before. Sign-in: an allowed domain
   * of the test's own added to My Organization (its sign-in setup, imports.ts withAllowedDomain) and removed again: the
   * add has it after, the removal before. Each change must be one entry, by the admin (audit-log.ts,
   * expectIdentityAndSignIn). `alone`: the organisation's allowed domains are what every invite of the tenant meets.
   */
  test('a person\'s details changed twice and an allowed domain added and removed each write one audit entry naming who did it, with the before and the after', {
    tags: [ALONE, 'BEH-IAM-24', 'P1'],
    retries: 0,
    timeout: 16 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const person = data.address('audited-details');
    const domain = `${data.name('audited-domain')}.example.com`;
    await openPage({ app, browser, screen }, '/');
    const since = startedAt();
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(person) } });

    // When: the person's phone number is set, then changed
    for (const phone of PHONES) {
      await agent.act(SET_PHONE, { params: { email: unique(person), phone: unique(phone) } });
      expect((await detailShown(agent, person, 'phone number')).replace(/\D/g, ''), 'the phone number is saved').toBe(phone);
    }

    // When: an allowed domain is added, and removed again
    await withAllowedDomain(agent, domain, async () => {});

    // Then: one entry for each, by the admin, with the before and the after
    expectIdentityAndSignIn(await myOrganizationAudit(agent, since), person, domain);
  });

  /**
   * BEH-IAM-24: "a bulk assignment one event with a count". Two people the test invites are given one role of the
   * test's own together, from the Users list's selection: one entry for the assignment, which counts 2.
   */
  test('a role given to two people together writes one audit entry with the count', {
    tags: ['BEH-IAM-24', 'P0'],
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const role = data.name('bulk-role');
    const people = [data.address('bulk-given-a'), data.address('bulk-given-b')];
    await openPage({ app, browser, screen }, '/');
    const since = startedAt();
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(people.join(', ')) } });

    // When: one assignment to both
    await agent.act(BULK_GIVE, { params: { emails: unique(people.join(', ')), role: unique(role) } });
    for (const person of people) expect(await roleCount(agent, person), `${person} holds the role`).toBe(1);

    // Then: one entry for the assignment, with its count
    const entries = (await myOrganizationAudit(agent, since)).filter((e) => e.kind === 'grant' && said(e).includes(role.toLowerCase()));
    expect(entries, `one entry for the assignment: ${listed(entries)}`).toHaveLength(1);
    expect(entries[0]?.who).toContain(ADMIN_NAME);
    expect(entries[0]?.count, `it counts the two people: ${listed(entries)}`).toBe(2);
    expectGrantChange(entries[0], role, listed(entries));
  });

  /**
   * BEH-IAM-24: "an import writes one event per row grouped by its job". A three-row file of new people of the test's
   * own: one entry for each row, each naming its person, all three under one job.
   */
  test('an import of three people writes one audit entry per row, all under the import\'s job', {
    tags: ['BEH-IAM-24', 'P0'],
    retries: 0,
    timeout: 10 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const people = ['audit-row-a', 'audit-row-b', 'audit-row-c'].map((label) => ({ label, email: data.address(label) }));
    const file = writeCsv(data.name('audit-rows'), [HEADER, ...people.map((p) => ['E2E', `${p.label}-${data.id}`, p.email, ''])]);
    await openPage({ app, browser, screen }, '/');
    const since = startedAt();

    await upload(agent, allowingOutside(importStart()), file);
    expect(await importCounts(agent, basename(file), 3)).toEqual({ invited: 3, updated: 0, notImported: 0 });

    const entries = await myOrganizationAudit(agent, since);
    const rows = people.map((p) => entries.filter((e) => said(e).includes(p.email)));
    for (const [i, found] of rows.entries()) expect(found, `one entry for ${people[i]?.email}: ${listed(entries)}`).toHaveLength(1);
    expect(rows.map((found) => found.filter(madeTheRow).length), `each row's entry names who or what made it: ${listed(entries)}`).toEqual([1, 1, 1]);
    const jobs = rows.map((found) => found[0]?.job.trim() ?? '');
    expect(jobs[0], 'the entries name their job').not.toBe('');
    expect(new Set(jobs).size, `all three under one job: ${jobs.join(' | ')}`).toBe(1);
    for (const [i, p] of people.entries()) expectRowChange(rows[i]?.[0], { email: p.email, last: `${p.label}-${data.id}` }, listed(entries));
  });

  /**
   * BEH-IAM-24: "when two admins save the same record, the last save wins, nothing is left half-changed, and both saves
   * are audited". The second admin is 'audit-admin', given until tomorrow a role that lets them manage roles (its
   * permissions picked by what they do: their labels have not been seen for this); the two saves follow each other in
   * one browser, the second admin's last. Each save changes two things of the role, its name and its description
   * (audit-log.ts, EDIT_NAME_AND_DESCRIPTION), so that "half-changed" can be seen: the role must show exactly the last
   * save's pair. The role row is revoked at the end, whatever the checks found.
   */
  test('two admins who save the same role in turn: the last save wins whole, and both saves are audited', {
    tags: ['BEH-IAM-24', 'P0'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const second = poolUser('audit-admin');
    const role = data.name('two-saves');
    const managing = data.name('roles-admin');
    const first = { name: `${role}-first`, description: `First save ${data.id}` };
    const last = { name: `${role}-last`, description: `Last save ${data.id}` };
    const shown = async () => {
      const read = await agent.extract(READ_NAME_AND_DESCRIPTION, { schema: NAME_AND_DESCRIPTION });
      return { name: read.name.trim(), description: read.description.trim() };
    };
    await openPage(fx, '/');
    const since = startedAt();
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step, read the permissions it offers and tick, once each, "Read User" and those that let the holder see and change roles; tick nothing else. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved', {
      params: { role: unique(managing), description: DESCRIPTION },
    });
    await thenRemove(async () => {
      await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(second.email), role: unique(managing), date: unique(shortDate(daysFromNow(1))) } });
      expect(await roleCount(agent, second.email), 'the second admin holds the one role').toBe(1);

      // The admin saves first; the second admin saves last
      await agent.act(EDIT_NAME_AND_DESCRIPTION, { params: { role: unique(role), name: unique(first.name), text: unique(first.description) } });
      expect(await shown(), 'the first save').toEqual(first);
      await app.clearState();
      await signIn(fx, second.email);
      await agent.act('you are signed in as {email}. ' + EDIT_NAME_AND_DESCRIPTION, { params: { email: unique(second.email), role: unique(role), name: unique(last.name), text: unique(last.description) } });

      // Then: the last save wins, whole: its name and its description, nothing of the first left
      await adminSignIn(fx);
      await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open the one role whose name begins with {role}, and stop when it is shown; change nothing', { params: { role: unique(role) } });
      expect(await shown(), 'the last save wins, nothing of the first left').toEqual(last);

      // Then: both saves are audited, each under the one who made it
      const edits = (await myOrganizationAudit(agent, since)).filter((e) => e.kind === 'edit' && said(e).includes(role.toLowerCase()));
      expect(edits.filter((e) => e.who.includes(ADMIN_NAME) && said(e).includes(first.description.toLowerCase())), `the admin's save: ${listed(edits)}`).toHaveLength(1);
      expect(edits.filter((e) => e.who.includes(second.name) && said(e).includes(last.description.toLowerCase())), `the second admin's save: ${listed(edits)}`).toHaveLength(1);
    }, async () => {
      await adminSignIn(fx);
      await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(second.email) } });
      expect(await roleCount(agent, second.email), 'the second admin holds no role any more').toBe(0);
    });
  });
  /**
   * BEH-IAM-24: "when two admins save the same record, the last save wins, nothing is left half-changed, and both saves
   * are audited", for saves that overlap: the role's edit is opened in one tab, the role is saved from a second tab, and
   * then the first tab's edit, opened before that save, is saved (audit-log.ts, overlappingSaves). The last save is the
   * first tab's: the role must show exactly its pair, nothing of the other, and each save must have its own entry. Both
   * saves are the admin's: two people signed in at once is in coverage.ts. The test above has two admins, in turn.
   */
  test('two saves of the same role that overlap: the last save wins whole, and both saves are audited', {
    tags: ['BEH-IAM-24', 'P1'],
    retries: 0,
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const role = data.name('overlap');
    const last = { name: `${role}-last`, description: `Saved last ${data.id}` };
    const other = { name: `${role}-other`, description: `Saved between ${data.id}` };
    await openPage(fx, '/');
    const since = startedAt();
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });

    await overlappingSaves(fx, agent, role, last, other);

    // Then: the last save wins, whole
    await openPage(fx, '/');
    await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open the one role whose name begins with {role}, and stop when it is shown; change nothing', { params: { role: unique(role) } });
    const read = await agent.extract(READ_NAME_AND_DESCRIPTION, { schema: NAME_AND_DESCRIPTION });
    expect({ name: read.name.trim(), description: read.description.trim() }, 'the last save wins, nothing of the other left').toEqual(last);

    // Then: both saves are audited, each once, by the admin, its after the save's (the last save's before may be the other's)
    expectBothSaves((await myOrganizationAudit(agent, since)).filter((e) => e.kind === 'edit' && said(e).includes(role.toLowerCase())), [other, last]);
  });
});
