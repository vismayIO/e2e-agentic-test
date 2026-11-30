import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { latestCode } from '../../lib/mailosaur.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn } from '../app/auth.ts';
import { openPage } from '../app/ui.ts';
import { IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, iamNames, poolUser } from './iam.ts';

/**
 * Signing in.
 * Brief: SIT-IAM-01 · BEH-IAM-01 · EX-IAM-01.1 · BEH-IAM-15 · BEH-IAM-26
 *
 * The "known email" is a pool user, never the admin: asking for a new code for the admin could void the code of
 * a setup sign-in in progress. So this describe is on the IAM session (it runs after the setup made the pool),
 * and a test that needs a signed-out browser clears the state first.
 * The console is one page: a test moves the way a user does. An address is opened only where another person
 * signs in (state cleared, then the sign-in page) and in `expectNotSignedIn`, which is a clause's check.
 * Not here: the rate-limit reply of BEH-IAM-01 / EX-IAM-01.1 (see coverage.ts), and Require SSO (SIT-IAM-06,
 * BEH-IAM-03): requiring SSO on the shared tenant turns off email sign-in for everyone.
 */
type Agent = TestFixtures['agent'];

const data = iamNames();

const ASK_FOR_CODE = 'ask for a sign-in code for the email {email} and stop on the screen that follows';

const CODE_SCREEN = z.object({ heading: z.string(), sentences: z.array(z.string()), buttons: z.array(z.string()), footer: z.string() });

/**
 * What the screen after "ask for a code" says, with the person's address taken out, so that code can compare
 * two people's screens. The notification that disappears by itself is left out: it may be gone before it is read.
 * The page's footer has a field of its own: asked for "every sentence below the heading", the agent once counted
 * the footer ("Powered by Motadata") for one person and not for the other, on two identical screens (27 Nov 2026).
 */
async function codeScreen(agent: Agent, email: string) {
  await agent.waitFor('the screen asks for the 6-digit code that was sent by email');
  const seen = await agent.extract(
    'from the sign-in screen, each exactly as written: the heading of the sign-in card; every sentence of the card between that heading and the code boxes; the label of every button and link of the card, adding " (disabled)" to one that cannot be pressed; and, apart from those, the text at the foot of the page, outside the card (empty if there is none). Leave out a notification that disappears by itself',
    { schema: CODE_SCREEN },
  );
  const blank = (text: string) => text.replaceAll(email, '(the address)');
  return { heading: blank(seen.heading), sentences: seen.sentences.map(blank).sort(), buttons: seen.buttons.map(blank).sort(), footer: blank(seen.footer) };
}

/**
 * A signed-out browser asks for the console by its address (the Users page) and has to be shown sign-in instead.
 * The one place in this file that opens an address in the middle of a test: it is the check of SIT-IAM-01's
 * "anyone gets in without a code" (someone without a code typing the console's address), not a way to move.
 */
async function expectNotSignedIn({ app, agent }: Pick<TestFixtures, 'app' | 'agent'>) {
  await app.open('/users');
  await agent.waitFor('the page has finished loading and shows either a sign-in page or the Users list');
  expect(await namesShown(agent, 'the email of every person in a Users table')).toEqual([]);
  await agent.assert('this is a sign-in page that asks the person to sign in; the console did not open: no Users list and no "Settings" navigation is shown');
}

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
    const forKnown = await codeScreen(agent, known);

    await app.clearState(); // another person, in a browser of their own
    await app.open('/login');
    await agent.act(ASK_FOR_CODE, { params: { email: unique(unknown) } });

    // Then, exactly: the same heading, the same sentences, the same ways to go on
    expect(await codeScreen(agent, unknown)).toEqual(forKnown);
    await agent.assert('nothing on the screen says that this address has no account, is unknown or cannot sign in');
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
    // The code screen has six boxes of one digit each ("OTP digit 1 of 6" … "6 of 6", 27 Nov 2026): typing all six
    // digits into the first box left five of them empty and the code unchecked.
    await agent.act('enter the wrong code 000000: one 0 in each of the six code boxes, until all six are filled. If the screen does not check the code by itself, press the button that signs in, once. Stop at whatever the screen shows once the code has been checked');
    await expectNotSignedIn({ app, agent });
  });

  // Time limit: an invite, two readings of the Users list, a code from the inbox and the first sign-in's pages
  // are ten agent steps and one email: more than the 3 minutes a test gets by default.
  test('an invited person signs in with a code, must give a name, and becomes Active', {
    tags: ['sanity', 'SIT-IAM-01', 'BEH-IAM-15', 'BEH-IAM-26', 'P1'],
    timeout: 8 * 60_000,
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
    await agent.act('click the first of the six code boxes and type the whole code {code} there in one go, so that the boxes fill one after another; if the screen does not check the code by itself, press the button that signs in, once. Stop on the page that opens once the code is accepted', {
      params: { code: unique(await latestCode(email, asked)) },
    });

    // Watch for: an invitee reaches the workspace with no name
    await agent.act('without typing a first or a last name, try once to go on to the next step, and stop at whatever the page shows');
    await agent.assert('the page still asks for the first and the last name; it has not gone on to another step or into the workspace');

    await agent.act('type the first name E2E and the last name {last} and go on. On every page of further details that follows, skip it without filling anything in. Stop when no page asks for details any more and the app has opened', {
      params: { last: unique(last) },
    });
    await agent.assert('the person is signed in and inside the app: this is not a sign-in page, and not a page asking for a name or other details');

    // Then, back as the admin (the kit leaves the console open): the person is Active, under the name they typed
    await adminSignIn(fx);
    expect(await userRow(agent, email)).toEqual({ email, name: `E2E ${last}`, status: 'Active' });
  });
});
