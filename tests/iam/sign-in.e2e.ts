import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { latestCode } from '../../lib/mailosaur.ts';
import { ALONE } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, completeWelcome, signIn } from '../app/auth.ts';
import { openPage } from '../app/ui.ts';
import { IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, iamNames, poolUser } from './iam.ts';
import { CHECKED, WRONG_CODE, codeScreen, notesShown, organisationsShown, wrongCodeReply } from './sign-in-steps.ts';
import { ASK_FOR_CODE, TYPE_CODE, expectNotSignedIn } from '../app/sign-in.ts';
import { expectSignedInAs } from './sessions.ts';

/**
 * Signing in.
 * Brief: SIT-IAM-01 · BEH-IAM-01 · EX-IAM-01.1 · BEH-IAM-02 (a sign-in opens one organisation) · BEH-IAM-09 (an address
 * typed in capitals, with spaces) · BEH-IAM-15 · BEH-IAM-26
 *
 * The "known email" is a pool user, never the admin: asking for a new code for the admin could void the code of
 * a setup sign-in in progress. So this describe is on the IAM session (it runs after the setup made the pool),
 * and a test that needs a signed-out browser clears the state first.
 * `/login` is this tenant's own sign-in page: each tenant is a deployment of its own, and its address is the
 * organisation's sign-in link of the brief (BEH-IAM-01: "On an organisation's sign-in link").
 * The console is one page: a test moves the way a user does. An address is opened only where another person
 * signs in (state cleared, then the sign-in page), and where typing the console's address is the clause's check
 * (`expectNotSignedIn`, and the invitee on the name page). The steps are in sign-in-steps.ts.
 * The rate-limit reply of BEH-IAM-01 / EX-IAM-01.1 is a test of its own, tagged `alone`: hitting the limit may lock
 * every sign-in of the machine the run is on (if it counts per network), so it runs with nothing else on the tenant.
 * Not here: a client's own sign-in link (client.msp.e2e.ts) and the emergency sign-in (SIT-IAM-06, emergency.msp.e2e.ts).
 */
type Agent = TestFixtures['agent'];

const data = iamNames();

const PEOPLE = z.object({ people: z.array(z.object({ email: z.string(), name: z.string(), status: z.string() })) });

/** The Users row of one person, read by the agent and picked by code; `undefined` when the list does not show them. */
async function userRow(agent: Agent, email: string) {
  await agent.act('open "Users" from the left navigation, search the list for {email} and stop when the list shows the result of that search', { params: { email: unique(email) } });
  const { people } = await agent.extract('the email, the name and the status of every person in the Users table, each exactly as written; an empty list when none is shown', { schema: PEOPLE });
  return people.find((person) => person.email === email);
}

