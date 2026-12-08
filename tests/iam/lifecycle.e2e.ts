import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { knownBug } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { ADMIN_NAME } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { DISABLED_STATUS, IAM_CONTEXT, IAM_SESSION, iamNames, poolUser, setupRoles } from './iam.ts';
import { emailsListed, expectSwitchedOff, readMessage, userRow, usersListed } from './users.ts';
import { expectDisabledBeforeDeleted, lifecycleEntries, startedAt } from './audit-log.ts';
import { HEADER, UPLOAD_WAIT, allowingOutside, importCounts, importStart, upload, writeCsv } from './imports.ts';

/**
 * Lifecycle and retention on every tenant: disable, bulk delete, the service-account owner guard, an account end date.
 * Brief: SIT-IAM-07 · SIT-IAM-08 · SIT-IAM-09 (owner guard) · BEH-IAM-14 · BEH-IAM-15 · EX-IAM-12.1
 * What gives access on the way (an access profile on the MSP tenant, a role on the direct one) is in
 * lifecycle.msp.e2e.ts and lifecycle.direct.e2e.ts.
 *
 * Pool users: 'disabled' (disable, the row), 'disable-confirm' (the confirmation and who disabled them), 'bulk-a' to
 * 'bulk-e' (bulk delete), 'end-date' (an account end date),
 * 'sa-owner' (the owner guard), 'sa-owner-bulk' and 'sa-owner-bulk-delete' (the owner guard on a bulk disable and a
 * bulk delete, which are confirmed: each person is that test's alone), 'sa-owner-off' (an owner whose service account
 * is switched off, then disabled and deleted), 'sa-owner-csv' (an import row for an owner). The owners are among the setup's OWNERS, so the
 * owner picker offers them. The guard tests only start a disable or a delete and confirm nothing, so a missing guard
 * shows as a confirmation that nobody presses, and the person stays Active.
 * The rest of SIT-IAM-09 (reassign, then disable) is service-accounts.e2e.ts's story on 'sa-leaver', and
 * service-accounts.msp.e2e.ts's in a client organisation of the test's own.
 * retries 0 on every test that changes its pool user: a second attempt would start from the changed person.
 * Not here: what needs time to pass, a directory, teams (lifecycle.msp.e2e.ts), or other modules (coverage.ts).
 */
type Agent = TestFixtures['agent'];

const data = iamNames();

/**
 * Ends at the press of "Create service account": on 27 Nov 2026 a step that also waited for the result judged the
 * form while it was saving (both buttons disabled) and failed itself; the form then closed. Waiting is waitFor's.
 * The owner list ("Search members") shows names only, and found nobody for a whole email (27 Nov 2026, run 5):
 * the owner is picked by their whole name, and code checks the owner the list then shows.
 */
// The form's words are those of the 27 Nov 2026 traces; in run 7 the roles field was left empty and the button stayed disabled.
const CREATE_BOT = 'open "Service accounts" from the left navigation, press "Create service account" and fill its form in this order. Type the name {account}. In the owner field ("Select an owner"), type the whole name {owner} into its search and pick the option with exactly that name: test people of earlier runs have names of the same shape that differ only at the end. Then open the roles field ("You can select more than one…"), type {role} into "Search roles", choose {role} and close that list. Check that the owner field shows {owner} and the roles field shows {role}, press "Create service account" once, and stop as soon as you have pressed it';

const EXPIRES = z.object({ expiring: z.boolean() });
const EXPIRING = 'whether the profile now shown shows that this person\'s account is expiring (a badge, a status or words saying that it ends soon); a line that only shows an end date does not count';

const ACCOUNTS = z.object({ accounts: z.array(z.object({ name: z.string(), owner: z.string() })) });

/** Given: `owner` owns the active service account `account`, as the Service accounts list shows (code compares). */
async function ownsBot(agent: Agent, owner: { name: string }, account: string) {
  await agent.act(CREATE_BOT, { params: { account: unique(account), owner: unique(owner.name), role: unique(setupRoles().main) } });
  await agent.waitFor('the form that creates a service account has closed and the Service accounts list is shown');
  // Only this account's row: the whole list (every run's accounts until the sweep) was cut off when read (run 7).
  await searchAccounts(agent, account);
  const { accounts } = await agent.extract('every service account the Service accounts list now shows: its name and its owner, each exactly as written; an empty list when none is shown', { schema: ACCOUNTS });
  expect(accounts.find((a) => a.name === account)?.owner, 'created, and owned by this run\'s person').toContain(owner.name);
  // "while he owns an active bot": a new account is active; the list shows a status per row (27 Nov 2026)
  await agent.assert('the Service accounts list shows {account} as active, not disabled', { params: { account: unique(account) } });
}

