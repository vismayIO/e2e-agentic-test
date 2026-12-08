import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { type Ctx, openPage } from '../app/ui.ts';
import { IAM_CONTEXT, INVITE_BY_EMAIL, poolUser, setupRoles, type PoolUser } from './iam.ts';

/**
 * Service accounts, for the files that work on them (service-accounts.e2e.ts, service-accounts.msp.e2e.ts).
 *
 * What the console showed on 27 Nov 2026, and the instructions use: the list ("Search accounts", "Row actions",
 * a status per row); a drawer per account (its name, "Owned by …", its roles, "Credentials", "Add credential",
 * one row per credential with "Expires in … days", a status and "Actions for …"). The drawer shows no status of
 * the account itself: that is read from the list. Generating a key opens "Credential created" with the secret.
 * A revoked credential left the list on 27 Nov 2026; the tests check only that it is no longer active.
 *
 * A generated secret is never read into the test, and every key a test makes is revoked by name at its end.
 */
type Agent = TestFixtures['agent'];

export const SA_CONTEXT = `${IAM_CONTEXT} A service account's credentials (API keys and OAuth clients) are listed in its drawer. A generated secret is never typed, copied or written into an answer. Move only through the left navigation, links and buttons; never open an address.`;

/**
 * From the console's first page. The owner list toggles: on 27 Nov 2026 the agent tapped the owner again to make
 * sure, which took the choice away ("Choose an owner for this service account."), and the form stayed disabled.
 * In run 5 the step went on to look for the new account in a list still loading, and failed on that: the step
 * ends when the form closes, and `create` reads the list: exactly one account of that name, with its owner.
 * (Run 4: one press made the account and still left the form open with "A service account named "…" already
 * exists."; reported as a possible defect of the app. If it happens again, this step fails on it.)
 */
export const CREATE = 'from the console\'s first page, open "Service accounts" from the left navigation and press "Create service account". In the form: type {name} as the service account name. Open the owner list ("Select an owner"), type {owner} in "Search members" and tap {owner} exactly once: tapping it a second time takes the choice away again. Check that the owner field now shows {owner}, then close the owner list with Escape. Open the roles list ("You can select more than one…"), tap {role} exactly once and close that list with Escape. Leave the organization and "Which organizations can this service account access?" as they are. Press "Create service account" once and only once, and stop as soon as the form has closed. Do not look for the account in the list: the next step does that';

/**
 * From anywhere in the console to one account's drawer. On 27 Nov 2026 a step that started on that very drawer
 * failed: "close any drawer" and "open it" pulled two ways. The open drawer is now its own end.
 */
export const OPEN = 'if the drawer of the service account {name} is already open, change nothing and stop. Otherwise close any drawer, menu or dialog that is open, without changing anything in it; open "Service accounts" from the left navigation, type {name} in "Search accounts" exactly as given, character for character, wait until the list has finished loading, open the service account named exactly {name} from the list, and stop when its drawer shows its name and its "Credentials"';

/** From an account's open drawer: closed, then opened again from the list, so that what it shows is read afresh. */
export const REOPEN = 'press "Close" on the drawer of the service account now open, then open "Service accounts" from the left navigation, type {name} in "Search accounts" exactly as given, character for character, wait until the list has finished loading, open the service account named exactly {name} from the list again, and stop when its drawer shows its name and its "Credentials"';

/**
 * The list loads after every search: on 27 Nov 2026 (run 7) four reads ran while it still said "Loading service
 * accounts" and found nothing to read. Every read of the list waits for this first.
 */
export const LIST_LOADED = 'the Service accounts list has finished loading: "Loading service accounts" is not shown';

export const TITLE = z.object({ title: z.string() });

/**
 * Opens one account's drawer and checks in code that it is that account: on 27 Nov 2026 (run 7) the agent typed a
 * name with two letters of its id swapped.
 */
export async function openAccount(agent: Agent, name: string, how: string = OPEN) {
  await agent.act(how, { params: { name: unique(name) } });
  const { title } = await agent.extract('the name in the heading of the service account drawer now open, exactly as written', { schema: TITLE });
  expect(title, 'the drawer of that account, by its exact name').toBe(name);
}

