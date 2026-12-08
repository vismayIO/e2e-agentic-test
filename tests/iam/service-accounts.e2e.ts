import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { IAM_SESSION, iamNames, poolUser, setupRoles } from './iam.ts';
import {
  AFRESH, DISABLE_KEY, GENERATED, MESSAGE, OPEN_USER, REASSIGN, REOPEN, SA_CONTEXT, accountRow, addKey, create, credentials, details, openAccount,
  expectStoppedFor, revokeKeys, userStatus,
} from './service-accounts.ts';

/**
 * Service accounts: credentials, owner, the owner who leaves, switching off and on, delete. On every tenant: both have
 * service accounts. The owner who leaves inside a client organisation is service-accounts.msp.e2e.ts.
 * Brief: BEH-IAM-23 · BEH-IAM-14 · BEH-IAM-12 · SIT-IAM-09 · SIT-IAM-16
 *
 * Every test creates its own service account, named by `iamNames()` (prefix `iam-e2e-`, so the setup's sweep
 * removes it; deleting an account purges its credentials), and its credentials are named the same way. The owner
 * is one of the setup's OWNERS (iam.ts): the owner picker lists only members who hold access of their own, an access
 * profile on the MSP tenant and a role on the direct one, and the setup gives them that.
 *   - 'shared' owns every account of this file once its test ends.
 *   - 'sa-leaver' belongs to the story of the owner who leaves: owns one account, hands it to 'shared', and is
 *     disabled.
 * The role is the setup's main role (`setupRoles()`, the one permission "Read User"): a new tenant has no "Vendor".
 * The words of the console are in service-accounts.ts.
 *
 * A generated secret is never read into the test. A key that has to be active for what a test checks (the secret
 * shown once, the rotation, the owner who leaves: the brief's bot has "one active key") stays active only for that
 * test, and is revoked at its end.
 */
