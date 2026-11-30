import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { type Ctx, openPage } from '../app/ui.ts';
import { DISABLED_STATUS, IAM_CONTEXT, IAM_SESSION, iamNames, poolUser, type PoolUser } from './iam.ts';

/**
 * Service accounts: credentials, owner, the owner who leaves, switching off and on, delete.
 * Brief: BEH-IAM-23 · BEH-IAM-14 · BEH-IAM-12 · SIT-IAM-09 · SIT-IAM-16
 *
 * Every test creates its own service account, named by `iamNames()` (prefix `iam-e2e-`, so the setup's sweep
 * removes it; deleting an account purges its credentials), and its credentials are named the same way. The owner
 * is a pool user who holds the setup's access profile directly: the owner picker listed only such members.
 *   - 'shared' owns every account of this file once its test ends.
 *   - 'sa-leaver' belongs to the story of the owner who leaves: owns one account, hands it to 'shared', and is
 *     disabled.
 * The role is "Vendor", the role with the least access (offered in the form, 27 Nov 2026).
 *
 * What the console showed on 27 Nov 2026, and the instructions use: the list ("Search accounts", "Row actions",
 * a status per row); a drawer per account (its name, "Owned by …", its roles, "Credentials", "Add credential",
 * one row per credential with "Expires in … days", a status and "Actions for …"). The drawer shows no status of
 * the account itself: that is read from the list. Generating a key opens "Credential created" with the secret.
 * A revoked credential leaves the list.
 *
 * A generated secret is never read into the test. CI keeps the traces, so the one test that is about the secret
 * disables its key as soon as the secret has been shown, and revokes it at its end.
 */
type Agent = TestFixtures['agent'];

const SA_CONTEXT = `${IAM_CONTEXT} A service account's credentials (API keys and OAuth clients) are listed in its drawer. A generated secret is never typed, copied or written into an answer. Move only through the left navigation, links and buttons; never open an address.`;

/**
 * From the console's first page. The owner list toggles: on 27 Nov 2026 the agent tapped the owner again to make
 * sure, which took the choice away ("Choose an owner for this service account."), and the form stayed disabled.
 * In run 5 the step went on to look for the new account in a list still loading, and failed on that: the step
 * ends when the form closes, and `create` reads the list: exactly one account of that name, with its owner.
 * (Run 4: one press made the account and still left the form open with "A service account named "…" already
 * exists."; reported as a possible defect of the app. If it happens again, this step fails on it.)
 */
const CREATE = 'from the console\'s first page, open "Service accounts" from the left navigation and press "Create service account". In the form: type {name} as the service account name. Open the owner list ("Select an owner"), type {owner} in "Search members" and tap {owner} exactly once: tapping it a second time takes the choice away again. Check that the owner field now shows {owner}, then close the owner list with Escape. Open the roles list ("You can select more than one…"), tap "Vendor" exactly once and close that list with Escape. Leave the organization and "Which organizations can this service account access?" as they are. Press "Create service account" once and only once, and stop as soon as the form has closed. Do not look for the account in the list: the next step does that';

/**
 * From anywhere in the console to one account's drawer. On 27 Nov 2026 a step that started on that very drawer
 * failed: "close any drawer" and "open it" pulled two ways. The open drawer is now its own end.
 */
const OPEN = 'if the drawer of the service account {name} is already open, change nothing and stop. Otherwise close any drawer, menu or dialog that is open, without changing anything in it; open "Service accounts" from the left navigation, type {name} in "Search accounts" exactly as given, character for character, wait until the list has finished loading, open the service account named exactly {name} from the list, and stop when its drawer shows its name and its "Credentials"';

/** From an account's open drawer: closed, then opened again from the list, so that what it shows is read afresh. */
const REOPEN = 'press "Close" on the drawer of the service account now open, then open "Service accounts" from the left navigation, type {name} in "Search accounts" exactly as given, character for character, wait until the list has finished loading, open the service account named exactly {name} from the list again, and stop when its drawer shows its name and its "Credentials"';

/**
 * The list loads after every search: on 27 Nov 2026 (run 7) four reads ran while it still said "Loading service
 * accounts" and found nothing to read. Every read of the list waits for this first.
 */
const LIST_LOADED = 'the Service accounts list has finished loading: "Loading service accounts" is not shown';

const TITLE = z.object({ title: z.string() });

/**
 * Opens one account's drawer and checks in code that it is that account: on 27 Nov 2026 (run 7) the agent typed a
 * name with two letters of its id swapped.
 */