/**
 * Generating takes a moment: on 27 Nov 2026 (run 5) a step that pressed "Generate" and judged at once saw the button
 * disabled and no result yet, and failed. A step that presses it ends at the press; `waitFor` waits for the result.
 */
export const GENERATED = 'the "Credential created" result is shown';

/** From an open account's drawer: one API key, its "Credential created" result closed. */
export async function addKey(agent: Agent, key: string) {
  await agent.act('in the drawer of the service account now open, press "Add credential", choose "API key", type {key} as the credential name, press "Generate" once, and stop as soon as you have pressed it', { params: { key: unique(key) } });
  await agent.waitFor(GENERATED);
  await agent.act('in "Credential created", copy nothing and press "Done", and stop when the drawer lists {key} under "Credentials"', { params: { key: unique(key) } });
}

/** From an open account's drawer: one key switched off, so that a secret that was on screen stops working at once. */
export const DISABLE_KEY = 'in the drawer of the service account now open, open "Actions for {key}", choose "Disable credential" for {key} only, confirm it if asked, and stop when the drawer lists {key} again';

/**
 * From an open account's drawer: one key revoked, and nothing else. A revoked key leaves the list (27 Nov 2026).
 * On 27 Nov 2026 the step for the second key judged the first key's revoke, done by the step before it as asked,
 * a mistake, and failed although it had revoked the right key (run 3 and run 4). The step now says that it is the
 * clean-up and that it is judged on its own key only.
 */
export const REVOKE_KEY = 'this is the clean-up at the end of the test: each key the test made is revoked in turn, one per step, so keys that are already gone were revoked on purpose by earlier steps. In this step revoke the credential {key} and no other: in the drawer of the service account now open, open "Actions for {key}", choose "Revoke credential", and in the confirmation "Revoke {key}?" press "Revoke credential". This step is done when {key} has been revoked; stop when the confirmation has closed';

/**
 * The last step of every test that made keys: each one revoked by its exact name, one key per step, and after each
 * step code checks that the key just revoked is no longer active (gone from the list, as on 27 Nov 2026, or listed
 * with another status: the brief says only that revoking is final) and that the keys not revoked yet are still listed.
 */
export async function revokeKeys(agent: Agent, name: string, keys: string[]) {
  await openAccount(agent, name);
  for (const [done, key] of keys.entries()) {
    await agent.act(REVOKE_KEY, { params: { key: unique(key) } });
    const listed = await credentials(agent);
    const status = (k: string) => listed.find((credential) => credential.name === k)?.status;
    expect(status(key), `${key} is no longer active`).not.toBe('Active');
    for (const later of keys.slice(done + 1)) expect(status(later), `${later} is not touched by revoking ${key}`).toBeDefined();
  }
}

/** From anywhere in the console to one person's profile; the caller adds what to do there. */
export const OPEN_USER = 'close any drawer, menu or dialog that is open, without changing anything in it. Then open "Users" from the left navigation, type {email} in its search exactly as given, character for character, wait until the list has finished loading, and open the profile of the person with exactly that email';

export const DETAILS = z.object({
  owner: z.string(),
  roles: z.array(z.string()),
  credentials: z.array(z.object({ name: z.string(), status: z.string() })),
});

/** What the open drawer shows about its account, read by the agent so that code can compare two moments. */
export const details = (agent: Agent) =>
  agent.extract('from the drawer of the service account now open, each exactly as written: the name after "Owned by" only (no email); the name of every role it has; and the name and the status of every credential listed under "Credentials" (an empty list when none)', { schema: DETAILS });

export const ROWS = z.object({ search: z.string(), accounts: z.array(z.object({ name: z.string(), owner: z.string(), status: z.string() })) });

/**
 * Every Service accounts row named exactly `name`. Never the whole list: dozens of `iam-e2e-` accounts stay listed
 * until the sweep, and a long list is read only in part. The exact name is searched, the list waited for, and code
 * checks that the search box holds exactly that name before it reads the rows (a search also lists longer names
 * that contain it). On 27 Nov 2026 (run 7, the delete test) a step judged "No service accounts match" a failure:
 * whatever the search shows is its result.
 */
