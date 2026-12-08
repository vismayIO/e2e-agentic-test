import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { type AuthState, adminSignIn, bringBackLogin, keepLogin, signIn } from '../app/auth.ts';
import { expectSignedInAs } from './sessions.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { IAM_CONTEXT, IAM_SESSION, iamNames, poolUser, setupRoles } from './iam.ts';
import {
  CANCEL_EDIT, CREATE_ACCOUNT_WITH_ROLE, CREATE_ROLE_WITH_TEAMS, DESCRIPTION, EDIT_PERMISSIONS, GIVE_ROLE_UNTIL, OPEN_ROLE_DELETE, REVOKE_ALL_ROLES,
  SEARCH_ROLES, onlyRoleName, roleCount, rolesListed,
} from './roles.ts';
import { CREATE_ROLE, GIVE_ROLE, LEAVE } from '../app/access.ts';
import { sayingAccessProfile, singleOrgScreens } from './screens.ts';
import { AFRESH, details, openAccount } from './service-accounts.ts';
import { CREATE_EMPTY_TEAM, CREATE_TEAM_OF, GIVE_ROLE_TO_TEAM, OPEN_TEAM, removeTeams, teamMembers } from './teams.ts';

/**
 * Roles given directly, on a direct customer: a single organisation uses role assignments (brief, "Points to note"),
 * given from a person's "Roles" tab (1 Dec 2026). The MSP versions, where a role reaches people through an access
 * profile, are in access.msp.e2e.ts.
 * Brief: SIT-IAM-11 ("The story, single organisation", steps 7 to 9) · SIT-IAM-08 · BEH-IAM-13 · BEH-IAM-17 (EX-IAM-17.1) ·
 * BEH-IAM-19 · BEH-IAM-20 ·
 * "Points to note": "The holder list on a role is read-only.", "\"Access profile\" does not appear on
 * single-organisation screens."
 *
 * Every role and service account here is the test's own (`iam-e2e-…`); the setup's sweep removes them in a later run.
 * Teams are the test's own too, and each test removes its own (teams.ts: teams are not swept).
 * 'shared' is one of the OWNERS (the owner picker offers it) and is only given roles of the test's own. Every other
 * holder is a pool person with no role but the test's, so roleCount and onlyRoleName (roles.ts) say what they hold:
 * the "Roles" tab's rows did not name the role on 1 Dec 2026.
 * The "Delete role" dialog's replacements were disabled on the MSP tenant (the known bugs of access.msp.e2e.ts) and, in
 * a probe, here too (1 Dec 2026); the tests below assert the brief and are not marked until a run shows it.
 */
const data = iamNames();

const DIALOG = z.object({ texts: z.array(z.string()) });
const COUNT = z.object({ people: z.number().nullable() });
const ROWS = 'the whole text of every row on the "Roles" tab now shown, one entry per row';
const NAV = 'the name of every page the left navigation offers, under every heading';
const permissionCount = async (agent: TestFixtures['agent']) =>
  (await agent.extract('the number shown next to "Permissions" in the summary of the role now open, as a number', { schema: z.object({ permissions: z.number() }) })).permissions;
/** The last day of the current quarter: SIT-IAM-11 step 6, "one until the end of the quarter". */
function endOfQuarter(day = new Date()): Date {
  return new Date(day.getFullYear(), Math.floor(day.getMonth() / 3) * 3 + 3, 0);
}