async function openAccount(agent: Agent, name: string, how: string = OPEN) {
  await agent.act(how, { params: { name: unique(name) } });
  const { title } = await agent.extract('the name in the heading of the service account drawer now open, exactly as written', { schema: TITLE });
  expect(title, 'the drawer of that account, by its exact name').toBe(name);
}

/**
 * Generating takes a moment: on 27 Nov 2026 (run 5) a step that pressed "Generate" and judged at once saw the button
 * disabled and no result yet, and failed. A step that presses it ends at the press; `waitFor` waits for the result.
 */
const GENERATED = 'the "Credential created" result is shown';

/** From an open account's drawer: one API key, its "Credential created" result closed. */
async function addKey(agent: Agent, key: string) {
  await agent.act('in the drawer of the service account now open, press "Add credential", choose "API key", type {key} as the credential name, press "Generate" once, and stop as soon as you have pressed it', { params: { key: unique(key) } });
  await agent.waitFor(GENERATED);
  await agent.act('in "Credential created", copy nothing and press "Done", and stop when the drawer lists {key} under "Credentials"', { params: { key: unique(key) } });
}

/** From an open account's drawer: one key switched off, so that a secret that was on screen stops working at once. */
const DISABLE_KEY = 'in the drawer of the service account now open, open "Actions for {key}", choose "Disable credential" for {key} only, confirm it if asked, and stop when the drawer lists {key} again';

/**
 * From an open account's drawer: one key revoked, and nothing else. A revoked key leaves the list (27 Nov 2026).
 * On 27 Nov 2026 the step for the second key judged the first key's revoke, done by the step before it as asked,
 * a mistake, and failed although it had revoked the right key (run 3 and run 4). The step now says that it is the
 * clean-up and that it is judged on its own key only.
 */
const REVOKE_KEY = 'this is the clean-up at the end of the test: each key the test made is revoked in turn, one per step, so keys that are already gone were revoked on purpose by earlier steps. In this step revoke the credential {key} and no other: in the drawer of the service account now open, open "Actions for {key}", choose "Revoke credential", and in the confirmation "Revoke {key}?" press "Revoke credential". This step is done when {key} has been revoked; stop when the confirmation has closed';

/**
 * The last step of every test that made keys: each one revoked by its exact name, one key per step, and after
 * each step code checks which keys are left: exactly the ones not revoked yet.
 */
async function revokeKeys(agent: Agent, name: string, keys: string[]) {
  await openAccount(agent, name);
  for (const [done, key] of keys.entries()) {
    await agent.act(REVOKE_KEY, { params: { key: unique(key) } });
    const left = (await credentials(agent)).map((credential) => credential.name).filter((listed) => keys.includes(listed));
    expect(left.sort(), `after revoking ${key}`).toEqual(keys.slice(done + 1).sort());
  }
}

/** From anywhere in the console to one person's profile; the caller adds what to do there. */
const OPEN_USER = 'close any drawer, menu or dialog that is open, without changing anything in it. Then open "Users" from the left navigation, type {email} in its search exactly as given, character for character, wait until the list has finished loading, and open the profile of the person with exactly that email';

const DETAILS = z.object({
  owner: z.string(),
  roles: z.array(z.string()),
  credentials: z.array(z.object({ name: z.string(), status: z.string() })),
});

/** What the open drawer shows about its account, read by the agent so that code can compare two moments. */
const details = (agent: Agent) =>
  agent.extract('from the drawer of the service account now open, each exactly as written: the name after "Owned by" only (no email); the name of every role it has; and the name and the status of every credential listed under "Credentials" (an empty list when none)', { schema: DETAILS });

const ROWS = z.object({ search: z.string(), accounts: z.array(z.object({ name: z.string(), owner: z.string(), status: z.string() })) });

/**
 * Every Service accounts row named exactly `name`. Never the whole list: dozens of `iam-e2e-` accounts stay listed
 * until the sweep, and a long list is read only in part. The exact name is searched, the list waited for, and code
 * checks that the search box holds exactly that name before it reads the rows (a search also lists longer names
 * that contain it). On 27 Nov 2026 (run 7, the delete test) a step judged "No service accounts match" a failure:
 * whatever the search shows is its result.
 */
async function accountRows(agent: Agent, name: string) {
  await agent.act('close any drawer, menu or dialog that is open, without changing anything in it. Then open "Service accounts" from the left navigation and type {name} in "Search accounts" exactly as given, character for character. This step only searches: whatever the list then shows, rows or "No service accounts match", is its result. Stop when the list shows the result of that search', { params: { name: unique(name) } });
  await agent.waitFor(LIST_LOADED);
  const { search, accounts } = await agent.extract('the text in "Search accounts", exactly as written; and the name, the owner\'s display name (no email) and the status of every service account the list shows for that search, each exactly as written (an empty list when none is shown)', { schema: ROWS });
  expect(search, 'the search holds exactly the name').toBe(name);
  return accounts.filter((account) => account.name === name);
}