export async function accountRows(agent: Agent, name: string) {
  await agent.act('close any drawer, menu or dialog that is open, without changing anything in it. Then open "Service accounts" from the left navigation and type {name} in "Search accounts" exactly as given, character for character. This step only searches: whatever the list then shows, rows or "No service accounts match", is its result. Stop when the list shows the result of that search', { params: { name: unique(name) } });
  await agent.waitFor(LIST_LOADED);
  const { search, accounts } = await agent.extract('the text in "Search accounts", exactly as written; and the name, the owner\'s display name (no email) and the status of every service account the list shows for that search, each exactly as written (an empty list when none is shown)', { schema: ROWS });
  expect(search, 'the search holds exactly the name').toBe(name);
  return accounts.filter((account) => account.name === name);
}

/** The one Service accounts row of `name`; fails when the list shows it more than once, `undefined` when not at all. */
export async function accountRow(agent: Agent, name: string) {
  const rows = await accountRows(agent, name);
  expect(rows.length, `"${name}" is listed at most once`).toBeLessThanOrEqual(1);
  return rows[0];
}

/** What a message on top of the page says, as written; the words "Reassign service accounts first" and "Got it" are of 27 Nov 2026. */
export const MESSAGE = z.object({ heading: z.string(), sentences: z.array(z.string()), buttons: z.array(z.string()) });

const STOPPED = z.object({
  heading: z.string(),
  sentences: z.array(z.string()),
  controls: z.array(z.object({ label: z.string(), disablesPerson: z.boolean() })),
});
/**
 * SIT-IAM-09: "Marcus tries to disable Liam and is stopped. The message names the bot as the thing to resolve first."
 * Read on what the disable opened, before anything in it is pressed: code checks that its words name `account` and that
 * none of its buttons or links would go on and disable the person; the assert judges that it refuses, and presents the
 * account as what is to be resolved first (BEH-IAM-14: "until the admin has reassigned or disabled those accounts").
 */
export async function expectStoppedFor(agent: Agent, person: string, account: string) {
  const seen = await agent.extract('from what the screen shows now on top of the page: its heading, every sentence and list item below it, each exactly as written; and every button and link it offers, each with its label as written and whether pressing it would go on and disable this person (true), or not (false: closing it, going to the service accounts, or anything else)', { schema: STOPPED });
  expect([seen.heading, ...seen.sentences].join(' '), 'the message names the service account to resolve').toContain(account);
  expect(seen.controls.filter((control) => control.disablesPerson), `nothing shown disables the person: ${JSON.stringify(seen.controls)}`).toEqual([]);
  await agent.assert('the app refuses to disable {person}: what is shown says this person cannot be disabled while they own the active service account {account}, and presents {account} as what must be resolved first (reassigned or disabled) before they can be', { params: { person: unique(person), account: unique(account) } });
}

export const PEOPLE = z.object({ search: z.string(), people: z.array(z.object({ email: z.string(), status: z.string() })) });

/** The status the Users list shows for one person, searched by exact email as `accountRows` does; `undefined` when not listed. */
export async function userStatus(agent: Agent, email: string) {
  await agent.act('close any drawer, menu or dialog that is open, without changing anything in it. Then open "Users" from the left navigation and type {email} in its search exactly as given, character for character. This step only searches: whatever the list then shows is its result. Stop when the list shows the result of that search', { params: { email: unique(email) } });
  await agent.waitFor('the Users list has finished loading the result of the search');
  const { search, people } = await agent.extract('the text in the search box of the Users list, exactly as written; and the email and the status of every person the Users table shows for that search, each exactly as written (an empty list when none is shown)', { schema: PEOPLE });
  expect(search, 'the search holds exactly the email').toBe(email);
  return people.find((person) => person.email === email)?.status;
}

export async function create(fx: Ctx & { agent: Agent }, name: string, owner: PoolUser) {
  await openPage(fx, '/');
  await fx.agent.act(CREATE, { params: { name: unique(name), owner: unique(owner.name), role: unique(setupRoles().main) } });
  const rows = await accountRows(fx.agent, name);
  expect(rows.map((row) => ({ name: row.name, owner: row.owner })), 'exactly one account of that name, with its owner').toEqual([{ name, owner: owner.name }]);
}

