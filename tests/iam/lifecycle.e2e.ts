import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { knownBug, onlyOn } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { DISABLED_STATUS, IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, iamNames, poolUser } from './iam.ts';

/**
 * Lifecycle and retention: disable, enable, delete, bulk delete, the service-account owner guard, end dates.
 * Brief: SIT-IAM-07 · SIT-IAM-08 · SIT-IAM-09 (owner guard) · SIT-IAM-14 (enable) · SIT-IAM-15 (who disabled) ·
 * BEH-IAM-12 · BEH-IAM-14 · BEH-IAM-15 · EX-IAM-12.1
 *
 * Pool users: 'disabled' (disable, the row), 'delete' (disable, who did it → enable → delete → invited again),
 * 'bulk-a' and 'bulk-b' (bulk delete), 'end-date' (an account end date), 'sa-owner' (the owner guard),
 * 'sa-owner-bulk' and 'sa-owner-bulk-delete' (the owner guard on a bulk disable and a bulk delete, which are
 * confirmed: each person is that test's alone). The guard
 * tests only start a disable or a delete and confirm nothing, so a missing guard shows as a confirmation that
 * nobody presses, and the person stays Active. 'shared' is only given an access profile of this file's own.
 * The rest of SIT-IAM-09 (reassign, then disable) is service-accounts.e2e.ts's story on 'sa-leaver'.
 * retries 0 on every test that changes its pool user: a second attempt would start from the changed person.
 * Not here: what needs time to pass, a directory, a team the test may change, or other modules (coverage.ts).
 */
type Agent = TestFixtures['agent'];

const data = iamNames();

const PEOPLE = z.object({ people: z.array(z.object({ email: z.string(), name: z.string(), status: z.string(), source: z.string() })) });

/**
 * Every read of the Users list follows a search, so that only a few rows are read: earlier runs' test people stay
 * listed until the sweep. The box is emptied first: on 27 Nov 2026 (run 7) a search for the run's prefix left the
 * previous email in the box, did nothing, and one row was read for two.
 */
const SEARCH_USERS = 'open "Users" from the left navigation, empty the "Search users" box of whatever it holds, type exactly {search} into it, and stop when the list shows the result of that search';

/** The Users row of one person, read by the agent and picked by code; `undefined` when the list does not show them. */
async function userRow(agent: Agent, email: string) {
  await agent.act(SEARCH_USERS, { params: { search: unique(email) } });
  // A replayed search ends before the list has loaded: on 27 Nov 2026 the read that followed found "Loading users".
  await agent.waitFor('the Users list has finished loading the result of the search; it does not say it is loading');
  const { people } = await agent.extract('the email, the name, the status and the source of truth of every person in the Users table, each exactly as written; an empty list when none is shown', { schema: PEOPLE });
  return people.find((person) => person.email === email);
}

/** The email of every person the Users list shows for one search, once the list has loaded. */
async function emailsListed(agent: Agent, search: string) {
  await agent.act(SEARCH_USERS, { params: { search: unique(search) } });
  await agent.waitFor('the Users list has finished loading the result of the search; it does not say it is loading');
  return namesShown(agent, 'the email of every person in the Users table');
}

/** The words of the setup's access profile, which ran on 27 Nov 2026: a profile of the test's own, with one role. */
const CREATE_PROFILE =
  'open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role "Approver" for the MSP owner organization. In the form, choose "Approver" in the list of roles and close that list before you choose the organization; choose "MSP owner organization" and close that list too, then create the profile once. Stop when the profile has been created';

/** The access profiles listed on one person's Access profiles tab (brief SIT-IAM-11: "one person's Access profiles tab"). */
async function profilesHeld(agent: Agent, email: string) {
  await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its Access profiles tab, and stop when that tab is shown', { params: { email: unique(email) } });
  return namesShown(agent, 'the name of every access profile listed on the Access profiles tab now shown');
}

const MESSAGE = z.object({ heading: z.string(), sentences: z.array(z.string()), buttons: z.array(z.string()) });
const readMessage = async (agent: Agent) => {
  const seen = await agent.extract('from what the screen shows now on top of the Users list: its heading, every sentence and list item below it, and the label of every button and link, each exactly as written', { schema: MESSAGE });
  return [seen.heading, ...seen.sentences].join(' ');
};