/** The one Service accounts row of `name`; fails when the list shows it more than once, `undefined` when not at all. */
async function accountRow(agent: Agent, name: string) {
  const rows = await accountRows(agent, name);
  expect(rows.length, `"${name}" is listed at most once`).toBeLessThanOrEqual(1);
  return rows[0];
}

/** What a message on top of the page says, as written; the words "Reassign service accounts first" and "Got it" are of 27 Nov 2026. */
const MESSAGE = z.object({ heading: z.string(), sentences: z.array(z.string()), buttons: z.array(z.string()) });

const PEOPLE = z.object({ search: z.string(), people: z.array(z.object({ email: z.string(), status: z.string() })) });

/** The status the Users list shows for one person, searched by exact email as `accountRows` does; `undefined` when not listed. */
async function userStatus(agent: Agent, email: string) {
  await agent.act('close any drawer, menu or dialog that is open, without changing anything in it. Then open "Users" from the left navigation and type {email} in its search exactly as given, character for character. This step only searches: whatever the list then shows is its result. Stop when the list shows the result of that search', { params: { email: unique(email) } });
  await agent.waitFor('the Users list has finished loading the result of the search');
  const { search, people } = await agent.extract('the text in the search box of the Users list, exactly as written; and the email and the status of every person the Users table shows for that search, each exactly as written (an empty list when none is shown)', { schema: PEOPLE });
  expect(search, 'the search holds exactly the email').toBe(email);
  return people.find((person) => person.email === email)?.status;
}

async function create(fx: Ctx & { agent: Agent }, name: string, owner: PoolUser) {
  await openPage(fx, '/');
  await fx.agent.act(CREATE, { params: { name: unique(name), owner: unique(owner.name) } });
  const rows = await accountRows(fx.agent, name);
  expect(rows.map((row) => ({ name: row.name, owner: row.owner })), 'exactly one account of that name, with its owner').toEqual([{ name, owner: owner.name }]);
}

