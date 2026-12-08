import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { latestCode } from '../../lib/mailosaur.ts';
import { ALONE } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, bringBackLogin, completeWelcome, keepLogin, signIn } from '../app/auth.ts';
import { type Ctx, daysFromNow, openPage, shortDate } from '../app/ui.ts';
import {
  INVITE, createFromEssentials, currentOrganization, inOrganization, openClient, policyShown, searchClients, statusShown,
} from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';
import { CANCEL, CREATE_PROFILE_OVER_CLIENTS, FINISH, SWITCH_TO, TO_CODE, enterCode, offboardCode, startOffboarding } from './clients.ts';
import {
  CREATE_ALL_ORGS_PROFILE, CREATE_FULL_ROLE, CREATE_PROFILE_OVER, GIVE_UNTIL, LEAVE, REVOKE_HOLDER, SWITCHER, SWITCHER_NAMES, clientLink,
} from '../app/access.ts';
import { IAM_CONTEXT, IAM_PREFIX, IAM_SESSION, INVITE_BY_EMAIL, iamNames, ownerInboxMissing, poolUser, setupRoles, tenantOwnerEmail } from './iam.ts';
import { DESCRIPTION } from './roles.ts';
import { END_ALL_OWN, OPEN_SESSIONS, expectSessionEnded, expectSignedInAs, sessionsShown } from './sessions.ts';
import { expectNotSignedIn, signInWithCode } from '../app/sign-in.ts';
import { expectSwitchedOff, userRow } from './users.ts';

/**
 * Sessions of a person who reaches client organisations, and the fresh code of a Tier 3 action: what only the MSP
 * tenant has (client organisations, access profiles). The sessions of every tenant are in sessions.e2e.ts.
 * Brief: SIT-IAM-14 (Success looks like: "nothing of his reaches any client"; step 6 and Watch for "a Tier 3 action
 * reuses an earlier code") · BEH-IAM-04 · EX-IAM-04.1 (an offboarding is a Tier 3 action, also by the Tenant Owner) ·
 * BEH-IAM-05 (the strictest timeout, on a client of the test's own; a client leaving the view of a person whose last
 * way in an admin revokes). Not a person revoking their own row: the brief says only that "Assigning to yourself is
 * allowed and audited", not that a person may revoke their own.
 *
 * Each test makes its own clients (`iam-e2e-…`, clients.ts) and gives its pool person an access profile until
 * tomorrow, revoked at the end whatever the checks found. retries 0: each test changes its pool person one way
 * (sessions ended; disabled and enabled) and offboards a client of its own; a second attempt would start from there.
 */
type Agent = TestFixtures['agent'];
const data = iamNames();
const lower = (name: string) => name.trim().toLowerCase();
/**
 * One step of agent.waitFor: it looks every 3 s (its `interval`) and judges a changed screen with one model call. A
 * sign-out that happened on time may be judged up to one such step later; this is the only allowance a wait for
 * "never later than the strictest timeout" gets.
 */
const POLL_STEP = 30_000;

const holders = (agent: Agent) => namesShown(agent, 'the name of every person who holds this access profile directly');


/**
 * The fresh-code check of a Tier 3 action, for the person `email` (their inbox is a Mailosaur one nobody else signs
 * in with), on two clients the test made. Signed in by code, they start offboarding `a`: a code arrives that is not
 * the sign-in code; it is not entered, and that offboarding is cancelled. They start offboarding `b`: a new code
 * arrives; `a`'s code, never used, does not do it (a code is for its own action alone), nor does the sign-in code;
 * `b`'s own code does, and `b` is offboarded. They start offboarding `a` again: `b`'s code, already used, does not do
 * it (no Tier 3 action reuses an earlier code); `a` is cancelled and stays Active.
 */
