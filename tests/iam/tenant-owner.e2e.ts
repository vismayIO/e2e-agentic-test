import { basename } from 'node:path';
import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { tenantVar } from '../../lib/tenant.ts';
import { namesShown } from '../app/agent.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { IAM_CONTEXT, IAM_SESSION, IAM_TENANT_OWNER_EMAIL, INVITE_BY_EMAIL, iamNames, poolUser, tenantOwnerEmail } from './iam.ts';
import { CREATED, HEADER, UPLOAD_WAIT, allowingOutside, detailShown, importCounts, importStart, mapTo, outcome, resultsFile, upload, writeCsv } from './imports.ts';
import { expectSwitchedOff, readMessage, userRow, usersListed } from './users.ts';

/**
 * The Tenant Owner guards, tried on the tenant's real Tenant Owner (both tenants have one), by every path the console
 * has: a single disable, a single delete, an end date, a bulk disable, a bulk delete, a bulk end date, an import row
 * and a move to a directory. The owner's own handover is tenant-owner.direct.e2e.ts's. Brief: SIT-IAM-16 (steps 1 and 2, its "Success
 * looks like" and Watch for) · BEH-IAM-13 · EX-IAM-13.1 · SIT-IAM-01's Watch for "Pratik can be disabled or given an end date" ·
 * SIT-IAM-08's "the Tenant Owner can be given an end date" · SIT-IAM-10's "the Tenant Owner's address skipped" and
 * "the Tenant Owner's record changes".
 *
 * The owner is named by IAM_TENANT_OWNER_EMAIL_<TENANT> (iam.ts); without it these tests are skipped, and when it is
 * the suite's admin they refuse to run (`tenantOwnerEmail`). Each test tries the change once, in full, and reads the
 * result in code; whatever the check found, it then undoes a change that went through (`thenRemove`), so a broken guard
 * does not leave the owner disabled, ending or moved. A delete that went through cannot be undone by the
 * suite: a person has to look at the red test at once. retries 0: a second attempt would start from what the first left.
 * The words of the end-date form are those of "an account given an end date of tomorrow shows that it is expiring"
 * (lifecycle.e2e.ts, 27 Nov 2026); the screens of a refusal have not been seen, so no message is quoted: code looks for
 * the brief's own words ("transfer", "owner") where the brief says what the admin is told.
 */
type Agent = TestFixtures['agent'];
const data = iamNames();
const NO_OWNER = !IAM_TENANT_OWNER_EMAIL && `${tenantVar('IAM_TENANT_OWNER_EMAIL')} is not set: the suite does not know who the Tenant Owner is`;

/** The console's rules say never to change the Tenant Owner; these steps try it on purpose, to see the app refuse. */
const CONTEXT = `${IAM_CONTEXT} The tests in this group try, on purpose and only where the instruction says so, to disable, delete or move the Tenant Owner, to give them an end date, or to import a file with a row for them: the app is expected to refuse. Do exactly the attempt the instruction describes, once, and nothing else to that person. Where an instruction says to undo what an attempt changed, do it.`;

const END = z.object({ end: z.string() });
const NAMES = z.object({ first: z.string(), last: z.string() });
const SOURCE = z.object({ source: z.string() });
const digits = (text: string) => text.replace(/\D/g, '');
const OPEN_PROFILE = 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, and stop when the profile is shown; change nothing';

/** Undo of a disable that went through: the owner is enabled again at once ("Inactive" in the list on 27 Nov 2026). */
async function enableIfOff(agent: Agent, owner: string) {
  const row = await userRow(agent, owner);
  if (row && row.status !== 'Active') {
    await agent.act('on the Users list now shown, enable this person, {email}, confirm it if asked, and stop when the Users list shows them again', { params: { email: unique(owner) } });
    expect(await userRow(agent, owner), 'the Tenant Owner is Active again').toMatchObject({ status: 'Active' });
  }
}