describe('IAM service accounts', { session: IAM_SESSION, agentContext: SA_CONTEXT }, () => {
  test('a new API key\'s secret is shown once and can never be read back', {
    tags: ['sanity', 'BEH-IAM-23', 'P0'],
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('secret-once');
    const key = data.name('secret-once-key');
    await create({ app, browser, screen, agent }, name, poolUser('shared'));
    await openAccount(agent, name);

    // When: a new API key, up to the result that shows it
    await agent.act('in the drawer of the service account now open, press "Add credential", choose "API key", type {key} as the credential name, press "Generate" once, and stop as soon as you have pressed it', { params: { key: unique(key) } });
    await agent.waitFor(GENERATED);
    await agent.assert('the result shows the newly generated secret');

    // Then: the result closed, the drawer closed and opened again, the ACTIVE key is listed, and neither the screen
    // nor its menu shows the secret. The key is live only for these two checks, then revoked.
    await agent.act('in "Credential created", copy nothing and press "Done", and stop when the drawer lists {key} under "Credentials"', { params: { key: unique(key) } });
    await openAccount(agent, name, REOPEN);
    const listed = (await credentials(agent)).find((credential) => credential.name === key);
    expect(listed?.status, 'the key is listed, as active as when it was made').toBe('Active');
    await agent.act('in the drawer now open, open "Actions for {key}" and stop when the items of that menu are shown; choose none of them', { params: { key: unique(key) } });
    await agent.assert('the menu of {key} is open; none of its items, and nothing else on the screen, shows, reveals or copies the secret of {key}', { params: { key: unique(key) } });
    await agent.act('close the open menu of {key} without choosing anything, and stop when the drawer lists its credentials', { params: { key: unique(key) } });

    await revokeKeys(agent, name, [key]);
  });

  test('a new API key expires within 365 days', {
    tags: ['BEH-IAM-23', 'P0'],
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('max-365');
    const key = data.name('max-365-key');
    await create({ app, browser, screen, agent }, name, poolUser('shared'));
    await openAccount(agent, name);

    // When: an expiry past the limit is asked for, if the form lets one be chosen at all: 400 days on, or, when the form
    // will not take that, the latest it allows. Whatever the form did with it, the key made must expire within 365 days.
    await agent.act('in the drawer of the service account now open, press "Add credential", choose "API key" and type {key} as the credential name. If the form lets you choose when it expires, set its expiry to {late} (400 days from today), typing or picking that date or a number of days; if the form will not take that, choose the latest expiry it allows instead. If the form has no choice of expiry, leave it as it is (on 27 Nov 2026 it had none and said it expires 90 days after generation). Press "Generate" once, and stop as soon as you have pressed it', { params: { key: unique(key), late: unique(shortDate(daysFromNow(400))) } });
    await agent.waitFor(GENERATED);
    await agent.act('in "Credential created", copy nothing and press "Done", and stop when the drawer lists {key} under "Credentials"', { params: { key: unique(key) } });

    // Then, exactly: the row of the active key says "Expires in N days" (27 Nov 2026), and N is at most 365. Read
    // before anything else is done to the key: the text was seen only on active keys. Then the key is revoked.
    const { credentials: listed } = await agent.extract('for every credential listed under "Credentials" in the open drawer: its name exactly as written, and the number N of its "Expires in N days" (null when its row does not say that)', {
      schema: z.object({ credentials: z.array(z.object({ name: z.string(), expiresInDays: z.number().nullable() })) }),
    });
    const days = listed.find((credential) => credential.name === key)?.expiresInDays;
    expect(days, 'the key has an expiry').toBeGreaterThan(0);
    expect(days).toBeLessThanOrEqual(365);

    await revokeKeys(agent, name, [key]);
  });

  test('a rotated key is active beside the old one, and the disabled old key stays on record', {
    tags: ['BEH-IAM-23', 'SIT-IAM-09', 'P0'],
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('rotate');
    const [oldKey, newKey] = [data.name('rotate-old'), data.name('rotate-new')];
    await create({ app, browser, screen, agent }, name, poolUser('shared'));
    await openAccount(agent, name);
    await addKey(agent, oldKey);

    // When: a new key beside the old one
    await addKey(agent, newKey);

    // Then: both are active side by side (Watch for: a key change forces downtime)
    const side = await credentials(agent);
    const status = (listed: typeof side, key: string) => listed.find((credential) => credential.name === key)?.status;
    expect(status(side, newKey), 'the new key is active').toBe('Active');
    expect(status(side, oldKey), 'the old key is still active beside it').toBe('Active');

    // When: the old key is disabled
    await agent.act('in the drawer now open, open "Actions for {old}", choose "Disable credential" for {old} only, not {new}, confirm it if asked, and stop when the drawer lists its credentials again', { params: { old: unique(oldKey), new: unique(newKey) } });

    // Then, in the drawer opened again from the list: the old key is still on record, no longer active; the new one is
    // active (Watch for: a disabled key vanishes from the record)
    await openAccount(agent, name, REOPEN);
    const after = await credentials(agent);
    expect(status(after, newKey), 'the new key is still active').toBe('Active');
    expect(after.find((credential) => credential.name === oldKey), 'the disabled key stays on record').toBeDefined();
    expect(status(after, oldKey), 'the old key is no longer active').not.toBe('Active');
    await agent.assert('{old} is listed as disabled and {new} as active', { params: { old: unique(oldKey), new: unique(newKey) } });

    // Both keys were active on purpose: that is what this test checks
    await revokeKeys(agent, name, [oldKey, newKey]);
  });

  test('revoking a credential is final', {
    tags: ['BEH-IAM-23', 'P0'],
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('revoke');
    const key = data.name('revoke-key');
    await create({ app, browser, screen, agent }, name, poolUser('shared'));
    await openAccount(agent, name);
    await addKey(agent, key);
    expect((await credentials(agent)).find((credential) => credential.name === key)?.status, 'an active key is revoked').toBe('Active');

    // When: revoked, not disabled
    await agent.act('in the drawer now open, open "Actions for {key}", choose "Revoke credential", press "Revoke credential" in the confirmation that follows, and stop when the confirmation has closed and the drawer lists its credentials', { params: { key: unique(key) } });

    // Then, in the drawer opened again ("final"): the key is no longer active, and if it is still listed, nothing
    // offered for it turns it back on. On 27 Nov 2026 a revoked key left the list (runs 3 and 4); the brief asks only
    // that revoking is final, so either is right.
    await openAccount(agent, name, REOPEN);
    const after = (await credentials(agent)).find((credential) => credential.name === key);
    expect(after?.status, 'revoked: no longer active').not.toBe('Active');
    if (after) {
      await agent.act('in the drawer now open, open "Actions for {key}" and stop when the items of that menu are shown; choose none of them', { params: { key: unique(key) } });
      await agent.assert('nothing offered for {key} enables, restores or reactivates it', { params: { key: unique(key) } });
    }
  });

  // The form's words are of 27 Nov 2026 ("Owner*", "Select an owner"). Nothing is created: the form is cancelled.
  test('a service account cannot be created without an owner', {
    tags: ['BEH-IAM-14', 'P1'],
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('no-owner');
    await openPage({ app, browser, screen }, '/');

    // When: a name and a role, and no owner (if the form fills one in by itself, it is taken away)
    await agent.act('from the console\'s first page, open "Service accounts" from the left navigation and press "Create service account". In the form: type {name} as the service account name exactly as given. Open the roles list ("You can select more than one…"), tap {role} exactly once and close that list with Escape. Leave the owner empty: if the owner field already shows a person, open the owner list and tap that same person once to take the choice away, then close the list with Escape. Do not press "Create service account". Stop when the owner field shows no owner', { params: { name: unique(name), role: unique(setupRoles().main) } });

    // Then: with no owner chosen, the form cannot be sent
    const { canCreate, ownerChosen } = await agent.extract('from the "Create service account" form now open: whether its "Create service account" button can be pressed now, and whether a person is chosen as its owner', {
      schema: z.object({ canCreate: z.boolean(), ownerChosen: z.boolean() }),
    });
    expect(ownerChosen, 'no owner is chosen').toBe(false);
    expect(canCreate, 'no account without an owner').toBe(false);

    // Nothing was made
    await agent.act('press "Cancel" in the "Create service account" form and stop when the form has closed');
    expect(await accountRow(agent, name), 'not created').toBeUndefined();
  });

  test('a new service account has an active person as its owner', {
    tags: ['BEH-IAM-14', 'P1'],
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('owner');
    const owner = poolUser('shared');
    await create({ app, browser, screen, agent }, name, owner);

    // Then: the list shows the person as its owner
    expect(await accountRow(agent, name)).toMatchObject({ name, owner: owner.name });

    // …and that person is a user of the console, Active
    expect(await userStatus(agent, owner.email)).toBe('Active');
  });

  // Time limit: a creation, a key, a refused disable, a reassignment, readings of the account and a disable: more
  // than the 3 minutes a test gets by default (not timed yet).
  // retries 0: it disables 'sa-leaver'; a second attempt would start from a disabled person.
  test('the owner of a service account is disabled only after it is reassigned, and it keeps its keys and roles', {
    tags: ['sanity', 'SIT-IAM-09', 'SIT-IAM-16', 'BEH-IAM-14', 'P1'],
    retries: 0,
    timeout: 9 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('leaver-bot');
    const key = data.name('leaver-bot-key');
    const [leaver, next] = [poolUser('sa-leaver'), poolUser('shared')];
    await create({ app, browser, screen, agent }, name, leaver);
    await openAccount(agent, name);
    await addKey(agent, key);

    await thenRemove(async () => {
      // Given: the bot is a live integration: its one key is active (CFG-IAM-E: "with one active key")
      const before = await details(agent);
      expect(before.owner).toBe(leaver.name);
      expect(before.credentials, 'one active key').toEqual([{ name: key, status: 'Active' }]);
      const status = (await accountRow(agent, name))?.status;

      // When: the admin tries to disable the owner. Nothing in what opens is pressed: on 27 Nov 2026 the step pressed
      // "Got it" in "Reassign service accounts first", and the message was gone before it was read. A missing guard
      // leaves a confirmation nobody presses, and the message check below fails.
      await agent.act(`${OPEN_USER}. In the profile press "More actions", choose "Disable user", and stop at whatever the screen shows next. Confirm nothing, type nothing and press nothing in what opens`, { params: { email: unique(leaver.email) } });

      // Then: stopped, by a message that names the service account (Watch for: Liam is disabled while he owns an active bot)
      await expectStoppedFor(agent, leaver.name, name);
      await agent.act('close what is shown without disabling anyone (with "Got it" where it is offered), and stop when it has closed');
      expect(await userStatus(agent, leaver.email), 'still active').toBe('Active');

      // When: the account goes to another member, from its drawer
      await openAccount(agent, name);
      // No trace has shown where the owner is changed. On 27 Nov 2026 (run 5) the step opened "Edit" ("Edit details")
      // and tapped the roles field, whose chips refused the tap; the owner list was never reached, and the drawer's
      // "More actions" menu was never opened. The step says where to look first and keeps it off the roles.
      await agent.act(REASSIGN, { params: { owner: unique(next.name) } });

      // Then, read afresh from the list: the new owner, and the same roles, the same key still active, the same status
      await openAccount(agent, name, REOPEN);
      expect(await details(agent)).toEqual({ ...before, owner: next.name });
      expect(await accountRow(agent, name)).toMatchObject({ owner: next.name, status });

      // When / Then: the former owner can now be disabled. Read as switched off: the status word "Disabled" is the
      // known bug of lifecycle.e2e.ts, and the Users list read "Inactive" on 27 Nov 2026.
      await agent.act(`${OPEN_USER}. In the profile press "More actions", choose "Disable user", confirm the disable, and stop when the confirmation has closed`, { params: { email: unique(leaver.email) } });
      const after = await userStatus(agent, leaver.email);
      expect(after, 'still listed').toBeDefined();
      expect(after, 'switched off').not.toBe('Active');

      // Then: "no integration stops because a person left": read afresh after the disable, the account is still listed
      // with the status it had, owned by the new owner, with the same roles and the same key still active
      await openAccount(agent, name, AFRESH);
      expect(await details(agent), 'the account is as it was before its former owner left').toEqual({ ...before, owner: next.name });
      expect(await accountRow(agent, name)).toMatchObject({ owner: next.name, status });
    }, () => revokeKeys(agent, name, [key]));
  });

  // Time limit: a creation, a key, readings of the drawer and the list, a switch off and a switch on (not timed yet).
  test('switching a service account off and back on leaves it as it was', {
    tags: ['BEH-IAM-12', 'P1'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('off-on');
    const key = data.name('off-on-key');
    await create({ app, browser, screen, agent }, name, poolUser('shared'));
    await openAccount(agent, name);
    await addKey(agent, key);
    await agent.act(DISABLE_KEY, { params: { key: unique(key) } });
    const before = await details(agent);
    const row = await accountRow(agent, name);

    // When: off, from the list that `accountRow` left open
    await agent.act('in the Service accounts list now shown, open "Row actions" of the row named exactly {name}, switch the account off (disable it), confirm it, and stop when the confirmation has closed', { params: { name: unique(name) } });
    expect((await accountRow(agent, name))?.status, 'switched off').not.toBe(row?.status);

    // When: back on, from the same list
    await agent.act('in the Service accounts list now shown, open "Row actions" of the row named exactly {name}, switch the account back on (enable it), confirm it if asked, and stop when the confirmation has closed', { params: { name: unique(name) } });

    // Then: exactly as before, in the list and in its drawer
    expect(await accountRow(agent, name)).toEqual(row);
    await openAccount(agent, name);
    expect(await details(agent)).toEqual(before);

    await revokeKeys(agent, name, [key]);
  });

  test('deleting a service account needs the typed word delete and is final', {
    tags: ['BEH-IAM-12', 'P1'],
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('delete');
    await create({ app, browser, screen, agent }, name, poolUser('shared'));
    const CAN_DELETE = z.object({ canDelete: z.boolean() });
    const canDelete = async () =>
      (await agent.extract('whether the "Delete account" button of the "Delete service account" confirmation can be pressed now', { schema: CAN_DELETE })).canDelete;

    // When: another word than delete, from the list that `create` left searched for the exact name
    await agent.act('in the Service accounts list now shown, open "Row actions" of the row named exactly {name} and choose "Delete account". In "Type delete to confirm" type the word remove, and stop; do not press "Delete account"', { params: { name: unique(name) } });
    const asked = await agent.extract('from the "Delete service account" confirmation now open: its heading, every sentence and list item below it, and the label of every button and link, each exactly as written', { schema: MESSAGE });
    expect([asked.heading, ...asked.sentences].join(' '), 'the confirmation is for this account').toContain(name);
    expect(await canDelete(), 'the word "remove" does not allow the delete').toBe(false);

    // When: the word delete
    await agent.act('in the "Delete service account" confirmation now open, clear "Type delete to confirm" and type delete there instead, and stop; do not press "Delete account" yet');
    expect(await canDelete(), 'the word "delete" allows it').toBe(true);
    // On 27 Nov 2026 "confirm the delete" was taken as done with the confirmation still open: the button is named.
    await agent.act('in the "Delete service account" confirmation now open, where delete is typed, press "Delete account" once, and stop when that confirmation has closed and the Service accounts list is shown');

    // Then: it is gone
    expect(await accountRow(agent, name), 'no longer listed').toBeUndefined();
  });
});
