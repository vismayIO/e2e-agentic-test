import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { ADMIN_NAME, adminSignIn } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { ALONE } from '../../lib/suites.ts';
import { tenantEnv, tenantVar } from '../../lib/tenant.ts';
import { INVITE, createFromEssentials, currentOrganization, inOrganization, openAuditLog, openClient, switchTo } from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';
import { CREATE_PROFILE_OVER, CREATE_ROLE, GIVE_ROLE, GIVE_UNTIL, LEAVE, REVOKE_HOLDER } from '../app/access.ts';
import { signInThroughLink } from '../app/sign-in.ts';
import { IAM_CONTEXT, IAM_SESSION, IAM_TENANT_OWNER_EMAIL, iamNames, ownersGrantedOn, ownersProfileName, poolUser, setupRoles } from './iam.ts';
import {
  BULK_GIVE, EDIT_DESCRIPTION, NAME_AND_DESCRIPTION, PHONES, READ_NAME_AND_DESCRIPTION, SET_PHONE, clientAudit, expectBothSaves, expectGrantChange, expectIdentityAndSignIn, expectRowChange, listed, madeTheRow,
  overlappingSaves, said, startedAt,
} from './audit-log.ts';
import { HEADER, UPLOAD_WAIT, allowingOutside, detailShown, emailsFound, importCounts, importStart, upload, writeCsv } from './imports.ts';
import { DESCRIPTION, REVOKE_ALL_ROLES, onlyRoleName, permissionScopes, roleCount } from './roles.ts';
import { CREATE_EMPTY_TEAM, CREATE_TEAM_OF, GIVE_ROLE_TO_TEAM, OPEN_TEAM, removeTeams } from './teams.ts';
import { expectSwitchedOff } from './users.ts';
import { clientAdminThroughLink, memberThroughLink } from './sign-in-steps.ts';

/**
 * What an auditor asks, and where the console answers it: SIT-IAM-15 ("The auditor asks who could see patient records
 * last quarter, and who can now."), told at Acme Healthcare, a client of the MSP (CFG-IAM-E). A client of the test's own
 * stands in for Acme (clients.ts: `iam-e2e-…`, made with the organisation module's steps; acme itself is read-only).
 * Marcus, the client's admin, is a client admin the test makes (clientAdminThroughLink: a role of every permission in
 * the client, signed in through its link) wherever the clause is what Marcus does or sees: the auditor's invitation,
 * the role's holders and Roles tabs, the serving operators view and his user list. Elsewhere the suite's admin works
 * in the client through the switcher (inOrganization).
 * Brief: SIT-IAM-15 (steps 1 to 5, its "Success looks like", and the Watch for "a role's holder list misses someone",
 * "an assignment lacks who gave it and when", "a past change cannot be found in the audit history") · BEH-IAM-24 (what
 * a change in a client writes in its audit log: audit-log.ts).
 *
 * Who gave an assignment and when is read on an access profile's assignment, the setup's: the admin gave the owners'
 * profile directly to 'shared' on the day in the pool file. A person's "Access profiles" tab lists each assignment as
 * "<profile> at user level • Granted on 1 Dec 2026 • Permanent Active"; the row opens its details, which read "Assigned
 * on 1 Dec 2026" and "Assigned by msp admin" (1 Dec 2026). In a client, the role assignments a test gives are read the
 * same way, from the row's details on the person's "Roles" tab. Who the admin is, is read from the Users list by the
 * admin's email (APP_ADMIN_EMAIL_MSP), so that the check does not rest on a name written down elsewhere.
 * The client's audit log is the organisation module's (openAuditLog: "Organization actions" → "View audit log", loaded to
 * its end; rows of who, what and when, 1 Dec 2026); the words of an assignment's entry have not been seen, so the agent
 * says which kind each entry is, and code finds the test's own by whom, what and when.
 */
type Agent = TestFixtures['agent'];
const ADMIN_EMAIL = tenantEnv('APP_ADMIN_EMAIL') ?? '';
const data = iamNames();
const lower = (text: string) => text.trim().toLowerCase();

const DETAILS = z.object({ profile: z.string(), givenBy: z.string(), givenOn: z.string() });
const PEOPLE = z.object({ people: z.array(z.object({ email: z.string(), name: z.string() })) });

const OPEN_ROLE = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role, and stop when it is shown; change nothing';

/** A person's name as the console shows it, read in the MSP organisation's Users list by their email. */
async function nameOf(agent: Agent, email: string): Promise<string> {
  await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, and stop when the list shows the result of that search', { params: { email: unique(email) } });
  const { people } = await agent.extract('the email and the name of every person in the Users table, each exactly as written; an empty list when none is shown', { schema: PEOPLE });
  const name = people.find((person) => lower(person.email) === lower(email))?.name.trim() ?? '';
  expect(name, `${email} is listed with a name`).not.toBe('');
  return name;
}
/** The admin's name as the console shows it, read in the MSP organisation's Users list by the admin's email. */
const adminName = (agent: Agent) => nameOf(agent, ADMIN_EMAIL);