async function freshCodeForEachOffboarding(fx: Ctx, agent: Agent, email: string, a: string, b: string) {
  await fx.app.clearState();
  const signedInAt = new Date();
  await signIn(fx, email);
  const signInCode = await latestCode(email, signedInAt);
  await expectSignedInAs(agent, email);

  // Given: offboarding A asks for a code, which is not entered; it is cancelled
  await startOffboarding(agent, a);
  const askedA = new Date();
  await agent.act(TO_CODE);
  const codeA = await offboardCode(email, askedA);
  expect(codeA, 'a code of its own, not the sign-in code').not.toBe(signInCode);
  await agent.act(CANCEL);

  // When: they offboard B
  await startOffboarding(agent, b);
  const askedB = new Date();
  await agent.act(TO_CODE);
  const codeB = await offboardCode(email, askedB);
  expect([signInCode, codeA], 'a new code is sent for this action').not.toContain(codeB);

  // Then: A's code, never used, does not do it, nor the sign-in code; the code sent for B does
  expect(await enterCode(agent, codeA), 'the code sent for another action, never used, is refused').toMatchObject({ accepted: false });
  expect(await enterCode(agent, signInCode), 'the sign-in code is refused').toMatchObject({ accepted: false });
  expect(await enterCode(agent, codeB), 'the code sent for this offboarding is accepted').toMatchObject({ accepted: true });
  await agent.act(FINISH);

  // When: a moment later, a second Tier 3 action, offboarding A again
  await startOffboarding(agent, a);
  const askedA2 = new Date();
  await agent.act(TO_CODE);
  const codeA2 = await offboardCode(email, askedA2);
  expect(codeA2, 'a new code is sent for the second action').not.toBe(codeB);

  // Then: B's code, already used, does not do it
  expect(await enterCode(agent, codeB), 'the earlier offboarding\'s code is refused').toMatchObject({ accepted: false });
  await agent.act(CANCEL);
  await searchClients(agent, a);
  expect(await statusShown(agent, a), 'A is not offboarded').toBe('Active');
}

