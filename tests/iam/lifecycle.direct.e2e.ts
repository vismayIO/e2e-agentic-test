import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { type AuthState, adminSignIn, keepLogin, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, iamNames, poolUser } from './iam.ts';
import { CREATE_FIELDS_ROLE, DESCRIPTION, GIVE_ROLE_UNTIL, REVOKE_ALL_ROLES, onlyRoleName, roleCount } from './roles.ts';
import { CREATE_ROLE, GIVE_ROLE, LEAVE } from '../app/access.ts';
import { CREATE_TEAM_OF, GIVE_ROLE_TO_TEAM, OPEN_TEAM, removeTeams, switchTeamOffAndOn, teamMembers } from './teams.ts';
import { expectSessionEnded } from './sessions.ts';
import { expectNotSignedIn, tryToSignIn } from '../app/sign-in.ts';
import { expectSwitchedOff, userRow } from './users.ts';
import { expectDisabledBeforeDeleted, lifecycleEntries, startedAt } from './audit-log.ts';

/**
 * Lifecycle with a role given directly, the direct customer's way of giving access (brief, "Points to note": "A single
 * organisation uses role assignments"): a person brought back with their role and their team, then deleted; a team and
 * a user field switched off and on; an assignment that ends tomorrow. The MSP versions, with an access profile, are in
 * lifecycle.msp.e2e.ts; the disable confirmation and who disabled a person are checked on every tenant in
 * lifecycle.e2e.ts.
 * Brief: BEH-IAM-12 · SIT-IAM-08 · BEH-IAM-15. SIT-IAM-07, 14 and 15 are told in MSP configurations only (their
 * "Where:"), so the tests here carry the behaviour they check, BEH-IAM-12, and not those situations.
 *
 * What a person holds is read with roleCount and onlyRoleName (roles.ts): the "Roles" tab's rows did not name the role
 * on 1 Dec 2026, so a row's details are opened for its name, and the count says nothing else came or went.
 * Pool users: 'delete' (in a team: disable → enable → delete → invited again), 'two-clients' (holds only the expiring
 * test's two roles), 'team-off' (the one member of a team switched off and on), 'fields-off' (defines a field and switches it off and on).
 * retries 0 on the serial group: a second attempt would start from the changed person. The group reads "switched off"
 * (`expectSwitchedOff`), not the status word: the brief's "Disabled" is the known bug of lifecycle.e2e.ts, and a serial
 * group cannot carry a known bug.
 * Teams are the tests' own and removed by name (teams.ts): the group's team is made by its first test and removed by the
 * delete test, or by the test that fails first.
 */
type Agent = TestFixtures['agent'];
const data = iamNames();

const ROUTES = z.object({ rows: z.array(z.object({ team: z.string() })) });
/** Every row of one person's "Roles" tab, by the team it comes through ('' when given directly), sorted; with the count. */
async function roleRows(agent: Agent, email: string) {
  const count = await roleCount(agent, email);
  const { rows } = await agent.extract('every role row on this "Roles" tab: the name of the team it comes through, exactly as written, or an empty text when it is given to the person directly', { schema: ROUTES });
  return { count, teams: rows.map((row) => row.team.trim()).sort() };
}

