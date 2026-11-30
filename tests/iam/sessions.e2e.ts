import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { knownBug } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, signIn } from '../app/auth.ts';
import { openPage } from '../app/ui.ts';
import { DISABLED_STATUS, IAM_CONTEXT, IAM_SESSION, poolUser } from './iam.ts';

/**
 * Sessions: an admin ends all of a person's sessions, a person ends all their own, a disabled person keeps none,
 * ending a single session.
 * Brief: SIT-IAM-14 · BEH-IAM-05 · "Points to note": "Ending a single session asks for confirmation."
 *
 * Each pool user has exactly one session: their first sign-in in the setup. The admin's own sessions are never
 * ended: that would end the session this run works in.
 * retries 0 on every test: each one changes its pool user one way (sessions ended, disabled); a second attempt
 * would start from the changed person, and its failure would hide the first one's cause.
 */
type Agent = TestFixtures['agent'];

/** From the console's first page to one person's Sessions tab, the way an admin goes there. */
const OPEN_SESSIONS = 'open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email and its Sessions tab, and stop when the Sessions tab is shown';

/** One line per session the open Sessions tab lists: its count is what code compares. */
const sessionsShown = (agent: Agent) =>
  namesShown(agent, 'one entry for every session listed in the Sessions tab now shown (its device, browser or place, as written)');

const ACCOUNT = z.object({ email: z.string() });

const PEOPLE = z.object({ people: z.array(z.object({ email: z.string(), status: z.string() })) });

const MY_SESSIONS = z.object({ sessions: z.array(z.object({ description: z.string(), current: z.boolean() })) });

