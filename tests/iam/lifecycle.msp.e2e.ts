import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { type AuthState, adminSignIn, keepLogin, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, iamNames, poolUser, setupRoles } from './iam.ts';
import { LEAVE } from '../app/access.ts';
import { expectSessionEnded } from './sessions.ts';
import { expectNotSignedIn, tryToSignIn } from '../app/sign-in.ts';
import { CREATE_EMPTY_TEAM, CREATE_TEAM_OF, GIVE_TEAM_UNTIL, OPEN_TEAM, removeTeams, switchTeamOffAndOn, teamMembers } from './teams.ts';
import { ONLY_THIS_PERSON, expectSwitchedOff, userRow } from './users.ts';
import { expectDisabledBeforeDeleted, lifecycleEntries, startedAt } from './audit-log.ts';

/**
 * Lifecycle with an access profile, the MSP organisation's way of giving access (brief, "Words used here"): a person
 * brought back with their access profile and their team, then deleted; assignments with end dates, to a person and to a
 * team. The direct customer's versions, with a role given directly, are in lifecycle.direct.e2e.ts.
 * Brief: SIT-IAM-07 · SIT-IAM-08 · SIT-IAM-14 (enable) · BEH-IAM-12 (a person, and a team) · BEH-IAM-15
 *
 * Pool users: 'delete' (in a team, disabled → enabled → disabled first by a delete → deleted → invited again), 'shared'
 * (only given access profiles of this file's own). retries 0 on the serial group: a second attempt would start from the
 * changed person.
 * The serial group reads "switched off" (`expectSwitchedOff`), not the status word: the brief's "Disabled" is the known
 * bug of lifecycle.e2e.ts, and a serial group cannot carry a known bug, so the word would stop the group before the
 * checks it is for (the Users list read "Inactive" on 27 Nov 2026).
 * Teams are the tests' own and removed by name (teams.ts): the group's team is made by its first test and removed by
 * the delete test, or by the test that fails first.
 */
type Agent = TestFixtures['agent'];

const data = iamNames();

/** The words of the setup's access profile: a profile of the test's own, with the setup's main role. */
const CREATE_PROFILE =
  'open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for the MSP owner organization. In the form, choose {role} in the list of roles and close that list before you choose the organization; choose "MSP owner organization" and close that list too, then create the profile once. Stop when the profile has been created';
const createProfile = (agent: Agent, profile: string) =>
  agent.act(CREATE_PROFILE, { params: { profile: unique(profile), role: unique(setupRoles().main) } });

const GIVE_FOR_GOOD = `give the access profile {profile} directly to {name}, with no end date. ${ONLY_THIS_PERSON} Give it to nobody else, and stop when that person is listed among the people who hold the profile`;
const GIVE_UNTIL_DATE = `give the access profile {profile} directly to {name} with the end date {date}. ${ONLY_THIS_PERSON} Give it to nobody else, and stop when that person is listed among the people who hold the profile`;
const GIVE_TEAM_FOR_GOOD = 'give the access profile {profile} to the team {team}, with no end date. Give it to no other team and to no person, and stop when the team {team} is listed among the holders of the profile';
const OPEN_HOLDERS = LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open that access profile, show who holds it, and stop when the people and the teams who hold it are shown';

const HOLDER_ENDS = z.object({ holders: z.array(z.object({ name: z.string(), ends: z.string() })) });
const HOLDER_MARKS = z.object({ holders: z.array(z.object({ name: z.string(), ends: z.string(), expiring: z.boolean() })) });
const personEnds = async (agent: Agent) =>
  (await agent.extract('every person who holds this access profile directly: their name and when their row ends, each exactly as written', { schema: HOLDER_ENDS })).holders;
const teamEnds = async (agent: Agent) =>
  (await agent.extract('every team that holds this access profile: its name and when its row ends, each exactly as written', { schema: HOLDER_ENDS })).holders;
/** Each holder row of the profile now open, with whether it shows that it is expiring: the agent reads each row, code compares the rows. */
const marks = async (agent: Agent, who: 'person who holds this access profile directly' | 'team that holds this access profile') =>
  (await agent.extract(`every ${who}: its name and when its row ends, each exactly as written, and whether its row shows that it is expiring (a badge, a status or words saying that it ends soon); a row that only shows an end date does not count as showing it`, { schema: HOLDER_MARKS })).holders;

const OPEN_PERSON_PROFILES = 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its Access profiles tab, and stop when that tab is shown';