describe('IAM sessions and fresh codes of a person who reaches clients', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  /**
   * SIT-IAM-14, Success looks like: "within minutes no session of James's is alive, so nothing of his reaches any
   * client" · step 3: "His sessions are all in the MSP organisation, where he signs in." 'client-sessions' reaches a
   * client of the test's own through an access profile (the setup's second role, "Read User", until tomorrow). He signs
   * in on a "laptop" and works in the client there: the admin, in the MSP organisation, still lists that session on his
   * Sessions tab, as many as right after he signed in. The laptop's login is kept. On a "phone" (this browser, signed in
   * again) he ends all his sessions (step 2); the phone is signed out, the laptop's session, which was working in the
   * client, opens nothing any more, and the admin finds no session of his.
   */
  test('a person who works in a client and ends all their own sessions reaches nothing of that client any more', {
    tags: ['SIT-IAM-14', 'BEH-IAM-05', 'P1'],
    retries: 0,
    timeout: 22 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = poolUser('client-sessions');
    const client = data.name('stolen-laptop');
    const profile = data.name('stolen-laptop-profile');
    const sessionsNow = async () => {
      await adminSignIn(fx);
      await agent.act('you are now signed in as the admin, in the console; you do not sign in as anyone else. ' + OPEN_SESSIONS, { params: { email: unique(person.email) } });
      return sessionsShown(agent);
    };
    await openPage(fx, '/');
    await createFromEssentials(agent, client, data.address('stolen-laptop'));
    await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(setupRoles().second), organisation: unique(client) } });

    await thenRemove(async () => {
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(person.email), person: unique(person.name), date: unique(shortDate(daysFromNow(1))) } });
      expect(await holders(agent), 'the person holds the profile over the client').toEqual([person.name]);

      // Given: signed in on the laptop; the admin counts his sessions in the MSP organisation
      await app.clearState();
      await signIn(fx, person.email);
      await expectSignedInAs(agent, person.email);
      const signedIn = await keepLogin(fx);
      const afterSignIn = (await sessionsNow()).length;
      expect(afterSignIn, 'his sign-in left a session').toBeGreaterThan(0);

      // Given: on the laptop, he works in the client; the laptop's login is kept
      await bringBackLogin(fx, signedIn);
      await expectSignedInAs(agent, person.email);
      await agent.act('you are signed in as {email}. ' + SWITCH_TO, { params: { email: unique(person.email), client: unique(client) } });
      expect(lower(await currentOrganization(agent)), 'he works in the client').toBe(lower(client));
      const laptop = await keepLogin(fx);

      // Then: his sessions are in the MSP organisation: the one working in the client is still listed there
      expect((await sessionsNow()).length, 'the session working in the client is listed in the MSP organisation').toBe(afterSignIn);

      // When: on his phone, from his own profile, he ends all his sessions, the one in use included
      await app.clearState();
      await signIn(fx, person.email);
      await expectSignedInAs(agent, person.email);
      await agent.act(END_ALL_OWN, { params: { email: unique(person.email) } });

      // Then: the phone opens nothing of the console
      await expectNotSignedIn({ app, agent });
      // Then: the laptop's session, which was working in the client, opens nothing any more, so nothing of the client
      await expectSessionEnded(fx, agent, laptop);

      // Then: the admin finds no session of his left
      expect(await sessionsNow()).toEqual([]);
    }, async () => {
      await adminSignIn(fx);
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(person.name) } });
      expect(await holders(agent), 'the person holds the profile no longer').not.toContain(person.name);
    });
  });

  /**
   * SIT-IAM-14 step 6: "When James then does something that needs a fresh code, he gets one for that action alone." ·
   * Watch for: "a Tier 3 action reuses an earlier code". 'tier3' is disabled and enabled again (step 5), then given
   * until tomorrow a full-admin access profile over all organisations, and signs in. On two clients the test made
   * (freshCodeForEachOffboarding): a code sent for offboarding A and never used does not offboard B, nor does his sign-in
   * code, B's own code does; offboarding A again, B's used code does not do it, and A is cancelled.
   * Only clients this test made are offboarded, which the user allows (2 Dec 2026), even if the app took a code it
   * should have refused. The codes come to his inbox, a test inbox nobody else signs in with.
   */
  test('a person enabled again gets a fresh code for an offboarding, and neither his sign-in code nor an earlier offboarding\'s code does it', {
    tags: ['SIT-IAM-14', 'BEH-IAM-04', 'EX-IAM-04.1', 'P1'],
    retries: 0,
    timeout: 35 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = poolUser('tier3');
    const [a, b] = [data.name('tier3-a'), data.name('tier3-b')];
    const role = data.name('tier3-role');
    const profile = data.name('tier3-profile');
    await openPage(fx, '/');
    await createFromEssentials(agent, a, data.address('tier3-a'));
    await createFromEssentials(agent, b, data.address('tier3-b'));

    // Given (step 5): disabled, then enabled again
    await agent.act('open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, disable this person, {email}, confirm the disable, and stop when the confirmation has closed', { params: { email: unique(person.email) } });
    await expectSwitchedOff(agent, person.email);
    await agent.act('on the Users list now shown, enable this person, {email}, confirm it if asked, and stop when the Users list shows them again', { params: { email: unique(person.email) } });
    expect(await userRow(agent, person.email)).toMatchObject({ status: 'Active' });

    await agent.act(CREATE_FULL_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await agent.act(CREATE_ALL_ORGS_PROFILE, { params: { profile: unique(profile), role: unique(role) } });
    await thenRemove(async () => {
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(person.email), person: unique(person.name), date: unique(shortDate(daysFromNow(1))) } });
      expect(await holders(agent), 'the person holds the full-admin profile').toEqual([person.name]);

      await freshCodeForEachOffboarding(fx, agent, person.email, a, b);
    }, async () => {
      await adminSignIn(fx);
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(person.name) } });
      expect(await holders(agent), 'the person holds the profile no longer').not.toContain(person.name);
    });
  });

  /**
   * BEH-IAM-04: "Every Tier 3 action asks for its own fresh code, with no grace window, for everyone including the
   * Tenant Owner." · EX-IAM-04.1: "a new code is asked for; the first code does not work again, and there is no grace
   * window, for the Tenant Owner too." The same check as the test above, for the Tenant Owner
   * (IAM_TENANT_OWNER_EMAIL_MSP, never the suite's admin), who holds every power and so may offboard. Run only when the
   * owner's inbox is one the suite reads (iam.ts, ownerInboxMissing). Only clients this test made are offboarded.
   * `alone`: it signs in as the Tenant Owner and reads codes from the owner's inbox, as access.msp.e2e.ts's owner test
   * does; tagged alone, the two never overlap (nor sit beside the guards of tenant-owner.e2e.ts, which try to disable and
   * delete the owner), so no sign-in code of the one is read as a code of the other.
   */
  test('the Tenant Owner gets a fresh code for an offboarding, and neither the sign-in code nor an earlier offboarding\'s code does it', {
    tags: [ALONE, 'BEH-IAM-04', 'EX-IAM-04.1', 'P1'],
    skip: ownerInboxMissing(),
    retries: 0,
    timeout: 25 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const owner = tenantOwnerEmail();
    const [a, b] = [data.name('owner-t3-a'), data.name('owner-t3-b')];
    await openPage(fx, '/');
    await createFromEssentials(agent, a, data.address('owner-t3-a'));
    await createFromEssentials(agent, b, data.address('owner-t3-b'));
    await freshCodeForEachOffboarding(fx, agent, owner, a, b);
  });

  /**
   * BEH-IAM-05: "when a person loses their last way into a client, that client's data leaves their view at once, inside
   * the session they already have" · SIT-IAM-08 step 3: "Where it was someone's only way into a client, that client's
   * data drops out of what they can see at once, with no new sign-in." A person of the MSP organisation, invited by the
   * test and signed in once, reaches a client of the test's own through one access profile only, until tomorrow (its
   * role reads people, so the client's Users list is data of the client they see). Signed in, they work in the client
   * and see a person the admin invited there; their login, working in the client, is kept (the kit's keepLogin). The
   * admin then revokes their row. The kept login is brought back into this browser (bringBackLogin): with no new sign-in
   * the person is still signed in (Points to note: "their session continues"), the switcher no longer offers the client
   * to switch into, and the client's person is in no Users list it shows. The switcher's read can fail: before the
   * revoke, the same kept login, brought back once, is read offering the client (a control); it is kept again after
   * that, so the login tried after the revoke is the newest. Where the console works once a kept login is brought back
   * is not read: no run has shown whether a reload reopens in the client. retries 0: the person's row is gone after a
   * first attempt.
   */
  test('a person whose last way into a client an admin revokes no longer sees it, inside the session they already have', {
    tags: ['BEH-IAM-05', 'SIT-IAM-08', 'P1'],
    retries: 0,
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = { email: data.address('admin-reach'), last: `admin-reach-${data.id}` };
    const name = `E2E ${person.last}`;
    const client = data.name('admin-reach');
    const profile = data.name('admin-reach-profile');
    const offered = async () => (await namesShown(agent, SWITCHER_NAMES)).map(lower);
    const OPEN_HOLDERS = LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open that access profile and its "People" tab, and stop when the people who hold it are shown; change nothing';
    const member = data.address('admin-reach-member');
    /** The emails a Users list of the organisation the console works in shows for a search of `member`; none when it offers no Users. */
    const memberShown = async () => {
      await agent.act(LEAVE + 'if the left navigation has "Users", open it, clear its "Search users" box, type {search} in it and stop when the list shows the result of that search; if it has no "Users", do nothing and stop', { params: { search: unique(member) } });
      return (await namesShown(agent, 'the email of every person in the Users table now shown; an empty list when no Users table is shown')).map(lower);
    };
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, data.address('admin-reach-contact'));
    // Given: a person of the client, the client's data the person will see
    await inOrganization(agent, client, own, () => agent.act(INVITE, { params: { email: unique(member) } }));

    // Given: a person of the MSP organisation, invited and signed in once (named "E2E <last>")
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(person.email) } });
    await app.clearState();
    await signIn(fx, person.email);
    await completeWelcome(fx, 'E2E', person.last);
    await adminSignIn(fx);
    await openPage(fx, '/');
    await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(setupRoles().second), organisation: unique(client) } });

    await thenRemove(async () => {
      // Given: the person holds it, until tomorrow: their only way into the client
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(person.email), person: unique(name), date: unique(shortDate(daysFromNow(1))) } });
      expect(await holders(agent), 'the person holds the profile').toEqual([name]);

      // Given: signed in, they work in the client and see its person; the session, working in the client, is kept
      await app.clearState();
      await signIn(fx, person.email);
      await expectSignedInAs(agent, person.email);
      await agent.act('you are signed in as {email}. ' + SWITCH_TO, { params: { email: unique(person.email), client: unique(client) } });
      expect(lower(await currentOrganization(agent)), 'the person works in the client').toBe(lower(client));
      expect(await memberShown(), 'the person sees the client\'s person in its Users list').toEqual([member]);
      let kept = await keepLogin(fx);

      // Control: the kept login, brought back, still offers the client to switch into; it is kept again from here
      await bringBackLogin(fx, kept);
      await expectSignedInAs(agent, person.email);
      await agent.act('you are signed in as {email}; do not sign in again. ' + LEAVE + SWITCHER, { params: { email: unique(person.email), client: unique(client) } });
      expect(await offered(), 'before the revoke, the kept login offers the client').toContain(lower(client));
      await agent.act('close the organization switcher, choosing nothing, and stop');
      kept = await keepLogin(fx);

      // When: the admin revokes their row
      await adminSignIn(fx);
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(name) } });
      expect(await holders(agent), 'the person holds the profile no longer').not.toContain(name);

      // Then: in the session they already had, with no new sign-in, they are still signed in and the client is gone:
      // the switcher does not offer it any more (it did in the control above), and no Users list shown has its person
      await bringBackLogin(fx, kept);
      await expectSignedInAs(agent, person.email);
      await agent.act('you are signed in as {email}; do not sign in again. ' + LEAVE + SWITCHER, { params: { email: unique(person.email), client: unique(client) } });
      expect(await offered(), 'the client has left the person\'s view').not.toContain(lower(client));
      await agent.act('close the organization switcher, choosing nothing, and stop');
      expect(await memberShown(), 'the client\'s person has left the person\'s view').toEqual([]);
      await expectSignedInAs(agent, person.email);
    }, async () => {
      await adminSignIn(fx);
      await agent.act(OPEN_HOLDERS, { params: { profile: unique(profile) } });
      if ((await holders(agent)).includes(name)) {
        await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(name) } });
        expect(await holders(agent), 'the person holds the profile no longer').not.toContain(name);
      }
    });
  });

  /**
   * BEH-IAM-05: "A session ends on time: … never later than the strictest timeout that applies". A client of the test's
   * own has its session timeout set to the lowest value its security policy offers (the "Session timeout" slider of its
   * Settings tab, moved with the arrow keys: the organisation module's words, 1 Dec 2026), read back in minutes; a person
   * of that client then signs in and does nothing. The browser must be signed out within that timeout: the wait is for a
   * state the screen shows, bounded by the timeout itself and one step of the wait (POLL_STEP), not a fixed one. Only the
   * test's own client's policy is lowered here; the direct customer's only organisation is the admin's own, so it has no
   * version (clauses-sessions.ts, BEH-IAM-05). retries 0: the wait alone is most of the time limit.
   */
  test('a person of a client whose session timeout is at its lowest is signed out within that timeout', {
    tags: ['BEH-IAM-05', 'P1'],
    retries: 0,
    timeout: 40 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('timeout');
    const member = { email: data.address('timeout-member'), last: `timeout-member-${data.id}` };
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, data.address('timeout'));

    // Given: the client's session timeout at its lowest, saved and read back
    await openClient(agent, client, 'Settings');
    await agent.act('in the security policy, move the "Session timeout" slider down to the lowest value it offers, with the arrow keys and watching the value it shows; leave "Concurrent session limit" as it is. Save once, confirming if asked, and stop when the security policy shows as saved');
    const { timeout } = await policyShown(agent);
    expect(timeout, 'the session timeout is read in minutes').toBeGreaterThan(0);

    // Given: a person of the client, signed in through its link (BEH-IAM-02), who then does nothing. Idle from the end of
    // the name page, the last thing they do; reading the switcher's label after it is not an action.
    await inOrganization(agent, client, own, () => agent.act(INVITE, { params: { email: unique(member.email) } }));
    await app.clearState();
    await app.open(clientLink(slug));
    await signInWithCode(agent, member.email);
    await completeWelcome(fx, 'E2E', member.last);
    const idleFrom = Date.now();
    expect(lower(await currentOrganization(agent)), 'the person works in the client').toBe(lower(client));

    // Then: signed out within the timeout. The bound is the timeout itself, counted from idleFrom, plus one step of the
    // wait (POLL_STEP): nothing more for the app's clock.
    await agent.waitFor('this browser has been signed out: the screen shows a sign-in page, or says that the session has ended or expired', {
      timeout: timeout * 60_000 + POLL_STEP - (Date.now() - idleFrom),
      interval: 3_000,
    });
    await expectNotSignedIn({ app, agent });
    await adminSignIn(fx);
  });
});