describe('IAM roles given directly', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // SIT-IAM-11 step 9: "the dialog counts the people, teams and service accounts it reaches". The team has no members,
  // so that the count of people is the one person given the role, whatever the dialog does with a team's members.
  // Time limit: a role, given to a person and a team, a service account with it, the delete dialog, the team removed.
  test('deleting a role given directly shows how many people, teams and service accounts it reaches', {
    tags: ['SIT-IAM-11', 'BEH-IAM-20', 'P1'],
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared');
    const role = data.name('counted-role');
    const account = data.name('counted-account');
    const team = data.name('counted-team');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      await agent.act(GIVE_ROLE, { params: { email: unique(holder.email), role: unique(role) } });
      await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
      await agent.act(GIVE_ROLE_TO_TEAM, { params: { team: unique(team), role: unique(role) } });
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
    }, () => removeTeams(agent, [team]));
  });

  // Points to note: "The holder list on a role is read-only." SIT-IAM-15 has a role's "list of holders" too.
  // Not marked yet: a probe on 1 Dec 2026 saw a role's drawer with one tab only, "Permissions", and no list of who holds
  // the role; whether this test fails for that reason needs a run (then it is a known bug).
  test('a role given directly lists its holder, read-only, on the role', {
    tags: ['P1'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared');
    const role = data.name('read-only-role');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(GIVE_ROLE, { params: { email: unique(holder.email), role: unique(role) } });
    await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role, and stop when the role is shown; change nothing', { params: { role: unique(role) } });
    expect(await namesShown(agent, 'the name of every person the role now open lists as holding it, on any of its tabs')).toEqual([holder.name]);
    await agent.assert('the role shows who holds it, read-only: there is no way here to add or remove a holder');
  });

  // Points to note: "\"Access profile\" does not appear on single-organisation screens." Not marked yet: a probe on
  // 1 Dec 2026 read this dialog saying "1 access profile references only this role — revoked entirely; 1 member loses
  // what it conferred."; whether this test fails for that reason needs a run (then it is a known bug).
  test('a role\'s delete dialog on a direct customer does not say "access profile"', {
    tags: ['SIT-IAM-11', 'P2'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared');
    const role = data.name('single-org-words');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(GIVE_ROLE, { params: { email: unique(holder.email), role: unique(role) } });
    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');
    const { texts } = await agent.extract('every heading, sentence, option and button of the delete dialog, each exactly as written', { schema: DIALOG });
    expect(texts, 'the dialog was read').not.toEqual([]);
    expect(texts.filter((text) => /access profile/i.test(text))).toEqual([]);
    await agent.act('close this delete dialog without deleting anything, and stop when it has closed');
  });

  // SIT-IAM-11 step 7: "She narrows the role, and everyone who holds it … gets the narrower scope at once." BEH-IAM-19:
  // "a change that reaches many holders happens only on the role or profile page, after showing how many people it
  // affects". The words of the role's menu are those of the MSP's role page ("Edit permissions", run 7).
  test('editing a role given directly shows how many people it affects before saving', {
    tags: ['SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('role-edit'); // holds this role only
    const role = data.name('edited-role');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(GIVE_ROLE, { params: { email: unique(holder.email), role: unique(role) } });
    expect(await roleCount(agent, holder.email), 'the holder holds this role only').toBe(1);


    // When: the role grows by one permission. The count of people comes before anything is saved.
    await agent.act(EDIT_PERMISSIONS, { params: { role: unique(role), change: 'Tick' } });
    expect(await agent.extract('the number of people this dialog says the change to the role affects, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 1 });
    await agent.act('confirm the change once and stop when the role is shown again with the change saved');
    expect(await permissionCount(agent)).toBe(2);

    // When: it narrows again (step 7, "She narrows the role"): counted first as well
    await agent.act(EDIT_PERMISSIONS, { params: { role: unique(role), change: 'Untick' } });
    expect(await agent.extract('the number of people this dialog says the change to the role affects, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 1 });
    await agent.act('confirm the change once and stop when the role is shown again with the change saved');
    expect(await permissionCount(agent)).toBe(1);
  });

  // SIT-IAM-11 step 9: "She deletes an old custom role and replaces it with an existing one" · BEH-IAM-20. The
  // existing role is the setup's second one. Watch for: "a delete never strands anyone by accident": the role is held
  // by a person, a team of the test's own and a service account of the test's own ('shared' its owner), and each holds
  // the replacement after the delete. The team is removed at the end; the account is swept by its name.
  test('deleting a role given directly can replace it with an existing role', {
    tags: ['SIT-IAM-11', 'BEH-IAM-20', 'P1'],
    timeout: 14 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('profile-edit'); // holds this role only, then the replacement only
    const role = data.name('replaced-role');
    const team = data.name('replaced-role-team');
    const account = data.name('replaced-role-account');
    const replacement = setupRoles().second;
    const teamRoles = async () => {
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      return namesShown(agent, 'the name of every role the team now open holds, wherever its page lists them');
    };
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      await agent.act(GIVE_ROLE, { params: { email: unique(holder.email), role: unique(role) } });
      expect(await roleCount(agent, holder.email)).toBe(1);
      await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
      await agent.act(GIVE_ROLE_TO_TEAM, { params: { team: unique(team), role: unique(role) } });
      expect(await teamRoles(), 'the team holds the role').toEqual([role]);
      await agent.act(CREATE_ACCOUNT_WITH_ROLE, { params: { account: unique(account), owner: unique(poolUser('shared').name), role: unique(role) } });
      await openAccount(agent, account, AFRESH);
      expect((await details(agent)).roles, 'the service account holds the role').toEqual([role]);

      await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
      await agent.waitFor('the delete dialog shows what this role reaches');
      // The assert judges first whether that choice can be made, so that a disabled choice fails here and not as a blocked step.
      await agent.assert('in this delete dialog the choice "Replace with an existing role" can be selected: it is not disabled');
      await agent.act('choose "Replace with an existing role", pick the role {replacement}, type delete where the dialog asks for it, press "Delete role" once, and stop when the Roles list is shown again', { params: { replacement: unique(replacement) } });

      // Then: the old role is gone, and the person, the team and the service account each hold the replacement instead
      await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
      expect(await rolesListed(agent)).not.toContain(role);
      expect(await roleCount(agent, holder.email), 'one role, the replacement').toBe(1);
      expect(await onlyRoleName(agent)).toBe(replacement);
      expect(await teamRoles(), 'the team holds the replacement').toEqual([replacement]);
      await openAccount(agent, account, AFRESH);
      expect((await details(agent)).roles, 'the service account holds the replacement').toEqual([replacement]);
    }, () => removeTeams(agent, [team]));
  });

  // BEH-IAM-20: "replace with a new one (the old goes only after the new saves)".
  test('deleting a role given directly can replace it with a new role', {
    tags: ['BEH-IAM-20', 'P1'],
    timeout: 13 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('reach-admin'); // holds this role only, then the new one only
    const role = data.name('old-role');
    const replacement = data.name('new-role');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(GIVE_ROLE, { params: { email: unique(holder.email), role: unique(role) } });
    expect(await roleCount(agent, holder.email)).toBe(1);

    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');
    await agent.assert('in this delete dialog the choice "Replace with a new role" can be selected: it is not disabled');

    // When: the new role's form is cancelled. Then: the old role stays, and its holder still holds it
    await agent.act('choose "Replace with a new role" and go on; stop when the form of the new role is shown, and do not fill it in or save it');
    await agent.act('cancel the form of the new role without saving it, discarding unsaved changes if asked, and stop when it has closed');
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent), 'the old role stays until a new one saves').toContain(role);
    expect(await roleCount(agent, holder.email), 'the holder still holds one role').toBe(1);
    expect(await onlyRoleName(agent), 'the old one').toBe(role);

    // When: the new role is saved
    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');
    await agent.act('choose "Replace with a new role" and go on; stop when the form of the new role is shown, and do not fill it in or save it');
    await agent.act('in the form of the new role, name it {replacement} with the description {description}, tick the permission "Read User" once and tick nothing else, leaving the scope panel it opens as it is, and save it once, confirming the delete if asked, typing the word the dialog asks for if it asks for one. Stop when the new role has been saved', {
      params: { replacement: unique(replacement), description: DESCRIPTION },
    });
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent), 'the old role is gone once the new one saved').not.toContain(role);
    expect(await roleCount(agent, holder.email), 'one role, the new one').toBe(1);
    expect(await onlyRoleName(agent)).toBe(replacement);
  });

  // BEH-IAM-20: "… or remove". The holder holds this role only; once it is deleted with "remove", they hold no role.
  test('deleting a role given directly and removing it takes it from its holder', {
    tags: ['BEH-IAM-20', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('client-reach'); // holds this role only, then nothing
    const role = data.name('removed-role');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(GIVE_ROLE, { params: { email: unique(holder.email), role: unique(role) } });
    expect(await roleCount(agent, holder.email)).toBe(1);

    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');
    await agent.act('choose to remove the role without a replacement, type delete where the dialog asks for it, press the dialog\'s delete button once, and stop when the Roles list is shown again');
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent), 'the role is gone').not.toContain(role);
    expect(await roleCount(agent, holder.email), 'the holder holds it no more').toBe(0);
  });

  /**
   * SIT-IAM-08 Watch for: "extending one holder's row changes another's" · SIT-IAM-11 Watch for: "revoking one holder
   * touches another" · BEH-IAM-19: "A change on one person or team touches only that holder". Two people hold one
   * role, each until 7 days from today; on one person's "Roles" tab only that row can be changed (its end date, or
   * revoked), and doing both leaves the other person's row as it was.
   */
  test('on a person\'s Roles tab only their row changes: extending or revoking it leaves the other holder alone', {
    tags: ['SIT-IAM-08', 'SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 10 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const extended = poolUser('profile-extend'); // its row is extended, then revoked
    const other = poolUser('role-other'); // holds the same role; never changed
    const role = data.name('two-holders');
    const firstEnd = daysFromNow(7);
    const extendedEnd = new Date(firstEnd);
    extendedEnd.setMonth(extendedEnd.getMonth() + 1);
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    for (const person of [extended, other]) {
      await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(person.email), role: unique(role), date: unique(shortDate(firstEnd)) } });
    }
    const otherRow = async () => {
      expect(await roleCount(agent, other.email), 'the other holder holds this role only').toBe(1);
      return namesShown(agent, 'the whole text of every row on the "Roles" tab now shown, one entry per row');
    };
    const before = await otherRow();

    // On the extended person's tab: exactly two things can be done to the row, its end date and revoking it
    expect(await roleCount(agent, extended.email)).toBe(1);
    await agent.act('open the actions offered on the one role row of this "Roles" tab and stop when they are shown; choose none of them');
    const { items } = await agent.extract('every item of the actions menu now open for this row: its label as written, and what it does: "expiry" when it changes the end date or expiry of this one assignment, "revoke" when it revokes this one assignment, "other" for anything else', {
      schema: z.object({ items: z.array(z.object({ label: z.string(), kind: z.enum(['expiry', 'revoke', 'other']) })) }),
    });
    expect(items.map((item) => item.kind).sort(), items.map((item) => item.label).join(', ')).toEqual(['expiry', 'revoke']);

    // When: the row is extended by a month, a month after its current end
    await agent.act('choose the item that changes the end date of this row, set its end to the date {date}, and save it; change nothing else, and stop when the "Roles" tab is shown again', { params: { date: unique(shortDate(extendedEnd)) } });
    expect(await roleCount(agent, extended.email)).toBe(1);
    expect((await namesShown(agent, 'the whole text of every row on the "Roles" tab now shown, one entry per row')).join(' '), 'extended by a month').toContain(shortDate(extendedEnd));
    expect(await otherRow(), 'the other holder\'s row is unchanged').toEqual(before);

    // When: the row is revoked, on the extended person's tab again (the read above left the other person's open)
    expect(await roleCount(agent, extended.email)).toBe(1);
    await agent.act('revoke the one role row of this "Roles" tab, confirm it, and stop when the tab is shown again');
    expect(await roleCount(agent, extended.email), 'revoked').toBe(0);
    expect(await otherRow(), 'the other holder\'s row is unchanged').toEqual(before);
  });

  /**
   * SIT-IAM-11 steps 6 and 7: "Ananya creates a custom role "Release Engineer" …, and assigns it to Platform Engineering
   * and to two people, one until the end of the quarter. She narrows the role, and everyone who holds it, directly or
   * through the team, gets the narrower scope at once." The role starts with "Read User" and "Read Team" and is narrowed
   * to "Read User"; its scope over tickets is not tried (coverage). What a holder may do is read where they see it: the
   * left navigation offers "Teams" (IAM_CONTEXT) to a person who may read teams. The first run is to confirm that the
   * navigation follows that permission: before the narrowing all three holders must see "Teams". "at once": each holder's
   * session from before the narrowing is brought back with no new sign-in (keepLogin) and read, then a new sign-in.
   * The impact dialog is cancelled once first, and the role read unchanged (Watch for: "a profile or role changes many
   * holders without the impact dialog"). retries 0: names are new on a retry. The team is removed at the end.
   */
  test('a role given to a team and to two people, one until the end of the quarter, narrows for every holder at once', {
    tags: ['SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    retries: 0,
    timeout: 40 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const member = poolUser('team-member'); // holds the role through the team only
    const direct = poolUser('role-holder'); // holds it directly, with no end date
    const quarter = poolUser('keeper'); // holds it directly, until the end of the quarter
    const role = data.name('release-engineer');
    const team = data.name('platform-engineering');
    const end = shortDate(endOfQuarter());
    const nav = async (person: { email: string }) => {
      await app.clearState();
      await signIn(fx, person.email);
      return namesShown(agent, NAV);
    };
    await openPage(fx, '/');
    await agent.act(CREATE_ROLE_WITH_TEAMS, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      // Step 6: to the team, and to two people, one until the end of the quarter
      await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(member.name), email: unique(member.email) } });
      expect(await teamMembers(agent)).toEqual([member.name]);
      await agent.act(GIVE_ROLE_TO_TEAM, { params: { team: unique(team), role: unique(role) } });
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      expect((await agent.extract('the number of roles the team now open holds, wherever its page lists them, as a number', { schema: z.object({ roles: z.number() }) })).roles, 'the team holds the one role given').toBe(1);
      await agent.act(GIVE_ROLE, { params: { email: unique(direct.email), role: unique(role) } });
      await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(quarter.email), role: unique(role), date: unique(end) } });
      expect(await roleCount(agent, direct.email)).toBe(1);
      expect((await namesShown(agent, ROWS)).join(' '), 'the other person\'s row is not until the end of the quarter').not.toContain(end);
      expect(await roleCount(agent, quarter.email)).toBe(1);
      expect((await namesShown(agent, ROWS)).join(' '), 'given until the end of the quarter').toContain(end);

      // Before the narrowing: every holder may read teams. Each one's session is kept, to be read again after it.
      const holders = [
        { person: member, label: 'the holder through the team' },
        { person: direct, label: 'the direct holder' },
        { person: quarter, label: 'the holder until the end of the quarter' },
      ];
      const kept: AuthState[] = [];
      for (const { person, label } of holders) {
        expect(await nav(person), `${label} may read teams`).toContain('Teams');
        kept.push(await keepLogin(fx));
      }

      // Step 7: she narrows the role, with the count of its three people first. With the count shown, nothing has
      // changed yet: the dialog is cancelled once, and the role still has both permissions.
      await adminSignIn(fx);
      await agent.act(EDIT_PERMISSIONS, { params: { role: unique(role), change: 'Untick' } });
      expect(await agent.extract('the number of people this dialog says the change to the role affects, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 3 });
      await agent.act(CANCEL_EDIT);
      expect(await permissionCount(agent), 'nothing changes before the count is confirmed').toBe(2);
      await agent.act(EDIT_PERMISSIONS, { params: { role: unique(role), change: 'Untick' } });
      expect(await agent.extract('the number of people this dialog says the change to the role affects, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 3 });
      await agent.act('confirm the change once and stop when the role is shown again with the change saved');
      expect(await permissionCount(agent)).toBe(1);

      // Then, at once, in the session each holder already had, with no new sign-in: no one may read teams any more
      for (const [at, { person, label }] of holders.entries()) {
        await bringBackLogin(fx, kept[at]);
        await expectSignedInAs(agent, person.email);
        expect(await namesShown(agent, NAV), `${label}, in the session they already had, has the narrower role`).not.toContain('Teams');
      }
      // …and on a new sign-in
      expect(await nav(member), 'the holder through the team has the narrower role').not.toContain('Teams');
      expect(await nav(direct), 'the direct holder has the narrower role').not.toContain('Teams');
      expect(await nav(quarter), 'the holder until the end of the quarter has the narrower role').not.toContain('Teams');
    }, async () => {
      await adminSignIn(fx);
      await removeTeams(agent, [team]);
    });
  });

  /**
   * SIT-IAM-11 step 8: "She revokes the direct row of someone who also holds the role through the team; the row tells her
   * the access remains through the team." · EX-IAM-17.1: "the engineer's access does not change, and the row tells her the
   * role remains through the team" (BEH-IAM-17: "no assignment ever narrows another"). The person holds the test's role
   * (with "Read Team") directly and through a team of the test's own, which is removed at the end. "the row tells her"
   * names no moment: the revoke's confirmation is read, and what the screen shows right after the revoke (a notice, or
   * the revoked row if still shown, apart from the row through the team); one of them must name the team and say the
   * role remains through it (the agent reads whether it says so, code decides). The row left after the revoke comes
   * through the team. "access
   * does not change": signed in before and after, the person's navigation offers the same pages, "Teams" among them.
   */
  test('revoking a person\'s direct row of a role they also hold through a team tells the admin the role remains through the team, and the person keeps their access', {
    tags: ['SIT-IAM-11', 'EX-IAM-17.1', 'BEH-IAM-17', 'P1'],
    timeout: 18 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = poolUser('team-joiner'); // holds the role directly and through the team
    const role = data.name('two-routes');
    const team = data.name('two-routes-team');
    const TOLD = z.object({ text: z.array(z.string()), keepsThroughTeam: z.boolean() });
    const REMAINS = 'and whether any of it says that this person keeps the role, or their access, through a team once the row given directly is revoked';
    const ROUTES = z.object({ rows: z.array(z.object({ team: z.string() })) });
    const routes = async () => (await agent.extract('every role row on this "Roles" tab: the name of the team it comes through, exactly as written, or an empty text when it is given to the person directly', { schema: ROUTES })).rows.map((row) => row.team.trim()).sort();
    const nav = async () => {
      await app.clearState();
      await signIn(fx, person.email);
      return namesShown(agent, NAV);
    };
    await openPage(fx, '/');
    await agent.act(CREATE_ROLE_WITH_TEAMS, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      await agent.act(CREATE_TEAM_OF, { params: { team: unique(team), person: unique(person.name), email: unique(person.email) } });
      await agent.act(GIVE_ROLE_TO_TEAM, { params: { team: unique(team), role: unique(role) } });
      await agent.act(GIVE_ROLE, { params: { email: unique(person.email), role: unique(role) } });
      expect(await roleCount(agent, person.email), 'two rows: directly and through the team').toBe(2);
      expect(await routes()).toEqual(['', team].sort());
      const before = await nav();
      expect(before, 'before: the role lets the person read teams').toContain('Teams');

      // When: the direct row is revoked. "the row tells her the access remains through the team" does not say when: what
      // the confirmation shows is read, and what the screen shows right after the revoke (a notice, or the revoked row
      // if it is still shown; not the row through the team, whose label names the team anyway). Either may tell her.
      await adminSignIn(fx);
      await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its "Roles" tab. Start revoking the row of the role given to this person directly, not the row that comes through the team {team}, and stop at the confirmation that opens; confirm nothing yet', { params: { email: unique(person.email), team: unique(team) } });
      const atConfirm = await agent.extract(`every heading, sentence and list item of the confirmation now open, and the whole text of the row being revoked, each exactly as written; ${REMAINS}`, { schema: TOLD });
      await agent.act('confirm the revoke once, and stop as soon as it has been confirmed');
      const afterRevoke = await agent.extract(`every notice, banner or message the screen now shows about the revoke, and the whole text of the row that was revoked if it is still shown, each exactly as written; leave out the role row that comes through a team and was not revoked; an empty list when there is none; ${REMAINS}`, { schema: TOLD });
      const tells = (told: z.infer<typeof TOLD>) => told.keepsThroughTeam && told.text.join(' ').includes(team);
      expect(tells(atConfirm) || tells(afterRevoke), `the revoke tells the admin the role remains through ${team}: confirmation ${JSON.stringify(atConfirm)} · right after ${JSON.stringify(afterRevoke)}`).toBe(true);
      await agent.act('close any notice that is open, and stop when the person\'s "Roles" tab is shown');

      // Then: the row through the team stays, and the person's access does not change
      expect(await roleCount(agent, person.email), 'one row left').toBe(1);
      expect(await routes(), 'the row left comes through the team').toEqual([team]);
      expect((await nav()).sort(), 'after: the person\'s access does not change: the navigation offers the same pages, "Teams" among them').toEqual([...before].sort());
    }, async () => {
      await adminSignIn(fx);
      await removeTeams(agent, [team]);
    });
  });

  /**
   * BEH-IAM-19: "adding someone to a team gives the team's access and removing them ends it", and "A change on one person
   * or team touches only that holder". Two teams of the test's own hold the role; the person joins the first, the second
   * loses its row, and the person leaves the first. What each holds is counted: the person on their "Roles" tab (with the
   * team each row comes through), a team on its own page. The teams are removed at the end.
   */
  test('a person added to a team that holds a role gets it, a change on another team leaves that team alone, and leaving the team ends it', {
    tags: ['BEH-IAM-19', 'P1'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('named-reach'); // holds nothing but what the team gives
    const role = data.name('team-role');
    const [joined, other] = [data.name('joined-team'), data.name('other-team')];
    const ROUTES = z.object({ rows: z.array(z.object({ team: z.string() })) });
    const routes = async () => (await agent.extract('every role row on this "Roles" tab: the name of the team it comes through, exactly as written, or an empty text when it is given to the person directly', { schema: ROUTES })).rows.map((row) => row.team.trim());
    const teamRoles = async (team: string) => {
      await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
      return (await agent.extract('the number of roles the team now open holds, wherever its page lists them, as a number', { schema: z.object({ roles: z.number() }) })).roles;
    };
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      for (const team of [joined, other]) {
        await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
        await agent.act(GIVE_ROLE_TO_TEAM, { params: { team: unique(team), role: unique(role) } });
        expect(await teamRoles(team), `${team} holds the role`).toBe(1);
      }
      expect(await roleCount(agent, person.email), 'nothing before joining').toBe(0);

      // BEH-IAM-19: "a change that reaches many holders happens only on the role or profile page". On a team's page
      // the row of its role, its actions menu (opened first) and the row's own controls offer nothing that changes
      // the role itself, which every holder carries. The team holds this one role, so the row read is its row.
      await agent.act(OPEN_TEAM, { params: { team: unique(other) } });
      await agent.act('on the team now open, find the row of its role {role} wherever the team\'s page lists its roles, open that row\'s actions menu if it has one, and stop when its items are shown, or at the row if it has none; choose nothing and change nothing', { params: { role: unique(role) } });
      const onTeam = await agent.extract('on the team now open: whether the row of its role has an actions menu; whether that menu is open now; and every item of that open menu and every button, link, switch or field on the role row itself, each with its label as written and what it does: "role" when it changes the role itself (its permissions, its name or its description), "other" for anything else (an end date, revoking it from this team, viewing)', {
        schema: z.object({ hasActionsMenu: z.boolean(), menuOpen: z.boolean(), controls: z.array(z.object({ label: z.string(), does: z.enum(['role', 'other']) })) }),
      });
      await agent.act('close the actions menu if one is open, choosing nothing, and stop');
      expect(onTeam.menuOpen, `the row's actions menu, if it has one, was opened before it was read: ${JSON.stringify(onTeam)}`).toBe(onTeam.hasActionsMenu);
      expect(onTeam.controls.filter((control) => control.does === 'role'), 'nothing on the team changes the role every holder carries').toEqual([]);

      // When: the person joins the first team. Then: they hold the role through it
      await agent.act(LEAVE + 'open "Teams" from the left navigation, open the team {team}, add {person} (email {email}) to it as a member, add nobody else, and stop when the team lists {person} among its members', {
        params: { team: unique(joined), person: unique(person.name), email: unique(person.email) },
      });
      expect(await teamMembers(agent)).toEqual([person.name]);
      expect(await roleCount(agent, person.email), 'the team\'s role, by joining').toBe(1);
      expect(await routes(), 'through the team').toEqual([joined]);

      // When: the other team's row of the role is revoked. Then: only that team changes
      await agent.act(OPEN_TEAM, { params: { team: unique(other) } });
      await agent.act('on the team now open, revoke its row of the role {role}, confirm it once, and stop when the team\'s roles are shown again; change nothing else', { params: { role: unique(role) } });
      expect(await teamRoles(other), 'the other team holds it no longer').toBe(0);
      expect(await teamRoles(joined), 'the first team still holds it').toBe(1);
      expect(await roleCount(agent, person.email), 'the person still holds it through the first team').toBe(1);

      // When: the person leaves the first team. Then: the role it gave is gone
      await agent.act(LEAVE + 'open "Teams" from the left navigation, open the team {team}, remove {person} (email {email}) from its members, confirming once if asked; remove nobody else, and stop when the team lists its members again', {
        params: { team: unique(joined), person: unique(person.name), email: unique(person.email) },
      });
      expect(await teamMembers(agent)).toEqual([]);
      expect(await roleCount(agent, person.email), 'leaving the team ends it').toBe(0);
    }, () => removeTeams(agent, [joined, other]));
  });

  /**
   * BEH-IAM-17: "Access only adds up: no assignment ever narrows another". 'adds-up' holds, until tomorrow, a role that
   * reads people and teams; then, beside it, a role that reads people only. What the person may do is read where they
   * see it, signed in: the pages the left navigation offers them (as "a role given to a team and to two people …"
   * reads "Teams"). Whatever the first role offered, the person still has with the second beside it. Both rows are
   * revoked at the end.
   */
  test('a second role that is narrower takes nothing away from what the first one gives', {
    tags: ['BEH-IAM-17', 'P1'],
    timeout: 18 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = poolUser('adds-up');
    const [wide, narrow] = [data.name('wide-role'), data.name('narrow-role')];
    const tomorrow = shortDate(daysFromNow(1));
    const nav = async () => {
      await app.clearState();
      await signIn(fx, person.email);
      return namesShown(agent, 'the name of every page the left navigation offers, under every heading');
    };
    await openPage(fx, '/');
    await agent.act(CREATE_ROLE_WITH_TEAMS, { params: { role: unique(wide), description: DESCRIPTION } });
    await agent.act(CREATE_ROLE, { params: { role: unique(narrow), description: DESCRIPTION } });
    await thenRemove(async () => {
      // Given: the wider role, and what it offers
      await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(person.email), role: unique(wide), date: unique(tomorrow) } });
      expect(await roleCount(agent, person.email)).toBe(1);
      const before = await nav();
      expect(before, 'the wider role lets the person read teams').toContain('Teams');

      // When: the narrower role is given beside it
      await adminSignIn(fx);
      await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(person.email), role: unique(narrow), date: unique(tomorrow) } });
      expect(await roleCount(agent, person.email)).toBe(2);

      // Then: nothing the person had is taken away
      const after = await nav();
      expect(before.filter((page) => !after.includes(page)), `nothing is taken away: ${after.join(', ')}`).toEqual([]);
    }, async () => {
      await adminSignIn(fx);
      await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(person.email) } });
      expect(await roleCount(agent, person.email), 'no role left').toBe(0);
    });
  });

  /**
   * BEH-IAM-13: "the Tenant Owner is not a role, cannot be assigned". On a direct customer a role is given from a
   * person's "Roles" tab ("Add role", a list of roles with a search, 1 Dec 2026): the Roles list and that list are
   * searched for "Owner" and read; the form is closed with nothing given. The MSP's version is in access.msp.e2e.ts.
   */
  test('the Tenant Owner is not a role, and no list of roles to give offers it', {
    tags: ['BEH-IAM-13', 'P1'],
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('shared'); // its "Add role" form is opened; nothing is given
    const owner = (names: string[]) => names.filter((name) => /tenant\s*owner/i.test(name));
    await openPage({ app, browser, screen }, '/');
    await agent.act(SEARCH_ROLES, { params: { role: 'Owner' } });
    expect(owner(await rolesListed(agent)), 'no role is the Tenant Owner').toEqual([]);

    await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its "Roles" tab, press "Add role" and type Owner in its search of roles; stop when the roles it offers are shown. Tick nothing and assign nothing', { params: { email: unique(person.email) } });
    expect(owner(await namesShown(agent, 'every role the open list of roles offers')), 'the "Add role" list offers no Tenant Owner').toEqual([]);
    await agent.act('close the form now open without assigning anything, discarding unsaved changes if asked, and stop when it has closed');
  });

  /**
   * SIT-IAM-11 Watch for: "a single-organisation screen says \"access profile\"". Every IAM screen of the direct
   * customer, read word by word (screens.ts): the Users list, the invite form, a test person's profile and each of its
   * tabs, the Add role form, Roles and a role of the test's own with each tab, Teams and a team of the test's own with
   * each tab, Service accounts and its create form. Nothing is saved but the role and the team, which is removed.
   */
  test('no screen of a direct customer says "access profile"', {
    tags: ['SIT-IAM-11', 'P2'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const role = data.name('words-role');
    const team = data.name('words-team');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      await agent.act(CREATE_EMPTY_TEAM, { params: { team: unique(team) } });
      const shown = await singleOrgScreens(agent, { person: poolUser('shared').email, role, team });
      expect(Object.entries(shown).filter(([, texts]) => !texts.length).map(([name]) => name), 'every screen was read').toEqual([]);
      expect(sayingAccessProfile(shown)).toEqual({});
    }, () => removeTeams(agent, [team]));
  });
});