describe('IAM sessions', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  test('an admin ends every session of a person', {
    tags: ['sanity', 'SIT-IAM-14', 'BEH-IAM-05', 'P1'],
    retries: 0,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('sessions');
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_SESSIONS, { params: { email: unique(person.email) } });

    // Given: the one session of the setup's sign-in, and no one else's (Watch for: the list shows another person's
    // sessions). One session alone would also be the admin's: the session in use in this browser, which a list
    // marks as the current one. So it is one session, and it is not the current one.
    const { sessions: listed } = await agent.extract('every session listed in the Sessions tab now shown: its device, browser or place as written, and whether it is marked as the current one (the session in use in this browser)', { schema: MY_SESSIONS });
    expect(listed.map((session) => session.current), 'one session, the person\'s, not the one in use here').toEqual([false]);

    // When
    await agent.act('end all of this person\'s sessions at once, confirm it, and stop when the Sessions tab is shown again');

    // Then: none left (Watch for: a session of his survives)
    expect(await sessionsShown(agent)).toEqual([]);
    await agent.assert('the Sessions tab of this person lists no session');

    // Watch for: the admin's own session ends. The admin is still in the console, on the session in use.
    // The person's profile is open over the navigation (27 Nov 2026: the agent would not close it unasked).
    await agent.act('close the profile of this person, then open "My sessions" from the left navigation and stop when that page is shown');
    const { sessions } = await agent.extract('every session listed on My sessions: its device, browser or place as written, and whether it is marked as the current one', { schema: MY_SESSIONS });
    expect(sessions.filter((session) => session.current), 'the session in use is still listed, once').toHaveLength(1);
  });

  // Time limit: a sign-in by email code (the kit tries up to 3 times), the step that ends the sessions, the admin's
  // sign-in and a reading of the Sessions tab: more than the 3 minutes a test gets by default.
  test('a person ends all their own sessions and is signed out everywhere', {
    tags: ['SIT-IAM-14', 'BEH-IAM-05', 'P1'],
    retries: 0,
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = poolUser('own-sessions');

    // Given: the person signs in here, so that they have two sessions: this one and the setup's
    await app.clearState();
    await signIn(fx, person.email);
    // Guard: the next step ends every session of the account in this browser, and a recorded step may be replayed
    // there. It must be the person's, never the admin's (that would also sign out every test running beside this one).
    // A pool user's console names its account, by its email, in the account menu of the navigation (27 Nov 2026);
    // read straight after the sign-in, the page was still only its title, so the read waits for the navigation first.
    await agent.waitFor('the console has finished loading: its navigation is shown, with the account menu that names the account signed in');
    const { email: signedInAs } = await agent.extract('the email of the account this browser is signed in to, exactly as the screen shows it (for example in the account menu of the navigation)', { schema: ACCOUNT });
    expect(signedInAs, 'this browser is signed in as the pool person, not the admin').toBe(person.email);

    // When: from their own profile, all their sessions, the one in use included
    await agent.act('you are signed in as {email}. From your own profile or "My sessions" (under "Account"), end all of your own sessions, the one in use now included, confirm it, and stop at whatever the screen shows next', { params: { email: unique(person.email) } });

    // Then, at once: this browser is signed out. It asks for the console by its address and is shown sign-in:
    // the check of "which signs him out everywhere, the phone included", not a way to move.
    await app.open('/users');
    await agent.waitFor('the page has finished loading and shows either a sign-in page or the Users list');
    expect(await namesShown(agent, 'the email of every person in a Users table')).toEqual([]);
    await agent.assert('this is a sign-in page; the console did not open');

    // Then, everywhere: as the admin, the person's Sessions tab lists none (the setup's session ended too).
    // Says who is signed in now: on 27 Nov 2026, given OPEN_SESSIONS here, the agent took itself for the person,
    // whose sessions had just ended, and stopped to wait for a sign-in code while the admin's console was open.
    await adminSignIn(fx);
    await agent.act('you are now signed in as the admin, in the console; you do not sign in as anyone else. Open "Users" from the left navigation, search the list for the person whose email is {email}, open that person\'s profile and its Sessions tab, and stop when the Sessions tab is shown', { params: { email: unique(person.email) } });
    expect(await sessionsShown(agent)).toEqual([]);
  });

  // Strict, as SIT-IAM-07 has it ("The confirm says his sessions end now"): no session left once the disable is done.
  // Seen once only: on 27 Nov 2026, run 4 of 5, seconds after the disable, with the person read as disabled, the
  // Sessions tab still listed one active session ("Desktop · Chrome 159") with "Terminate all sessions" enabled;
  // runs 2, 3, 5 and 7 found none. Open question for the brief's author: must a disabled person's sessions end at
  // once, or "within minutes" (SIT-IAM-14, "Success looks like")? The user decides whether run 4 is a bug.
  // retries 0: the test disables its person one way; a second attempt starts from a disabled person.
  test('a disabled person keeps no session', {
    tags: ['SIT-IAM-14', 'P1'],
    retries: 0,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('disabled-sessions');
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_SESSIONS, { params: { email: unique(person.email) } });
    expect(await sessionsShown(agent), 'one sign-in, one session').toHaveLength(1);

    // When: the admin disables the person. The confirmation closes onto the Users list (27 Nov 2026).
    await agent.act('disable this person, {email}, confirm the disable, and stop when the confirmation has closed and the Users list is shown', { params: { email: unique(person.email) } });
    // The status is in the Users list: the profile shows none (27 Nov 2026).
    const { people } = await agent.extract('the email and the status of every person in the Users table, each exactly as written; an empty list when none is shown', { schema: PEOPLE });
    expect(people.find((row) => row.email === person.email), 'the person is disabled').toEqual({ email: person.email, status: DISABLED_STATUS });

    // Then (Watch for: a disabled person keeps a session)
    await agent.act('open the profile of the person with the email {email} from the Users list and its Sessions tab, and stop when the Sessions tab is shown', { params: { email: unique(person.email) } });
    expect(await sessionsShown(agent)).toEqual([]);
    await agent.assert('the Sessions tab of this person lists no session');
  });

  // "Points to note" has no brief id: this test carries a priority only. A known bug is not retried by the runner.
  test('ending a single session asks for confirmation', {
    ...knownBug('27 Nov 2026: "Revoke session" in a session\'s "Session actions" ended that session at once: no confirmation, the toast "Session revoked", and the Sessions tab then read "No active sessions"', 'P2'),
    retries: 0,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('session-one'); // a session of this person is ended: a label of its own
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_SESSIONS, { params: { email: unique(person.email) } });
    const before = await sessionsShown(agent);
    expect(before, 'the setup\'s sign-in left a session to end').not.toEqual([]);

    // When: one session, not all of them ("Session actions" → "Revoke session", 27 Nov 2026). The step only
    // chooses the action: whether a confirmation follows is the check below, not the step's.
    await agent.act('open "Session actions" of the first session listed and choose "Revoke session", which ends that one session only. Press nothing after that, and stop at whatever the screen shows next');

    // Then: a confirmation asks first, and cancelling it leaves the session
    await agent.assert('a confirmation asks before the session is ended');
    await agent.act('cancel that confirmation and stop when the Sessions tab is shown again');
    expect(await sessionsShown(agent)).toHaveLength(before.length);
  });
});
