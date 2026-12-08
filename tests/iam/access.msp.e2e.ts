import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ALONE, knownBug } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { type AuthState, adminSignIn, bringBackLogin, keepLogin, signIn } from '../app/auth.ts';
import { expectSignedInAs } from './sessions.ts';
import { createFromEssentials, currentOrganization } from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';
import { IAM_CONTEXT, IAM_PREFIX, IAM_SESSION, iamNames, ownerInboxMissing, poolUser, setupRoles, tenantOwnerEmail } from './iam.ts';
import { CANCEL_EDIT, CREATE_ACCOUNT_WITH_ROLE, CREATE_FULL_SCOPE_ROLE, CREATE_ROLE_WITH_TEAMS, DESCRIPTION, EDIT_PERMISSIONS, OPEN_ROLE_DELETE, SEARCH_ROLES, expectFullAdmin, rolesListed } from './roles.ts';
import {
  CREATE_ALL_ORGS_PROFILE, CREATE_PROFILE_OVER, CREATE_ROLE, ESCAPE, GIVE_UNTIL, LEAVE, REVOKE_HOLDER, SWITCHER,
  SWITCHER_NAMES,
} from '../app/access.ts';
import { CREATE_PROFILE_OVER_CLIENTS, SEARCH_PROFILES, SWITCH_TO, removeProfile } from './clients.ts';
import { CREATE_EMPTY_TEAM, CREATE_TEAM_OF, GIVE_TEAM_UNTIL, OPEN_TEAM, removeTeams, teamMembers } from './teams.ts';
import { HEADER, UPLOAD_WAIT, allowingOutside, importCounts, importStart, upload, writeCsv } from './imports.ts';

/**
 * Authorisation and reach through access profiles: the MSP organisation's way of giving roles (brief, "Words used
 * here"; "A single organisation uses role assignments. The MSP organisation uses access profiles."). A direct customer
 * has no access profiles, so every test here, even one that only gives a role through a profile on the way, is the
 * MSP tenant's. Roles given directly, on the direct tenant: access.direct.e2e.ts.
 * Brief: SIT-IAM-02 · SIT-IAM-08 (extending one holder) · SIT-IAM-11 · BEH-IAM-13 · BEH-IAM-16 · BEH-IAM-17 · BEH-IAM-18 (EX-IAM-18.1) ·
 * BEH-IAM-19 (EX-IAM-19.1) · BEH-IAM-20 · "Points to
 * note": "Deleting an access profile nobody holds needs no dialog."
 *
 * Every role and profile here is the test's own (`iam-e2e-…`, made in this file's scope, new for every attempt);
 * the setup's sweep removes them in a later run. Holders are pool users only. The roles are the setup's two
 * (`setupRoles()`, each with the one permission "Read User") or the test's own: a new tenant has no "Approver" or
 * "Vendor". The setup's profile (its main role, held directly by the OWNERS) is never opened or changed here.
 * A client organization is one the test makes itself (clients.ts).
 */
type Agent = TestFixtures['agent'];

const data = iamNames();

/** The setup's roles (iam.ts): a new tenant holds only its built-in roles. Read inside a test: the setup writes them. */
const ROLE = () => setupRoles().main;
const SECOND = () => setupRoles().second;
const ORGANISATION = 'MSP owner organization';

/** The setup's wording for this form: on 27 Nov 2026 an open list covered the form and the create button was pressed while disabled. */
const CREATE_PROFILE = LEAVE + `open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for the {organisation}. In the form, choose {role} in the list of roles and close that list before you choose the organization; choose {organisation} and close that list too, then create the profile once. ${ESCAPE}. Stop when the profile has been created`;
const createProfile = (agent: Agent, profile: string, role = ROLE()) =>
  agent.act(CREATE_PROFILE, { params: { profile: unique(profile), role: unique(role), organisation: ORGANISATION } });

/** The words of the add-holder form (runs 2 to 7). Left vague, the step pressed "Edit" instead (run 7). */
const GIVE_TO_PERSON = 'in the drawer of the access profile {profile} now open, open its "People" tab and press "Add people"; do not press "Edit". Type {email} in "Search people", tick {person} and nobody else, and press "Next". Leave "Set an expiry" off, so that there is no end date, and press "Assign 1 person" once. Stop when the "People" tab lists {person} under "Assigned directly"';
const giveTo = (agent: Agent, profile: string, person: { name: string; email: string }) =>
  agent.act(GIVE_TO_PERSON, { params: { profile: unique(profile), person: unique(person.name), email: unique(person.email) } });

const OPEN_PROFILE_HOLDERS = LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open that access profile, show who holds it, and stop when the people who hold it are shown';
const OPEN_PROFILE_DETAILS = LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open that access profile and its "Details" tab, and stop when its roles and organizations are shown';
const OPEN_PERSON_PROFILES = LEAVE + 'open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email and its Access profiles tab, and stop when that tab is shown';

// After "Save changes" the profile's drawer comes back on its People tab (27 Nov 2026); roles and organizations are on "Details".
/** Leaves an edit of a profile at its impact dialog without saving anything. */
const CANCEL_PROFILE_EDIT = 'cancel this dialog so that the change is not saved, then close the access profile\'s edit without saving, discarding unsaved changes if asked, and stop when it has closed';
const SAVE_AND_SHOW_DETAILS = 'press "Save changes" in this dialog to confirm the change, then, in the access profile\'s drawer that comes back, open its "Details" tab and stop when its roles and organizations are shown';

const profilesListed = (agent: Agent) => namesShown(agent, 'the name of every access profile in the Access profiles list');

const directHolders = (agent: Agent) => namesShown(agent, 'the name of every person who holds this access profile directly');
const teamHolders = (agent: Agent) => namesShown(agent, 'the name of every team that holds this access profile');
const GIVE_PROFILE_TO_TEAM = 'give the access profile {profile} to the team {team}, with no end date. Give it to no other team and to no person, and stop when the team {team} is listed among the holders of the profile';

const CONTENTS = z.object({ roles: z.array(z.string()), organisations: z.array(z.string()) });
const readContents = (agent: Agent, what: string) =>
  agent.extract(`${what}: the name of every role and of every organization, each exactly as written`, { schema: CONTENTS });
const COUNT = z.object({ people: z.number().nullable() });
const HOLDER_ENDS = z.object({ holders: z.array(z.object({ name: z.string(), ends: z.string() })) });
const PERSON_ROWS = z.object({ rows: z.array(z.object({ profile: z.string(), team: z.string() })) });
const TEAM_ENDS = z.object({ teams: z.array(z.object({ name: z.string(), ends: z.string() })) });

const KIND = z.enum(['expiry', 'revoke', 'edit', 'other']);
const KINDS = '"expiry" when it changes an end date or expiry, "revoke" when it revokes or removes the access profile from this person, "edit" when it changes this assignment or the access profile in any other way, "other" for anything else';
const ROW_READ = z.object({
  rows: PERSON_ROWS.shape.rows,
  controls: z.array(z.object({ label: z.string(), kind: KIND })),
  hasActionsMenu: z.boolean(),
  menuOpen: z.boolean(),
  menu: z.array(z.object({ label: z.string(), kind: KIND })),
});
const OPENED = z.object({ opened: z.boolean(), controls: z.array(z.object({ label: z.string(), kind: KIND })) });

/**
 * SIT-IAM-02 step 5 on one person: "Each one gets the profile through the team, shown read-only on their own Access
 * profiles tab" · Watch for: "a team's row can be edited on the person". The person holds no other access profile, so
 * the row of the profile that comes through a team is the one read. Code checks that the tab lists `profile` through
 * `team` and nowhere else, that the row's own buttons, links and fields, the items of its actions menu when it has one
 * (opened before it is read), and, with `clickRow`, what clicking the row opens, offer nothing of kind expiry, revoke or
 * edit.
 */
async function teamRowReadOnly(agent: Agent, person: { name: string; email: string }, profile: string, team: string, clickRow: boolean) {
  await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(person.email) } });
  // In run 7, attempt 1, the tab was read while it still showed "Loading access profiles".
  await agent.waitFor('this Access profiles tab has finished loading and lists the access profiles of this person');
  await agent.act('on this tab, if the row of the access profile {profile} has an actions menu, open it and stop when its items are shown; if it has none, stop. Choose nothing and change nothing', { params: { profile: unique(profile) } });
  // extract takes no params: the person holds only this profile, the one that comes through a team
  const read = await agent.extract(`every access profile listed on this Access profiles tab: its name exactly as written, and the name of the team it comes through, or an empty text when it is given to the person directly. Then, for the row of the access profile that comes through a team: every button, link, switch, date or other field shown on the row itself (not in a menu), each with its label as written and what it does; whether the row has an actions menu; whether that menu is now open; and every item of that open menu (an empty list when no menu is open), each with its label and what it does. What each does: ${KINDS}`, { schema: ROW_READ });
  await agent.act('close the actions menu if one is open, choosing nothing, and stop');
  expect(read.rows.filter((row) => row.profile === profile), `${person.name} holds it through the team only`).toEqual([{ profile, team }]);
  expect(read.menuOpen, `the row's actions menu, if it has one, was opened before it was read: ${JSON.stringify(read)}`).toBe(read.hasActionsMenu);
  expect([...read.controls, ...read.menu].filter((control) => control.kind !== 'other'), `the team's row on ${person.name} is read-only`).toEqual([]);
  if (!clickRow) return;
  await agent.act('on this tab, click the name of the access profile {profile} in its row, not its actions menu, and stop at whatever that click opens, or on this tab if it opens nothing; change nothing', { params: { profile: unique(profile) } });
  const opened = await agent.extract(`whether clicking that row opened something new (a drawer, a dialog or another page) on top of or in place of the person's Access profiles tab; and every button, link, switch, date or other field it offers, each with its label as written and what it does: ${KINDS}; an empty list when it opened nothing`, { schema: OPENED });
  await agent.act('close whatever that click opened without changing anything, and stop');
  expect(opened.controls.filter((control) => control.kind !== 'other'), `what the team's row on ${person.name} opens is read-only`).toEqual([]);
}

/**
 * SIT-IAM-02 Watch for: "Natasha must pick organisations again for each person". Every field and picker the form now
 * open shows on its current step, other than the list of people, is read, and code decides that none of them chooses
 * an organization.
 */
