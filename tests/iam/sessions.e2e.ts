import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { waitForMail } from '../../lib/mailosaur.ts';
import { knownBug } from '../../lib/suites.ts';
import { adminSignIn, keepLogin, signIn } from '../app/auth.ts';
import { openPage } from '../app/ui.ts';
import { IAM_CONTEXT, IAM_SESSION, poolUser } from './iam.ts';
import { END_ALL_OWN, MY_SESSIONS, OPEN_SESSIONS, expectSessionEnded, expectSignedInAs, personSignsIn, personSignsInKept, sessionCount, sessionsShown } from './sessions.ts';
import { expectNotSignedIn, tryToSignIn } from '../app/sign-in.ts';
import { expectSwitchedOff } from './users.ts';

/**
 * Sessions: an admin ends all of a person's sessions, a person ends all their own, a disabled person keeps none,
 * ending a single session. The MSP's version, a person who reached a client, is in sessions.msp.e2e.ts.
 * Brief: SIT-IAM-14 · BEH-IAM-05 · "Points to note": "Ending a single session asks for confirmation."
 *
 * Every test signs its person in first, so that the person has a session of this test's own: the setup's first
 * sign-in is not enough. The tenant ends a session after its lifetime (about an hour on 1 Dec 2026), and in a long
 * run the setup's session of a pool user was gone before the test ran: on the MSP tenant, at minute 70, My sessions
 * listed only the one in use and "Terminate all sessions" was disabled. The admin's own sessions are never ended:
 * that would end the session this run works in.
 * A session that has been ended is tried itself: the person's login, kept when they signed in (the kit's keepLogin), is
 * brought back into this browser afterwards (bringBackLogin), and the console must not open with it (sessions.ts,
 * expectSessionEnded). That stands for the browser the person left signed in: a laptop, a phone.
 * retries 0 on every test: each one changes its pool user one way (sessions ended, disabled); a second attempt
 * would start from the changed person, and its failure would hide the first one's cause.
 */