async function searchAccounts(agent: Agent, account: string) {
  await agent.act('open "Service accounts" from the left navigation, empty its "Search accounts" box, type exactly {account} into it, and stop when the list shows the result of that search', { params: { account: unique(account) } });
  await agent.waitFor('the Service accounts list has finished loading the result of the search; it does not say it is loading');
}

describe('IAM lifecycle', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // Only the row: the confirmation's words and who disabled the person (SIT-IAM-15) are checked by the next test,
  // outside this known bug.
  test('an admin-disabled person\'s row reads "Disabled by admin"', {
    ...knownBug('27 Nov 2026: after the admin\'s disable the Users row reads "… Inactive Manual Not set Not set 27 Nov 2026": status "Inactive", nothing about who disabled them, no "Disabled by admin"', 'SIT-IAM-07', 'P1'),
    retries: 0,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('disabled');
    await openPage({ app, browser, screen }, '/');
    expect(await userRow(agent, person.email), 'the setup made this person Active').toMatchObject({ status: 'Active' });

    // When: the admin disables them
    await agent.act('on the Users list now shown, disable this person, {email}, confirm the disable, and stop when the confirmation has closed', { params: { email: unique(person.email) } });

    // Then: the row says the person is Disabled (the brief's word for the state, "Points to note") and who switched them
    // off, in the brief's words. The one place the word is read: the tests that only need a person switched off read
    // that with expectSwitchedOff (users.ts).
    expect(await userRow(agent, person.email), 'the state is called Disabled').toMatchObject({ status: DISABLED_STATUS });
    const row = await namesShown(agent, 'every piece of text in the row of the one person the Users table shows');
    expect(row.join(' ')).toContain('Disabled by admin');
  });

  // SIT-IAM-07: "The confirm says his sessions end now and his teams and assignments are kept" · SIT-IAM-15: "for Daniel
  // it shows an admin did". On every tenant: a direct customer disables people the same way. The person is this
  // test's own; retries 0: a second attempt would start from a disabled person.
  test('the disable confirmation says sessions end and access is kept, and the person shows an admin disabled them', {
    tags: ['SIT-IAM-07', 'SIT-IAM-15', 'BEH-IAM-12', 'P1'],
    retries: 0,
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('disable-confirm');
    await openPage({ app, browser, screen }, '/');
    expect(await userRow(agent, person.email), 'the setup made this person Active').toMatchObject({ status: 'Active' });

    await agent.act('on the Users list now shown, start disabling this person, {email}, and stop at the confirmation that opens; confirm nothing yet', { params: { email: unique(person.email) } });
    await agent.assert('the confirmation says that this person\'s sessions end now, and that their teams and their assignments are kept');
    await agent.act('confirm the disable and stop when the confirmation has closed');
    // Switched off; the state's word is the known bug above's to read
    await expectSwitchedOff(agent, person.email);

    // Left open on "About": on 27 Nov 2026 (run 7) the agent opened the profile and closed it again before the check.
    // SIT-IAM-15: "for Daniel it shows an admin did". A disabled person's "About" has a "Disabled by" line naming who
    // did it (23 Nov 2026: "Disabled by" "Test User", the admin's name; its other forms are "… — its sync switched them
    // off" and "Their organization was offboarded"). Code compares it with the admin's name (APP_ADMIN_NAME_<TENANT>).
    await agent.act('on the Users list now shown, open the profile of {email} and its "About" tab, and stop there with the profile open: do not close it', { params: { email: unique(person.email) } });
    const { by } = await agent.extract('who disabled this person, as the profile\'s "About" tab says it (its "Disabled by" line, or the sentence that says who switched them off), exactly as written; empty when it says nothing about it', { schema: z.object({ by: z.string() }) });
    expect(by, 'the profile names the admin who disabled them').toContain(ADMIN_NAME);
    expect(by, 'not a directory').not.toMatch(/\b(SCIM|LDAP|sync|directory)\b/i);
    await agent.assert('the profile says that this person was disabled by an admin, not by a directory such as SCIM or LDAP');
  });

  /**
   * SIT-IAM-07 step 6 and EX-IAM-12.1: five leavers, two of them still active, deleted together. The three others are
   * switched off by this test first; code reads that the search lists exactly these five, two Active and three not.
   * The five are then selected while the two are still Active, and deleted in one confirmed delete (agreeing to disable
   * the active ones first if the app asks). Before the last press, code reads that the confirmation is for the five, and
   * that its delete stays locked until the word delete is typed (Watch for: "delete works without typing `delete`").
   * Each row's outcome is read person by person and compared in code, and the list then holds none of the five.
   * "Active ones are disabled first": My Organization's audit log, read after the delete, has for each of the two an
   * entry that disables them older than the entry that deletes them (audit-log.ts, lifecycleEntries).
   * "in the background" is not checked: what it must look like to the admin is an open question (clauses-lifecycle.ts).
   * The 120 s for the outcomes are those of the import's job (provisioning.e2e.ts), a wait, not a check.
   * The known bug of 27 Nov 2026 ("Delete 2 users" stuck) was seen with two people selected, not five: it is marked
   * again only once a run of this test shows it.
   */
  test('a bulk delete of five people, two of them still active, disables the active ones first, deletes all five, locked until delete is typed, and reports an outcome for each', {
    tags: ['EX-IAM-12.1', 'SIT-IAM-07', 'P1'],
    retries: 0,
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const leavers = (['bulk-a', 'bulk-b', 'bulk-c', 'bulk-d', 'bulk-e'] as const).map((label) => poolUser(label));
    const [active, disabled] = [leavers.slice(0, 2), leavers.slice(2)];
    const five = leavers[0].email.slice(0, leavers[0].email.indexOf('bulk-a') + 'bulk-'.length); // matches bulk-a to bulk-e only
    const LOCK = z.object({ canDelete: z.boolean() });
    const lock = 'whether the button of this confirmation that would delete the people can be pressed now: false when it is disabled';
    const isLeaver = (text: string) => (person: { name: string; email: string }) => text.toLowerCase().includes(person.email) || text.includes(person.name);
    await openPage({ app, browser, screen }, '/');

    // Given: three switched off, two still active, and these five are all the search lists
    for (const person of disabled) {
      await userRow(agent, person.email);
      await agent.act('disable this person, {email}, confirm the disable, and stop when the confirmation has closed', { params: { email: unique(person.email) } });
    }
    const listed = await usersListed(agent, five);
    expect(listed.map((row) => row.email).sort(), 'the five leavers and nobody else').toEqual(leavers.map((person) => person.email).sort());
    const status = (email: string) => listed.find((row) => row.email === email)?.status;
    for (const person of active) expect(status(person.email), `${person.email} is still active`).toBe('Active');
    for (const person of disabled) expect(status(person.email), `${person.email} is switched off`).not.toBe('Active');
    const since = startedAt();

    // When: the five, two of them still active, are selected and deleted together; the confirmation is read before
    // anything is typed
    await agent.act('on the Users list now shown, select the five people it lists, {emails}, and nobody else, and choose to delete them together. If the app says it is checking the selection, wait until that has finished; if it asks to disable the active people first, agree to it. Stop at the confirmation that asks for a word to be typed, with nothing typed in it: type nothing and press no delete button', {
      params: { emails: unique(leavers.map((person) => person.email).join(', ')) },
    });
    const { count, people } = await agent.extract('how many people this confirmation says it deletes, as a number (null when it states no number); and the name or email of every person it lists, each exactly as written (an empty list when it lists none)', {
      schema: z.object({ count: z.number().nullable(), people: z.array(z.string()) }),
    });
    expect(people.length === 0 ? count : people.length, `the confirmation is for the five: ${count} · ${people.join(', ')}`).toBe(5);
    expect(leavers.filter((person) => people.length > 0 && !people.some((shown) => isLeaver(shown)(person))).map((person) => person.email), 'every person the confirmation lists is one of the five').toEqual([]);
    expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'nothing typed').toBe(false);
    await agent.act('type the word remove where the confirmation asks for a word, and stop there: press no delete button');
    expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'a wrong word').toBe(false);
    // The step ends at the press: on 27 Nov 2026 a step that also waited for the outcome gave up about six seconds
    // after it, with the confirmation still busy. Waiting for the outcome is waitFor's.
    await agent.act('replace the typed word with delete and stop there: press no delete button');
    expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'the word delete').toBe(true);
    await agent.act('press the delete button of this confirmation once, and stop as soon as it has been pressed');

    await agent.waitFor('the delete confirmation has closed');
    await agent.waitFor('the results of the delete show a finished outcome for each of the five people; none of them is still running or queued', { timeout: 120_000 });

    // Then: each row has its own outcome, and every one says the person was deleted
    const { rows } = await agent.extract('every row of the results of this delete: the person it is about (their name or email) and their outcome, each exactly as written', {
      schema: z.object({ rows: z.array(z.object({ person: z.string(), outcome: z.string() })) }),
    });
    expect(rows, `one row per person: ${JSON.stringify(rows)}`).toHaveLength(5);
    for (const person of leavers) {
      const theirs = rows.filter((row) => isLeaver(row.person)(person));
      expect(theirs, `one row for ${person.email}`).toHaveLength(1);
      expect(theirs[0]?.outcome, `${person.email} was deleted`).toMatch(/delet/i);
    }

    // Then: all five are gone
    await agent.act('close the results and stop when the Users list is shown');
    expect(await emailsListed(agent, five)).toEqual([]);

    // Then: each of the two who were active was disabled before they were deleted (the log lists the newest first)
    const log = await lifecycleEntries(agent, since);
    for (const person of active) expectDisabledBeforeDeleted(log, (about) => isLeaver(about)(person), person.email);
  });

  describe('service-account owner guard', { tags: ['BEH-IAM-14', 'SIT-IAM-09', 'P1'] }, () => {
    /**
     * The owner tries to be switched off with an active service account of their own. Nothing is confirmed, so
     * a missing guard leaves a confirmation nobody presses, and 'sa-owner' stays Active for the other tests.
     */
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
     * Time limit: a service account, the bulk disable and its outcome in the background (120 s, the bound of the
     * import's job in provisioning.e2e.ts).
     */
    test('an owner of an active service account is not disabled by a bulk disable, and their row says why', {
      retries: 0,
      timeout: 7 * 60_000,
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
      timeout: 7 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      await openPage({ app, browser, screen }, '/');
      await bulkGuard(agent, poolUser('sa-owner-bulk-delete'), 'delete');
    });

    /**
     * "by any path": an import (BEH-IAM-13 and SIT-IAM-16 name CSV among the paths that disable, delete or end an
     * account). The owner of an active service account ('sa-owner-csv', this test's alone) is a row of a file whose
     * "status" says Disabled; the step maps that column to whatever field the mapping offers for a person's status (the
     * direct tenant's mapping showed none on 1 Dec 2026: then the row can only update them). Whatever the import did
     * with the row, code then reads that the owner is still Active. An end date is not part of it: the brief does not
     * forbid one for such an owner (BEH-IAM-15: "if a guard blocks it, a person hears about it"), and its passing needs
     * time (clauses-lifecycle.ts, OTHER_PATHS). retries 0: a missing guard switches the person off.
     */
    test('an import row that would disable an owner of an active service account leaves them active', {
      retries: 0,
      timeout: 8 * 60_000 + UPLOAD_WAIT,
    }, async ({ app, browser, screen, agent }) => {
      const owner = poolUser('sa-owner-csv');
      const [first, ...rest] = owner.name.split(' ');
      await openPage({ app, browser, screen }, '/');
      await ownsBot(agent, owner, data.name('owner-bot-csv'));

      // When: one file, the owner's row, saying Disabled
      const file = writeCsv(data.name('sa-owner-csv'), [[...HEADER, 'status'], [first, rest.join(' '), owner.email, '', 'Disabled']]);
      await upload(agent, allowingOutside(importStart(', and status to the field the mapping offers for a person\'s status (active, disabled or deleted), if it offers such a field')), file);
      await importCounts(agent, basename(file), 1);

      // Then: the owner is still Active
      expect(await userRow(agent, owner.email), 'the owner of an active service account').toMatchObject({ status: 'Active' });
    });

    /** An owner of an active service account, selected alone on the Users list and switched off in bulk. */
    async function bulkGuard(agent: Agent, owner: { name: string; email: string }, action: 'disable' | 'delete') {
      const label = `${action}d`;

      // Given: the owner of an active service account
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

  /**
   * BEH-IAM-14: "nobody who still owns an active service account can be disabled or deleted … until the admin has
   * reassigned or disabled those accounts". The reassigned case is service-accounts.e2e.ts's story; this is the other
   * one: the owner's only service account is switched off (the words of "switching a service account off and back on
   * leaves it as it was", 27 Nov 2026), and the owner can then be disabled, and then deleted. 'sa-owner-off' is this
   * test's alone (one of the OWNERS, so that the owner picker offers it); the account is swept by its name.
   * retries 0: the person is disabled and deleted.
   */
  test('an owner whose service account is switched off can then be disabled and deleted', {
    tags: ['BEH-IAM-14', 'P1'],
    retries: 0,
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const owner = poolUser('sa-owner-off');
    const account = data.name('owner-bot-off');
    await openPage({ app, browser, screen }, '/');
    await ownsBot(agent, owner, account);
    const STATUS = z.object({ accounts: z.array(z.object({ name: z.string(), status: z.string() })) });
    const accountStatus = async () => (await agent.extract('every service account the Service accounts list now shows: its name and its status, each exactly as written', { schema: STATUS })).accounts.find((a) => a.name === account)?.status;
    const active = await accountStatus();

    // Given: the owner's one service account is switched off
    await agent.act('in the Service accounts list now shown, open "Row actions" of the row named exactly {name}, switch the account off (disable it), confirm it, and stop when the confirmation has closed', { params: { name: unique(account) } });
    await searchAccounts(agent, account);
    expect(await accountStatus(), 'the service account is switched off').not.toBe(active);

    // When / Then: the owner is disabled
    await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, disable this person, confirm the disable, and stop when the confirmation has closed and the Users list is shown', { params: { email: unique(owner.email) } });
    await expectSwitchedOff(agent, owner.email, 'disabled once their only service account is switched off');

    // When / Then: and deleted
    await agent.act('on the Users list now shown, delete this person, {email}: type delete where the confirmation asks for it and press its delete button once. Stop when the delete has finished and the Users list is shown', { params: { email: unique(owner.email) } });
    expect(await userRow(agent, owner.email), 'deleted').toBeUndefined();
  });

  // The person's account ends tomorrow: one way, so retries 0. The pool is made again in every run. "Shows that it is
  // expiring" is read as lifecycle.msp.e2e.ts reads a row's: a line that only shows the end date does not count.
  test('an account given an end date of tomorrow shows that it is expiring', {
    tags: ['SIT-IAM-08', 'BEH-IAM-15', 'P1'],
    retries: 0,
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('end-date');
    const control = poolUser('shared'); // read only: an account with no end date
    const tomorrow = daysFromNow(1);
    const date = shortDate(tomorrow); // "28 Nov 2026", as "Access until" shows it
    await openPage({ app, browser, screen }, '/');

    // When: the admin gives the whole account an end date. The picker's words are those of the 27 Nov 2026 traces:
    // its calendar opens on the month of the default end (30 days on), and a step that looked only at that month
    // picked another day. The step ends at the save: a step that also judged the saved profile read it too early.
    await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and press "Edit". Turn on "Set an account expiry", choose "Custom" and open "End date". The calendar may open on a later month: if it does not show {month}, go back with "Previous month" until it does; choose the day {day} and press "Apply". Change nothing else, press the button that saves, and stop as soon as you have pressed it', {
      params: {
        email: unique(person.email),
        month: unique(tomorrow.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })),
        day: unique(tomorrow.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })),
      },
    });
    await agent.waitFor('the profile shows the person\'s details again, not the edit form');

    // Then: the account ends at the end of the day given ("Access until", 27 Nov 2026: "Access ends 28 Nov 2026, 23:59"; the
    // form says "Access ends within about a minute of the end of that day", 1 Dec 2026): the last minute of that date, or
    // midnight at its close. And the profile shows that it is expiring.
    const { day, time } = await agent.extract('from the "Access until" line in the profile\'s user details: the date, and separately the time of day at which access ends, each exactly as written; empty texts when there is no such line', { schema: z.object({ day: z.string(), time: z.string() }) });
    const on = (d: string) => new RegExp(`(^|\\D)${d}`).test(day); // "3 Dec 2026" is not "13 Dec 2026"
    const lastMinute = /^(23:59(:59)?|11:59(:59)?\s*PM)$/i.test(time.trim()) && on(date);
    const midnightAfter = (/^24:00$/.test(time.trim()) && on(date)) || (/^(00:00|12:00\s*AM)$/i.test(time.trim()) && on(shortDate(daysFromNow(2))));
    expect(lastMinute || midnightAfter, `access ends at the end of ${date}; the profile reads "${day}", "${time}"`).toBe(true);
    const ending = (await agent.extract(EXPIRING, { schema: EXPIRES })).expiring;

    // …and an account with no end date ('shared', read only) does not show it: the mark is the end date's, not the page's
    await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, and stop when the profile is shown with their details; change nothing', { params: { email: unique(control.email) } });
    expect((await agent.extract('the date on the "Access until" line in the profile\'s user details, exactly as written; an empty text when there is no such line or it says the account has no end', { schema: z.object({ day: z.string() }) })).day.trim(), 'the control account has no end date').toBe('');
    const notEnding = (await agent.extract(EXPIRING, { schema: EXPIRES })).expiring;
    expect([{ endsTomorrow: true, expiring: ending }, { endsTomorrow: false, expiring: notEnding }], 'the account ending tomorrow shows that it is expiring; one with no end date does not').toEqual([
      { endsTomorrow: true, expiring: true },
      { endsTomorrow: false, expiring: false },
    ]);
  });
});