/** The access profiles listed on one person's Access profiles tab (brief SIT-IAM-11: "one person's Access profiles tab"). */
async function profilesHeld(agent: Agent, email: string) {
  await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(email) } });
  // In run 7 (access.msp.e2e.ts) the tab was read while it still showed "Loading access profiles".
  await agent.waitFor('this Access profiles tab has finished loading: it lists the access profiles of this person, or says there are none');
  return namesShown(agent, 'the name of every access profile listed on the Access profiles tab now shown');
}

const PROFILE_ROWS = z.object({ rows: z.array(z.object({ profile: z.string(), team: z.string(), ends: z.string() })) });
/** Every row of one person's Access profiles tab: the profile, the team it comes through ('' when given directly), its end, as written. */
async function profileRows(agent: Agent, email: string) {
  await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(email) } });
  // In run 7 (access.msp.e2e.ts) the tab was read while it still showed "Loading access profiles".
  await agent.waitFor('this Access profiles tab has finished loading and lists the access profiles of this person');
  const { rows } = await agent.extract('every access profile listed on this Access profiles tab: its name exactly as written, the name of the team it comes through (an empty text when it is given to the person directly), and when its row ends, exactly as written (an empty text when the row shows no end)', { schema: PROFILE_ROWS });
  return [...rows].sort((a, b) => a.profile.localeCompare(b.profile));
}