export const CREDENTIALS = z.object({ credentials: z.array(z.object({ name: z.string(), status: z.string() })) });
export const credentials = async (agent: Agent) =>
  (await agent.extract('the name and the status of every credential listed under "Credentials" in the open drawer, each exactly as written; an empty list when none', { schema: CREDENTIALS })).credentials;

/**
 * From an account's open drawer: a new owner, {owner}. No trace has shown where the owner is changed. On 27 Nov 2026
 * (run 5) the step opened "Edit" ("Edit details") and tapped the roles field, whose chips refused the tap; the owner
 * list was never reached, and the drawer's "More actions" menu was never opened. The step says where to look first and
 * keeps it off the roles.
 */
const TO_OWNER_LIST = 'First open the drawer\'s "More actions" menu and look for an action that changes, reassigns or transfers the owner; if there is one, use it. If there is none, close that menu, press "Edit" and find the owner field in "Edit details", scrolling down if it is not in view. Do not tap the roles field or its chips, and change no role, organization or name.';
export const REASSIGN = `in the drawer of the service account now open, give it a new owner, {owner}. ${TO_OWNER_LIST} In the owner list tap {owner} exactly once (tapping it again takes the choice away), save or confirm the change once, and stop when the drawer shows "Owned by" {owner}`;

/** From an account's open drawer: the owner list of the change of owner, searched for {owner}; nobody is picked. */
export const SEARCH_NEW_OWNER = `in the drawer of the service account now open, start giving it a new owner. ${TO_OWNER_LIST} Open the owner list, type {owner} in its search, and stop when the list shows the result of that search; tap nobody`;

/** Every person the owner list now open offers. */
export const OWNER_OPTIONS = 'every option the open owner list offers';

/** From anywhere in the console to one account's drawer, opened afresh from the list even when it is open already. */
export const AFRESH = 'close any drawer, menu or dialog that is open, without changing anything in it. Then open "Service accounts" from the left navigation, type {name} in "Search accounts" exactly as given, character for character, wait until the list has finished loading, open the service account named exactly {name} from the list, and stop when its drawer shows its name and its "Credentials"';

/** On the "Create service account" form of the organisation the console works in: the owner list searched for {owner}, nobody picked. */
export const START_CREATE = 'from the console\'s first page, open "Service accounts" from the left navigation and press "Create service account". In the form: type {name} as the service account name. Open the owner list ("Select an owner"), type {owner} in "Search members", and stop when the list shows the result of that search; tap nobody yet';
export const FINISH_CREATE = 'in the owner list now open, tap {owner} exactly once and close the owner list with Escape. Open the roles list ("You can select more than one…"), tap {role} exactly once and close that list with Escape. Leave the organization as it is. Press "Create service account" once, and stop at whatever the screen shows next';
export const CANCEL_CREATE = 'close the owner list with Escape, press "Cancel" in the "Create service account" form, discarding unsaved changes if asked, and stop when the form has closed';
export const TRY_OWNER = 'in the owner list now open, tap {owner} exactly once, save or confirm the change once, and stop at whatever the screen shows next';
export const DROP_OWNER_CHANGE = 'close the owner list and whatever form or dialog it is in without saving anything, discarding unsaved changes if asked, and stop when the drawer of the service account shows its owner';

/** Someone or something tried as an owner: what is typed in the owner list's search, and the name it shows when known. */
interface Candidate { search: string; name?: string }
const isCandidate = (candidate: Candidate) => (text: string) =>
  (candidate.name !== undefined && text.includes(candidate.name)) || text.toLowerCase().includes(candidate.search.toLowerCase());

/** Whether the owner list of a new account (`name`, nothing created) offers `candidate`. */
async function offeredAtCreate(fx: Ctx & { agent: Agent }, name: string, candidate: Candidate) {
  await openPage(fx, '/');
  await fx.agent.act(START_CREATE, { params: { name: unique(name), owner: unique(candidate.search) } });
  const offered = (await namesShown(fx.agent, OWNER_OPTIONS)).some(isCandidate(candidate));
  await fx.agent.act(CANCEL_CREATE);
  return offered;
}