const FIELDS = z.object({ fields: z.array(z.object({ label: z.string(), choosesOrganisation: z.boolean() })) });
async function expectNoOrganisationPicked(agent: Agent, step: string) {
  const { fields } = await agent.extract('every field, list, picker, switch and checkbox the form now open shows on its current step, other than the list of people to choose from: its label as written, and whether it chooses or asks for one or more organizations', { schema: FIELDS });
  expect(fields.filter((field) => field.choosesOrganisation), `${step}: ${fields.map((field) => field.label).join(', ')}`).toEqual([]);
}

describe('IAM access profiles and roles', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // Time limit: a profile made and given to two people, a person's tab read, an expiry changed and a row revoked there,
  // and three readings of the holders: about twenty agent steps.
  test('an admin gives a person an access profile, and on the person only that row can be changed', {
    tags: ['sanity', 'SIT-IAM-02', 'SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 14 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared');
    const other = poolUser('person-other'); // holds the profile beside 'shared', and is never changed
    const profile = data.name('person');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);

    // Watch for (SIT-IAM-02): "Natasha must pick organisations again for each person": each step of the form is read,
    // from the step that chooses the person to the one that gives the profile (expectNoOrganisationPicked).
    // From the profile's own People tab: in run 3 this step went to Users and gave it from the person's page.
    const readFields = (step: string) => expectNoOrganisationPicked(agent, step);
    await agent.act('in the drawer of the access profile {profile} now open, open its "People" tab and press "Add people"; do not press "Edit". Stop when the form that adds people is shown; choose nobody and fill in nothing', { params: { profile: unique(profile) } });
    await readFields('the step that chooses the person');
    await agent.act('in this form, type {email} in "Search people", tick {person} and nobody else, choose and fill in nothing else, and press "Next". Stop when the next step is shown; give nothing yet', {
      params: { person: unique(holder.name), email: unique(holder.email) },
    });
    await readFields('the step after the person is chosen');
    // In run 5 this step ended on the "Add people" form without giving anything: it names the button and where to stop.
    await agent.act('leave "Set an expiry" off, so that there is no end date, and press "Assign 1 person" once; stop when the access profile\'s "People" tab lists {person} under "Assigned directly"', { params: { person: unique(holder.name) } });

    // Then: one person was given it, and only that person
    expect(await directHolders(agent)).toEqual([holder.name]);

    await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(holder.email) } });
    expect(await namesShown(agent, 'the name of every access profile listed on this Access profiles tab')).toContain(profile);

    // SIT-IAM-11: "On one person's Access profiles tab she can only change that person's expiry or revoke that person's
    // row." What the row offers, on itself, in its actions menu and in what clicking it opens, is read as what each does,
    // and code decides: an expiry change and a revoke, and nothing that changes the profile or another assignment.
    await agent.act('on this tab, if the row of the access profile {profile} has an actions menu, open it and stop when its items are shown; if it has none, stop. Choose nothing and change nothing', { params: { profile: unique(profile) } });
    // extract takes no params: every row is read with its profile's name, and code picks the row of `profile`
    const { rows: tabRows } = await agent.extract(`every row of this Access profiles tab: the name of its access profile exactly as written; every button, link, switch, date or other field shown on the row itself (not in a menu), each with its label as written and what it does; whether the row has an actions menu; whether that menu is now open; and every item of that open menu (an empty list when no menu of that row is open), each with its label and what it does. What each does: ${KINDS}`, {
      schema: z.object({ rows: z.array(ROW_READ.omit({ rows: true }).extend({ profile: z.string() })) }),
    });
    const theRow = tabRows.filter((read) => read.profile.trim() === profile);
    expect(theRow.length, `the tab has one row of ${profile}: ${JSON.stringify(tabRows)}`).toBe(1);
    const row = theRow[0];
    await agent.act('close the actions menu if one is open, choosing nothing, and stop');
    await agent.act('on this tab, click the name of the access profile {profile} in its row, not its actions menu, and stop at whatever that click opens, or on this tab if it opens nothing; change nothing', { params: { profile: unique(profile) } });
    const opened = await agent.extract(`whether clicking that row opened something new (a drawer, a dialog or another page) on top of or in place of the person's Access profiles tab; and every button, link, switch, date or other field it offers, each with its label as written and what it does: ${KINDS}; an empty list when it opened nothing`, { schema: OPENED });
    await agent.act('close whatever that click opened without changing anything, and stop');
    expect(row.menuOpen, `the row's actions menu, if it has one, was open when it was read: ${JSON.stringify(row)}`).toBe(row.hasActionsMenu);
    const offered = [...row.controls, ...row.menu, ...opened.controls];
    const seen = offered.map((control) => `${control.label} (${control.kind})`).join(', ');
    expect(offered.filter((control) => control.kind === 'edit'), `nothing on the person's row changes the profile or the assignment otherwise: ${seen}`).toEqual([]);
    expect([...new Set(offered.map((control) => control.kind).filter((kind) => kind !== 'other'))].sort(), `the row offers an expiry change and a revoke: ${seen}`).toEqual(['expiry', 'revoke']);

    // "that person's": the expiry changed and the row revoked on this tab leave the other holder's row as it was
    await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(profile) } });
    await giveTo(agent, profile, other);
    const readEnds = async () => {
      await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(profile) } });
      return (await agent.extract('every person who holds this access profile directly: their name and when their row ends, each exactly as written', { schema: HOLDER_ENDS })).holders;
    };
    const before = await readEnds();
    expect(before.map((h) => h.name).sort(), 'two direct holders').toEqual([holder.name, other.name].sort());
    const otherRow = before.find((h) => h.name === other.name);
    const end = daysFromNow(14);
    await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(holder.email) } });
    await agent.act('on this Access profiles tab, choose "Change expiry" in the actions of the row of the access profile {profile}, set its end to the date {date}, choosing a custom date if none of the offered lengths ends then, and save it; change no other row, and stop when this tab is shown again', {
      params: { profile: unique(profile), date: unique(shortDate(end)) },
    });
    const changed = await readEnds();
    expect(changed.find((h) => h.name === holder.name)?.ends, 'the person\'s row ends on the date set').toContain(shortDate(end));
    expect(changed.find((h) => h.name === other.name), 'the other holder\'s row is as it was').toEqual(otherRow);

    await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(holder.email) } });
    await agent.act('on this Access profiles tab, revoke the row of the access profile {profile} only, confirm it once, and stop when this tab is shown again', { params: { profile: unique(profile) } });
    expect(await readEnds(), 'only the person\'s row is revoked').toEqual([otherRow]);
  });

  test('an access profile is not saved with no roles or no organisations', { tags: ['SIT-IAM-02', 'P1'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const cases = [
      { profile: data.name('no-org'), choose: `the role "${ROLE()}" and no organization` },
      { profile: data.name('no-role'), choose: `the organization "${ORGANISATION}" and no role` },
    ];
    await openPage({ app, browser, screen }, '/');
    for (const { profile, choose } of cases) {
      // A disabled "Create access profile" button was pressed on 27 Nov 2026 and the step failed: press it only if it can be pressed.
      // In run 3, attempt 1, the second case only cleared the list's search and ended: the stop names the open form.
      // In run 7, attempt 1, Escape was pressed on the form after the roles list had closed, and the form closed.
      await agent.act(LEAVE + `open "Access profiles" from the left navigation, press "Create access profile", name the profile {profile}, choose {choose}, then press the form's "Create access profile" button once if it can be pressed, and press nothing if it is disabled. ${ESCAPE}. Stop only once the "Create access profile" form is open with that name and those choices, and its button has been pressed or found disabled`, {
        params: { profile: unique(profile), choose },
      });
      // The brief: "a profile saves with no roles or no organisations" must not happen. It does not ask for a message.
      await agent.assert('the access profile was not created: the "Create access profile" form is still open');
      await agent.act('press "Cancel" in the "Create access profile" form, discarding unsaved changes if asked, and stop when the form has closed');
      await agent.act(SEARCH_PROFILES, { params: { profile: unique(profile) } });
      expect(await profilesListed(agent), `saved with ${choose}`).not.toContain(profile);
    }
  });

  /**
   * The team is the test's own (`iam-e2e-…`), and the test removes it at its end, so no real person gains access. It
   * starts with one pool member; a second one joins only after the team holds the profile (SIT-IAM-02 step 5: "She adds
   * … staff to IT Support. Each one gets the profile through the team"; "a new hire needs only a team"), and leaves it
   * again at the end (BEH-IAM-19: "adding someone to a team gives the team's access and removing them ends it"). Teams are not
   * swept by the shared cleanup yet (tests/app/cleanup-iam.ts removes service accounts, access profiles, roles and
   * users): the removal runs whatever the checks found (`thenRemove`), and only a run stopped in the middle leaves the
   * team. The words for creating a team and adding a member have not been seen in a trace (the Teams page read "No teams
   * yet" and "Create the first team to group people for access profiles and org access." on 1 Dec 2026), so the steps
   * say what is to be done.
   */
  test('a team\'s access profile shows read-only on a member\'s Access profiles tab', {
    tags: ['SIT-IAM-02', 'BEH-IAM-19', 'SIT-IAM-11', 'P1'],
    timeout: 19 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const member = poolUser('role-other'); // in this team from the start; given nothing else on the MSP tenant
    const joiner = poolUser('team-joiner'); // joins once the team holds the profile; given nothing else
    const team = data.name('team');
    const profile = data.name('team-profile');
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(member.name), email: unique(member.email) } });
      expect(await teamMembers(agent)).toEqual([member.name]);

      await createProfile(agent, profile, SECOND());
      await agent.act('give the access profile {profile} to the team {team}, with no end date. Give it to no other team and to no person, and stop when the team {team} is listed among the holders of the profile', {
        params: { profile: unique(profile), team: unique(team) },
      });
      expect(await namesShown(agent, 'the name of every team that holds this access profile')).toEqual([team]);

      // Watch for (SIT-IAM-11): "a profile's contents change from a role page or a team"
      // A row's actions menu, when it has one ("Actions for …" in run 3), is opened before anything is judged.
      // BEH-IAM-19: "a change that reaches many holders happens only on the role or profile page". The team holds this
      // one profile, so the row read is its row; code decides from every control of the row and of its open menu.
      await agent.act(LEAVE + 'open "Teams" from the left navigation, open the team {team} and its "Access profiles" tab, and if the row of {profile} has an actions menu, open it and stop when the items of that menu are shown; if it has none, stop there. Choose nothing and change nothing', { params: { team: unique(team), profile: unique(profile) } });
      const onTeam = await agent.extract('on the team now open: the name of every access profile its "Access profiles" tab lists, exactly as written; whether the row of that access profile has an actions menu; whether an actions menu of a row is open now; and every item of that open menu and every button, link, switch or field on the rows of the tab themselves, each with its label as written and what it does: "contents" when it changes the roles or organizations of the access profile itself, "other" for anything else (an end date, revoking it from this team, viewing)', {
        schema: z.object({ profiles: z.array(z.string()), hasActionsMenu: z.boolean(), menuOpen: z.boolean(), controls: z.array(z.object({ label: z.string(), does: z.enum(['contents', 'other']) })) }),
      });
      await agent.act('close the actions menu if one is open, choosing nothing, and stop');
      expect(onTeam.profiles, 'the team lists the profile it holds').toEqual([profile]);
      expect(onTeam.menuOpen, `the row's actions menu, if it has one, was open when it was read: ${JSON.stringify(onTeam)}`).toBe(onTeam.hasActionsMenu);
      expect(onTeam.controls.filter((control) => control.does === 'contents'), 'nothing on the team changes the profile\'s roles or organizations').toEqual([]);

      // When: a new person joins the team that already holds the profile; nobody gives them the profile. Watch for
      // (SIT-IAM-02): "Natasha must pick organisations again for each person": each step of the team's add-member form
      // is read before the member is added.
      await agent.act(LEAVE + 'open "Teams" from the left navigation, open the team {team}, start adding a member the way the team offers, and stop when the form that adds members is shown; choose nobody and fill in nothing', { params: { team: unique(team) } });
      await expectNoOrganisationPicked(agent, 'the team\'s add-member form, before a person is chosen');
      await agent.act('in this form, choose {person} (email {email}) and nobody else, and fill in and choose nothing else. If the form has a further step before it adds the member (a "Next" button), press it and stop on that step; if the next button would add the member, press nothing and stop', {
        params: { person: unique(joiner.name), email: unique(joiner.email) },
      });
      await expectNoOrganisationPicked(agent, 'the team\'s add-member form, once the person is chosen');
      await agent.act('finish adding {person} (email {email}) to the team as its member in this form, filling in and choosing nothing more, add nobody else, and stop when the team lists {person} among its members', {
        params: { person: unique(joiner.name), email: unique(joiner.email) },
      });
      expect((await teamMembers(agent)).sort()).toEqual([member.name, joiner.name].sort());

      // Then, for each member: the profile through the team, no row of it given directly, and nothing on that row, in
      // its menu or in what it opens that changes it (Watch for: "a team's row can be edited on the person")
      for (const person of [member, joiner]) await teamRowReadOnly(agent, person, profile, team, true);

      // When: the person who joined leaves the team (BEH-IAM-19: "removing them ends it"); nobody revokes anything
      await agent.act(LEAVE + 'open "Teams" from the left navigation, open the team {team}, remove {person} (email {email}) from its members, confirming once if asked; remove nobody else, and stop when the team lists its members again', {
        params: { team: unique(team), person: unique(joiner.name), email: unique(joiner.email) },
      });
      expect(await teamMembers(agent), 'only the first member is left').toEqual([member.name]);
      // Then: the profile that came through the team is gone from their tab; the member who stayed keeps it
      for (const [person, holds] of [[joiner, false], [member, true]] as const) {
        await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(person.email) } });
        await agent.waitFor('this Access profiles tab has finished loading: it lists the access profiles of this person, or says there are none');
        const { rows } = await agent.extract('every access profile listed on this Access profiles tab: its name exactly as written, and the name of the team it comes through, or an empty text when it is given to the person directly; an empty list when the tab lists none', { schema: PERSON_ROWS });
        expect(rows.filter((row) => row.profile === profile), `${person.name} ${holds ? 'still holds' : 'no longer holds'} the team's profile`).toEqual(holds ? [{ profile, team }] : []);
      }
    }, async () => {
      // The test removes what it made: the profile, then the team, each by its name.
      await removeProfile(agent, profile);
      await removeTeams(agent, [team]);
    });
  });

  /**
   * SIT-IAM-02 step 5: "She adds 38 staff to IT Support. Each one gets the profile through the team, shown read-only on
   * their own Access profiles tab." (CFG-IAM-C: "IT Support (38)"). The 38 are the test's own, imported in one file on
   * example.com (a domain reserved for examples, so nothing reaches anyone; the setup's sweep removes them in a later
   * run, their emails start with the prefix). The team holds the profile before they are added, and nobody gives it to
   * them. Code reads that the team lists exactly the 38, and each one's tab (teamRowReadOnly); what clicking the row
   * opens is read on the first, a middle and the last. The profile and the team are removed at the end, whatever the
   * checks found. Time limit: the import, the team, and five agent steps on each of 38 tabs (eight on three of them).
   */
  test('38 staff added to a team that holds an access profile each get it through the team, read-only on their own Access profiles tab', {
    tags: ['SIT-IAM-02', 'BEH-IAM-19', 'P2'],
    timeout: 150 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const team = data.name('it-support-38');
    const profile = data.name('it-support-38-profile');
    const prefix = data.name('staff');
    const staff = Array.from({ length: 38 }, (_, n) => {
      const last = `staff-${String(n + 1).padStart(2, '0')}-${data.id}`;
      return { name: `E2E ${last}`, last, email: `${prefix}-${String(n + 1).padStart(2, '0')}@example.com` };
    });
    const file = writeCsv(data.name('staff-38'), [HEADER, ...staff.map((person) => ['E2E', person.last, person.email, ''])]);
    await openPage({ app, browser, screen }, '/');
    await upload(agent, allowingOutside(importStart()), file);
    expect(await importCounts(agent, basename(file), staff.length), 'the 38 staff are in the organization').toEqual({ invited: 38, updated: 0, notImported: 0 });

    await thenRemove(async () => {
      await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
      await createProfile(agent, profile, SECOND());
      await agent.act('give the access profile {profile} to the team {team}, with no end date. Give it to no other team and to no person, and stop when the team {team} is listed among the holders of the profile', {
        params: { profile: unique(profile), team: unique(team) },
      });
      expect(await namesShown(agent, 'the name of every team that holds this access profile')).toEqual([team]);

      // When: she adds the 38 staff to the team; nobody gives them the profile
      await agent.act(LEAVE + 'open "Teams" from the left navigation, open the team {team}, and add as its members the 38 people whose email begins with {prefix}: search the people offered for {prefix} and add every one of them, going through the whole list if it scrolls or has pages; add nobody else. Stop when the team lists its members', {
        params: { team: unique(team), prefix: unique(prefix) },
      });
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      expect((await teamMembers(agent)).sort(), 'the team lists the 38 staff and nobody else').toEqual(staff.map((person) => person.name).sort());

      // Then: each one holds the profile through the team, read-only on their own tab
      const sampled = new Set([0, 18, 37]);
      for (const [n, person] of staff.entries()) await teamRowReadOnly(agent, person, profile, team, sampled.has(n));
    }, async () => {
      await removeProfile(agent, profile);
      await removeTeams(agent, [team]);
    });
  });

  // SIT-IAM-02 step 4: "Natasha builds "Helpdesk Access": the roles her helpdesk needs, over Acme Technologies and Beta
  // Innovations. She assigns it to the IT Support and Security teams." Two clients, two teams and the profile are this
  // test's own; the profile and the teams are removed at its end, whatever it found; the clients stay (clients.ts).
  // Then BEH-IAM-19: "A change on one person or team touches only that holder": one team's row is revoked, and the
  // other team's row is read before and after.
  test('a profile with two roles over two client organisations is given to two teams, and lists them both', {
    tags: ['SIT-IAM-02', 'BEH-IAM-19', 'P1'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const clients = [data.name('acme'), data.name('beta')];
    const teams = [data.name('it-support'), data.name('security')];
    const profile = data.name('helpdesk');
    const lower = (names: string[]) => names.map((name) => name.trim().toLowerCase()).sort();
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, clients[0], data.address('acme'));
    await createFromEssentials(agent, clients[1], data.address('beta'));
    await thenRemove(async () => {
      for (const team of teams) {
        await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
      }
      await agent.act(LEAVE + `open "Access profiles" from the left navigation and create an access profile named {profile} that carries two roles, {first} and {second}, for two organizations, {a} and {b}. In the form, choose {first} and {second} in the list of roles and close that list; leave the switch "Access to all organizations" off; open "Select organizations", choose {a} and {b}, and close that list too; then create the profile once. ${ESCAPE}. Stop when the profile has been created`, {
        params: { profile: unique(profile), first: unique(ROLE()), second: unique(SECOND()), a: unique(clients[0]), b: unique(clients[1]) },
      });
      await agent.act('give the access profile {profile} to the two teams {a} and {b}, with no end date. Give it to no other team and to no person, and stop when both teams are listed among the holders of the profile', {
        params: { profile: unique(profile), a: unique(teams[0]), b: unique(teams[1]) },
      });
      expect((await namesShown(agent, 'the name of every team that holds this access profile')).sort()).toEqual([...teams].sort());

      await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
      const contents = await readContents(agent, 'the roles and organizations this access profile carries');
      expect(contents.roles.sort(), 'the roles the helpdesk needs').toEqual([ROLE(), SECOND()].sort());
      expect(lower(contents.organisations), 'over the two clients, and nothing else').toEqual(lower(clients));

      // When: one team's row is revoked. Then: the other team's row is as it was
      const teamRows = async () => {
        await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(profile) } });
        return (await agent.extract('every team that holds this access profile: its name and when its row ends, each exactly as written; an empty list when no team holds it', { schema: TEAM_ENDS })).teams;
      };
      const before = await teamRows();
      expect(before.map((row) => row.name).sort()).toEqual([...teams].sort());
      await agent.act('revoke the row of the team {team} on this access profile only, confirm it, and stop when the holders of the profile are shown again', { params: { team: unique(teams[0]) } });
      expect(await teamRows(), 'only the revoked team\'s row is gone').toEqual(before.filter((row) => row.name === teams[1]));
    }, async () => {
      await removeProfile(agent, profile);
      await removeTeams(agent, teams);
    });
  });

  /**
   * SIT-IAM-02 step 3: "Sarah gives Natasha an access profile with full admin permissions over all organisations." and
   * step 6: "A month later the MSP signs a new client (OM). Natasha's all-organisations profile reaches it at once;
   * Helpdesk Access does not." · Watch for: "Helpdesk Access starts covering the new client by itself".
   * Both profiles carry the same role, every permission with its widest scope, so the only difference between their
   * holders is "Access to all organizations": on for 'all-orgs-admin', off for 'named-reach', whose profile names two
   * clients of the test's own, as Helpdesk Access names Acme and Beta (an app that extended profiles already naming
   * clients would show here). The client is made after both profiles are given, and each holder signs in and searches
   * the switcher for it at once; the holder of the named profile also searches it for one of its own clients, which
   * it must offer. The grants end tomorrow and the profiles are removed at the end, whatever the checks found (removing a held
   * profile takes it from its holder: "deleting a held profile can replace it with an existing one, and removing a
   * profile takes it from its holder"). The clients stay (clients.ts).
   * EX-IAM-19.1 goes on: "IT Support does not, until someone edits Helpdesk Access after seeing the impact count". IT
   * Support is a team: the named profile is given, until tomorrow, to a team of the test's own whose only member is
   * 'named-reach', so the impact count counts a person who holds the profile through a team. The team is removed at
   * the end too.
   */
  test('a client made later is reached at once through an all-organisations profile, and through a profile over named organisations only once it is edited to name it', {
    tags: ['SIT-IAM-02', 'BEH-IAM-19', 'EX-IAM-19.1', 'P0'],
    timeout: 42 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const natasha = poolUser('all-orgs-admin');
    const helpdesk = poolUser('named-reach');
    const role = data.name('full-admin');
    const allOrgs = data.name('all-orgs-admin');
    const named = data.name('named-orgs');
    const team = data.name('it-support');
    const client = data.name('new-client');
    const helpdeskClients = [data.name('acme'), data.name('beta')];
    const tomorrow = shortDate(daysFromNow(1));
    const lower = (name: string) => name.trim().toLowerCase();
    await openPage(fx, '/');
    await createFromEssentials(agent, helpdeskClients[0], data.address('acme'));
    await createFromEssentials(agent, helpdeskClients[1], data.address('beta'));
    await agent.act(CREATE_FULL_SCOPE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    // "full admin permissions": every permission the role builder offers, each with the widest scope it offers
    await expectFullAdmin(agent, role);

    await thenRemove(async () => {
      // Step 3: Natasha holds a profile with full admin permissions over all organisations
      await agent.act(CREATE_ALL_ORGS_PROFILE, { params: { profile: unique(allOrgs), role: unique(role) } });
      await agent.act(GIVE_UNTIL, { params: { profile: unique(allOrgs), email: unique(natasha.email), person: unique(natasha.name), date: unique(tomorrow) } });
      const grant = (await agent.extract('every person who holds this access profile directly: their name and when their row ends, each exactly as written', { schema: HOLDER_ENDS })).holders;
      expect(grant.map((h) => h.name), 'Natasha holds the profile').toEqual([natasha.name]);
      await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(allOrgs) } });
      expect(await agent.extract('the name of every role this access profile carries, each exactly as written; and whether it gives access to all organizations (true) or to a list of named organizations (false)', {
        schema: z.object({ roles: z.array(z.string()), allOrganisations: z.boolean() }),
      }), 'full admin permissions over all organisations').toEqual({ roles: [role], allOrganisations: true });
      await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(natasha.email) } });
      await agent.waitFor('this Access profiles tab has finished loading and lists the access profiles of this person');
      expect(await namesShown(agent, 'the name of every access profile listed on this Access profiles tab')).toContain(allOrgs);

      // A profile over two named clients, the same role, held by a team (IT Support) whose only member is another person
      await agent.act(LEAVE + `open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for two organizations, {a} and {b}, and no other. In the form, choose {role} in the list of roles and close that list; leave the switch "Access to all organizations" off; open "Select organizations", choose {a} and {b}, and close that list too; then create the profile once. ${ESCAPE}. Stop when the profile has been created`, {
        params: { profile: unique(named), role: unique(role), a: unique(helpdeskClients[0]), b: unique(helpdeskClients[1]) },
      });
      await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(helpdesk.name), email: unique(helpdesk.email) } });
      expect(await teamMembers(agent), 'the team\'s only member').toEqual([helpdesk.name]);
      await agent.act(GIVE_TEAM_UNTIL, { params: { profile: unique(named), team: unique(team), date: unique(tomorrow) } });
      await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(named) } });
      const before = (await readContents(agent, 'the roles and organizations this access profile carries')).organisations;
      expect(before.map(lower).sort(), 'the named profile names the two clients').toEqual(helpdeskClients.map(lower).sort());

      // When: the MSP signs a new client (the organisation module's own steps)
      await createFromEssentials(agent, client, data.address('new-client'));

      // Then: the profile over named organisations has not started covering it
      await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(named) } });
      const after = (await readContents(agent, 'the roles and organizations this access profile carries')).organisations;
      expect(after, 'the named organisations are as they were').toEqual(before);
      expect(after.map(lower), 'the new client is not among them').not.toContain(lower(client));

      // Then, at once: Natasha reaches the new client; the holder of the named profile reaches its own client and not the new one
      const offeredTo = async (person: { email: string }, search: string) => {
        await agent.act('you are signed in as {email}. ' + LEAVE + SWITCHER, { params: { email: unique(person.email), client: unique(search) } });
        return (await namesShown(agent, SWITCHER_NAMES)).map(lower);
      };
      await app.clearState();
      await signIn(fx, natasha.email);
      expect(await offeredTo(natasha, client), `${natasha.name} reaches the new client`).toContain(lower(client));
      await app.clearState();
      await signIn(fx, helpdesk.email);
      expect(await offeredTo(helpdesk, helpdeskClients[0]), `${helpdesk.name} reaches a client the profile names`).toContain(lower(helpdeskClients[0]));
      expect(await offeredTo(helpdesk, client), `${helpdesk.name} does not reach the new client`).not.toContain(lower(client));

      // EX-IAM-19.1: "IT Support does not, until someone edits Helpdesk Access after seeing the impact count". The
      // admin adds the client to the named profile; the count of people it affects comes before the save: the team's one
      // member.
      await adminSignIn(fx);
      await agent.act(LEAVE + `open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open it and press "Edit". Do not touch the switch "Access to all organizations" and keep every role and organization already chosen. Open "Select organizations" and add {client} to the organizations already chosen, then close that list. ${ESCAPE}. Press "Save changes" once and stop at what appears before the change is saved; confirm nothing`, {
        params: { profile: unique(named), client: unique(client) },
      });
      expect(await agent.extract('the number of people this dialog says the change affects or gives access to, as a number; null when it states no number', { schema: COUNT }), 'the impact count, before saving').toEqual({ people: 1 });
      await agent.act(SAVE_AND_SHOW_DETAILS);
      expect((await readContents(agent, 'the roles and organizations this access profile now carries')).organisations.map(lower).sort(), 'the profile now names the client').toEqual([...before, client].map(lower).sort());

      // Then: the holder of the edited profile reaches the client
      await app.clearState();
      await signIn(fx, helpdesk.email);
      await agent.act('you are signed in as {email}. ' + LEAVE + SWITCHER, { params: { email: unique(helpdesk.email), client: unique(client) } });
      expect((await namesShown(agent, SWITCHER_NAMES)).map(lower), `${helpdesk.name} reaches the client once the profile names it`).toContain(lower(client));
    }, async () => {
      await adminSignIn(fx);
      await removeProfile(agent, allOrgs);
      await removeProfile(agent, named);
      await removeTeams(agent, [team]);
    });
  });

  /**
   * SIT-IAM-02 step 3: "Sarah gives Natasha an access profile with full admin permissions over all organisations." Sarah
   * is the Tenant Owner (IAM_TENANT_OWNER_EMAIL_MSP, never the suite's admin): she signs in with an email code and gives
   * the profile, so the test runs only when her inbox is one the suite reads (iam.ts, ownerInboxMissing). The role and
   * the profile are made by the suite's admin beforehand ("full admin permissions": every permission the builder
   * offers, each with the widest scope it offers, read in code). The grant ends tomorrow, and the admin revokes it and removes the profile at the end.
   * `alone`: it signs in as the Tenant Owner, as sessions.msp.e2e.ts's owner test does from the same inbox; tagged alone,
   * the two never overlap, nor sit beside tenant-owner.e2e.ts's guards that try to disable and delete the owner.
   */
  test('the Tenant Owner gives a person an access profile with every permission over all organisations', {
    tags: [ALONE, 'SIT-IAM-02', 'P2'],
    skip: ownerInboxMissing(),
    retries: 0,
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const owner = tenantOwnerEmail();
    const natasha = poolUser('all-orgs-admin');
    const role = data.name('owner-full-admin');
    const profile = data.name('owner-all-orgs');
    await openPage(fx, '/');
    await agent.act(CREATE_FULL_SCOPE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await expectFullAdmin(agent, role);
    await agent.act(CREATE_ALL_ORGS_PROFILE, { params: { profile: unique(profile), role: unique(role) } });

    await thenRemove(async () => {
      // When: the Tenant Owner gives it to Natasha
      await app.clearState();
      await signIn(fx, owner);
      await agent.act('you are signed in as {email}. ' + OPEN_PROFILE_DETAILS, { params: { email: unique(owner), profile: unique(profile) } });
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(natasha.email), person: unique(natasha.name), date: unique(shortDate(daysFromNow(1))) } });
      const holders = (await agent.extract('every person who holds this access profile directly: their name and when their row ends, each exactly as written', { schema: HOLDER_ENDS })).holders;
      expect(holders.map((h) => h.name), 'Natasha holds the profile').toEqual([natasha.name]);
      await agent.act('you are signed in as {email}. ' + OPEN_PROFILE_DETAILS, { params: { email: unique(owner), profile: unique(profile) } });
      expect(await agent.extract('the name of every role this access profile carries, each exactly as written; and whether it gives access to all organizations (true) or to a list of named organizations (false)', {
        schema: z.object({ roles: z.array(z.string()), allOrganisations: z.boolean() }),
      }), 'full admin permissions over all organisations').toEqual({ roles: [role], allOrganisations: true });
    }, async () => {
      await adminSignIn(fx);
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(natasha.name) } });
      await removeProfile(agent, profile);
    });
  });

  // BEH-IAM-19's "and says so". That a client made later is reached is the test above's.
  test('a profile over "All organisations" says it includes organisations onboarded later', { tags: ['BEH-IAM-19', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const profile = data.name('all-orgs');
    await openPage({ app, browser, screen }, '/');
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for all organizations, not for a list of named ones. In the form, choose {role} in the list of roles and close that list before you choose the organizations; choose the option that gives access to all organizations, then create the profile once. ' + ESCAPE + '. Stop when the profile has been created', {
      params: { profile: unique(profile), role: unique(ROLE()) },
    });
    await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
    await agent.assert('the access profile {profile} covers all organizations, and the screen says that this includes organizations onboarded later', { params: { profile: unique(profile) } });
  });

  /**
   * SIT-IAM-11 steps 1 to 3: "Natasha decides Helpdesk Access should also cover Gamma Solutions and include one more
   * role. Before saving she sees how many people gain access, and she confirms. Every holder, directly or through a
   * team, has the new access at once. A month later she removes Beta Innovations. The dialog counts who loses Beta;
   * those with no other way in have their Beta sessions ended."
   * The client is the test's own, standing in for Gamma, then for the organisation removed. The role added is the
   * test's own and carries "Read Team", which the profile's first role does not, so every holder gains something.
   * Three holders: 'profile-edit' directly, 'team-member' through a team of the test's own, and 'keeper' directly and
   * also through a second profile over the client, so that the client stays in its reach when this profile loses it
   * ("those with no other way in"). What a holder has is read where they see it, after signing in: the left navigation
   * offers "Teams" to a person who may read teams (IAM_CONTEXT), and the organization switcher, searched for the
   * client, offers the clients they reach. "at once": the sessions the direct holder and the team's member had before the
   * change are brought back with no new sign-in and read (keepLogin), then every holder signs in again. "Before saving":
   * the impact dialog is cancelled once and the profile read unchanged, then the edit is made again and confirmed. When
   * the client is removed, the direct holder and the team's member (no other way in) are each working in the client in a
   * kept session; brought back with no new sign-in, they are still signed in and the client has left their view
   * (BEH-IAM-05: "it leaves their view at once; their session continues"). The profiles and the team are removed at the
   * end, whatever the checks found; the client and the role stay for the sweep.
   */
  test('a change to a held profile shows how many people it affects before saving and reaches the holder at once', {
    tags: ['SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 75 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const holder = poolUser('profile-edit'); // holds the profile directly
    const member = poolUser('team-member'); // holds it through the team only
    const keeper = poolUser('keeper'); // holds it directly, and the client through a second profile
    const profile = data.name('edit');
    const second = data.name('edit-keep');
    const team = data.name('edit-team');
    const client = data.name('gamma');
    const added = data.name('edit-teams-role');
    const lower = (name: string) => name.trim().toLowerCase();
    const reachesNow = async (email: string) => {
      await agent.act('you are signed in as {email}; do not sign in again. ' + LEAVE + SWITCHER, { params: { email: unique(email), client: unique(client) } });
      return (await namesShown(agent, SWITCHER_NAMES)).map(lower).includes(lower(client));
    };
    /** Signs `person` in and reads whether the navigation offers "Teams" and the switcher offers the client. */
    const view = async (person: { email: string }) => {
      await app.clearState();
      await signIn(fx, person.email);
      const teams = (await namesShown(agent, 'the name of every page the left navigation offers, under every heading')).includes('Teams');
      return { teams, reaches: await reachesNow(person.email) };
    };
    await openPage(fx, '/');
    await createFromEssentials(agent, client, data.address('gamma'));
    await agent.act(CREATE_ROLE_WITH_TEAMS, { params: { role: unique(added), description: DESCRIPTION } });

    await thenRemove(async () => {
      // Given: the profile over the MSP organisation, held directly by two people and through a team by a third
      await createProfile(agent, profile);
      await giveTo(agent, profile, holder);
      await giveTo(agent, profile, keeper);
      expect((await directHolders(agent)).sort()).toEqual([holder.name, keeper.name].sort());
      await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(member.name), email: unique(member.email) } });
      expect(await teamMembers(agent)).toEqual([member.name]);
      await agent.act('give the access profile {profile} to the team {team}, with no end date. Give it to no other team and to no person, and stop when the team {team} is listed among the holders of the profile', {
        params: { profile: unique(profile), team: unique(team) },
      });
      expect(await namesShown(agent, 'the name of every team that holds this access profile')).toEqual([team]);
      // The keeper's other way into the client
      await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(second), role: unique(ROLE()), organisation: unique(client) } });
      await giveTo(agent, second, keeper);

      // The organisation as the "Details" tab names it: the form's "MSP owner organization" is "motadata" there (run 3).
      await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
      const first = await readContents(agent, 'the roles and organizations this access profile carries');
      expect(first.roles).toEqual([ROLE()]);
      expect(first.organisations).toHaveLength(1);

      // Before the change: no holder may read teams; only the keeper reaches the client. The sessions of the direct
      // holder and of the team's member are kept, to be read again after the change with no new sign-in.
      expect(await view(holder), 'the direct holder, before').toEqual({ teams: false, reaches: false });
      const holderBefore = await keepLogin(fx);
      expect(await view(member), 'the holder through the team, before').toEqual({ teams: false, reaches: false });
      const memberBefore = await keepLogin(fx);
      expect(await view(keeper), 'the keeper, before').toEqual({ teams: false, reaches: true });

      // When: one more organisation and one more role. The count comes before anything is saved: all three holders
      // gain the role, two of them the client as well. With the count shown nothing has changed yet: the dialog is
      // cancelled once, and the profile carries what it did (Watch for: "a profile or role changes many holders without
      // the impact dialog"); then the same edit is made again and confirmed.
      // In run 5 the agent switched "Access to all organizations" on and off, which cleared the chosen organization: the
      // dialog then said "Organizations removed: …". The switch is left alone and what is chosen is kept.
      await adminSignIn(fx);
      const GROW = LEAVE + `open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open it and press "Edit". Do not touch the switch "Access to all organizations" and keep every role and organization already chosen. Open "Select organizations" and add {client} to the organization already chosen, then close that list; open the list of roles and add the role {added}, then close that list. ${ESCAPE}. Press "Save changes" once and stop at what appears before the change is saved; confirm nothing`;
      const growParams = { params: { profile: unique(profile), client: unique(client), added: unique(added) } };
      const GAIN = 'the number of people this dialog says the change affects or gives access to, as a number; null when it states no number';
      await agent.act(GROW, growParams);
      expect(await agent.extract(GAIN, { schema: COUNT })).toEqual({ people: 3 });
      await agent.act(CANCEL_PROFILE_EDIT);
      await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
      expect(await readContents(agent, 'the roles and organizations this access profile carries'), 'nothing changes before the count is confirmed').toEqual(first);
      await agent.act(GROW, growParams);
      expect(await agent.extract(GAIN, { schema: COUNT })).toEqual({ people: 3 });
      await agent.act(SAVE_AND_SHOW_DETAILS);
      const grown = await readContents(agent, 'the roles and organizations this access profile now carries');
      expect(grown.roles.sort()).toEqual([ROLE(), added].sort());
      expect(grown.organisations.map(lower).sort()).toEqual([...first.organisations, client].map(lower).sort());

      // Then, at once, in the sessions the direct holder and the team's member already had, with no new sign-in: they
      // may read teams and reach the client
      for (const [person, kept, label] of [[holder, holderBefore, 'the direct holder'], [member, memberBefore, 'the holder through the team']] as const) {
        await bringBackLogin(fx, kept);
        await expectSignedInAs(agent, person.email);
        const teams = (await namesShown(agent, 'the name of every page the left navigation offers, under every heading')).includes('Teams');
        expect({ teams, reaches: await reachesNow(person.email) }, `${label}, in the session they already had, has the new access`).toEqual({ teams: true, reaches: true });
      }
      // …and on a new sign-in, every holder
      expect(await view(member), 'the holder through the team has the new access').toEqual({ teams: true, reaches: true });
      expect(await view(keeper), 'the keeper has the new access').toEqual({ teams: true, reaches: true });
      expect(await view(holder), 'the direct holder has the new access').toEqual({ teams: true, reaches: true });

      // The direct holder and the team's member, with no other way into the client, each sign in, work in it through
      // the switcher, and their sessions are kept for after the removal
      const inClient: { person: typeof holder; kept: AuthState; label: string }[] = [];
      for (const [person, label] of [[holder, 'the direct holder'], [member, 'the holder through the team']] as const) {
        await app.clearState();
        await signIn(fx, person.email);
        await agent.act(SWITCH_TO, { params: { client: unique(client) } });
        expect(lower(await currentOrganization(agent)), `${label} works in the client`).toBe(lower(client));
        inClient.push({ person, kept: await keepLogin(fx), label });
      }

      // When: the client is taken away again. The dialog counts who loses it: not the keeper, who has another way in.
      await adminSignIn(fx);
      await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open it and press "Edit". Do not touch the switch "Access to all organizations"; remove only the organization {client} and keep every other role and organization. Press "Save changes" once and stop at what appears before the change is saved; confirm nothing', {
        params: { profile: unique(profile), client: unique(client) },
      });
      expect(await agent.extract('the number of people this dialog says lose access to the organization being removed, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 2 });
      await agent.act(SAVE_AND_SHOW_DETAILS);
      expect((await readContents(agent, 'the roles and organizations this access profile now carries')).organisations).toEqual(first.organisations);

      // Then: in the session each of the two already had, working in the client, with no new sign-in: the client has
      // left their view (BEH-IAM-05: "it leaves their view at once; their session continues"), and they are still signed in
      for (const { person, kept, label } of inClient) {
        await bringBackLogin(fx, kept);
        await expectSignedInAs(agent, person.email);
        expect(lower(await currentOrganization(agent)), `${label} no longer works in the client`).not.toBe(lower(client));
        expect(await reachesNow(person.email), `the client has left the session of ${label}`).toBe(false);
      }
      // Then: those with no other way in no longer reach it on a new sign-in; the keeper still does
      expect((await view(holder)).reaches, 'the direct holder no longer reaches the client').toBe(false);
      expect((await view(member)).reaches, 'the holder through the team no longer reaches the client').toBe(false);
      expect((await view(keeper)).reaches, 'the keeper reaches it through the other profile').toBe(true);
    }, async () => {
      await adminSignIn(fx);
      await removeProfile(agent, profile);
      await removeProfile(agent, second);
      await removeTeams(agent, [team]);
    });
  });

  // Time limit: a profile made and given to two people, two readings, an extension and a revocation.
  test('extending or revoking one holder\'s row leaves the other holder alone', {
    tags: ['SIT-IAM-08', 'SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const extended = poolUser('profile-extend'); // its row is extended, then revoked
    const other = poolUser('shared'); // holds the profile and is never changed
    const profile = data.name('two-holders');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);
    // Both in one step: one person per step had the second step take the first holder for a mistake (setup, 27 Nov 2026).
    await agent.act('give the access profile {profile} directly to exactly these two people, each with an end date 7 days from today: {first} (email {firstEmail}) and {second} (email {secondEmail}). Give it to nobody else, and stop when both of them are listed among the people who hold the profile', {
      params: { profile: unique(profile), first: unique(extended.name), firstEmail: unique(extended.email), second: unique(other.name), secondEmail: unique(other.email) },
    });
    const readEnds = async () => (await agent.extract('every person who holds this access profile directly: their name and when their row ends, each exactly as written', { schema: HOLDER_ENDS })).holders;
    const before = await readEnds();
    expect(before.map((h) => h.name).sort()).toEqual([extended.name, other.name].sort());

    // When: one row is extended by a month: a month after its current end. On 27 Nov 2026 "by one month" was read as
    // the "30 days" choice of "Change expiry", which counts from today (Ends 4 Dec 2026 became Ends 27 Dec 2026).
    const firstEnd = daysFromNow(7);
    const extendedEnd = new Date(firstEnd);
    extendedEnd.setMonth(extendedEnd.getMonth() + 1);
    expect(before.find((h) => h.name === extended.name)?.ends, 'the row ends 7 days from today').toContain(shortDate(firstEnd));
    await agent.act('choose "Change expiry" in the actions of the row of {person} on this access profile, set its end to the date {date}, one month after its current end, and save it; change no other row, and stop when the people who hold the profile are shown again', {
      params: { person: unique(extended.name), date: unique(shortDate(extendedEnd)) },
    });
    const after = await readEnds();
    expect(after.find((h) => h.name === other.name), 'the other holder\'s row is unchanged').toEqual(before.find((h) => h.name === other.name));
    expect(after.find((h) => h.name === extended.name)?.ends, 'extended by one month').toContain(shortDate(extendedEnd));

    // When: that row is revoked (Watch for, SIT-IAM-11: "revoking one holder touches another")
    await agent.act('revoke the row of {person} on this access profile only, confirm it, and stop when the people who hold the profile are shown again', { params: { person: unique(extended.name) } });
    expect(await readEnds()).toEqual([before.find((h) => h.name === other.name)]);
  });

  // Time limit: a profile made and given, the delete dialog twice, a replacement form cancelled and one saved.
  // Watch for (SIT-IAM-11): "a delete never strands anyone by accident": the profile is held by a person and by a team
  // of the test's own (no members), and the replacement has both. The team is removed at the end.
  test('deleting a held profile shows who is affected, and a new replacement takes over only once it saves', {
    tags: ['BEH-IAM-20', 'SIT-IAM-11', 'P1'],
    timeout: 14 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // holds the profile, then its replacement; the person is not changed
    const profile = data.name('replace-me');
    const replacement = data.name('replacement');
    const team = data.name('replace-me-team');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);
    await giveTo(agent, profile, holder);
    await thenRemove(async () => {
      await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
      await agent.act(GIVE_PROFILE_TO_TEAM, { params: { profile: unique(profile), team: unique(team) } });
      expect(await teamHolders(agent), 'the team holds the profile').toEqual([team]);

      await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, start deleting that access profile and stop when the delete dialog is shown; delete nothing', { params: { profile: unique(profile) } });
      await agent.waitFor('the delete dialog shows who is affected by deleting this access profile');
      expect(await agent.extract('the number of people this dialog says hold this access profile or are affected by deleting it, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 1 });
      await agent.assert('the dialog lets the admin choose between replacing the access profile with an existing one, replacing it with a new one, and removing it without a replacement');

      // When: replaced with a new one that is never saved
      await agent.act('choose to replace it with a new access profile and go on to the form of the new profile; stop when that form is shown, and do not fill it in or save it');
      await agent.act('cancel the form of the new access profile without saving it, discarding unsaved changes if asked, and stop when the form has closed');
      await agent.act(SEARCH_PROFILES, { params: { profile: unique(profile) } });
      expect(await profilesListed(agent), 'the old profile stays until the new one saves').toContain(profile);
      await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(profile) } });
      expect(await directHolders(agent)).toEqual([holder.name]);

      // When: replaced with a new one that saves
      // The dialog's words and the form that follows ("Clone access profile", named "Copy of …") are those of 27 Nov 2026.
      await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, start deleting it, choose "Replace with a new access profile", type delete where the dialog asks for it and press "Delete & build replacement". In the form that opens for the new profile, replace its name with {replacement}, keep the roles and the organization it starts with, and create it once. Stop when the new access profile has been created', {
        params: { profile: unique(profile), replacement: unique(replacement) },
      });
      // In run 4 the replacement saved, and the next step stopped on the drawer showing it, taking the deletion it had
      // just done for "an unexpected state": this step says what the screen is expected to show.
      await agent.act(LEAVE + 'the access profile {profile} has just been deleted and replaced by {replacement}, whose drawer may still be open with messages saying so; that is expected. Open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds and stop when the list shows the result of that search', {
        params: { profile: unique(profile), replacement: unique(replacement) },
      });
      expect(await profilesListed(agent), 'the old profile is gone once the new one saved').not.toContain(profile);
      await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(replacement) } });
      expect(await directHolders(agent), 'the replacement has the old profile\'s holder').toEqual([holder.name]);
      expect(await teamHolders(agent), 'and the old profile\'s team').toEqual([team]);
    }, () => removeTeams(agent, [team]));
  });

  // The counts are their own test, so that the known bug below measures only the disabled replacement.
  // SIT-IAM-11 step 9: "the dialog counts the people, teams and service accounts it reaches". The team is the test's own
  // and has no members, so that the count of people is the one person, whatever the dialog does with a team's members;
  // it holds the profile that carries the role, and is removed at the end.
  test('deleting a role shows how many people, teams and service accounts it reaches', {
    tags: ['SIT-IAM-11', 'BEH-IAM-20', 'P1'],
    timeout: 13 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    // 'shared' holds the profile and owns the service account; the person is not changed. The owner list offers
    // only people with a direct access profile (setup, 23 Nov 2026), which 'shared' has.
    const holder = poolUser('shared');
    const role = data.name('counted-role');
    const profile = data.name('counted-holder');
    const account = data.name('counted-account');
    const team = data.name('counted-team');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
      await createProfile(agent, profile, role);
      await giveTo(agent, profile, holder);
      await agent.act('give the access profile {profile} to the team {team}, with no end date. Give it to no other team and to no person, and stop when the team {team} is listed among the holders of the profile', {
        params: { profile: unique(profile), team: unique(team) },
      });
      expect(await namesShown(agent, 'the name of every team that holds this access profile')).toEqual([team]);
      await agent.act(CREATE_ACCOUNT_WITH_ROLE, { params: { account: unique(account), owner: unique(holder.name), role: unique(role) } });

      await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
      await agent.waitFor('the delete dialog shows what this role reaches');
      // All three are held, so all three counts must be stated: no `?? 0`.
      const reach = await agent.extract('the number of people (members), the number of teams and the number of service accounts this dialog says the role reaches, each as a number; null for one it states no number for', {
        schema: z.object({ people: z.number().nullable(), teams: z.number().nullable(), serviceAccounts: z.number().nullable() }),
      });
      expect(reach).toEqual({ people: 1, teams: 1, serviceAccounts: 1 });
      await agent.act('close this delete dialog without deleting anything, and stop when it has closed');
      await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
      expect(await rolesListed(agent), 'nothing was deleted').toContain(role);
    }, async () => {
      await removeProfile(agent, profile);
      await removeTeams(agent, [team]);
    });
  });

  // Time limit: a role, a profile carrying it given to a person, the delete dialog and two readings.
  test('deleting a role carried by a held profile can replace it with an existing role', {
    ...knownBug('27 Nov 2026: in the "Delete role" dialog of a role carried by a held access profile ("1 access profile references only this role — revoked entirely; 1 member loses what it conferred."), "Replace with an existing role" is disabled: "Not available yet — moving the holders to another role is not built on this screen. Remove, or move them on each access profile first."', 'BEH-IAM-20', 'SIT-IAM-11', 'P1'),
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // holds the profile; the person is not changed
    const role = data.name('role');
    const profile = data.name('role-holder');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    await giveTo(agent, profile, holder);
    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');

    // When: replaced with an existing role. The assert judges first whether that choice can be made, so that a
    // disabled choice fails here and not as a blocked step.
    await agent.assert('in this delete dialog the choice "Replace with an existing role" can be selected: it is not disabled');
    await agent.act('choose "Replace with an existing role", pick the role {replacement}, type delete where the dialog asks for it, press "Delete role" once, and stop when the Roles list is shown again', { params: { replacement: unique(ROLE()) } });
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent)).not.toContain(role);
    await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
    expect((await readContents(agent, 'the roles and organizations this access profile carries')).roles).toEqual([ROLE()]);
  });

  // Watch for (SIT-IAM-11): "a profile's contents change from a role page or a team". Points to note: "The holder
  // list on a role is read-only." Seen in "deleting a role carried by a held profile …", where this check was first.
  test('a role\'s holders are shown read-only on the role', knownBug(
    '27 Nov 2026: the role\'s "Access profiles" tab has an enabled "Add access" button, and each access profile listed has an "Actions for <profile>" menu',
    'SIT-IAM-11', 'P1',
  ), async ({ app, browser, screen, agent }) => {
    const role = data.name('read-only-role');
    const profile = data.name('read-only-holder');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    // The row's actions menu, when it has one, is opened before anything is read, as on the team (the test above):
    // code decides from every control of the tab, of its rows and of the open menu.
    await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role and its "Access profiles" tab. If the row of {profile} has an actions menu, open it and stop when the items of that menu are shown; if it has none, stop when the access profiles that hold the role are shown. Choose nothing and change nothing', { params: { role: unique(role), profile: unique(profile) } });
    const onRole = await agent.extract('on the role now open: the name of every access profile its "Access profiles" tab lists, exactly as written; whether the row of that access profile has an actions menu; whether an actions menu of a row is open now; and every item of that open menu and every button, link, switch or field on the tab and on its rows, each with its label as written and what it does: "contents" when it changes the roles or organizations of an access profile, or adds an access profile to this role or removes one from it, "other" for anything else (viewing, opening the profile)', {
      schema: z.object({ profiles: z.array(z.string()), hasActionsMenu: z.boolean(), menuOpen: z.boolean(), controls: z.array(z.object({ label: z.string(), does: z.enum(['contents', 'other']) })) }),
    });
    await agent.act('close the actions menu if one is open, choosing nothing, and stop');
    expect(onRole.profiles, 'the role lists the profile that carries it').toEqual([profile]);
    expect(onRole.menuOpen, `the row's actions menu, if it has one, was open when it was read: ${JSON.stringify(onRole)}`).toBe(onRole.hasActionsMenu);
    expect(onRole.controls.filter((control) => control.does === 'contents'), 'nothing on the role changes an access profile\'s contents').toEqual([]);
    await agent.assert('the role shows who holds it, read-only: there is no way here to add or remove a holder, or to change the roles or organizations of an access profile');
  });

  // Time limit: a role, a profile carrying it given to a person, the delete dialog with a new role built in it, and two readings.
  // A holder is needed: with a profile that nobody holds, the dialog said "Nothing holds this role today" (run 4).
  test('deleting a role carried by a held profile can replace it with a new role', {
    ...knownBug('27 Nov 2026: in the "Delete role" dialog of a role an access profile carries, "Replace with a new role" is disabled: "Not available yet — moving the holders to another role is not built on this screen. Remove, or move them on each access profile first."', 'BEH-IAM-20', 'P1'),
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // holds the profile; the person is not changed
    const role = data.name('old-role');
    const replacement = data.name('new-role');
    const profile = data.name('new-role-holder');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    await giveTo(agent, profile, holder);

    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');
    // The assert judges whether the choice can be made, so that a disabled choice fails here and not as a blocked step.
    await agent.assert('in this delete dialog the choice "Replace with a new role" can be selected: it is not disabled');

    // When: the new role's form is cancelled. Then: the old role stays, and so does what the holder has through it
    // (BEH-IAM-20: "the old goes only after the new saves")
    await agent.act('choose "Replace with a new role" and go on; stop when the form of the new role is shown, and do not fill it in or save it');
    await agent.act('cancel the form of the new role without saving it, discarding unsaved changes if asked, and stop when it has closed');
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent), 'the old role stays until a new one saves').toContain(role);
    await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
    expect((await readContents(agent, 'the roles and organizations this access profile carries')).roles, 'the held profile still carries it').toEqual([role]);

    // When: the new role is saved
    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');
    await agent.act('choose "Replace with a new role" and go on; stop when the form of the new role is shown, and do not fill it in or save it');
    await agent.act('in the form of the new role, name it {replacement} with the description {description}, tick the permission "Read User" once and tick nothing else, leaving the scope panel it opens as it is, and save it once, confirming the delete if asked, typing the word the dialog asks for if it asks for one. Stop when the new role has been saved', {
      params: { replacement: unique(replacement), description: DESCRIPTION },
    });
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent), 'the old role is gone once the new one saved').not.toContain(role);
    await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
    expect((await readContents(agent, 'the roles and organizations this access profile carries')).roles).toEqual([replacement]);
  });

  /**
   * BEH-IAM-20: "… or remove". Points to note: "Deleting a role can leave an access profile with no roles." The role is
   * the only one of a profile 'shared' holds; it is deleted with "remove", no replacement. Then the role is gone and the
   * profile carries no role. The dialog's choice is the one the known bugs above
   * left enabled ("Remove, or move them on each access profile first", 27 Nov 2026).
   */
  test('deleting a role carried by a held profile and removing it leaves the profile with no roles', {
    tags: ['BEH-IAM-20', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // holds the profile; the person is not changed
    const role = data.name('removed-role');
    const profile = data.name('removed-role-holder');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    await giveTo(agent, profile, holder);

    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');
    await agent.act('choose to remove the role without a replacement, type delete where the dialog asks for it, press the dialog\'s delete button once, and stop when the Roles list is shown again');
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent), 'the role is gone').not.toContain(role);
    await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
    expect((await readContents(agent, 'the roles and organizations this access profile carries')).roles, 'the profile is left with no roles: its holder has nothing of the role').toEqual([]);
  });

  /**
   * BEH-IAM-18 · EX-IAM-18.1: "Given an MSP admin reaches Acme Technologies and Beta Innovations only … Then a profile
   * over Acme and Beta is offered; a profile over Acme, Beta and Gamma is neither listed nor assignable, and she cannot
   * edit it either." · BEH-IAM-16: "invisible to them, not just refused". The second admin is 'reach-admin', given until
   * tomorrow a custom role over the MSP organisation and a client of the test's own (A), which stand for Acme and Beta.
   * Inside that reach: a profile over the MSP organisation and A. Outside it: the same and a second client of the test's
   * own (G, for Gamma), given to 'shared' until tomorrow so that a second way to it exists: the person's Access profiles
   * tab, where the second admin looks for a way to edit it. Both grants are revoked at the end, whatever the checks found.
   */
  test('an admin who reaches two organisations sees, assigns and edits only the access profiles inside them', {
    tags: ['BEH-IAM-18', 'EX-IAM-18.1', 'BEH-IAM-16', 'SIT-IAM-11', 'P0'],
    timeout: 32 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const admin = poolUser('reach-admin'); // made a second admin, over the MSP organisation and client A
    const person = poolUser('shared'); // holds the outside profile until tomorrow; the form that would give it a profile is opened, nothing is given there
    const [clientA, clientG] = [data.name('reach-acme'), data.name('reach-gamma')]; // the test's own (clients.ts)
    const reachRole = data.name('reach-role');
    const reachProfile = data.name('reach-admin');
    const inside = data.name('reach-in');
    const outside = data.name('reach-out');
    const prefix = `${IAM_PREFIX}-${data.id}-reach-`; // finds this attempt's profiles and nothing else
    const tomorrow = shortDate(daysFromNow(1));
    const lower = (name: string) => name.trim().toLowerCase();
    await openPage(fx, '/');
    await createFromEssentials(agent, clientA, data.address('reach-acme'));
    await createFromEssentials(agent, clientG, data.address('reach-gamma'));

    // Given: a role that lets its holder see, give and edit access profiles, over the MSP organisation and A. The
    // permission labels are those of the role builder (runs 2 to 7); the one to edit profiles has not been seen, so it
    // is picked by what it does.
    await agent.act(LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step tick each of these checkboxes once: "Read Access Profile", "Assign Access Profile", "Read User" and "Read Assignment", and the one permission that lets the holder edit (manage, update) access profiles; tick nothing else; a panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved', {
      params: { role: unique(reachRole), description: DESCRIPTION },
    });
    await agent.act(CREATE_PROFILE_OVER_CLIENTS, { params: { profile: unique(reachProfile), role: unique(reachRole), clients: unique(clientA) } });

    await thenRemove(async () => {
      // The grant ends tomorrow, so that this test account loses its powers within a day even if the revocation at the end fails.
      await agent.act(GIVE_UNTIL, { params: { profile: unique(reachProfile), email: unique(admin.email), person: unique(admin.name), date: unique(tomorrow) } });
      const grant = (await agent.extract('every person who holds this access profile directly: their name and when their row ends, each exactly as written', { schema: HOLDER_ENDS })).holders;
      expect(grant.map((h) => h.name)).toEqual([admin.name]);
      expect(grant[0]?.ends, 'the grant ends tomorrow').toContain(tomorrow);
      // Two profiles with the setup's second role (the one permission "Read User"): one over the reach, one over the
      // reach and G; the outside one is held by 'shared'
      await agent.act(CREATE_PROFILE_OVER_CLIENTS, { params: { profile: unique(inside), role: unique(SECOND()), clients: unique(clientA) } });
      await agent.act(CREATE_PROFILE_OVER_CLIENTS, { params: { profile: unique(outside), role: unique(SECOND()), clients: unique(`${clientA} and ${clientG}`) } });
      await agent.act(GIVE_UNTIL, { params: { profile: unique(outside), email: unique(person.email), person: unique(person.name), date: unique(tomorrow) } });
      await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(outside) } });
      expect((await readContents(agent, 'the roles and organizations this access profile carries')).organisations.map(lower), 'the outside profile names G').toContain(lower(clientG));

      // Seen by the admin, who reaches every organisation: both are listed, and both clients are offered
      await agent.act(SEARCH_PROFILES, { params: { profile: unique(prefix) } });
      expect(await profilesListed(agent), 'the admin sees both').toEqual(expect.arrayContaining([inside, outside]));
      for (const client of [clientA, clientG]) {
        await agent.act(LEAVE + SWITCHER, { params: { client: unique(client) } });
        expect((await namesShown(agent, SWITCHER_NAMES)).map(lower), `the admin reaches ${client}`).toContain(lower(client));
      }

      // When: the second admin signs in
      await app.clearState();
      await signIn(fx, admin.email);
      await agent.act('you are signed in as {email}. ' + SEARCH_PROFILES, { params: { email: unique(admin.email), profile: unique(prefix) } });
      // Then: the profile over an organisation outside the reach is not listed, and nothing says it was refused
      const seen = await profilesListed(agent);
      expect(seen, 'the profile over the reach is listed').toContain(inside);
      expect(seen, 'the profile that also names G is not listed').not.toContain(outside);
      expect(await agent.extract('whether the screen now says that something is denied, refused, forbidden or not allowed to the signed-in person (a message, a notice or an error page)', { schema: z.object({ refused: z.boolean() }) }), 'invisible, not refused').toEqual({ refused: false });

      // Then: she can edit the profile inside her reach (so editing is hers to do). Nothing is saved.
      await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open that access profile, press "Edit", and stop at what the screen shows next; change nothing and save nothing', { params: { profile: unique(inside) } });
      expect(await agent.extract('whether a form to edit this access profile is now open (true), or editing was refused or not offered (false)', { schema: z.object({ editing: z.boolean() }) }), 'she may edit a profile inside her reach').toEqual({ editing: true });
      await agent.act('close the edit form without saving anything, discarding unsaved changes if asked, and stop when it has closed');

      // Then: the one over the reach is offered when giving a person a profile, the outside one is not. Nothing is given.
      await agent.act(LEAVE + 'open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email and its "Access profiles" tab, press "Add access", type {profile} in its search box, and stop when the access profiles it offers are shown; tick nothing and give nothing', {
        params: { email: unique(person.email), profile: unique(prefix) },
      });
      const offered = await namesShown(agent, 'the name of every access profile this form offers to give');
      expect(offered, 'the profile over the reach is offered').toContain(inside);
      expect(offered, 'the profile that also names G is not offered').not.toContain(outside);
      await agent.act('close this form without giving anything, discarding unsaved changes if asked, and stop when it has closed');

      // Then: on the person who holds the outside profile, she does not see it (BEH-IAM-18: "they see … only access
      // profiles whose every organisation they reach"), so nothing there lets her edit it either
      await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(person.email) } });
      await agent.waitFor('this Access profiles tab has finished loading: it lists the access profiles of this person, or says there are none');
      expect(await namesShown(agent, 'the name of every access profile listed on this Access profiles tab'), 'the profile that also names G is not shown on its holder').not.toContain(outside);

      // BEH-IAM-16: an organisation outside the reach is invisible, not refused: the switcher offers A, not G
      await agent.act(LEAVE + SWITCHER, { params: { client: unique(clientA) } });
      expect((await namesShown(agent, SWITCHER_NAMES)).map(lower), 'A is offered to the second admin').toContain(lower(clientA));
      await agent.act(LEAVE + SWITCHER, { params: { client: unique(clientG) } });
      expect((await namesShown(agent, SWITCHER_NAMES)).map(lower), 'G is not offered to the second admin').not.toContain(lower(clientG));
    }, async () => {
      // Back as the admin: both grants are revoked, and code checks that nobody holds them any more
      await adminSignIn(fx);
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(reachProfile), person: unique(admin.name) } });
      expect(await directHolders(agent), 'the second admin holds the profile no longer').toEqual([]);
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(outside), person: unique(person.name) } });
      expect(await directHolders(agent), 'the outside profile is held no longer').toEqual([]);
    });
  });

  /**
   * BEH-IAM-17: "Access only adds up: no assignment ever narrows another". 'adds-up' holds, until tomorrow, a profile
   * whose role reads people and teams; then a second profile beside it, whose role reads people only. What the person
   * may do is read where they see it, signed in: the pages the left navigation offers them (the direct customer's "a
   * role given to a team and to two people … narrows for every holder at once" reads "Teams" the same way). Whatever
   * the first profile offered, the person still has with the second one beside it. Both profiles are removed at the end.
   */
  test('a second access profile with a narrower role takes nothing away from what the first one gives', {
    tags: ['BEH-IAM-17', 'P1'],
    timeout: 22 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = poolUser('adds-up');
    const [wideRole, narrowRole] = [data.name('wide-role'), data.name('narrow-role')];
    const [wide, narrow] = [data.name('wide'), data.name('narrow')];
    const tomorrow = shortDate(daysFromNow(1));
    const nav = async () => {
      await app.clearState();
      await signIn(fx, person.email);
      return namesShown(agent, 'the name of every page the left navigation offers, under every heading');
    };
    await openPage(fx, '/');
    await agent.act(CREATE_ROLE_WITH_TEAMS, { params: { role: unique(wideRole), description: DESCRIPTION } });
    await agent.act(CREATE_ROLE, { params: { role: unique(narrowRole), description: DESCRIPTION } });
    await thenRemove(async () => {
      // Given: the wider profile, and what it offers
      await createProfile(agent, wide, wideRole);
      await agent.act(GIVE_UNTIL, { params: { profile: unique(wide), email: unique(person.email), person: unique(person.name), date: unique(tomorrow) } });
      expect(await directHolders(agent)).toEqual([person.name]);
      const before = await nav();
      expect(before, 'the wider role lets the person read teams').toContain('Teams');

      // When: the narrower profile is given beside it
      await adminSignIn(fx);
      await createProfile(agent, narrow, narrowRole);
      await agent.act(GIVE_UNTIL, { params: { profile: unique(narrow), email: unique(person.email), person: unique(person.name), date: unique(tomorrow) } });
      expect(await directHolders(agent)).toEqual([person.name]);

      // Then: nothing the person had is taken away
      const after = await nav();
      expect(before.filter((page) => !after.includes(page)), `nothing is taken away: ${after.join(', ')}`).toEqual([]);
    }, async () => {
      await adminSignIn(fx);
      await removeProfile(agent, wide);
      await removeProfile(agent, narrow);
    });
  });

  // Time limit: a role, a profile carrying it given to a person, two edits of the role with their dialogs.
  // Three holders, so that the count is of many people ("one edit changes many people's access on purpose, with a count
  // seen first"): 'shared' is only given profiles of the test's own.
  test('editing a role carried by a held profile shows how many people it affects before saving', {
    tags: ['SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 14 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holders = [poolUser('role-edit'), poolUser('role-holder'), poolUser('shared')]; // their access grows by one permission, then narrows again
    const role = data.name('edited-role');
    const profile = data.name('edited-role-holder');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    for (const holder of holders) await giveTo(agent, profile, holder);
    expect((await directHolders(agent)).sort()).toEqual(holders.map((h) => h.name).sort());

    // "Edit permissions" is in the role's actions menu (run 7); the role's summary shows "Permissions" and a count.
    const permissionCount = async () => (await agent.extract('the number shown next to "Permissions" in the summary of the role now open, as a number', { schema: z.object({ permissions: z.number() }) })).permissions;

    // When: the role grows by one permission. The count of people comes before anything is saved: the dialog is
    // cancelled once and the role read unchanged, then the edit is made again and confirmed.
    await agent.act(EDIT_PERMISSIONS, { params: { role: unique(role), change: 'Tick' } });
    expect(await agent.extract('the number of people this dialog says the change to the role affects, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 3 });
    await agent.act(CANCEL_EDIT);
    expect(await permissionCount(), 'nothing changes before the count is confirmed').toBe(1);
    await agent.act(EDIT_PERMISSIONS, { params: { role: unique(role), change: 'Tick' } });
    expect(await agent.extract('the number of people this dialog says the change to the role affects, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 3 });
    await agent.act('confirm the change once and stop when the role is shown again with the change saved');
    expect(await permissionCount()).toBe(2);

    // When: it narrows again (SIT-IAM-11: "She narrows the role"): counted first as well
    await agent.act(EDIT_PERMISSIONS, { params: { role: unique(role), change: 'Untick' } });
    expect(await agent.extract('the number of people this dialog says the change to the role affects, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 3 });
    await agent.act('confirm the change once and stop when the role is shown again with the change saved');
    expect(await permissionCount()).toBe(1);
  });

  // Time limit: two profiles, a holder, two delete dialogs and four readings.
  test('deleting a held profile can replace it with an existing one, and removing a profile takes it from its holder', {
    tags: ['BEH-IAM-20', 'P1'],
    timeout: 10 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // holds one test profile, then the other, then none of them; the person is not changed
    const old = data.name('replaced');
    const target = data.name('existing');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, old);
    await giveTo(agent, old, holder);
    await createProfile(agent, target);

    // When: replaced with an existing profile. The dialog's words are those of run 2 ("Replace with an existing access
    // profile": "Every holder moves to the chosen profile with the end date they have today.").
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, choose "Delete access profile" in that profile\'s row actions, and stop as soon as the delete dialog is shown; choose nothing, type nothing and delete nothing', { params: { profile: unique(old) } });
    await agent.waitFor('the delete dialog shows who is affected by deleting this access profile');
    await agent.act('in this delete dialog choose "Replace with an existing access profile", pick {target} as the access profile its holders move to, type delete where the dialog asks for it, and press the dialog\'s delete button once. Stop when the dialog has closed', { params: { target: unique(target) } });
    await agent.act(SEARCH_PROFILES, { params: { profile: unique(old) } });
    expect(await profilesListed(agent), 'the replaced profile is gone').not.toContain(old);
    await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(target) } });
    expect(await directHolders(agent), 'the holder moved to the existing profile').toEqual([holder.name]);

    // When: that profile is removed without a replacement ("Remove without replacement", run 2)
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, choose "Delete access profile" in that profile\'s row actions, choose "Remove without replacement", type delete where the dialog asks for it, and press the dialog\'s delete button once. Stop when the dialog has closed', { params: { profile: unique(target) } });
    await agent.act(SEARCH_PROFILES, { params: { profile: unique(target) } });
    expect(await profilesListed(agent), 'the removed profile is gone').not.toContain(target);
    // Then: the holder holds neither of them any more
    await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(holder.email) } });
    await agent.waitFor('this Access profiles tab has finished loading and lists the access profiles of this person');
    const held = await namesShown(agent, 'the name of every access profile listed on this Access profiles tab');
    expect(held).not.toContain(old);
    expect(held).not.toContain(target);
  });

  // "Points to note" has no brief id: this one carries a priority only.
  test('an access profile nobody holds is deleted without a dialog', knownBug('27 Nov 2026: "Delete access profile" on a profile nobody holds opens a confirmation "Delete <name>?" ("No one holds it, so no one loses access.") with "Cancel" and "Delete access profile"', 'P2'), async ({ app, browser, screen, agent }) => {
    const profile = data.name('unheld');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);
    // Whatever follows the choice is what the test checks: the step itself must not judge it.
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, choose "Delete access profile" in that profile\'s row actions once, and stop at whatever the screen shows next, whether or not it asks anything; confirm nothing and type nothing', { params: { profile: unique(profile) } });
    await agent.assert('no dialog or confirmation is open');
    await agent.act(SEARCH_PROFILES, { params: { profile: unique(profile) } });
    expect(await profilesListed(agent)).not.toContain(profile);
  });

  /**
   * BEH-IAM-13: "the Tenant Owner is not a role, cannot be assigned". In the MSP organisation roles are given through an
   * access profile, which carries roles chosen from the profile form's list of roles: the Roles list and that list are
   * searched for "Owner" and read; the form is closed with nothing created. The direct customer's version, with the
   * "Add role" list, is in access.direct.e2e.ts.
   */
  test('the Tenant Owner is not a role, and no list of roles to give offers it', {
    tags: ['BEH-IAM-13', 'P1'],
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const owner = (names: string[]) => names.filter((name) => /tenant\s*owner/i.test(name));
    await openPage({ app, browser, screen }, '/');
    await agent.act(SEARCH_ROLES, { params: { role: 'Owner' } });
    expect(owner(await rolesListed(agent)), 'no role is the Tenant Owner').toEqual([]);

    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, press "Create access profile", open its list of roles and type Owner in that list\'s search if it has one; stop when the roles it offers are shown. Choose nothing and create nothing');
    expect(owner(await namesShown(agent, 'every role the open list of roles offers')), 'the profile form offers no Tenant Owner').toEqual([]);
    await agent.act('close the list and the form now open without creating anything, discarding unsaved changes if asked, and stop when the form has closed');
  });
});