/**
 * How a step picks one person in a list of people: by the whole value it was given. On 27 Nov 2026 a step that
 * searched for a part of the run's id was replayed in the next run with the old id, and the agent ticked the
 * earlier run's "E2E shared-…" person instead of this one: earlier runs' test people have names of the same shape.
 */
const ONLY_THIS_PERSON = 'Find the person by typing the whole email {email} into the search of the list of people, and pick only the person with exactly that email: test people of earlier runs have names of the same shape.';

/**
 * Ends at the press of "Create service account": on 27 Nov 2026 a step that also waited for the result judged the
 * form while it was saving (both buttons disabled) and failed itself; the form then closed. Waiting is waitFor's.
 * The owner list ("Search members") shows names only, and found nobody for a whole email (27 Nov 2026, run 5):
 * the owner is picked by their whole name, and code checks the owner the list then shows.
 */
// The form's words are those of the 27 Nov 2026 traces; in run 7 the roles field was left empty and the button stayed disabled.
const CREATE_BOT = 'open "Service accounts" from the left navigation, press "Create service account" and fill its form in this order. Type the name {account}. In the owner field ("Select an owner"), type the whole name {owner} into its search and pick the option with exactly that name: test people of earlier runs have names of the same shape that differ only at the end. Then open the roles field ("You can select more than one…"), type Vendor into "Search roles", choose "Vendor" and close that list. Check that the owner field shows {owner} and the roles field shows Vendor, press "Create service account" once, and stop as soon as you have pressed it';

const ACCOUNTS = z.object({ accounts: z.array(z.object({ name: z.string(), owner: z.string() })) });