const ROLE_GIVEN = z.object({ role: z.string(), givenBy: z.string(), givenOn: z.string() });
/** The one role row of `email`'s "Roles" tab, opened: its role, who gave it and the day, as the details write them. */
async function roleGiven(agent: Agent, email: string) {
  expect(await roleCount(agent, email), `${email} holds one role`).toBe(1);
  await agent.act('open the one role listed on this "Roles" tab by clicking its row itself, not its actions menu, and stop when the details of that role assignment are shown; change nothing');
  const shown = await agent.extract('from the details of the role assignment now shown: the name of its role, who gave or assigned it (only the name), and the date it was given or assigned (only the date), each exactly as written; an empty text for one the screen does not show', { schema: ROLE_GIVEN });
  return { role: shown.role.trim(), givenBy: shown.givenBy.trim(), givenOn: shown.givenOn.trim() };
}

/**
 * Step 1: "a role that can view people and access but change nothing". The permissions are the builder's (23 Nov 2026:
 * "Read User", "Read Team", "Read Role", "Read Assignment", beside "Invite User", "Manage User", "Assign Role", "Revoke
 * Assignment" …): those that read people, teams, roles and assignments, and nothing else.
 */
const CREATE_VIEW_ROLE = LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step tick, once each, "Read User", "Read Team", "Read Role" and "Read Assignment", and tick nothing else: nothing that invites, creates, changes, assigns, revokes or deletes. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved';

/** What a person who may change nothing must not be offered on the screen now shown: code expects none. */
const CHANGES = 'the label of every button, link or menu item now shown that would invite, import, create, edit, assign, add, revoke, remove, disable, enable or delete people, roles, teams or their access, and that can be pressed now (leave out one that is greyed out or disabled); an empty list when there is none';

interface Person { name: string; email: string }
const HOLDER = z.object({ name: z.string(), email: z.string() });
/** Appended to a read of a list, so that code can check the read was of the whole list. */
const MORE = 'and whether the screen shows that there are more of them than it now lists (a total larger than the rows shown, a next page, or a "load more" or "show more")';
const ALL_ORGS = z.object({ profiles: z.array(z.object({ name: z.string(), allOrganizations: z.boolean() })), more: z.boolean() });
const HELD = z.object({ people: z.array(HOLDER), teams: z.array(z.string()), more: z.boolean() });
const MEMBERS = z.object({ members: z.array(HOLDER), more: z.boolean() });
/**
 * Everyone an access profile for all organisations reaches, by name and email: the people who hold one directly and the
 * members of the teams that hold one. Code checks that each list was read whole. The words of the list's
 * all-organisations mark have not been seen: the agent says it.
 */
async function allOrganisationsHolders(agent: Agent): Promise<Person[]> {
  await agent.act(LEAVE + 'open "Access profiles" from the left navigation, empty "Search access profiles", and stop when the list shows every access profile; if it is split into pages, show as many on one page as it offers');
  const { profiles, more } = await agent.extract(`every access profile in the Access profiles list: its name exactly as written, and whether it gives access to all organizations (true) or only to organizations it names (false); ${MORE}`, { schema: ALL_ORGS });
  expect(more, 'every access profile is read: the list shows no more than it lists').toBe(false);
  const reached: Person[] = [];
  for (const { name } of profiles.filter((p) => p.allOrganizations)) {
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open that access profile and its "People" tab, and stop when the people and teams who hold it are shown; change nothing', { params: { profile: unique(name) } });
    const held = await agent.extract(`on the access profile now open: the name and the email of every person who holds it directly (an empty email when the tab shows none), and the name of every team that holds it, each exactly as written; ${MORE}`, { schema: HELD });
    expect(held.more, `every holder of ${name} is read`).toBe(false);
    reached.push(...held.people);
    for (const team of held.teams) {
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      const { members, more: moreMembers } = await agent.extract(`the name and the email of every member the team now shown lists, each exactly as written (an empty email when none is shown); ${MORE}`, { schema: MEMBERS });
      expect(moreMembers, `every member of ${team} is read`).toBe(false);
      reached.push(...members);
    }
  }
  return reached.map((p) => ({ name: p.name.trim(), email: lower(p.email) }));
}

/** Every role row of the person's "Roles" tab now open: the team it comes through, or '' when it is held directly. */
async function howHeld(agent: Agent, email: string): Promise<string[]> {
  expect(await roleCount(agent, email), `${email} holds the role once`).toBe(1);
  const { rows } = await agent.extract('every role row on this "Roles" tab: the name of the team it comes through, exactly as written, or an empty text when it is given to the person directly', {
    schema: z.object({ rows: z.array(z.object({ team: z.string() })) }),
  });
  return rows.map((row) => row.team.trim());
}