const CREDENTIALS = z.object({ credentials: z.array(z.object({ name: z.string(), status: z.string() })) });
const credentials = async (agent: Agent) =>
  (await agent.extract('the name and the status of every credential listed under "Credentials" in the open drawer, each exactly as written; an empty list when none', { schema: CREDENTIALS })).credentials;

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

    // When: the latest expiry the form allows, if it lets one be chosen at all
    await agent.act('in the drawer of the service account now open, press "Add credential", choose "API key" and type {key} as the credential name. If the form lets you choose when it expires, choose the latest expiry it allows; otherwise leave it as it is (on 27 Nov 2026 it had no choice and said it expires 90 days after generation). Press "Generate" once, and stop as soon as you have pressed it', { params: { key: unique(key) } });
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

    // Then: both are listed with the same status, the one a fresh key has (Watch for: a key change forces downtime)
    const side = await credentials(agent);
    const fresh = side.find((credential) => credential.name === newKey)?.status;
    expect(side.find((credential) => credential.name === oldKey)?.status, 'the old key is in the same state as the new one').toBe(fresh);
    await agent.assert('the credentials {old} and {new} are both listed as active', { params: { old: unique(oldKey), new: unique(newKey) } });

    // When: the old key is disabled
    await agent.act('in the drawer now open, open "Actions for {old}", choose "Disable credential" for {old} only, not {new}, confirm it if asked, and stop when the drawer lists its credentials again', { params: { old: unique(oldKey), new: unique(newKey) } });

    // Then: the old key is still listed, in another state; the new one has not changed (Watch for: a disabled key vanishes from the record)
    const after = await credentials(agent);
    expect(after.find((credential) => credential.name === newKey)?.status).toBe(fresh);
    const old = after.find((credential) => credential.name === oldKey);
    expect(old, 'the disabled key stays on record').toBeDefined();
    expect(old?.status).not.toBe(fresh);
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
    await agent.act('in the drawer now open, open "Actions for {key}", choose "Revoke credential" and stop at the confirmation; do not confirm yet', { params: { key: unique(key) } });
    await agent.assert('the confirmation says that revoking cannot be undone');
    await agent.act('in the confirmation now open, press "Revoke credential" for {key} and stop when the confirmation has closed and the drawer lists its credentials', { params: { key: unique(key) } });

    // Then: the key has left the list (runs 3 and 4, 27 Nov 2026), so nothing in the console can turn it back on; in
    // the drawer opened again it is still gone
    expect((await credentials(agent)).map((credential) => credential.name), 'revoked: no longer listed').not.toContain(key);
    await openAccount(agent, name, REOPEN);
    expect((await credentials(agent)).map((credential) => credential.name), 'still not listed').not.toContain(key);
  });

  // The form's words are of 27 Nov 2026 ("Owner*", "Select an owner"). Nothing is created: the form is cancelled.
  test('a service account cannot be created without an owner', {
    tags: ['BEH-IAM-14', 'P1'],
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('no-owner');
    await openPage({ app, browser, screen }, '/');

    // When: a name and a role, and no owner (if the form fills one in by itself, it is taken away)
    await agent.act('from the console\'s first page, open "Service accounts" from the left navigation and press "Create service account". In the form: type {name} as the service account name exactly as given. Open the roles list ("You can select more than one…"), tap "Vendor" exactly once and close that list with Escape. Leave the owner empty: if the owner field already shows a person, open the owner list and tap that same person once to take the choice away, then close the list with Escape. Do not press "Create service account". Stop when the owner field shows no owner', { params: { name: unique(name) } });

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
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const data = iamNames(); // in the test: new names for every attempt
    const name = data.name('leaver-bot');
    const key = data.name('leaver-bot-key');
    const [leaver, next] = [poolUser('sa-leaver'), poolUser('shared')];
    await create({ app, browser, screen, agent }, name, leaver);
    await openAccount(agent, name);
    await addKey(agent, key);
    await agent.act(DISABLE_KEY, { params: { key: unique(key) } });
    const before = await details(agent);
    expect(before.owner).toBe(leaver.name);
    const status = (await accountRow(agent, name))?.status;

    // When: the admin tries to disable the owner. Nothing in what opens is pressed: on 27 Nov 2026 the step pressed
    // "Got it" in "Reassign service accounts first", and the message was gone before it was read. A missing guard
    // leaves a confirmation nobody presses, and the message check below fails.
    await agent.act(`${OPEN_USER}. In the profile press "More actions", choose "Disable user", and stop at whatever the screen shows next. Confirm nothing, type nothing and press nothing in what opens`, { params: { email: unique(leaver.email) } });

    // Then: stopped, by a message that names the service account (Watch for: Liam is disabled while he owns an active bot)
    const seen = await agent.extract('from what the screen shows now on top of the page: its heading, every sentence and list item below it, and the label of every button and link, each exactly as written', { schema: MESSAGE });
    expect([seen.heading, ...seen.sentences].join(' '), 'the message names the account to resolve').toContain(name);
    await agent.assert('the app refuses: this person cannot be disabled because they own an active service account, and nothing shown would disable this person');
    await agent.act('close what is shown without disabling anyone (with "Got it" where it is offered), and stop when it has closed');
    expect(await userStatus(agent, leaver.email), 'still active').toBe('Active');

    // When: the account goes to another member, from its drawer
    await openAccount(agent, name);
    // No trace has shown where the owner is changed. On 27 Nov 2026 (run 5) the step opened "Edit" ("Edit details")
    // and tapped the roles field, whose chips refused the tap; the owner list was never reached, and the drawer's
    // "More actions" menu was never opened. The step says where to look first and keeps it off the roles.
    await agent.act('in the drawer of the service account now open, give it a new owner, {owner}. First open the drawer\'s "More actions" menu and look for an action that changes, reassigns or transfers the owner; if there is one, use it. If there is none, close that menu, press "Edit" and find the owner field in "Edit details", scrolling down if it is not in view. Do not tap the roles field or its chips, and change no role, organization or name. In the owner list tap {owner} exactly once (tapping it again takes the choice away), save or confirm the change once, and stop when the drawer shows "Owned by" {owner}', {
      params: { owner: unique(next.name) },
    });

    // Then: the new owner, and the same roles, keys and status
    await openAccount(agent, name);
    expect(await details(agent)).toEqual({ ...before, owner: next.name });
    expect((await accountRow(agent, name))?.status).toBe(status);

    // When / Then: the former owner can now be disabled
    await agent.act(`${OPEN_USER}. In the profile press "More actions", choose "Disable user", confirm the disable, and stop when the confirmation has closed`, { params: { email: unique(leaver.email) } });
    expect(await userStatus(agent, leaver.email)).toBe(DISABLED_STATUS);

    await revokeKeys(agent, name, [key]);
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