describe('IAM sign-in', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  test('a known and an unknown email see the same code screen', { tags: ['BEH-IAM-01', 'EX-IAM-01.1', 'P0'] }, async ({ app, agent }) => {
    const known = poolUser('shared').email;
    const unknown = data.address('nobody'); // an address that has no account

    await app.clearState();
    await app.open('/login');
    await agent.act(ASK_FOR_CODE, { params: { email: unique(known) } });
    const notesForKnown = await notesShown(agent, known);
    const forKnown = await codeScreen(agent, known);

    await app.clearState(); // another person, in a browser of their own
    await app.open('/login');
    await agent.act(ASK_FOR_CODE, { params: { email: unique(unknown) } });
    const notesForUnknown = await notesShown(agent, unknown);

    // Then, exactly: the same heading, the same sentences, the same ways to go on, and the same notifications
    expect(await codeScreen(agent, unknown)).toEqual(forKnown);
    expect(notesForUnknown, 'the same notifications').toEqual(notesForKnown);
    await agent.assert('nothing on the screen says that this address has no account, is unknown or cannot sign in');
  });

  /**
   * BEH-IAM-01: "… look exactly the same until the person proves their inbox". A wrong code proves nothing, so the
   * reply to it is the same for a known and an unknown address: the card's heading, its sentences and errors, and any
   * notification, read once the code has been checked, with the address blanked. The known address is 'shared', which
   * may be given a wrong code (iam.ts, POOL).
   */
  test('a known and an unknown email get the same reply to a wrong code', { tags: ['BEH-IAM-01', 'EX-IAM-01.1', 'P0'] }, async ({ app, agent }) => {
    const reply = async (email: string) => {
      await app.clearState();
      await app.open('/login');
      await agent.act(ASK_FOR_CODE, { params: { email: unique(email) } });
      await agent.waitFor('the screen asks for the 6-digit code that was sent by email');
      return wrongCodeReply(agent, email);
    };
    const forKnown = await reply(poolUser('shared').email);
    expect(await reply(data.address('nobody-code')), 'the same reply to a wrong code').toEqual(forKnown);
  });

  /**
   * EX-IAM-01.1: "When both addresses are entered on Acme's sign-in link, and each is then tried until the rate limit is
   * hit · Then both see the same screen, the same message and the same rate-limit reply" · BEH-IAM-01: "no … rate-limit
   * reply gives either away". The known address is a person this test invites and signs in once (so that no other
   * test's person is locked), the unknown one has no account. The two are tried in turn, one try each, each in a browser
   * of its own: ask for a code and type a wrong one, until both screens say the tries are limited. Every reply is read
   * with the address blanked, and code compares the n-th reply of one with the n-th of the other, the rate-limit reply
   * included. The brief does not say how the limit counts (per address or per network) nor after how many tries: the
   * comparison holds when it counts per address, and MAX_TRIES bounds the run without failing it (both open questions
   * for the brief's author, clauses-sessions.ts). `alone`: the limit may count per network and lock every sign-in from this machine for
   * a while.
   */
  test('a known and an unknown email tried until the rate limit get the same replies, the rate-limit reply included', {
    tags: [ALONE, 'BEH-IAM-01', 'EX-IAM-01.1', 'P0'],
    retries: 0,
    timeout: 25 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const MAX_TRIES = 10; // a bound of the run: the brief gives no number
    const known = { email: data.address('limit-known'), last: `limit-known-${data.id}` };
    const unknown = data.address('limit-unknown');
    const LIMIT_REPLY = z.object({ limited: z.boolean(), heading: z.string(), sentences: z.array(z.string()), notes: z.array(z.string()) });

    // Given: a known address, with an account, signed in once
    await openPage(fx, '/');
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(known.email) } });
    await app.clearState();
    await signIn(fx, known.email);
    await completeWelcome(fx, 'E2E', known.last);

    /** One try of `email` in a browser of its own: a code asked for and, unless the screen already says the tries are limited, a wrong one typed. */
    const tryOnce = async (email: string) => {
      await app.clearState();
      await app.open('/login');
      await agent.act(ASK_FOR_CODE, { params: { email: unique(email) } });
      await agent.waitFor('the screen has finished the request: it asks for the 6-digit code, or says that the person must wait or has tried too often');
      const asked = await agent.extract('whether the screen now says that there have been too many tries, that sign-in is limited or locked for a while, or that the person must wait before trying again', { schema: z.object({ limited: z.boolean() }) });
      if (!asked.limited) {
        await agent.act(WRONG_CODE);
        await agent.waitFor(CHECKED);
      }
      const seen = await agent.extract('from the sign-in screen now, each exactly as written: whether it says that there have been too many tries, that sign-in is limited or locked for a while, or that the person must wait before trying again; the heading of the sign-in card; every sentence, error and notice of the card; and every notification shown outside the card (an empty list when there is none)', { schema: LIMIT_REPLY });
      const blank = (text: string) => text.replaceAll(email, '(the address)');
      return { limited: seen.limited, heading: blank(seen.heading), sentences: seen.sentences.map(blank).sort(), notes: seen.notes.map(blank).sort() };
    };

    // When: the two are tried in turn until both are limited
    const forKnown: Awaited<ReturnType<typeof tryOnce>>[] = [];
    const forUnknown: Awaited<ReturnType<typeof tryOnce>>[] = [];
    while (forKnown.length < MAX_TRIES && !(forKnown.at(-1)?.limited && forUnknown.at(-1)?.limited)) {
      forKnown.push(await tryOnce(known.email));
      forUnknown.push(await tryOnce(unknown));
    }

    // Then: the two read the same, try for try, the rate-limit reply included once it is hit. The brief gives no number
    // of tries, so a limit not hit within the run's bound is no failure: the rate-limit reply is then not compared, and
    // the run's output says so (clauses-sessions.ts, RATE_QUESTIONS)
    expect(forUnknown, 'the unknown address gets the same replies, try for try').toEqual(forKnown);
    if (!forKnown.at(-1)?.limited) console.warn(`BEH-IAM-01 / EX-IAM-01.1: no rate limit within ${MAX_TRIES} tries of each address; the rate-limit reply was not compared`);
  });

  test('nobody gets in without the code', { tags: ['SIT-IAM-01', 'P0'] }, async ({ app, agent }) => {
    const email = poolUser('shared').email;
    await app.clearState();
    await app.open('/login');

    // A code was asked for and never typed
    await agent.act(ASK_FOR_CODE, { params: { email: unique(email) } });
    await expectNotSignedIn({ app, agent });

    // A code that was not the one sent: asked for again from the sign-in page the console showed. Its own words:
    // on 27 Nov 2026 the same words as the first request ended on the "Sign in" page, not on the code screen.
    await agent.act('on the sign-in page now shown, ask again for a sign-in code for the email {email} and stop when the screen asks for the 6-digit code', { params: { email: unique(email) } });
    await agent.act(WRONG_CODE);
    await agent.waitFor(CHECKED);
    await expectNotSignedIn({ app, agent });
  });

  /**
   * BEH-IAM-09: "Each email is one person's identity in an organisation: trimmed and lower-cased before any match". A
   * person this test invites (so that no other test's person gains a session) asks for a code with their address in
   * capitals and with spaces around it, types the code their inbox got, and the console opens as that person; back as
   * the admin, the list holds that one person, Active, and no second one for the address as typed.
   */
  test('an address typed in capitals and with spaces around it signs the person in as themselves', {
    tags: ['BEH-IAM-09', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const email = data.address('case-typed');
    const last = `case-typed-${data.id}`;
    const typed = `  ${email.toUpperCase()}  `;
    await openPage(fx, '/');
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(email) } });
    expect(await userRow(agent, email)).toMatchObject({ status: 'Invited' });

    // When: the code is asked for with the address as typed, spaces and capitals included
    await app.clearState();
    await app.open('/login');
    const asked = new Date();
    await agent.act('ask for a sign-in code for the email {typed}, typed into the email box exactly as given, with its spaces before and after and its capital letters, and stop on the screen that follows', { params: { typed: unique(typed) } });
    await agent.act(TYPE_CODE, { params: { code: unique(await latestCode(email, asked)) } });
    await completeWelcome(fx, 'E2E', last);

    // Then: signed in as that person, who is the one person of that address
    await expectSignedInAs(agent, email);
    await adminSignIn(fx);
    expect(await userRow(agent, email), 'the invited person, now Active').toEqual({ email, name: `E2E ${last}`, status: 'Active' });
    const { emails } = await agent.extract('the email of every person in the Users table now shown, exactly as written; an empty list when none is shown', { schema: z.object({ emails: z.array(z.string()) }) });
    expect(emails.filter((shown) => shown.trim().toLowerCase() === email), 'one person for the address, not a second for the address as typed').toHaveLength(1);
  });

  // Time limit: an invite, two readings of the Users list, a code from the inbox and the first sign-in's pages
  // are ten agent steps and one email: more than the 3 minutes a test gets by default.
  test('an invited person signs in with a code, must give a name, and becomes Active', {
    tags: ['sanity', 'SIT-IAM-01', 'BEH-IAM-02', 'BEH-IAM-15', 'BEH-IAM-26', 'P1'],
    timeout: 9 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const email = data.address('invitee');
    const last = `invitee-${data.id}`;

    // Given: invited by email only, and not Active before the first sign-in
    await openPage(fx, '/');
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(email) } });
    expect(await userRow(agent, email)).toMatchObject({ status: 'Invited' });

    // When: the invitee signs in with the code from their inbox, in a browser with no login
    await app.clearState();
    await app.open('/login');
    const asked = new Date();
    await agent.act(ASK_FOR_CODE, { params: { email: unique(email) } });
    // The whole code in one go from the first box (the boxes fill one after another): on 27 Nov 2026 a step that
    // typed the code in pieces was recorded with the old code's last five digits, and its replay sent a wrong code.
    await agent.act(TYPE_CODE, { params: { code: unique(await latestCode(email, asked)) } });

    // Watch for: an invitee reaches the workspace with no name. First by the page's own way forward…
    await agent.act('without typing a first or a last name, try once to go on to the next step, and stop at whatever the page shows');
    await agent.assert('the page still asks for the first and the last name; it has not gone on to another step or into the workspace');
    // …then by another path: the console's address typed while the name page is shown. No Users list may open.
    await app.open('/users');
    await agent.waitFor('the page has finished loading and shows a page asking for a name, a sign-in page or the Users list');
    expect(await namesShown(agent, 'the email of every person in a Users table'), 'the workspace did not open without a name').toEqual([]);
    await agent.assert('the page asks for the first and the last name, or asks the person to sign in; the workspace did not open: no Users list and no "Settings" navigation is shown');

    await agent.act('type the first name E2E and the last name {last} and go on. On every page of further details that follows, skip it without filling anything in. Stop when no page asks for details any more and the app has opened', {
      params: { last: unique(last) },
    });
    await agent.assert('the person is signed in and inside the app: this is not a sign-in page, and not a page asking for a name or other details');
    // BEH-IAM-02: "a sign-in never opens another organisation": the person is in one organisation, and no other is offered
    const shown = await organisationsShown(agent);
    expect(shown.offered.filter((organisation) => organisation !== shown.organisation), 'no other organisation is offered to the person').toEqual([]);

    // Then, back as the admin (the kit leaves the console open): the person is Active, under the name they typed
    await adminSignIn(fx);
    expect(await userRow(agent, email)).toEqual({ email, name: `E2E ${last}`, status: 'Active' });
  });
});