describe('IAM lifecycle', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // Only the row: the confirmation's words and who disabled the person (SIT-IAM-15) are checked in the serial
  // group below, outside this known bug.
  test('an admin-disabled person\'s row reads "Disabled by admin"', {
    ...knownBug('27 Nov 2026: after the admin\'s disable the Users row reads "… Inactive Manual Not set Not set 27 Nov 2026": status "Inactive", nothing about who disabled them, no "Disabled by admin"', 'SIT-IAM-07', 'P1'),
    retries: 0,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('disabled');
    await openPage({ app, browser, screen }, '/');
    expect(await userRow(agent, person.email), 'the setup made this person Active').toMatchObject({ status: 'Active' });

    // When: the admin disables them
    await agent.act('on the Users list now shown, disable this person, {email}, confirm the disable, and stop when the confirmation has closed', { params: { email: unique(person.email) } });

    // Then: the row says who switched them off, in the brief's words
    await userRow(agent, person.email);
    const row = await namesShown(agent, 'every piece of text in the row of the one person the Users table shows');
    expect(row.join(' ')).toContain('Disabled by admin');
  });

  /** One person, in this order: disable, who did it → enable, with their access profile → disabled first and the delete lock → delete → invited again. */
  describe('a person brought back, then deleted', onlyOn('msp', { serial: true, retries: 0, tags: ['SIT-IAM-07', 'BEH-IAM-12', 'P1'] }), () => {
    const profile = data.name('kept');

    // Time limit: a profile made and given, two readings of the tab, a disable and an enable: about ten agent steps.
    test('a person who is disabled and enabled again holds their access profile as before', {
      tags: ['sanity', 'SIT-IAM-14', 'SIT-IAM-15'],
      timeout: 6 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const person = poolUser('delete');
      await openPage({ app, browser, screen }, '/');

      // Given: an active person whose source of truth is Manual (SIT-IAM-07: "Manual source of truth"; the Users
      // row showed "Manual" on 27 Nov 2026), with an assignment of their own
      expect(await userRow(agent, person.email)).toMatchObject({ status: 'Active', source: 'Manual' });
      await agent.act(CREATE_PROFILE, { params: { profile: unique(profile) } });
      await agent.act(`give the access profile {profile} directly to {name}, with no end date. ${ONLY_THIS_PERSON} Give it to nobody else, and stop when that person is listed among the people who hold the profile`, {
        params: { profile: unique(profile), name: unique(person.name), email: unique(person.email) },
      });
      expect(await profilesHeld(agent, person.email)).toContain(profile);

      // When: switched off, then on again
      // From the profile the step before left open: on 27 Nov 2026 a bare "disable this person" there was not done.
      await agent.act('close the profile now shown and, on the Users list, start disabling this person, {email}, and stop at the confirmation that opens; confirm nothing yet', { params: { email: unique(person.email) } });
      // The confirmation (SIT-IAM-07: "The confirm says his sessions end now and his teams and assignments are kept")
      await agent.assert('the confirmation says that this person\'s sessions end now, and that their teams and their assignments are kept');
      await agent.act('confirm the disable and stop when the confirmation has closed');
      expect(await userRow(agent, person.email)).toMatchObject({ status: DISABLED_STATUS });

      // The record shows an admin did it (SIT-IAM-15: "for Daniel it shows an admin did")
      // Left open on "About": on 27 Nov 2026 (run 7) the agent opened the profile and closed it again before the check.
      await agent.act('on the Users list now shown, open the profile of {email} and its "About" tab, and stop there with the profile open: do not close it', { params: { email: unique(person.email) } });
      await agent.assert('the profile says that this person was disabled by an admin, not by a directory such as SCIM or LDAP');

      await agent.act('close this profile and, on the Users list, enable this person, {email}, confirm it if asked, and stop when the Users list shows them again', { params: { email: unique(person.email) } });

      // Then: Active, and the assignment is as it was
      expect(await userRow(agent, person.email)).toMatchObject({ status: 'Active' });
      expect(await profilesHeld(agent, person.email)).toContain(profile);
    });

    // On 27 Nov 2026 "Delete user" on an active person first opened "Disable <name>" with "Disable and continue".
    test('deleting an active person disables them first, and delete stays locked until the word delete is typed', async ({ app, browser, screen, agent }) => {
      const person = poolUser('delete');
      await openPage({ app, browser, screen }, '/');
      const LOCK = z.object({ canDelete: z.boolean() });
      const lock = 'whether the button of this confirmation that would delete the person can be pressed now: false when it is disabled';
      expect(await userRow(agent, person.email), 'enabled again by the test before').toMatchObject({ status: 'Active' });

      // Disabled first
      // On 27 Nov 2026 (run 5) the agent reached "Disable <name>" and failed its own step: what opens is not this step's to judge.
      await agent.act('on the Users list now shown, choose to delete this person, {email}. If the app says it is checking first, wait until that has finished. Stop at the first dialog that then asks you something, whatever it asks: that is where this step ends, and the test reads it. Confirm nothing and type nothing', { params: { email: unique(person.email) } });
      await agent.assert('before anything is deleted, the app asks to disable this active person first');
      await agent.act('agree to disabling them first, then at the confirmation that asks for a word to be typed, type the word remove and stop there: press no delete button');
      expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'a wrong word').toBe(false);

      await agent.act('replace the typed word with delete and stop there: press no delete button');
      expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'the word delete').toBe(true);

      await agent.act('cancel this confirmation without deleting anyone and stop when the Users list is shown');
      // Then: still listed (cancelling deletes nobody), and no longer Active (the disable came first)
      const row = await userRow(agent, person.email);
      expect(row, 'cancelling deletes nobody').toBeDefined();
      expect(row, 'disabled before the delete').toMatchObject({ status: DISABLED_STATUS });
    });

    test('typing delete removes the person, and nothing of them is left', async ({ app, browser, screen, agent }) => {
      const person = poolUser('delete');
      await openPage({ app, browser, screen }, '/');

      await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it and delete that person: if the app first says they must be disabled before they can be deleted, agree to that; type delete where the confirmation asks for it and press delete once. Stop when the delete has finished and the Users list is shown', { params: { email: unique(person.email) } });

      // Then: not in the Users list, and not among the holders of the profile they held. Not "Invitations & imports":
      // it lists every run's invitations, and no trace has shown it a search, so it cannot be read in part.
      expect(await userRow(agent, person.email)).toBeUndefined();
      await agent.act('open "Access profiles" from the left navigation, open the access profile {profile} and stop when the people who hold it are shown', { params: { profile: unique(profile) } });
      const holders = (await namesShown(agent, 'the name and the email of every person who holds this access profile')).join(' ');
      expect(holders).not.toContain(person.email);
      expect(holders).not.toContain(person.name);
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

  // Time limit: a disable, two searches, the bulk delete and its results in the background.
  test('a bulk delete with an active person reports an outcome for each person and deletes both', {
    ...knownBug('27 Nov 2026: after "Delete" in "Delete 2 users" (the word delete typed), the dialog stays as it is with Cancel and Delete disabled; no progress, per-person outcome or error appears in the 30 s waitFor allows (run 3), nor in the 6 s of run 2', 'EX-IAM-12.1', 'SIT-IAM-07', 'P1'),
    retries: 0,
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const [a, b] = [poolUser('bulk-a'), poolUser('bulk-b')];
    const both = a.email.slice(0, a.email.indexOf('bulk-a') + 'bulk-'.length); // matches bulk-a and bulk-b only
    await openPage({ app, browser, screen }, '/');

    // Given: one disabled, one still active
    await userRow(agent, b.email);
    await agent.act('disable this person, {email}, confirm the disable, and stop when the confirmation has closed', { params: { email: unique(b.email) } });

    // The list shows these two people and nobody else before anything is selected: code decides who may be deleted
    expect((await emailsListed(agent, both)).sort()).toEqual([a.email, b.email].sort());

    // When
    // The step ends at the press: on 27 Nov 2026 a step that also waited for the outcome gave up about six
    // seconds after it, with the confirmation still busy. Waiting for the outcome is waitFor's.
    await agent.act('on the Users list now shown, select the two people it lists, {a} and {b}, and nobody else; delete them together, typing delete where the confirmation asks for it, and press its delete button once. Stop as soon as that button has been pressed', {
      params: { a: unique(a.email), b: unique(b.email) },
    });
    // "deleted in the background": a background job is given 120 s, the bound the import's job has in
    // provisioning.e2e.ts. The bound is listed for the brief's author; it is not a retry.
    await agent.waitFor('the results of the delete show a finished outcome for each of the two people; none of them is still running or queued', { timeout: 120_000 });

    // Then: each row has its own outcome
    const outcomes = (await namesShown(agent, 'one entry for every row of the results of this delete: the person and their outcome as written')).join('\n');
    for (const person of [a, b]) {
      expect(outcomes.includes(person.name) || outcomes.includes(person.email), `a row for ${person.email}`).toBe(true);
    }
    await agent.assert('the results give each of the two people their own outcome, and both outcomes say the person was deleted');

    // Then: both are gone
    await agent.act('close the results and stop when the Users list is shown');
    expect(await emailsListed(agent, both)).toEqual([]);
  });

  describe('service-account owner guard', { tags: ['BEH-IAM-14', 'SIT-IAM-09', 'P1'] }, () => {
    /**
     * The owner tries to be switched off with an active service account of their own. Nothing is confirmed, so
     * a missing guard leaves a confirmation nobody presses, and 'sa-owner' stays Active for the other tests.
     */
    /** Given: `owner` owns the active service account `account`, as the Service accounts list shows (code compares). */
    async function ownsBot(agent: Agent, owner: { name: string }, account: string) {
      await agent.act(CREATE_BOT, { params: { account: unique(account), owner: unique(owner.name) } });
      await agent.waitFor('the form that creates a service account has closed and the Service accounts list is shown');
      // Only this account's row: the whole list (every run's accounts until the sweep) was cut off when read (run 7).
      await agent.act('empty the "Search accounts" box of the Service accounts list, type exactly {account} into it, and stop when the list shows the result of that search', { params: { account: unique(account) } });
      await agent.waitFor('the Service accounts list has finished loading the result of the search; it does not say it is loading');
      const { accounts } = await agent.extract('every service account the Service accounts list now shows: its name and its owner, each exactly as written; an empty list when none is shown', { schema: ACCOUNTS });
      expect(accounts.find((a) => a.name === account)?.owner, 'created, and owned by this run\'s person').toContain(owner.name);
    }

    async function ownerGuard(agent: Agent, action: 'disable' | 'delete') {
      const verb = `${action.slice(0, -1)}ing`;
      const label = `${action}d`;
      const owner = poolUser('sa-owner');
      const account = data.name(`owner-bot-${label}`);
      await ownsBot(agent, owner, account);

      // When: the admin tries
      await agent.act(`open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, start ${verb} that person and stop at whatever the screen shows next. Confirm nothing, type nothing and press nothing in what opens`, { params: { email: unique(owner.email) } });
      const message = await readMessage(agent);

      // Then: stopped, and the message names the account to resolve first
      expect(message).toContain(account);
      // Only the refusal: on 27 Nov 2026 "offers no way to go on" was read against its "Go to Service accounts" link.
      await agent.assert(`the app refuses: this person cannot be ${label} because they own an active service account, and nothing shown would ${action} this person`);
      await agent.act(`close what is shown without ${verb} anyone, and stop when the Users list is shown`);
      expect(await userRow(agent, owner.email)).toMatchObject({ status: 'Active' });
    }

    // Time limit: a service account made, then the attempt, the message and the row.
    test('an owner of an active service account cannot be disabled, and is told which account', { timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
      await openPage({ app, browser, screen }, '/');
      await ownerGuard(agent, 'disable');
    });

    test('an owner of an active service account cannot be deleted, and is told which account', { timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
      await openPage({ app, browser, screen }, '/');
      await ownerGuard(agent, 'delete');
    });

    /**
     * "by any path": the bulk disable, confirmed, on a person of this test's own ('sa-owner-bulk'), so that a
     * missing guard disables nobody another test needs. retries 0: a missing guard changes the person one way.
     * The owner list lists only people who hold an access profile directly (iam.setup.e2e.ts, 23 Nov 2026), so the
     * test gives the person one of its own first. Time limit: a profile, a service account, the bulk disable and
     * its outcome in the background (120 s, the bound of the import's job in provisioning.e2e.ts).
     */
    test('an owner of an active service account is not disabled by a bulk disable, and their row says why', {
      retries: 0,
      timeout: 8 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      await openPage({ app, browser, screen }, '/');
      await bulkGuard(agent, poolUser('sa-owner-bulk'), 'disable');
    });

    /**
     * The same on the bulk delete, on a person of this test's own ('sa-owner-bulk-delete'): a missing guard deletes
     * them. The confirmation ("Delete 2 users", `Type "delete" to confirm`, 27 Nov 2026) first shows "Checking the
     * selection…"; a refusal there, before the press, is the guard too.
     */
    test('an owner of an active service account is not deleted by a bulk delete, and their row says why', {
      retries: 0,
      timeout: 8 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      await openPage({ app, browser, screen }, '/');
      await bulkGuard(agent, poolUser('sa-owner-bulk-delete'), 'delete');
    });

    /** An owner of an active service account, selected alone on the Users list and switched off in bulk. */
    async function bulkGuard(agent: Agent, owner: { name: string; email: string }, action: 'disable' | 'delete') {
      const label = `${action}d`;
      const profile = data.name(`bulk-owner-${action}`);

      // Given: in the owner list, and the owner of an active service account
      await agent.act(CREATE_PROFILE, { params: { profile: unique(profile) } });
      await agent.act(`give the access profile {profile} directly to {name}, with no end date. ${ONLY_THIS_PERSON} Give it to nobody else, and stop when that person is listed among the people who hold the profile`, {
        params: { profile: unique(profile), name: unique(owner.name), email: unique(owner.email) },
      });
      await agent.act('close the access profile now shown and stop when the Access profiles list is shown');
      const account = data.name(`owner-bot-bulk-${action}`);
      await ownsBot(agent, owner, account);

      // When: selected alone on the Users list (code checks the list first) and switched off in bulk, confirmed
      expect(await emailsListed(agent, owner.email)).toEqual([owner.email]);
      const confirm = action === 'delete' ? 'type delete where the confirmation asks for it and press its delete button once' : 'confirm the disable once';
      await agent.act(`on the Users list now shown, select the one person it lists, {email}, and nobody else, and ${action} the selection from the bar that appears for selected people. If the confirmation says it is checking the selection, wait until that has finished. If it then says this person cannot be ${label}, stop there and press nothing. Otherwise ${confirm}, and stop as soon as you have done so`, { params: { email: unique(owner.email) } });
      await agent.waitFor(`either the confirmation says {email} cannot be ${label}, or the result shows a finished outcome for {email} that is not still running or queued`, { params: { email: unique(owner.email) }, timeout: 120_000 });

      // Then: what is shown names this person and the account to resolve first (the admin "is told which ones"),
      // says why, and the person is still Active
      const shown = (await namesShown(agent, `every heading, sentence, list item and row of the confirmation or the result of this ${action} now shown`)).join('\n');
      expect(shown.includes(owner.name) || shown.includes(owner.email), `${owner.email} is named`).toBe(true);
      expect(shown, 'the service account to resolve first is named').toContain(account);
      await agent.assert(`what is shown says this person was not, or cannot be, ${label} because they own an active service account`);
      await agent.act(`close what is shown without ${action === 'delete' ? 'deleting' : 'disabling'} anyone, and stop when the Users list is shown`);
      expect(await userRow(agent, owner.email)).toMatchObject({ status: 'Active' });
    }
  });

  // The person's account ends tomorrow: one way, so retries 0. The pool is made again in every run.
  test('an account given an end date of tomorrow shows that it is expiring', {
    tags: ['SIT-IAM-08', 'BEH-IAM-15', 'P1'],
    retries: 0,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('end-date');
    const tomorrow = daysFromNow(1);
    const date = shortDate(tomorrow); // "28 Nov 2026", as "Access until" shows it
    await openPage({ app, browser, screen }, '/');

    // When: the admin gives the whole account an end date. The picker's words are those of the 27 Nov 2026 traces:
    // its calendar opens on the month of the default end (30 days on), and a step that looked only at that month
    // picked another day. The step ends at the save: a step that also judged the saved profile read it too early.
    await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and press "Edit". Turn on "Set an account expiry", choose "Custom" and open "End date". The calendar opens on a later month: go back with "Previous month" until it shows {month}, choose the day {day} and press "Apply". Change nothing else, press the button that saves, and stop as soon as you have pressed it', {
      params: {
        email: unique(person.email),
        month: unique(tomorrow.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })),
        day: unique(tomorrow.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })),
      },
    });
    await agent.waitFor('the profile shows the person\'s details again, not the edit form');

    // Then: the end date as given ("Access until", 27 Nov 2026: "Access ends 28 Nov 2026, 23:59"), and that it is expiring
    const { end } = await agent.extract('the text of the "Access until" line in the profile\'s user details, exactly as written; empty when there is none', { schema: z.object({ end: z.string() }) });
    expect(end).toContain(date);
    await agent.assert('the profile shows that this person\'s account is expiring');
  });

  describe('assignment end dates', { tags: ['SIT-IAM-08', 'P1'] }, () => {
    test('an assignment ending tomorrow shows that it is expiring', { tags: ['BEH-IAM-15'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const holder = poolUser('shared');
      const profile = data.name('expiring');
      await openPage({ app, browser, screen }, '/');
      await agent.act(CREATE_PROFILE, { params: { profile: unique(profile) } });

      await agent.act(`give the access profile {profile} directly to {name} with the end date {date}. ${ONLY_THIS_PERSON} Give it to nobody else, and stop when that person is listed among the people who hold the profile`, {
        params: { profile: unique(profile), name: unique(holder.name), email: unique(holder.email), date: unique(shortDate(daysFromNow(1))) },
      });

      // Exactly this person: a new profile, given to one person (27 Nov 2026: an earlier run's "E2E shared-…" was picked once)
      expect(await namesShown(agent, 'the name of every person who holds this access profile directly')).toEqual([holder.name]);
      await agent.assert('the row of {name} among the holders of this profile shows that it is expiring', { params: { name: unique(holder.name) } });
    });
  });
});