const ENTRIES = z.object({
  entries: z.array(z.object({ who: z.string(), what: z.string(), about: z.string(), details: z.string(), at: z.string(), kind: z.enum(['grant', 'revoke', 'other']) })),
});

describe('IAM audit', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  test('an assignment shows who gave it and when', { tags: ['SIT-IAM-15', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // read only
    await openPage({ app, browser, screen }, '/');
    const admin = await adminName(agent);

    // The setup's assignment, opened from the person's Access profiles tab
    await agent.act('empty the "Search users" box, type exactly {email} into it, open the profile of the person with that email and its "Access profiles" tab, open the row of the access profile {profile} under "Assigned directly" by clicking the row itself, not its actions menu, and stop when the details of that assignment are shown; change nothing', {
      params: { email: unique(holder.email), profile: unique(ownersProfileName()) },
    });
    const details = await agent.extract('from the details of the assignment now shown: the name of its access profile, who gave or assigned it (only the name), and the date it was given or assigned (only the date), each exactly as written; an empty text for one the screen does not show', { schema: DETAILS });
    expect(details, 'who gave it and when').toEqual({ profile: ownersProfileName(), givenBy: admin, givenOn: ownersGrantedOn() });
  });

  /**
   * Step 1: "Marcus invites the auditor with a role that can view people and access but change nothing, and an account
   * end date 30 days out." Marcus is a client admin the test makes (clientAdminThroughLink), signed in through the
   * client's link and working in it. He makes the role (CREATE_VIEW_ROLE), invites the auditor, a new address, and gives
   * them the role just after the invitation: the invite form offers teams, not roles ("Choose teams for access", 23 Nov
   * 2026). The account end date is set on their profile, with the words of "an account given an end date of tomorrow
   * shows that it is expiring" (lifecycle.e2e.ts, 27 Nov 2026: the calendar opens on the month of the default end, 30
   * days on). Code reads the role's saved permissions (each ticked one reads, the four asked for among them), that
   * "Access until" is 30 days out and that the auditor holds that one role. A second person of the client, given a
   * role, and an empty team are what the auditor looks at: the auditor signs in through the client's link and code
   * reads that they see that person and the role the person holds, and that no screen they look at (Users, that
   * person's profile, Roles, an opened role, Teams, an opened team) offers them a way to change anything. The team is
   * removed at the end.
   */
  test('an auditor is invited into a client with a role that only views people and access, and an account end date 30 days out', {
    tags: ['SIT-IAM-15', 'P1'],
    retries: 0,
    timeout: 35 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('hipaa');
    const role = data.name('auditor-role');
    const auditor = { email: data.address('auditor'), last: `auditor-${data.id}` };
    const marcus = { email: data.address('hipaa-admin'), last: `hipaa-admin-${data.id}`, role: data.name('hipaa-admin-role') };
    const staff = data.address('hipaa-staff');
    const staffRole = data.name('hipaa-staff-role');
    const team = data.name('hipaa-team');
    const end = daysFromNow(30);
    const on = (text: string, d: Date) => new RegExp(`(^|\\D)${shortDate(d)}`).test(text); // "3 Jan 2027" is not "13 Jan 2027"
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, data.address('hipaa'));

    // Given: Marcus, the client's admin, signed in through its link and working in it
    await clientAdminThroughLink(fx, agent, { name: client, slug, own, ...marcus });

    await thenRemove(async () => {
      // When: Marcus makes the role. Then: it only reads: people, teams, roles and assignments
      await agent.act(CREATE_VIEW_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      const ticked = (await permissionScopes(agent, role)).filter((p) => p.ticked).map((p) => p.name.trim());
      expect(ticked, 'the role views people and access').toEqual(expect.arrayContaining(['Read User', 'Read Team', 'Read Role', 'Read Assignment']));
      expect(ticked.filter((name) => !/^Read\b/i.test(name)), 'the role holds no permission that changes anything').toEqual([]);

      // When: he invites the auditor, gives them the role and sets the end date
      await agent.act(INVITE, { params: { email: unique(auditor.email) } });
      await agent.act(GIVE_ROLE, { params: { email: unique(auditor.email), role: unique(role) } });
      await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and press "Edit". Turn on "Set an account expiry", choose "Custom" and open "End date". The calendar may open on another month: if it does not show {month}, move with "Previous month" or "Next month" until it does; choose the day {day} and press "Apply". Change nothing else, press the button that saves, and stop as soon as you have pressed it', {
        params: {
          email: unique(auditor.email),
          month: unique(end.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })),
          day: unique(end.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })),
        },
      });
      await agent.waitFor('the profile shows the person\'s details again, not the edit form');

      // Then: the account ends 30 days out
      const { until } = await agent.extract('the date in the "Access until" line of the profile\'s user details, exactly as written; empty when there is no such line', { schema: z.object({ until: z.string() }) });
      expect(on(until, end), `the account ends ${shortDate(end)}: "${until}"`).toBe(true);

      // Then: the auditor holds the one role made for them
      expect(await roleCount(agent, auditor.email), 'the auditor holds one role').toBe(1);
      expect(await onlyRoleName(agent), 'the role given to the auditor').toBe(role);

      // Given: a person of the client with a role, and a team, for the auditor to look at
      await agent.act(INVITE, { params: { email: unique(staff) } });
      await agent.act(CREATE_ROLE, { params: { role: unique(staffRole), description: DESCRIPTION } });
      await agent.act(GIVE_ROLE, { params: { email: unique(staff), role: unique(staffRole) } });
      await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });

      // When: the auditor signs in through the client's link
      await signInThroughLink(fx, agent, { name: client, slug }, auditor.email, auditor.last);

      // Then: they view people and access: the person, and the role the person holds; no screen offers a change
      const MENU = 'if the {what} now open has an actions menu, open it and stop with it open; choose nothing in it. If there is none, do nothing and stop';
      expect(await emailsFound(agent, staff), 'the auditor sees the person in the client\'s Users list').toEqual([staff]);
      expect(await namesShown(agent, CHANGES), 'the Users list offers the auditor no change').toEqual([]);
      expect(await roleCount(agent, staff), 'the auditor sees the role the person holds').toBe(1);
      await agent.act('if this profile or its role row has an actions menu, open it and stop with it open; choose nothing in it. If there is none, do nothing and stop');
      expect(await namesShown(agent, CHANGES), 'the person\'s profile offers the auditor no change').toEqual([]);
      await agent.act(LEAVE + 'open "Roles" from the left navigation and stop when the list of roles is shown; change nothing');
      expect(await namesShown(agent, CHANGES), 'the Roles page offers the auditor no change').toEqual([]);
      await agent.act(OPEN_ROLE, { params: { role: unique(staffRole) } });
      await agent.act(MENU, { params: { what: 'role' } });
      expect(await namesShown(agent, CHANGES), 'an opened role offers the auditor no change').toEqual([]);
      await agent.act(LEAVE + 'open "Teams" from the left navigation and stop when the list of teams is shown; change nothing');
      expect(await namesShown(agent, CHANGES), 'the Teams page offers the auditor no change').toEqual([]);
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      await agent.act(MENU, { params: { what: 'team' } });
      expect(await namesShown(agent, CHANGES), 'an opened team offers the auditor no change').toEqual([]);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await inOrganization(agent, client, own, () => removeTeams(agent, [team]));
    });
  });

  /**
   * Step 2: "Marcus opens the role that carries that permission and its list of holders, and each person's Roles tab,
   * which shows whether a role is held directly or through a team." · Watch for: "a role's holder list misses someone".
   * Two people of the client (memberThroughLink: invited from inside it, signed in once through its link, named "E2E <last>"): one holds the
   * role directly, the other through a team of the test's own, given by the admin working in the client. Marcus, a
   * client admin the test makes (clientAdminThroughLink), signed in through the client's link, then reads the role's
   * holders, all of them, and each person's "Roles" tab; code compares. Not marked yet: a probe on the direct tenant (1 Dec 2026) saw a role with one tab only,
   * "Permissions"; a client's view works like a direct customer's. The team is removed at the end.
   */
  test('a role\'s holders, given it directly and through a team, are all listed on the role, and each person\'s Roles tab says how they hold it', {
    tags: ['SIT-IAM-15', 'P1'],
    timeout: 35 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('holders');
    const role = data.name('records-role');
    const team = data.name('records-team');
    const direct = { email: data.address('holder-direct'), last: `holder-direct-${data.id}` };
    const viaTeam = { email: data.address('holder-team'), last: `holder-team-${data.id}` };
    const marcus = { email: data.address('holders-admin'), last: `holders-admin-${data.id}`, role: data.name('holders-admin-role') };
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const made = { name: client, slug: await createFromEssentials(agent, client, data.address('holders')) };
    await memberThroughLink(fx, agent, made, own, direct.email, direct.last);
    await memberThroughLink(fx, agent, made, own, viaTeam.email, viaTeam.last);

    await thenRemove(async () => {
      // Given: the role, held directly by one person and through a team by the other
      await inOrganization(agent, client, own, async () => {
        await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
        await agent.act(GIVE_ROLE, { params: { email: unique(direct.email), role: unique(role) } });
        await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(`E2E ${viaTeam.last}`), email: unique(viaTeam.email) } });
        await agent.act(GIVE_ROLE_TO_TEAM, { params: { team: unique(team), role: unique(role) } });
      });

      // When: Marcus, the client's admin, signed in through its link, opens the role. Then: it lists both, and nobody else
      await clientAdminThroughLink(fx, agent, { name: client, slug: made.slug, own, ...marcus });
      await agent.act(OPEN_ROLE, { params: { role: unique(role) } });
      const holders = await namesShown(agent, 'the name of every person the role now open lists as holding it, on any of its tabs, whether they hold it directly or through a team');
      expect(holders.map((name) => name.trim()).sort(), 'every holder, and only they').toEqual([`E2E ${direct.last}`, `E2E ${viaTeam.last}`].sort());

      // Then: each person's Roles tab says how they hold it
      expect(await howHeld(agent, direct.email), 'held directly').toEqual(['']);
      expect(await howHeld(agent, viaTeam.email), 'held through the team').toEqual([team]);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await inOrganization(agent, client, own, () => removeTeams(agent, [team]));
    });
  });

  /**
   * Step 3: "The auditor asks who had access on 1 July. That answer comes from the audit history of assignments." ·
   * Watch for: "an assignment lacks who gave it and when", "a past change cannot be found in the audit history" ·
   * Success looks like: "no person with access is missing from the answer". A role is given to two people of the
   * client, each assignment's details are read (who gave it, the day), and the role is then revoked from both. The
   * client's audit log, loaded to its end, must hold, for each person, one entry for the grant and one for the revoke,
   * naming the person and the role, who did it (the admin) and when: within the test, on the test's day, the grant no
   * later than the revoke. A day in the past cannot be made in a run: the test's own day stands for 1 July (coverage).
   */
  test('a role given and then revoked in a client are each in its audit log once, with who, whom and when', {
    tags: ['SIT-IAM-15', 'P1'],
    retries: 0,
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = data.name('history');
    const role = data.name('history-role');
    const people = [data.address('history-a'), data.address('history-b')];
    await openPage({ app, browser, screen }, '/');
    const admin = await adminName(agent);
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, data.address('history'));

    const since = Date.now() - 2 * 60_000; // two minutes for the server's clock
    const today = shortDate(new Date()); // ponytail: a run across midnight fails here; the day is read once
    await inOrganization(agent, client, own, async () => {
      await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      for (const person of people) {
        await agent.act(INVITE, { params: { email: unique(person) } });
        await agent.act(GIVE_ROLE, { params: { email: unique(person), role: unique(role) } });
        // Then: the assignment says who gave it and when
        expect(await roleGiven(agent, person), `${person}'s assignment: the role, who gave it and when`).toEqual({ role, givenBy: admin, givenOn: today });
      }
      for (const person of people) {
        await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(person) } });
        expect(await roleCount(agent, person), `the role is revoked from ${person}`).toBe(0);
      }
    });
    const until = Date.now() + 2 * 60_000;

    await openAuditLog(agent, client);
    const { entries } = await agent.extract('every entry of this audit log: who did it, exactly as written; what was done, exactly as written; the person or record it is about (an email or a name), exactly as written, empty when it names none; every other text of the entry, such as a role\'s name; its time written as YYYY-MM-DDTHH:MM:SS in the time the screen shows; and its kind: "grant" when it records a role being given to a person, "revoke" when it records a role being taken from a person, "other" for anything else', { schema: ENTRIES });
    await agent.act('close the audit log and stop when the organization\'s page is shown');

    const text = (e: (typeof entries)[number]) => `${e.what} ${e.about} ${e.details}`.toLowerCase();
    const seen = entries.map((e) => `${e.who}: ${e.what} ${e.about} ${e.details} (${e.at})`).join(' | ');
    for (const person of people) {
      const ours = entries.filter((e) => text(e).includes(person) && text(e).includes(role.toLowerCase()));
      const at = { grant: Number.NaN, revoke: Number.NaN };
      for (const kind of ['grant', 'revoke'] as const) {
        const found = ours.filter((e) => e.kind === kind);
        expect(found, `one ${kind} entry naming ${person} and the role: ${seen}`).toHaveLength(1);
        expect(found[0]?.who, `who, for ${person}'s ${kind}`).toContain(admin);
        at[kind] = new Date(found[0]?.at ?? '').getTime();
        expect(at[kind] >= since && at[kind] <= until, `when, for ${person}'s ${kind}: during the test (${found[0]?.at})`).toBe(true);
        expect(shortDate(new Date(at[kind])), `${person}'s ${kind} is on the day that stands for 1 July`).toBe(today);
      }
      expect(at.grant, `${person}'s role was given before it was revoked`).toBeLessThanOrEqual(at.revoke);
    }
  });

  /**
   * Step 4: "for Daniel it shows an admin did". Daniel is a person of the client (memberThroughLink: invited from inside
   * it and signed in once through its link), disabled inside the client by the admin working there. His profile's
   * "About" tab names who disabled him ("Disabled by", 23 Nov 2026, lifecycle.e2e.ts): code compares it with the admin's
   * name and checks that it names no directory. retries 0: a second attempt would start from a disabled person.
   */
  test('a person of a client disabled there by an admin shows that an admin disabled them', {
    tags: ['SIT-IAM-15', 'P1'],
    retries: 0,
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('daniel');
    const daniel = { email: data.address('daniel'), last: `daniel-${data.id}` };
    await openPage(fx, '/');
    const admin = await adminName(agent);
    const own = await currentOrganization(agent);
    const made = { name: client, slug: await createFromEssentials(agent, client, data.address('daniel-contact')) };
    await memberThroughLink(fx, agent, made, own, daniel.email, daniel.last);

    await inOrganization(agent, client, own, async () => {
      // When: the admin disables him in the client
      await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, disable this person, {email}, confirm the disable, and stop when the confirmation has closed', { params: { email: unique(daniel.email) } });
      await expectSwitchedOff(agent, daniel.email);

      // Then: his record says an admin did it
      await agent.act('on the Users list now shown, open the profile of {email} and its "About" tab, and stop there with the profile open: do not close it', { params: { email: unique(daniel.email) } });
      const { by } = await agent.extract('who disabled this person, as the profile\'s "About" tab says it (its "Disabled by" line, or the sentence that says who switched them off), exactly as written; empty when it says nothing about it', { schema: z.object({ by: z.string() }) });
      expect(by, 'the profile names the admin who disabled him').toContain(admin);
      expect(by, 'not a directory').not.toMatch(/\b(SCIM|LDAP|sync|directory)\b/i);
    });
  });

  /**
   * Step 5: "The auditor asks which MSP people can act in Acme. Marcus finds them on the organisation's serving
   * operators view, not in his user list (OM)." · Success looks like: "no person with access is missing from the
   * answer". 'shared' is given an access profile of the test's own over the client (the setup's second role, until
   * tomorrow), so it can act there. Everyone else who can act in the new client reaches it through an access profile
   * for all organisations (its direct holders, and the members of the teams that hold it), or is the suite's admin, who
   * can act in every client, or is the Tenant Owner, who holds every power without a role (brief, "Words used here";
   * IAM_TENANT_OWNER_EMAIL_MSP: the test waits for it); these are read, by name and email, from Access profiles, Teams
   * and the Users list, and code checks that each list was read whole. A person on the view is matched by email; by
   * name only on a row that shows no email. Marcus is a client admin the test makes (clientAdminThroughLink), signed in through the
   * client's link: on his organisation's serving operators view (the organisation module's, JOURNEY-OM-09; no trace has
   * shown it, so the step says what to find) none of them may be missing, and his own Users list finds none of them.
   * `alone`: other tests give and revoke profiles for all organisations, so who reaches the client changes while they
   * run. The row is revoked at the end.
   */
  test('the MSP people who can act in a client are on its serving operators view, none missing, and not in its user list', {
    tags: [ALONE, 'SIT-IAM-15', 'P1'],
    skip: IAM_TENANT_OWNER_EMAIL ? false : `${tenantVar('IAM_TENANT_OWNER_EMAIL')} is not set: the Tenant Owner, who can act in every client, cannot be looked for`,
    retries: 0,
    timeout: 45 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const operator = poolUser('shared'); // given an access profile of the test's own; the person is not changed
    const client = data.name('served');
    const profile = data.name('served-profile');
    const marcus = { email: data.address('served-admin'), last: `served-admin-${data.id}` };
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, data.address('served'));
    await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(setupRoles().second), organisation: unique(client) } });

    await thenRemove(async () => {
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(operator.email), person: unique(operator.name), date: unique(shortDate(daysFromNow(1))) } });
      // Given: everyone who can act in the client: the person given the profile, the admin, and whoever an access profile for all organisations reaches
      const owner = { name: await nameOf(agent, IAM_TENANT_OWNER_EMAIL), email: lower(IAM_TENANT_OWNER_EMAIL) };
      const everyone = [{ name: operator.name, email: lower(operator.email) }, { name: ADMIN_NAME, email: lower(ADMIN_EMAIL) }, owner, ...await allOrganisationsHolders(agent)];
      const reach = everyone.filter((p, i) => everyone.findIndex((q) => q.email === p.email) === i);
      expect(reach.filter((p) => !p.email).map((p) => p.name), 'every person who can act in the client is read with an email').toEqual([]);

      // Given: Marcus, an admin of the client, signed in through its link and working in it
      await clientAdminThroughLink(fx, agent, { name: client, slug, own, email: marcus.email, last: marcus.last, role: data.name('served-admin-role') });

      // Then: on his organisation's serving operators view, nobody of them is missing
      await agent.act('you are signed in as {email}, an admin of this organization. ' + LEAVE + 'open this organization\'s own page (its details and settings), then its view of the MSP people who serve it (its serving operators), wherever the page keeps it, and stop when every one of those people is listed; change nothing', { params: { email: unique(marcus.email) } });
      const { people } = await agent.extract('every person this view lists: their name and their email, each exactly as written (an empty email when the view shows none)', { schema: PEOPLE });
      const shown = (person: Person) => people.some((p) => (p.email.trim() ? lower(p.email) === person.email : p.name.trim() === person.name));
      expect(reach.filter((person) => !shown(person)).map((p) => p.email), `nobody who can act in the client is missing from the view: ${JSON.stringify(people)}`).toEqual([]);

      // Then: none of them is in his user list
      for (const person of reach) expect(await emailsFound(agent, person.email), `${person.email} is not in the client's user list`).toEqual([]);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(operator.name) } });
      expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'the person holds the profile no longer').not.toContain(operator.name);
    });
  });

  /**
   * BEH-IAM-24: "Every change to identity, access or sign-in writes an audit event naming who or what made it, with
   * before and after", in a client of the test's own (the MSP's own organisation has no audit log seen so far; a
   * client's is the organisation module's). Two changes of access, made by the admin working in the client: a role of
   * the test's own given to a person it invites there, and that role's description changed. Each must be one entry, by
   * the admin, whose before and after are the change's.
   */
  test('a role given and a role changed in a client each write one audit entry naming who did it, with the before and the after', {
    tags: ['BEH-IAM-24', 'P0'],
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = data.name('audited');
    const role = data.name('audited-role');
    const person = data.address('audited-person');
    const changed = `Changed by the IAM end-to-end tests ${data.id}`;
    await openPage({ app, browser, screen }, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, data.address('audited'));
    const since = startedAt();

    await inOrganization(agent, client, own, async () => {
      await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      await agent.act(INVITE, { params: { email: unique(person) } });
      await agent.act(GIVE_ROLE, { params: { email: unique(person), role: unique(role) } });
      expect(await roleCount(agent, person), 'the role is given').toBe(1);
      await agent.act(EDIT_DESCRIPTION, { params: { role: unique(role), text: unique(changed) } });
      expect((await agent.extract('the description of the role now open, exactly as written', { schema: z.object({ description: z.string() }) })).description.trim()).toBe(changed);
    });

    const entries = (await clientAudit(agent, client, since)).filter((e) => said(e).includes(role.toLowerCase()));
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
   * before and after", for identity and sign-in, in a client of the test's own (the direct customer's version is in
   * audit.direct.e2e.ts). Identity: the phone number of a person the test invites into the client, set by the admin
   * working there and then changed, so that the second change has a before. Sign-in: an allowed domain of the test's
   * own added on the client's Settings tab (the organisation module's step) and removed again: the add has it after,
   * the removal before. Each change must be one entry, by the admin (audit-log.ts, expectIdentityAndSignIn). Not
   * `alone`: the domain is the client's own, which no other test reads.
   */
  test('a person\'s details changed twice and an allowed domain added and removed in a client each write one audit entry naming who did it, with the before and the after', {
    tags: ['BEH-IAM-24', 'P1'],
    retries: 0,
    timeout: 18 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = data.name('audited-details');
    const person = data.address('audited-details');
    const domain = `${data.name('audited-domain')}.example.com`;
    const domains = async () => {
      await openClient(agent, client, 'Settings');
      await agent.act('open the "Allowed domains" section of this organization\'s Settings tab and stop when it is shown; change nothing');
      return (await namesShown(agent, 'every allowed domain the "Allowed domains" section lists')).map(lower);
    };
    await openPage({ app, browser, screen }, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, data.address('audited-details-client'));
    const since = startedAt();

    // When: the person's phone number is set, then changed, by the admin working in the client
    await inOrganization(agent, client, own, async () => {
      await agent.act(INVITE, { params: { email: unique(person) } });
      for (const phone of PHONES) {
        await agent.act(SET_PHONE, { params: { email: unique(person), phone: unique(phone) } });
        expect((await detailShown(agent, person, 'phone number')).replace(/\D/g, ''), 'the phone number is saved').toBe(phone);
      }
    });

    // When: an allowed domain is added to the client, and removed again
    expect(await domains(), 'the domain is the test\'s own').not.toContain(domain);
    await agent.act('open the "Allowed domains" section of this organization\'s Settings tab, add the allowed domain {domain}, save it once, and stop when the allowed domains list it', { params: { domain: unique(domain) } });
    expect(await domains(), 'the domain is added').toContain(domain);
    await agent.act('in the "Allowed domains" section of this organization\'s Settings tab, remove the allowed domain {domain} and no other, save once if the section asks for it, confirming once if asked, and stop when the section lists the domains that are left', { params: { domain: unique(domain) } });
    expect(await domains(), 'the domain is removed').not.toContain(domain);

    // Then: one entry for each, by the admin, with the before and the after
    expectIdentityAndSignIn(await clientAudit(agent, client, since), person, domain);
  });

  /**
   * BEH-IAM-24: "a bulk assignment one event with a count". Two people the test invites into its client are given one
   * role of the test's own together, from the Users list's selection: one entry for the assignment, which counts 2.
   */
  test('a role given to two people of a client together writes one audit entry with the count', {
    tags: ['BEH-IAM-24', 'P0'],
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = data.name('bulk-audit');
    const role = data.name('bulk-role');
    const people = [data.address('bulk-given-a'), data.address('bulk-given-b')];
    await openPage({ app, browser, screen }, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, data.address('bulk-audit'));
    const since = startedAt();

    await inOrganization(agent, client, own, async () => {
      await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      for (const person of people) await agent.act(INVITE, { params: { email: unique(person) } });
      await agent.act(BULK_GIVE, { params: { emails: unique(people.join(', ')), role: unique(role) } });
      for (const person of people) expect(await roleCount(agent, person), `${person} holds the role`).toBe(1);
    });

    const entries = (await clientAudit(agent, client, since)).filter((e) => e.kind === 'grant' && said(e).includes(role.toLowerCase()));
    expect(entries, `one entry for the assignment: ${listed(entries)}`).toHaveLength(1);
    expect(entries[0]?.who).toContain(ADMIN_NAME);
    expect(entries[0]?.count, `it counts the two people: ${listed(entries)}`).toBe(2);
    expectGrantChange(entries[0], role, listed(entries));
  });

  /**
   * BEH-IAM-24: "an import writes one event per row grouped by its job". A three-row file of new people imported into
   * the test's own client by the admin working there: one entry for each row, each naming its person, all three under
   * one job.
   */
  test('an import of three people into a client writes one audit entry per row, all under the import\'s job', {
    tags: ['BEH-IAM-24', 'P0'],
    retries: 0,
    timeout: 14 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const client = data.name('import-audit');
    const people = ['audit-row-a', 'audit-row-b', 'audit-row-c'].map((label) => ({ label, email: data.address(label) }));
    const file = writeCsv(data.name('audit-rows'), [HEADER, ...people.map((p) => ['E2E', `${p.label}-${data.id}`, p.email, ''])]);
    await openPage({ app, browser, screen }, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, data.address('import-audit'));
    const since = startedAt();

    await inOrganization(agent, client, own, async () => {
      await upload(agent, allowingOutside(importStart()), file);
      expect(await importCounts(agent, basename(file), 3)).toEqual({ invited: 3, updated: 0, notImported: 0 });
    });

    const entries = await clientAudit(agent, client, since);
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
   * are audited", for saves that overlap, on a role of a client of the test's own: the role's edit is opened in one tab,
   * the role is saved from a second tab (switched to the client), and then the first tab's edit, opened before that
   * save, is saved (audit-log.ts, overlappingSaves). The last save is the first tab's: the role must show exactly its
   * pair, nothing of the other, and each save must have its own entry in the client's log. Both saves are the admin's:
   * two people signed in at once is in coverage.ts; client.msp.e2e.ts has two admins, in turn.
   */
  test('two saves of the same role in a client that overlap: the last save wins whole, and both saves are audited', {
    tags: ['BEH-IAM-24', 'P1'],
    retries: 0,
    timeout: 16 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('overlap');
    const role = data.name('overlap-role');
    const last = { name: `${role}-last`, description: `Saved last ${data.id}` };
    const other = { name: `${role}-other`, description: `Saved between ${data.id}` };
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, data.address('overlap'));
    const since = startedAt();

    const read = await inOrganization(agent, client, own, async () => {
      await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      await overlappingSaves(fx, agent, role, last, other, () => switchTo(agent, client));
      await openPage(fx, '/');
      await switchTo(agent, client);
      await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open the one role whose name begins with {role}, and stop when it is shown; change nothing', { params: { role: unique(role) } });
      return agent.extract(READ_NAME_AND_DESCRIPTION, { schema: NAME_AND_DESCRIPTION });
    });

    // Then: the last save wins, whole
    expect({ name: read.name.trim(), description: read.description.trim() }, 'the last save wins, nothing of the other left').toEqual(last);
    // Then: both saves are audited, each once, by the admin, its after the save's
    expectBothSaves((await clientAudit(agent, client, since)).filter((e) => e.kind === 'edit' && said(e).includes(role.toLowerCase())), [other, last]);
  });
});