describe('IAM sessions', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // Time limit: two sign-ins by email code (a second person's and the person's), four readings of a Sessions tab, the
  // step that ends the sessions, the wait for the notice (up to five minutes), a reading of My sessions and the kept login tried.
  test('an admin ends every session of a person', {
    tags: ['sanity', 'SIT-IAM-14', 'BEH-IAM-05', 'P1'],
    retries: 0,
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('sessions');
    const other = poolUser('sessions-other');
    const fx = { app, browser, screen };
    const readSessions = async () => (await agent.extract('every session listed in the Sessions tab now shown: its device, browser or place as written, and whether it is marked as the current one (the session in use in this browser)', { schema: MY_SESSIONS })).sessions;

    // Given: the person's sessions before this test; then another known person signs in, and then the person, once
    // each. Watch for: the list shows another person's sessions. The person's list grows by exactly one, their own
    // sign-in, although two people signed in; the other person's sign-in left them a session of their own. A session
    // of the admin's would be the one in use in this browser, which a list marks as the current one: none is.
    await openPage(fx, '/');
    await agent.act(OPEN_SESSIONS, { params: { email: unique(person.email) } });
    const before = (await readSessions()).length;
    await personSignsIn(fx, other.email);
    const kept = await personSignsInKept(fx, person.email);
    const otherBefore = await sessionCount(agent, other.email);
    expect(otherBefore, 'the other person\'s sign-in left them a session').toBeGreaterThan(0);
    await agent.act('close the profile now open, then ' + OPEN_SESSIONS, { params: { email: unique(person.email) } });
    const listed = await readSessions();
    expect(listed.length, 'the person\'s own sign-in added exactly one session, and the other person\'s none').toBe(before + 1);
    expect(listed.filter((session) => session.current), 'none of them is the one in use here').toEqual([]);

    // When
    const endedAt = new Date();
    await agent.act('end all of this person\'s sessions at once, confirm it, and stop when the Sessions tab is shown again');

    // Then, at once: none left (Watch for: a session of his survives)
    expect(await sessionsShown(agent)).toEqual([]);
    await agent.assert('the Sessions tab of this person lists no session');

    // Watch for: the admin's own session ends. Read before the person's kept login is tried, which replaces the login of
    // this browser: the admin is still in the console, on the session in use (adminSignIn afterwards would sign in anew
    // if that session had ended, and hide it). The person's profile is open over the navigation
    // (27 Nov 2026: the agent would not close it unasked).
    await agent.act('close the profile of this person, then open "My sessions" from the left navigation and stop when that page is shown');
    const { sessions } = await agent.extract('every session listed on My sessions: its device, browser or place as written, and whether it is marked as the current one', { schema: MY_SESSIONS });
    expect(sessions.filter((session) => session.current), 'the session in use is still listed, once').toHaveLength(1);

    // Then, at once (BEH-IAM-05: "at once when … an admin ends it"): the session the person had, in the browser they
    // left signed in, no longer opens the console
    await expectSessionEnded(fx, agent, kept);

    // Then: the other person's sessions are not the person's: ending the person's left every one of them
    await adminSignIn(fx);
    await openPage(fx, '/');
    await agent.act(OPEN_SESSIONS, { params: { email: unique(other.email) } });
    expect((await sessionsShown(agent)).length, 'the other person keeps all their sessions').toBe(otherBefore);

    // Then (step 3: "she could have ended them all, and he would have been told"; Depends on: "the \"your sessions were
    // ended\" notice"): an email that says his sessions were ended reaches his inbox. Read as an email (open question for
    // the brief's author: an email, the console, or both). Nobody signs in as him after endedAt, so no sign-in code can
    // be taken for it. The brief gives the notice no time limit; the wait is five minutes ("within minutes").
    const ended = (text: string) => /session/i.test(text) && /\bend(ed)?\b|terminat|signed out|revok/i.test(text);
    const told = await waitForMail(person.email, endedAt, (mail) => ended(`${mail.subject} ${mail.text}`), 5 * 60_000);
    expect(ended(`${told.subject} ${told.text}`), 'the person is told that their sessions were ended').toBe(true);
  });

  // Time limit: two sign-ins by email code (the kit tries up to 3 times each), the step that ends the sessions, the
  // admin's sign-in and a reading of the Sessions tab: more than the 3 minutes a test gets by default.
  test('a person ends all their own sessions and is signed out everywhere', {
    tags: ['SIT-IAM-14', 'BEH-IAM-05', 'P1'],
    retries: 0,
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = poolUser('own-sessions');

    // Given: two sessions of the person, like a laptop and a phone: one browser signs in and is left (its login kept,
    // then cleared: its session stays open on the server), then this browser signs in and is the one in use.
    await app.clearState();
    await signIn(fx, person.email);
    const laptop = await keepLogin(fx);
    await app.clearState();
    await signIn(fx, person.email);
    // Guard: the next step ends every session of the account in this browser (sessions.ts).
    await expectSignedInAs(agent, person.email);
    // "everywhere": the person has at least the two sessions this test made, so ending them all ends one elsewhere too
    await agent.act('you are signed in as {email}. Open "My sessions" from the navigation (under "Account") and stop when your sessions are listed', { params: { email: unique(person.email) } });
    const { sessions: own } = await agent.extract('every session listed on My sessions: its device, browser or place as written, and whether it is marked as the current one', { schema: MY_SESSIONS });
    expect(own.length, 'two sessions or more: this browser and the one left before').toBeGreaterThanOrEqual(2);

    // When: from their own profile, all their sessions, the one in use included
    await agent.act(END_ALL_OWN, { params: { email: unique(person.email) } });

    // Then, at once: this browser is signed out. It asks for the console by its address and is shown sign-in:
    // the check of "which signs him out everywhere, the phone included", not a way to move.
    await expectNotSignedIn({ app, agent });

    // Then, everywhere: the session left in the other browser, tried itself, no longer opens the console
    await expectSessionEnded(fx, agent, laptop);

    // Then, everywhere: as the admin, the person's Sessions tab lists none (the other browser's session ended too).
    // Says who is signed in now: on 27 Nov 2026, given OPEN_SESSIONS here, the agent took itself for the person,
    // whose sessions had just ended, and stopped to wait for a sign-in code while the admin's console was open.
    await adminSignIn(fx);
    await agent.act('you are now signed in as the admin, in the console; you do not sign in as anyone else. Open "Users" from the left navigation, search the list for the person whose email is {email}, open that person\'s profile and its Sessions tab, and stop when the Sessions tab is shown', { params: { email: unique(person.email) } });
    expect(await sessionsShown(agent)).toEqual([]);

    // Then (SIT-IAM-14 step 4: "ending sessions does not stop a new sign-in"): the person signs in again, by emailed code
    await app.clearState();
    await signIn(fx, person.email);
    await expectSignedInAs(agent, person.email);
  });

  // Strict, as SIT-IAM-07 has it ("The confirm says his sessions end now"): no session left once the disable is done.
  // Seen once only: on 27 Nov 2026, run 4 of 5, seconds after the disable, with the person read as disabled, the
  // Sessions tab still listed one active session ("Desktop · Chrome 159") with "Terminate all sessions" enabled;
  // runs 2, 3, 5 and 7 found none. Open question for the brief's author: must a disabled person's sessions end at
  // once, or "within minutes" (SIT-IAM-14, "Success looks like")? The user decides whether run 4 is a bug.
  // SIT-IAM-07, "a leaver is out the same day": no session left, and a new sign-in with their email does not get in.
  // The person is read as switched off, not by the status word: that is the known bug of lifecycle.e2e.ts, and it would
  // stop this test before its own checks.
  // retries 0: the test disables its person one way; a second attempt starts from a disabled person.
  test('a disabled person keeps no session and cannot sign in', {
    tags: ['SIT-IAM-14', 'SIT-IAM-07', 'P1'],
    retries: 0,
    timeout: 7 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = poolUser('disabled-sessions');
    const kept = await personSignsInKept(fx, person.email);
    await agent.act(OPEN_SESSIONS, { params: { email: unique(person.email) } });
    expect((await sessionsShown(agent)).length, 'the sign-in left a session').toBeGreaterThan(0);

    // When: the admin disables the person. The confirmation closes onto the Users list (27 Nov 2026).
    await agent.act('disable this person, {email}, confirm the disable, and stop when the confirmation has closed and the Users list is shown', { params: { email: unique(person.email) } });
    // The status is in the Users list: the profile shows none (27 Nov 2026).
    await expectSwitchedOff(agent, person.email);

    // Then (Watch for: a disabled person keeps a session)
    await agent.act('open the profile of the person with the email {email} from the Users list and its Sessions tab, and stop when the Sessions tab is shown', { params: { email: unique(person.email) } });
    expect(await sessionsShown(agent)).toEqual([]);
    await agent.assert('the Sessions tab of this person lists no session');

    // Then: the session they had before the disable, tried itself, no longer opens the console
    await expectSessionEnded(fx, agent, kept);

    // Then, the same day: their email does not get them back in. A code may be sent or not: either way they stay out.
    await app.clearState();
    await app.open('/');
    await tryToSignIn(agent, person.email);
    await expectNotSignedIn({ app, agent });
  });

  // "Points to note" has no brief id: this test carries a priority only. A known bug is not retried by the runner.
  test('ending a single session asks for confirmation', {
    ...knownBug('27 Nov 2026: "Revoke session" in a session\'s "Session actions" ended that session at once: no confirmation, the toast "Session revoked", and the Sessions tab then read "No active sessions"', 'P2'),
    retries: 0,
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('session-one'); // a session of this person is ended: a label of its own
    await personSignsIn({ app, browser, screen }, person.email);
    await agent.act(OPEN_SESSIONS, { params: { email: unique(person.email) } });
    const before = await sessionsShown(agent);
    expect(before, 'the sign-in left a session to end').not.toEqual([]);

    // When: one session, not all of them ("Session actions" → "Revoke session", 27 Nov 2026). The step only
    // chooses the action: whether a confirmation follows is the check below, not the step's.
    await agent.act('open "Session actions" of one session on this Sessions tab, any one of them, and choose "Revoke session", which ends that one session only. Press nothing after that, and stop at whatever the screen shows next');

    // Then: a confirmation asks first, and cancelling it leaves the session
    await agent.assert('a confirmation asks before the session is ended');
    await agent.act('cancel that confirmation and stop when the Sessions tab is shown again');
    expect(await sessionsShown(agent)).toHaveLength(before.length);
  });
});