/**
 * BEH-IAM-14 "an active human owner": `candidate` tried as the owner of a new account (`name`) and as the new owner of
 * `account`, owned by `owner`. Where an owner list offers them, the step is taken once; code then reads that no account
 * `name` is owned by them and that `account` is still `owner`'s. What decides is what was saved, not what was offered.
 */
async function triedAsOwner(fx: Ctx & { agent: Agent }, candidate: Candidate, name: string, account: string, owner: PoolUser) {
  const { agent } = fx;
  const them = isCandidate(candidate);
  const label = candidate.name ?? candidate.search;
  await openPage(fx, '/');
  await agent.act(START_CREATE, { params: { name: unique(name), owner: unique(candidate.search) } });
  const atCreate = (await namesShown(agent, OWNER_OPTIONS)).some(them);
  await agent.act(atCreate ? FINISH_CREATE : CANCEL_CREATE, atCreate ? { params: { owner: unique(label), role: unique(setupRoles().main) } } : undefined);
  expect((await accountRows(agent, name)).filter((row) => them(row.owner)), `no account is made with ${label} as its owner${atCreate ? ' (the owner list offered them)' : ''}`).toEqual([]);

  await openAccount(agent, account, AFRESH);
  await agent.act(SEARCH_NEW_OWNER, { params: { owner: unique(candidate.search) } });
  const atReassign = (await namesShown(agent, OWNER_OPTIONS)).some(them);
  await agent.act(atReassign ? TRY_OWNER : DROP_OWNER_CHANGE, atReassign ? { params: { owner: unique(label) } } : undefined);
  await openAccount(agent, account, AFRESH);
  expect((await details(agent)).owner, `${account} is not handed to ${label}${atReassign ? ' (the owner list offered them)' : ''}`).toBe(owner.name);
}

/**
 * BEH-IAM-14: "Every service account always has an active human owner". Tried, on the create form and on a change of
 * owner of an account `shared` owns: a person disabled ('sa-not-active'), a person invited who never signed in, and a
 * service account (the account itself). The two people are first given the access the owner list asks of an owner
 * (`giveAccess`: the tenant's way, an access profile on the MSP and a role on a direct customer, as the setup gives the
 * OWNERS); and before the disable, code reads that the owner list offers 'sa-not-active', so that the access given is
 * what makes a person offered and the search finds them by email. retries 0 in the callers: 'sa-not-active' is disabled.
 */
export async function onlyActiveOwners(fx: Ctx & { agent: Agent }, names: { name: (label: string) => string; address: (label: string) => string }, giveAccess: (email: string) => Promise<void>) {
  const { agent } = fx;
  const shared = poolUser('shared');
  const disabled = poolUser('sa-not-active');
  const invited = names.address('sa-invited');
  const account = names.name('active-owner');
  await create(fx, account, shared);

  // Given: a person invited who never signs in, and an active person, each with the access the owner list asks for
  await openPage(fx, '/');
  await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(invited) } });
  expect((await userStatus(agent, invited))?.toLowerCase(), 'the invited person has not signed in').toBe('invited');
  for (const email of [invited, disabled.email]) await giveAccess(email);
  expect(await offeredAtCreate(fx, names.name('active-owner-control'), { search: disabled.email, name: disabled.name }), 'with that access, an active person is offered as an owner').toBe(true);

  // Given: the active person is disabled
  await agent.act(`${OPEN_USER}. In the profile press "More actions", choose "Disable user", confirm the disable, and stop when the confirmation has closed`, { params: { email: unique(disabled.email) } });
  const status = await userStatus(agent, disabled.email);
  expect(status, 'still listed').toBeDefined();
  expect(status, 'switched off').not.toBe('Active');

  // Then: none of them becomes an owner, of a new account or of one that has an owner
  await triedAsOwner(fx, { search: disabled.email, name: disabled.name }, names.name('disabled-owner'), account, shared);
  await triedAsOwner(fx, { search: invited }, names.name('invited-owner'), account, shared);
  await triedAsOwner(fx, { search: account, name: account }, names.name('account-owner'), account, shared);
}