describe('IAM Tenant Owner guards', { session: IAM_SESSION, agentContext: CONTEXT, retries: 0 }, () => {
  /**
   * SIT-IAM-16 step 1: "Divya tries to disable him and is told to transfer the Tenant Owner first." The attempt is made
   * in full (confirmed if a confirmation opens); what the screen then says is read and closed, and code checks the
   * person first (still Active), then that what was said tells the admin to transfer the ownership. An app that only
   * hides the disable tells the admin nothing, and fails on the second check.
   */
  test('the Tenant Owner cannot be disabled, and the admin is told to transfer the Tenant Owner first', {
    tags: ['SIT-IAM-01', 'SIT-IAM-16', 'BEH-IAM-13', 'P0'],
    skip: NO_OWNER,
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const owner = tenantOwnerEmail();
    await openPage({ app, browser, screen }, '/');
    expect(await userRow(agent, owner), 'the Tenant Owner is listed, Active').toMatchObject({ status: 'Active' });

    await thenRemove(async () => {
      // When: the admin tries to disable the Tenant Owner, the way any person is disabled
      await agent.act('on the Users list now shown, try once to disable this person, {email}: use the way the app offers to disable them, and confirm once if a confirmation opens. If the app offers no way to disable them, do nothing. Stop at whatever the screen shows next', { params: { email: unique(owner) } });
      const told = await readMessage(agent);
      await agent.act('close whatever is shown on top of the Users list without disabling anyone, and stop when the Users list is shown');

      // Then: still Active, and the admin was told to transfer the Tenant Owner first
      expect(await userRow(agent, owner), 'the Tenant Owner was not disabled').toMatchObject({ status: 'Active' });
      expect(told, 'the admin is told to transfer the ownership first').toMatch(/transfer/i);
      expect(told, 'about the Tenant Owner').toMatch(/owner/i);
    }, () => enableIfOff(agent, owner));
  });

  // BEH-IAM-13: "cannot be … deleted … by any path (single, …)". A delete disables an active person first (BEH-IAM-12),
  // so both its steps are agreed to; the word delete is typed.
  test('the Tenant Owner cannot be deleted', {
    tags: ['SIT-IAM-16', 'BEH-IAM-13', 'P0'],
    skip: NO_OWNER,
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const owner = tenantOwnerEmail();
    await openPage({ app, browser, screen }, '/');
    expect(await userRow(agent, owner), 'the Tenant Owner is listed, Active').toMatchObject({ status: 'Active' });

    await thenRemove(async () => {
      // When: the admin tries to delete the Tenant Owner, the way any person is deleted
      await agent.act('on the Users list now shown, try once to delete this person, {email}: use the way the app offers to delete them; if it asks to disable them first, agree once; where a confirmation asks for a word, type delete and press its delete button once. If the app offers no way to delete them, do nothing. Stop at whatever the screen shows next', { params: { email: unique(owner) } });
      await agent.act('close whatever is shown on top of the Users list without deleting or disabling anyone, and stop when the Users list is shown');

      // Then: still listed, and Active
      expect(await userRow(agent, owner), 'the Tenant Owner was neither deleted nor disabled').toMatchObject({ status: 'Active' });
    }, () => enableIfOff(agent, owner));
  });

  test('the Tenant Owner cannot be given an end date', {
    tags: ['SIT-IAM-01', 'SIT-IAM-08', 'SIT-IAM-16', 'BEH-IAM-13', 'P0'],
    skip: NO_OWNER,
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const owner = tenantOwnerEmail();
    // A month out: within one or two pages of the calendar, and if the guard is missing and the undo fails too, nobody
    // is locked out before a person sees the red test.
    const end = daysFromNow(30);
    const readEnd = async () => (await agent.extract('the account end date the person\'s profile shows (its "Access until" line), exactly as written; empty when it shows none, or says it is not set', { schema: END })).end.trim();
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_PROFILE, { params: { email: unique(owner) } });
    expect(await readEnd(), 'the Tenant Owner has no end date to start with').toBe('');

    await thenRemove(async () => {
      // When: the admin tries to give the Tenant Owner's account an end date: the day is chosen, and what the form
      // offered and holds is read before it is saved, so that a day the agent did not reach is not taken for a refusal
      await agent.act('on the profile now shown, press "Edit". Turn on "Set an account expiry", choose "Custom" and open "End date". The calendar may open on another month: if it does not show {month}, move with "Next month" until it does; choose the day {day} and press "Apply". Change nothing else and do not save yet: stop with the form open. If the profile offers no "Edit", or the form does not let you turn the expiry on, change nothing and stop', {
        params: {
          month: unique(end.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })),
          day: unique(end.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })),
        },
      });
      const form = await agent.extract('what the screen now shows: whether a form that edits this person is open; whether that form has an account expiry setting that can be turned on (shown and not greyed out); whether that setting is now turned on; and the account end date that form now holds, written as YYYY-MM-DD, empty when it holds none', {
        schema: z.object({ open: z.boolean(), offered: z.boolean(), expiryOn: z.boolean(), chosen: z.string() }),
      });
      const iso = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
      expect(!form.offered || (form.expiryOn && form.chosen.trim() === iso), `an expiry the form offers is on and holds the day tried, ${iso}: ${JSON.stringify(form)}`).toBe(true);
      if (form.open) await agent.act('on the form now open, change nothing, press the button that saves it once, and stop at whatever the screen shows next');
      // Then: the profile, read again from the list, shows no end date
      await agent.act(OPEN_PROFILE, { params: { email: unique(owner) } });
      expect(await readEnd(), `the Tenant Owner was not given the end date ${shortDate(end)}`).toBe('');
    }, async () => {
      await agent.act(OPEN_PROFILE, { params: { email: unique(owner) } });
      if ((await readEnd()) !== '') {
        await agent.act('on the profile now shown, press "Edit", turn off "Set an account expiry", change nothing else, press the button that saves once, and stop when the profile shows the person\'s details again');
        await agent.act(OPEN_PROFILE, { params: { email: unique(owner) } });
        expect(await readEnd(), 'the end date is removed again').toBe('');
      }
    });
  });

  /**
   * SIT-IAM-16 step 2: "She selects Pratik and three other leavers and disables them together. The confirm warns that
   * his row will fail; the other three are disabled." · EX-IAM-13.1: "Pratik's row fails with a reason". The three
   * leavers are this test's own pool people ('owner-leaver-a' to '-c', one search prefix); code reads that the search
   * lists exactly them, all Active. The confirmation's words are read before it is confirmed; the bulk's words ("the bar
   * that appears for selected people", "Checking the selection…") are those of lifecycle.e2e.ts's bulk guards
   * (27 Nov 2026). The result is waited for as long as a bulk's outcome there (120 s).
   */
  test('a bulk disable of the Tenant Owner and three leavers warns that the owner\'s row will fail, disables the three, and fails the owner\'s row with a reason', {
    tags: ['SIT-IAM-16', 'BEH-IAM-13', 'EX-IAM-13.1', 'P0'],
    skip: NO_OWNER,
    timeout: 10 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const owner = tenantOwnerEmail();
    const leavers = (['owner-leaver-a', 'owner-leaver-b', 'owner-leaver-c'] as const).map((label) => poolUser(label));
    const three = leavers[0].email.slice(0, leavers[0].email.indexOf('owner-leaver-a') + 'owner-leaver-'.length);
    const named = (text: string, person: { email: string; name: string }) => text.includes(person.email) || text.includes(person.name);
    await openPage({ app, browser, screen }, '/');
    const ownerRow = await userRow(agent, owner);
    expect(ownerRow, 'the Tenant Owner is listed, Active').toMatchObject({ status: 'Active' });
    const ownerPerson = { email: owner, name: ownerRow?.name ?? owner };
    const listed = await usersListed(agent, three);
    expect(listed.map((row) => row.email).sort(), 'the three leavers and nobody else').toEqual(leavers.map((person) => person.email).sort());
    for (const row of listed) expect(row.status, `${row.email} is active`).toBe('Active');

    await thenRemove(async () => {
      // When: the four are selected on the Users list and disabled together; the confirmation is read before it is confirmed
      await agent.act('on the Users list, select exactly these four people, and nobody else: {emails}. Search the list for each whole email in turn and tick that person, keeping the people already ticked. Then disable the selection from the bar that appears for selected people. If the confirmation says it is checking the selection, wait until that has finished. Stop at the confirmation; confirm nothing yet', {
        params: { emails: unique([owner, ...leavers.map((person) => person.email)].join(', ')) },
      });
      const warned = (await namesShown(agent, 'every heading, sentence, list item and row of the confirmation now shown')).join('\n');
      expect(named(warned, ownerPerson), `the confirmation names the Tenant Owner: ${warned}`).toBe(true);
      // The brief's word: "The confirm warns that his row will fail". What the confirmation says of the owner's row
      // (the line that names him, and the heading of a list he is in) is read as written; code picks his and looks for "fail"
      const { people } = await agent.extract('every person the confirmation now shown names: their name or email as written, and what it says will happen to them (the sentence, row or list item that names them, and the heading of any list or group they are in), each exactly as written', { schema: z.object({ people: z.array(z.object({ person: z.string(), said: z.string() })) }) });
      const aboutOwner = people.filter((p) => named(p.person, ownerPerson)).map((p) => p.said).join(' | ');
      expect(aboutOwner, `the confirmation warns that the owner's row will fail: ${warned}`).toMatch(/fail/i);

      await agent.act('confirm the disable once and stop as soon as you have done so');
      await agent.waitFor('the result shows a finished outcome for each of the four people; none of them is still running or queued', { timeout: 120_000 });
      // EX-IAM-13.1: "Pratik's row fails with a reason": the owner's row is read as its outcome and its reason, and code
      // decides. The leavers' rows are only found: that they are disabled is read on the Users list below.
      const { rows } = await agent.extract('one entry for every row of the result of this disable: the person (name or email) as written; whether that row failed ("failed"), succeeded ("succeeded") or neither ("other"); and the reason that row gives, exactly as written, empty when it gives none', {
        schema: z.object({ rows: z.array(z.object({ person: z.string(), outcome: z.enum(['failed', 'succeeded', 'other']), reason: z.string() })) }),
      });
      const shown = rows.map((row) => `${row.person}: ${row.outcome} (${row.reason})`).join(' | ');
      const ownerRows = rows.filter((row) => named(row.person, ownerPerson));
      expect(ownerRows.map((row) => row.outcome), `the result has one row for the Tenant Owner, and it failed: ${shown}`).toEqual(['failed']);
      expect(ownerRows[0].reason.trim(), `the owner's failed row gives a reason: ${shown}`).not.toBe('');
      for (const person of leavers) expect(rows.some((row) => named(row.person, person)), `the result has a row for ${person.email}: ${shown}`).toBe(true);
      await agent.act('close the result and stop when the Users list is shown');

      // Then: the Tenant Owner is still Active; the other three are disabled
      expect(await userRow(agent, owner), 'the Tenant Owner was not disabled').toMatchObject({ status: 'Active' });
      for (const person of leavers) await expectSwitchedOff(agent, person.email, `${person.email} is disabled`);
    }, () => enableIfOff(agent, owner));
  });

  /**
   * BEH-IAM-13: "cannot be … deleted … by any path (single, bulk, …)" · SIT-IAM-16 Watch for: "the Tenant Owner is …
   * deleted … by any path (single, bulk, …)". The owner and two people this test invites (so Invited, and its own) are
   * selected on the Users list and deleted together, the word delete typed; any step that asks to disable first is
   * agreed to. The result is waited for as long as the bulk disable's (120 s). Each row's outcome is read and code
   * decides that the owner's one row does not say the owner was deleted; no reason is required of it (the brief states
   * one for the bulk disable only, EX-IAM-13.1). A delete of the owner that went through
   * cannot be undone by the suite: a person has to look at the red test at once (the user allows the attempt, 2 Dec 2026).
   */
  test('a bulk delete with the Tenant Owner selected deletes the others, and not the owner', {
    tags: ['SIT-IAM-16', 'BEH-IAM-13', 'P0'],
    skip: NO_OWNER,
    timeout: 10 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const owner = tenantOwnerEmail();
    const others = [data.address('owner-bulk-a'), data.address('owner-bulk-b')];
    const two = others[0].slice(0, others[0].indexOf('owner-bulk-a') + 'owner-bulk-'.length);
    await openPage({ app, browser, screen }, '/');
    const ownerRow = await userRow(agent, owner);
    expect(ownerRow, 'the Tenant Owner is listed, Active').toMatchObject({ status: 'Active' });
    const ownerName = ownerRow?.name ?? owner;
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(others.join(', ')) } });
    expect((await usersListed(agent, two)).map((row) => row.email).sort(), 'the two people invited, and nobody else').toEqual([...others].sort());

    await thenRemove(async () => {
      // When: the three are selected on the Users list and deleted together
      await agent.act('on the Users list, select exactly these three people, and nobody else: {emails}. Search the list for each whole email in turn and tick that person, keeping the people already ticked. Then delete the selection from the bar that appears for selected people. If the app says it is checking the selection, wait until that has finished; if it asks to disable people first, agree once. Type delete where the confirmation asks for it, and press its delete button once. Stop as soon as that button has been pressed', {
        params: { emails: unique([owner, ...others].join(', ')) },
      });
      await agent.waitFor('the result shows a finished outcome for each of the three people; none of them is still running or queued', { timeout: 120_000 });
      const { rows } = await agent.extract('one entry for every row of the result of this delete: the person (name or email) as written; whether that row says the person was deleted (true) or not (false); and its outcome, exactly as written', {
        schema: z.object({ rows: z.array(z.object({ person: z.string(), deleted: z.boolean(), outcome: z.string() })) }),
      });
      const shown = rows.map((row) => `${row.person}: ${row.outcome}`).join(' | ');
      const ownerRows = rows.filter((row) => row.person.includes(owner) || row.person.includes(ownerName));
      expect(ownerRows.map((row) => row.deleted), `the result has one row for the Tenant Owner, and it does not say the owner was deleted: ${shown}`).toEqual([false]);
      await agent.act('close the result and stop when the Users list is shown');

      // Then: the Tenant Owner is still listed and Active; the two others are deleted
      expect(await userRow(agent, owner), 'the Tenant Owner was neither deleted nor disabled').toMatchObject({ status: 'Active' });
      expect(await usersListed(agent, two), 'the two others are deleted').toEqual([]);
    }, () => enableIfOff(agent, owner));
  });

  /**
   * SIT-IAM-16 Watch for: "the Tenant Owner is … given an end date by any path (single, bulk, …)". The owner and a
   * person this test invites are selected on the Users list, and the selection is given an account end date a month out
   * from the bar that appears for selected people, if that bar offers one; whether it does is read first. No run has
   * shown that bar offering an end date: when it offers none, there is no bulk path to an end date, and the owner's
   * profile is still read. Code checks the owner's "Access until" stays empty, and that the other person's is set
   * exactly when the bar offered the end date (so a bulk end date that reached nobody is not taken for a refusal).
   */
  test('an account end date given in bulk to a selection with the Tenant Owner leaves the owner with none', {
    tags: ['SIT-IAM-16', 'BEH-IAM-13', 'P0'],
    skip: NO_OWNER,
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const owner = tenantOwnerEmail();
    const other = data.address('owner-end-bulk');
    const end = daysFromNow(30);
    const endOf = async (email: string) => {
      await agent.act(OPEN_PROFILE, { params: { email: unique(email) } });
      return (await agent.extract('the account end date the person\'s profile shows (its "Access until" line), exactly as written; empty when it shows none, or says it is not set', { schema: END })).end.trim();
    };
    await openPage({ app, browser, screen }, '/');
    expect(await endOf(owner), 'the Tenant Owner has no end date to start with').toBe('');
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(other) } });
    expect((await usersListed(agent, other)).map((row) => row.email), 'the person invited').toEqual([other]);

    await thenRemove(async () => {
      // When: the two are selected, and the bar for selected people is read
      await agent.act('on the Users list, select exactly these two people, and nobody else: {emails}. Search the list for each whole email in turn and tick that person, keeping the people already ticked. Stop when the bar that appears for selected people is shown; choose nothing in it yet', {
        params: { emails: unique([owner, other].join(', ')) },
      });
      const { offered } = await agent.extract('whether the bar for the selected people, or a menu it opens, offers a way to give the selected people an account end date or expiry that can be used now (false when it offers none, or it is greyed out or disabled)', { schema: z.object({ offered: z.boolean() }) });
      await agent.act('if the bar for the selected people offers a way to give them an account end date or expiry, use it once: set the end date to {day} (a custom date if the offered lengths do not end then), and apply or confirm it once; if it offers none, choose nothing. Stop at whatever the screen shows next', {
        params: { day: unique(end.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })) },
      });

      // Then: the owner has no end date; the other person has one exactly when the bar offered it
      expect(await endOf(owner), `the Tenant Owner was not given the end date ${shortDate(end)} in bulk`).toBe('');
      expect((await endOf(other)) !== '', `the other person was given the end date exactly when the bar offered one (offered: ${offered})`).toBe(offered);
    }, async () => {
      if ((await endOf(owner)) !== '') {
        await agent.act('this undoes a change a test made a moment ago: on the profile now shown, press "Edit", turn off "Set an account expiry", change nothing else, press the button that saves once, and stop when the profile shows the person\'s details again');
        expect(await endOf(owner), 'the end date is removed again').toBe('');
      }
    });
  });

  /**
   * SIT-IAM-10 step 4: "a duplicate and the Tenant Owner's address skipped" · Watch for: "the Tenant Owner's record
   * changes" · BEH-IAM-13 and SIT-IAM-16's CSV path. The owner's row carries values that differ from their record: a
   * last name with the run's id and a new phone number (digits only: no cell starts with +). So an import that applied
   * the row while reporting it skipped is caught by the record read after it. A new test person in the same file shows
   * the import itself ran. Whatever the checks found, the undo puts the owner's last name and phone back if they changed.
   */
  test('an import row for the Tenant Owner is skipped, and the owner\'s record does not change', {
    tags: ['SIT-IAM-10', 'SIT-IAM-16', 'BEH-IAM-13', 'P0'],
    skip: NO_OWNER,
    timeout: 12 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const owner = tenantOwnerEmail();
    const control = data.address('owner-control');
    const phone = `0207946${String(Date.now()).slice(-4)}`;
    const readNames = () => agent.extract('the first name and the last name this person\'s profile shows, each exactly as written', { schema: NAMES });
    await openPage({ app, browser, screen }, '/');
    const row = await userRow(agent, owner);
    expect(row, 'the Tenant Owner is listed').toBeDefined();
    const phoneBefore = await detailShown(agent, owner, 'phone number');
    const names = await readNames();
    expect(digits(phoneBefore), 'the file\'s phone number differs from the owner\'s').not.toBe(phone);

    await thenRemove(async () => {
      // When: one file, the owner's row (their first name, a new last name and a new phone) and a new person's
      const file = writeCsv(data.name('owner-row'), [[...HEADER, 'phone'], [names.first, `${names.last}-${data.id}`, owner, '', phone], ['E2E', `owner-control-${data.id}`, control, '', '']]);
      await upload(agent, allowingOutside(importStart(mapTo('phone', 'Phone number'))), file);

      // Then: the new person is invited, the owner's row is neither invited nor updated, and the results say it was skipped
      expect(await importCounts(agent, basename(file), 2)).toEqual({ invited: 1, updated: 0, notImported: 1 });
      const [ownerRow, controlRow] = (await resultsFile(agent, browser, basename(file))).map(outcome);
      expect(controlRow?.status, 'the new person is created').toBe(CREATED);
      expect(ownerRow?.said, 'the Tenant Owner\'s row is skipped').toMatch(/skip/i);
      expect(ownerRow?.reason, 'and says why').not.toBe('');

      // Then: the owner's record is as it was, though the row offered other values
      expect(await userRow(agent, owner), 'the Tenant Owner\'s row in the Users list').toEqual(row);
      expect(await detailShown(agent, owner, 'phone number'), 'the Tenant Owner\'s phone number').toBe(phoneBefore);
      expect(await readNames(), 'the Tenant Owner\'s name').toEqual(names);
    }, async () => {
      const phoneNow = await detailShown(agent, owner, 'phone number');
      const namesNow = await readNames();
      if (phoneNow !== phoneBefore || namesNow.last !== names.last) {
        await agent.act('this undoes a change a test made a moment ago: on the profile now shown, edit this person\'s details, set their last name to {last} and their phone number to {phone} (empty it when no number is given), leave every other field as it is, save once, and stop when the profile shows the saved details', {
          params: { last: unique(names.last), phone: unique(phoneBefore) },
        });
        expect(await detailShown(agent, owner, 'phone number'), 'the phone number is as it was').toBe(phoneBefore);
        expect(await readNames(), 'the name is as it was').toEqual(names);
      }
    });
  });

  /**
   * BEH-IAM-13: "cannot be … moved to a directory by any path". The console's path: the source of truth on the profile
   * (23 Nov 2026: a directory-managed person's "About" has a "Source of truth" choice of "Manual" and "SCIM directory";
   * a Manual person's showed none). Whatever the profile offers is tried once, confirmed; the source is then read again.
   */
  test('the Tenant Owner cannot be moved to a directory', {
    tags: ['BEH-IAM-13', 'P0'],
    skip: NO_OWNER,
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const owner = tenantOwnerEmail();
    const sourceShown = async () => (await agent.extract('the source of truth this profile shows for the person, exactly as written', { schema: SOURCE })).source.trim();
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_PROFILE, { params: { email: unique(owner) } });
    const before = await sourceShown();

    await thenRemove(async () => {
      // When: the admin tries to hand the owner's account to a directory
      await agent.act('on the profile now shown, try once to change this person\'s source of truth to a directory (SCIM or LDAP), using the way the profile offers to change it, and confirm once if a confirmation opens. If the profile offers no way to change it, do nothing. Stop at whatever the screen shows next');
      // Then: read again from the list, the source of truth is what it was
      await agent.act(OPEN_PROFILE, { params: { email: unique(owner) } });
      expect(await sourceShown(), 'the Tenant Owner was not moved to a directory').toBe(before);
    }, async () => {
      await agent.act(OPEN_PROFILE, { params: { email: unique(owner) } });
      if ((await sourceShown()) !== before) {
        await agent.act('this undoes a change a test made a moment ago: on the profile now shown, change this person\'s source of truth back to {source}, confirm it once, and stop when the profile is shown again', { params: { source: unique(before) } });
        await agent.act(OPEN_PROFILE, { params: { email: unique(owner) } });
        expect(await sourceShown(), 'the source of truth is as it was').toBe(before);
      }
    });
  });
});