describe('IAM lifecycle with a role', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  /** One person, in this order: in a team, disable → enable, with their role and team → the delete lock, the delete, disabled first → nothing left → invited again. */
  describe('a person with a role brought back, then deleted', { serial: true, retries: 0, tags: ['BEH-IAM-12', 'P1'] }, () => {
    const role = data.name('kept');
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

    // Time limit: a role made and given, a team made, two readings of the tab and of the team, a disable and an enable.
    test('a person who is disabled and enabled again holds their role and their team as before', { timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const person = poolUser('delete');
      await openPage({ app, browser, screen }, '/');

      // Given: an active person, Manual, holding exactly one role, given directly, and in a team of the test's own
      expect(await userRow(agent, person.email)).toMatchObject({ status: 'Active', source: 'Manual' });
      await orRemoveTeam(agent, async () => {
        await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
        await agent.act(GIVE_ROLE, { params: { email: unique(person.email), role: unique(role) } });
        expect(await roleCount(agent, person.email), 'one role, the test\'s').toBe(1);
        expect(await onlyRoleName(agent)).toBe(role);
        await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(person.name), email: unique(person.email) } });
        expect(await teamMembers(agent), 'the person is the team\'s only member').toEqual([person.name]);

        // When: switched off (BEH-IAM-12: "Switching something off …"), then on again
        await agent.act(LEAVE + 'open "Users" from the left navigation and disable this person, {email}, confirm the disable, and stop when the confirmation has closed', { params: { email: unique(person.email) } });
        await expectSwitchedOff(agent, person.email);
        await agent.act('on the Users list now shown, enable this person, {email}, confirm it if asked, and stop when the Users list shows them again', { params: { email: unique(person.email) } });

        // Then: "fully undone by switching it back on": Active, the same one role, and still in the team
        expect(await userRow(agent, person.email)).toMatchObject({ status: 'Active' });
        expect(await roleCount(agent, person.email), 'still one role').toBe(1);
        expect(await onlyRoleName(agent)).toBe(role);
        await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
        expect(await teamMembers(agent), 'the team as before').toEqual([person.name]);
      });
    });

    const named = (person: { name: string; email: string }) => (shown: string) => shown.includes(person.email) || shown.includes(person.name);
    const membersOf = async (agent: Agent) => {
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      return (await namesShown(agent, 'the name and the email of every member the team now shown lists')).join(' ');
    };
    const invitationsOf = async (agent: Agent, email: string) => {
      await agent.act(LEAVE + 'open "Users" from the left navigation, press "Invitations & imports", open its tab that lists invitations (not "Imports"), type {email} into its search box if it has one, and stop when it shows the result; change nothing', { params: { email: unique(email) } });
      await agent.waitFor('the tab of invitations has finished loading: it lists invitations, or says there are none');
      const invited = (await namesShown(agent, 'the email of every invitation the tab now shown lists')).map((shown) => shown.trim().toLowerCase());
      await agent.act('close "Invitations & imports" and stop when the Users page is shown, with the drawer closed');
      return invited;
    };

    /**
     * BEH-IAM-12: "deleting an active person disables them first", "needs the typed word `delete`". The delete starts
     * with the person Active and is confirmed; "first" is read in My Organization's audit log (audit-log.ts,
     * expectDisabledBeforeDeleted): when the disable happens inside the delete is not the brief's. Before it, for the
     * test after: the person's login is kept, and their team and invitation are read with them in it, so a read of an
     * empty or unloaded list after the delete cannot pass.
     * Time limit: a sign-in by email code, the team and the invitations, the delete's dialogs, and the audit log.
     */
    test('deleting an active person with a role disables them first, and delete stays locked until the word delete is typed', { timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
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

        // Given: they are in the team, their invitation is listed, and they are Active
        expect(named(person)(await membersOf(agent)), 'they are in the team before the delete').toBe(true);
        expect(await invitationsOf(agent, person.email), 'their invitation is listed before the delete').toContain(person.email);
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

        // Then: the audit log has them disabled before they were deleted
        expectDisabledBeforeDeleted(await lifecycleEntries(agent, since), named(person), person.email);
      });
    });

    /**
     * BEH-IAM-12: "deleting is final … and strips the person's data so nothing is left". The person was deleted by the
     * test before. A role on a direct customer showed no list of holders (1 Dec 2026), so what is read is the Users
     * list, the members of their team, the invitations of "Invitations & imports" (the setup invited them; the words are
     * those of lifecycle.msp.e2e.ts; both read with the person in them by the test before), a sign-in with their email,
     * and the session they opened before the delete (kept by the test before: the kit's keepLogin), brought back into
     * this browser.
     */
    test('typing delete removes a person with a role, and nothing of them is left', { timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      const person = poolUser('delete');
      await openPage(fx, '/');

      await thenRemove(async () => {
        // Then: not in the Users list, not in their team, no invitation of theirs
        expect(await userRow(agent, person.email), 'deleted by the test before').toBeUndefined();
        const after = await membersOf(agent);
        expect(after, 'not in the team').not.toContain(person.email);
        expect(after, 'not in the team').not.toContain(person.name);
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

    // BEH-IAM-12: "a later person with the same email starts fresh once the old account is deleted". The new person
    // must hold no role at all: a count of 0 fails if the old role came back.
    test('the email of a deleted person with a role, invited again, is a new person without that role', { timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const person = poolUser('delete');
      await openPage({ app, browser, screen }, '/');

      await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(person.email) } });

      // Then: invited, not the old account (which was Active, with a name and one role)
      const row = await userRow(agent, person.email);
      expect(row).toMatchObject({ status: 'Invited' });
      expect(row?.name).not.toBe(person.name);
      expect(await roleCount(agent, person.email), 'the new person holds no role: not the old account\'s').toBe(0);
    });
  });

  /**
   * BEH-IAM-12: "Switching something off (a person, team, …) is fully undone by switching it back on". A team of the
   * test's own, whose only member is 'team-off', holds a role of the test's own with no end date (teams.ts,
   * GIVE_ROLE_TO_TEAM). Its members, and the member's role rows with the team each comes through, are read before the
   * team is switched off and once it is back on, and compared. retries 0: names are new on a retry.
   */
  test('a team switched off and back on has its members and its role as before', {
    tags: ['BEH-IAM-12', 'P1'],
    retries: 0,
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const member = poolUser('team-off');
    const team = data.name('off-team');
    const role = data.name('off-team-role');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      // Given: the team, its one member, and its role
      await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(member.name), email: unique(member.email) } });
      await agent.act(GIVE_ROLE_TO_TEAM, { params: { team: unique(team), role: unique(role) } });
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      const members = await teamMembers(agent);
      expect(members, 'the member is the team\'s only member').toEqual([member.name]);
      const held = await roleRows(agent, member.email);
      expect(held, 'the one role, through the team').toEqual({ count: 1, teams: [team] });

      // When: switched off, then on again
      await switchTeamOffAndOn(agent, team);

      // Then: as before
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      expect(await teamMembers(agent), 'the team\'s members as before').toEqual(members);
      expect(await roleRows(agent, member.email), 'the member\'s access as before').toEqual(held);
    }, () => removeTeams(agent, [team]));
  });

  /**
   * BEH-IAM-12: "Switching something off (a … field) is fully undone by switching it back on". A user field (brief:
   * custom fields, `user_attribute.manage`) defined by 'fields-off', given that permission until tomorrow (roles.ts,
   * CREATE_FIELDS_ROLE). The field is filled in by admins only, and the suite's admin gives the definer, a test person,
   * a value in it. The field's settings are read before it is switched off and once it is back on, and compared; each
   * state is read from the list, so that a switch that did not happen fails; the person's value is read again after.
   * The page's name, "User attributes", is the one the MSP's field tests use (custom-fields.msp.e2e.ts). The field and
   * the role row are removed at the end, whatever was found. retries 0: names are new on a retry.
   */
  test('a user field switched off and back on has its settings and a person\'s value as before', {
    tags: ['BEH-IAM-12', 'P1'],
    retries: 0,
    timeout: 22 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-off');
    const role = data.name('fields-off-role');
    const field = data.name('off-field');
    const asDefiner = 'you are signed in as {email}. ' + LEAVE;
    const OPEN_FIELD = asDefiner + 'open "User attributes" from the left navigation, open the field {field} to see its settings, and stop when they are shown; change nothing';
    const settings = async () => {
      await agent.act(OPEN_FIELD, { params: { email: unique(definer.email), field: unique(field) } });
      return agent.extract('the settings of the field now open, each exactly as written: its label, its type, whether it is required, and who fills it in', {
        schema: z.object({ label: z.string(), type: z.string(), required: z.boolean(), filledBy: z.string() }),
      });
    };
    const value = `VAL-${data.id}`;
    /** As the admin: the value of the field on the definer's profile; undefined when the profile does not show the field. */
    const valueHeld = async () => {
      await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, and stop when the profile is shown with their details; change nothing', { params: { email: unique(definer.email) } });
      const { fields } = await agent.extract('every user field (custom field) the details now shown have for this person: its name exactly as written, character for character, and its value exactly as written (empty when none)', { schema: z.object({ fields: z.array(z.object({ name: z.string(), value: z.string() })) }) });
      return fields.find((f) => f.name === field)?.value;
    };
    const STATES = z.object({ fields: z.array(z.object({ name: z.string(), on: z.boolean() })) });
    const isOn = async () => (await agent.extract('every field the User attributes list now shows: its name exactly as written, character for character, and whether it is switched on (false when it is archived, inactive, deactivated or switched off)', { schema: STATES })).fields.find((f) => f.name === field)?.on;
    await openPage(fx, '/');
    await agent.act(CREATE_FIELDS_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(definer.email), role: unique(role), date: unique(shortDate(daysFromNow(1))) } });
      await app.clearState();
      await signIn(fx, definer.email);

      // Given: a field of the test's own
      await agent.act(asDefiner + 'open "User attributes" from the left navigation and define one text field named {field}: optional (not required), and filled in by admins only (people may not edit it). Save it once, and stop when it is listed', { params: { email: unique(definer.email), field: unique(field) } });
      const before = await settings();
      expect(before.label, 'the field is the test\'s').toBe(field);

      // Given: the admin gives the definer a value in it
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, edit their details, set the field {field} to {value}, leave every other field as it is, save once, and stop when the profile shows the saved details', { params: { email: unique(definer.email), field: unique(field), value: unique(value) } });
      expect(await valueHeld(), 'the value is set').toBe(value);

      // When: switched off, then on again; each state read from the list
      await app.clearState();
      await signIn(fx, definer.email);
      await agent.act(asDefiner + 'open "User attributes" from the left navigation and switch the field {field} off (archive or deactivate it, whichever the page offers), confirming once if asked; change nothing else, and stop when the list shows it switched off; if the list hides switched-off fields, show them', { params: { email: unique(definer.email), field: unique(field) } });
      expect(await isOn(), 'the field is switched off').toBe(false);
      await agent.act(asDefiner + 'open "User attributes" from the left navigation and switch the field {field} back on (restore or activate it), confirming once if asked; change nothing else, and stop when the list shows it switched on', { params: { email: unique(definer.email), field: unique(field) } });
      expect(await isOn(), 'the field is switched on again').toBe(true);

      // Then: its settings as before, and the person's value kept
      expect(await settings(), 'the field as before').toEqual(before);
      await adminSignIn(fx);
      await openPage(fx, '/');
      expect(await valueHeld(), 'the value is kept').toBe(value);
    }, async () => {
      await app.clearState();
      await signIn(fx, definer.email);
      await agent.act(asDefiner + 'open "User attributes" from the left navigation; delete the field {field} if it is listed, and no other, confirming once and typing the word a dialog asks for if it asks for one; stop when the list of fields is shown', { params: { email: unique(definer.email), field: unique(field) } });
      await adminSignIn(fx);
      await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(definer.email) } });
      expect(await roleCount(agent, definer.email), 'the definer holds no role any more').toBe(0);
    });
  });

  /**
   * SIT-IAM-08 step 2 · BEH-IAM-15. The Roles tab's rows do not name their role (1 Dec 2026), so the rows are told apart
   * by what the tab does show: the person holds the dated role alone first (one row, opened for its role's name), then
   * a role with no end date beside it; of the two rows, the dated one is the row showing tomorrow's date. retries 0:
   * a second attempt would find the first attempt's role on the person.
   */
  test('a role given until tomorrow shows that it is expiring', { tags: ['SIT-IAM-08', 'BEH-IAM-15', 'P1'], retries: 0, timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('two-clients'); // direct: holds only this test's two roles
    // Neutral names: a role named "expiring" could be read as the row saying so
    const role = data.name('dated-role');
    const control = data.name('undated-role');
    const tomorrow = shortDate(daysFromNow(1));
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(CREATE_ROLE, { params: { role: unique(control), description: DESCRIPTION } });

    // Given: the dated role alone on the person's tab, its one row opened for the role's name
    await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(holder.email), role: unique(role), date: unique(tomorrow) } });
    expect(await roleCount(agent, holder.email), 'the person holds the dated role only').toBe(1);
    expect(await onlyRoleName(agent), 'the one row is the dated role').toBe(role);

    // When: a role with no end date beside it
    await agent.act(GIVE_ROLE, { params: { email: unique(holder.email), role: unique(control) } });
    expect(await roleCount(agent, holder.email), 'the person holds the two roles of this test').toBe(2);

    // Then: the agent reads each row; code ties the dated row to tomorrow's date and compares whether each shows it is expiring
    const { rows } = await agent.extract('every row on the Roles tab now shown: its whole text, exactly as written, and whether the row shows that it is expiring (a badge, a status or words saying that it ends soon); a row that only shows an end date does not count as showing it', {
      schema: z.object({ rows: z.array(z.object({ text: z.string(), expiring: z.boolean() })) }),
    });
    const read = rows.map((row) => ({ endsTomorrow: row.text.includes(tomorrow), expiring: row.expiring })).sort((a, b) => Number(a.endsTomorrow) - Number(b.endsTomorrow));
    expect(read, `the row ending ${tomorrow} shows that it is expiring; the row with no end date does not`).toEqual([
      { endsTomorrow: false, expiring: false },
      { endsTomorrow: true, expiring: true },
    ]);
  });
});