describe('IAM lifecycle with an access profile', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  /** One person, in this order: in a team, disable → enable, with their access profile and team → the delete lock, the delete, disabled first → nothing left → invited again. */
  describe('a person brought back, then deleted', { serial: true, retries: 0, tags: ['SIT-IAM-07', 'BEH-IAM-12', 'P1'] }, () => {
    const profile = data.name('kept');
    const team = data.name('kept-team');
    /** The person's login, kept while they were Active, before the delete started; tried once they are deleted. */
    let kept: AuthState | undefined;

    /** Runs `check`; if it fails, removes the group's team: the tests after it in the serial group then do not run, and the delete test would have removed it. */
    async function orRemoveTeam(agent: Agent, check: () => Promise<void>) {
      let passed = false;
      await thenRemove(async () => {
        await check();
        passed = true;
      }, async () => {
        if (!passed) await removeTeams(agent, [team]);
      });
    }

    // Time limit: a profile made and given, a team made, two readings of the tab and of the team, a disable and an enable.
    test('a person who is disabled and enabled again holds their access profile and their team as before', {
      tags: ['sanity', 'SIT-IAM-14'],
      timeout: 10 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const person = poolUser('delete');
      await openPage({ app, browser, screen }, '/');

      // Given: an active person whose source of truth is Manual (SIT-IAM-07: "Manual source of truth"; the Users
      // row showed "Manual" on 27 Nov 2026), with an assignment of their own and a team
      expect(await userRow(agent, person.email)).toMatchObject({ status: 'Active', source: 'Manual' });
      await orRemoveTeam(agent, async () => {
        await createProfile(agent, profile);
        await agent.act(GIVE_FOR_GOOD, { params: { profile: unique(profile), name: unique(person.name), email: unique(person.email) } });
        await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(person.name), email: unique(person.email) } });
        expect(await teamMembers(agent), 'the person is the team\'s only member').toEqual([person.name]);
        const held = await profileRows(agent, person.email);
        expect(held.filter((row) => row.profile === profile).map((row) => row.team), 'the profile, given directly').toEqual(['']);

        // When: switched off, then on again. The confirmation's words and who disabled the person are checked on every
        // tenant by lifecycle.e2e.ts ("the disable confirmation says sessions end and access is kept, …").
        // From the profile the step before left open: on 27 Nov 2026 a bare "disable this person" there was not done.
        await agent.act('close the profile now shown and, on the Users list, disable this person, {email}, confirm the disable, and stop when the confirmation has closed', { params: { email: unique(person.email) } });
        await expectSwitchedOff(agent, person.email);
        await agent.act('on the Users list now shown, enable this person, {email}, confirm it if asked, and stop when the Users list shows them again', { params: { email: unique(person.email) } });

        // Then: Active, every assignment exactly as it was (the same profiles, held the same way, with the same ends),
        // and still in the team
        expect(await userRow(agent, person.email)).toMatchObject({ status: 'Active' });
        expect(await profileRows(agent, person.email), 'the assignments as before').toEqual(held);
        await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
        expect(await teamMembers(agent), 'the team as before').toEqual([person.name]);
      });
    });

    const named = (person: { name: string; email: string }) => (shown: string) => shown.includes(person.email) || shown.includes(person.name);
    const holdersOf = async (agent: Agent) => {
      await agent.act(OPEN_HOLDERS, { params: { profile: unique(profile) } });
      await agent.waitFor('the people and the teams who hold this access profile have finished loading');
      return (await namesShown(agent, 'the name and the email of every person who holds this access profile')).join(' ');
    };
    const membersOf = async (agent: Agent) => {
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      return (await namesShown(agent, 'the name and the email of every member the team now shown lists')).join(' ');
    };
    // "Invitations & imports" is the drawer of the Users page (27 Nov 2026); its tab of invitations has not been seen
    // in a trace, so the step names it by what it lists.
    const invitationsOf = async (agent: Agent, email: string) => {
      await agent.act(LEAVE + 'open "Users" from the left navigation, press "Invitations & imports", open its tab that lists invitations (not "Imports"), type {email} into its search box if it has one, and stop when it shows the result; change nothing', { params: { email: unique(email) } });
      await agent.waitFor('the tab of invitations has finished loading: it lists invitations, or says there are none');
      const invited = (await namesShown(agent, 'the email of every invitation the tab now shown lists')).map((shown) => shown.trim().toLowerCase());
      await agent.act('close "Invitations & imports" and stop when the Users page is shown, with the drawer closed');
      return invited;
    };

    /**
     * BEH-IAM-12: "deleting an active person disables them first" · SIT-IAM-07 step 4: "She types `delete`" · Watch for:
     * "delete works without typing `delete`". The delete starts with the person Active and is confirmed; "first" is read
     * in My Organization's audit log (audit-log.ts, expectDisabledBeforeDeleted): when the disable happens inside the
     * delete is not the brief's (on 27 Nov 2026 "Delete user" on an active person first opened "Disable <name>" with
     * "Disable and continue"; the step agrees to it). Before it, for the test after: his login is kept, and the
     * profile's holders, his team and his invitation are read with him in them, so a read of an empty or unloaded list
     * after the delete cannot pass.
     * Time limit: a sign-in by email code, three lists, the delete's dialogs, and the audit log.
     */
    test('deleting an active person disables them first, and delete stays locked until the word delete is typed', { timeout: 14 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      const person = poolUser('delete');
      await openPage(fx, '/');
      const LOCK = z.object({ canDelete: z.boolean() });
      const lock = 'whether the button of this confirmation that would delete the person can be pressed now: false when it is disabled';
      await orRemoveTeam(agent, async () => {
        // Given: the person, enabled again by the test before, signs in once in a browser of their own; that login is kept
        // for the test after
        await app.clearState();
        await signIn(fx, person.email);
        kept = await keepLogin(fx);
        await adminSignIn(fx);
        await openPage(fx, '/');

        // Given: he holds the profile, is in the team, his invitation is listed, and he is Active
        expect(named(person)(await holdersOf(agent)), 'he holds the profile before the delete').toBe(true);
        expect(named(person)(await membersOf(agent)), 'he is in the team before the delete').toBe(true);
        expect(await invitationsOf(agent, person.email), 'his invitation is listed before the delete').toContain(person.email);
        expect(await userRow(agent, person.email), 'enabled again by the test before').toMatchObject({ status: 'Active' });
        const since = startedAt();

        // When: the delete of the active person, locked until the word delete is typed, then confirmed
        await agent.act('on the Users list now shown, choose to delete this person, {email}. If the app says it is checking first, wait until that has finished; if it asks to disable this person first, agree to it. Stop at the confirmation that asks for a word to be typed, with nothing typed in it: type nothing and press no delete button', { params: { email: unique(person.email) } });
        expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'nothing typed').toBe(false);
        await agent.act('type the word remove where the confirmation asks for a word, and stop there: press no delete button');
        expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'a wrong word').toBe(false);
        await agent.act('replace the typed word with delete and stop there: press no delete button');
        expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'the word delete').toBe(true);
        await agent.act('press the delete button of this confirmation once, and stop as soon as it has been pressed');
        await agent.waitFor('the delete has finished and the Users list is shown');

        // Then: the audit log has him disabled before he was deleted
        expectDisabledBeforeDeleted(await lifecycleEntries(agent, since), named(person), person.email);
      });
    });

    /**
     * SIT-IAM-07 step 4: "his data is stripped: nothing of him is left in the console." He was deleted by the test before.
     * "nothing of him is left": the Users list, the holders of the profile he held, the members of his team, the
     * invitations of "Invitations & imports" (the setup invited him; all three read with him in them by the test before),
     * a sign-in with his email, and the session he opened before the delete (kept by the test before: the kit's
     * keepLogin), brought back into this browser.
     */
    test('typing delete removes the person, and nothing of them is left', { timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      const person = poolUser('delete');
      await openPage(fx, '/');

      await thenRemove(async () => {
        // Then: not in the Users list, not among the holders of the profile they held, not in their team, no invitation
        expect(await userRow(agent, person.email), 'deleted by the test before').toBeUndefined();
        const holders = await holdersOf(agent);
        expect(holders).not.toContain(person.email);
        expect(holders).not.toContain(person.name);
        const members = await membersOf(agent);
        expect(members, 'not in the team').not.toContain(person.email);
        expect(members, 'not in the team').not.toContain(person.name);
        expect(await invitationsOf(agent, person.email), 'no invitation of theirs is left').not.toContain(person.email);

        // Then: their email no longer gets anyone into the console
        await app.clearState();
        await app.open('/');
        await tryToSignIn(agent, person.email);
        await expectNotSignedIn({ app, agent });

        // Then: the session they had before the delete no longer opens the console
        expect(kept, 'the test before kept the person\'s login').toBeDefined();
        if (kept) await expectSessionEnded(fx, agent, kept);
      }, async () => {
        await adminSignIn(fx);
        await removeTeams(agent, [team]);
      });
    });

    // Time limit: the invite form is several agent steps.
    test('the email of a deleted person, invited again, is a new person', { timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const person = poolUser('delete');
      await openPage({ app, browser, screen }, '/');

      await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(person.email) } });

      // Then: invited, not the old account (which was Active, with a name and the profile {profile})
      const row = await userRow(agent, person.email);
      expect(row).toMatchObject({ status: 'Invited' });
      expect(row?.name).not.toBe(person.name);
      expect(await profilesHeld(agent, person.email), 'the old account\'s assignment').not.toContain(profile);
    });
  });

  /**
   * BEH-IAM-12: "Switching something off (a person, team, …) is fully undone by switching it back on". A team of the
   * test's own, whose only member is 'team-off', holds an access profile of the test's own with no end date. Its members,
   * and every row of the member's Access profiles tab (the team's profile among them), are read before the team is
   * switched off and once it is back on, and compared. The direct customer's version, with a role, is in
   * lifecycle.direct.e2e.ts. retries 0: names are new on a retry.
   */
  test('a team switched off and back on has its members and its access profile as before', {
    tags: ['BEH-IAM-12', 'P1'],
    retries: 0,
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const member = poolUser('team-off');
    const team = data.name('off-team');
    const profile = data.name('off-team-profile');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);
    await thenRemove(async () => {
      // Given: the team, its one member, and its access profile
      await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(member.name), email: unique(member.email) } });
      await agent.act(GIVE_TEAM_FOR_GOOD, { params: { profile: unique(profile), team: unique(team) } });
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      const members = await teamMembers(agent);
      expect(members, 'the member is the team\'s only member').toEqual([member.name]);
      const held = await profileRows(agent, member.email);
      expect(held.filter((row) => row.profile === profile).map((row) => row.team), 'the profile, through the team').toEqual([team]);

      // When: switched off, then on again
      await switchTeamOffAndOn(agent, team);

      // Then: as before
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      expect(await teamMembers(agent), 'the team\'s members as before').toEqual(members);
      expect(await profileRows(agent, member.email), 'the member\'s access as before').toEqual(held);
    }, () => removeTeams(agent, [team]));
  });

  describe('assignment end dates', { tags: ['SIT-IAM-08', 'P1'] }, () => {
    /**
     * SIT-IAM-08 step 1: "Natasha assigns the "Change Approval" profile to the Engineering team for six days, and
     * "Client Onboarding Access" to Olivia for 90 days." The team is the test's own, with no members; Olivia is 'shared'.
     */
    test('a team given an access profile for six days and a person given another for 90 days show those end dates', { timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const olivia = poolUser('shared');
      const team = data.name('engineering');
      const change = data.name('change-approval');
      const onboarding = data.name('client-onboarding');
      const six = shortDate(daysFromNow(6));
      const ninety = shortDate(daysFromNow(90));
      await openPage({ app, browser, screen }, '/');

      await thenRemove(async () => {
        await createProfile(agent, change);
        await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
        await agent.act(GIVE_TEAM_UNTIL, { params: { profile: unique(change), team: unique(team), date: unique(six) } });
        await agent.act(OPEN_HOLDERS, { params: { profile: unique(change) } });
        const teams = await teamEnds(agent);
        expect(teams.map((h) => h.name), 'the team holds it').toEqual([team]);
        expect(teams[0]?.ends, 'for six days').toContain(six);

        await createProfile(agent, onboarding);
        await agent.act(GIVE_UNTIL_DATE, { params: { profile: unique(onboarding), name: unique(olivia.name), email: unique(olivia.email), date: unique(ninety) } });
        await agent.act(OPEN_HOLDERS, { params: { profile: unique(onboarding) } });
        const people = await personEnds(agent);
        expect(people.map((h) => h.name), 'Olivia holds it').toEqual([olivia.name]);
        expect(people[0]?.ends, 'for 90 days').toContain(ninety);
      }, () => removeTeams(agent, [team]));
    });

    /**
     * SIT-IAM-08 step 2: "each row shows that it is expiring". Two rows end tomorrow, a person's and a team's. Rows that
     * must not show it: on the same profile, a second team's row that ends in 90 days, far from its end (read in the same
     * reading as the two, so a row that shows only its end date does not pass), and the same person's row of another
     * profile with no end date. Neutral names: a profile or team named "expiring" could be read as the row saying so.
     */
    test('an assignment ending tomorrow, to a person or to a team, shows that it is expiring, and one ending far off or with no end date does not', {
      tags: ['BEH-IAM-15'],
      timeout: 12 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const holder = poolUser('shared');
      const profile = data.name('dated-profile');
      const control = data.name('no-end');
      const team = data.name('dated-team');
      const farTeam = data.name('far-team');
      const far = shortDate(daysFromNow(90));
      await openPage({ app, browser, screen }, '/');
      const tomorrow = shortDate(daysFromNow(1));
      await createProfile(agent, profile);

      await agent.act(GIVE_UNTIL_DATE, { params: { profile: unique(profile), name: unique(holder.name), email: unique(holder.email), date: unique(tomorrow) } });

      // Exactly this person, and their row ends tomorrow, read in code (27 Nov 2026: an earlier run's "E2E shared-…"
      // was picked once)
      const holders = await personEnds(agent);
      expect(holders.map((h) => h.name)).toEqual([holder.name]);
      expect(holders[0]?.ends, 'the row ends tomorrow').toContain(tomorrow);

      await thenRemove(async () => {
        await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
        await agent.act(GIVE_TEAM_UNTIL, { params: { profile: unique(profile), team: unique(team), date: unique(tomorrow) } });
        await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(farTeam) } });
        await agent.act(GIVE_TEAM_UNTIL, { params: { profile: unique(profile), team: unique(farTeam), date: unique(far) } });
        await createProfile(agent, control);
        await agent.act(GIVE_FOR_GOOD, { params: { profile: unique(control), name: unique(holder.name), email: unique(holder.email) } });

        // Then: both rows that end tomorrow show it; the team's row that ends in 90 days and the row with no end date do not
        await agent.act(OPEN_HOLDERS, { params: { profile: unique(profile) } });
        const person = await marks(agent, 'person who holds this access profile directly');
        const teams = await marks(agent, 'team that holds this access profile');
        const byName = (rows: { name: string; expiring: boolean }[]) => rows.map((h) => ({ name: h.name, expiring: h.expiring })).sort((x, y) => x.name.localeCompare(y.name));
        expect(person.map((h) => ({ name: h.name, expiring: h.expiring })), 'the person\'s row ending tomorrow').toEqual([{ name: holder.name, expiring: true }]);
        expect(byName(teams), 'the team\'s row ending tomorrow shows it; the one ending in 90 days does not').toEqual(byName([{ name: team, expiring: true }, { name: farTeam, expiring: false }]));
        expect(teams.find((h) => h.name === team)?.ends, 'the team\'s row ends tomorrow').toContain(tomorrow);
        expect(teams.find((h) => h.name === farTeam)?.ends, 'the other team\'s row ends in 90 days').toContain(far);
        await agent.act(OPEN_HOLDERS, { params: { profile: unique(control) } });
        expect((await marks(agent, 'person who holds this access profile directly')).map((h) => ({ name: h.name, expiring: h.expiring })), 'the row with no end date').toEqual([{ name: holder.name, expiring: false }]);
      }, () => removeTeams(agent, [team, farTeam]));
    });
  });
});
