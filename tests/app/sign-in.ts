// Shared by tests/iam/ and tests/organisation/: signing in as another person by an emailed code, and checking that someone is not signed in.
import { expect, unique, type TestFixtures } from 'e2e';
import { latestCode } from '../../lib/mailosaur.ts';
import { namesShown } from './agent.ts';
import { completeWelcome } from './auth.ts';
import { clientLink } from './access.ts';
import { currentOrganization } from './organizations.ts';
import type { Ctx } from './ui.ts';

type Agent = TestFixtures['agent'];

export const ASK_FOR_CODE = 'ask for a sign-in code for the email {email} and stop on the screen that follows';

/**
 * The whole code in one go from the first box (the boxes fill one after another): on 27 Nov 2026 a step that typed the
 * code in pieces was recorded with the old code's last five digits, and its replay sent a wrong code.
 */
export const TYPE_CODE = 'click the first of the six code boxes and type the whole code {code} there in one go, so that the boxes fill one after another; if the screen does not check the code by itself, press the button that signs in, once. Stop on the page that opens once the code is accepted';

/** Asks for a code for `email` on the sign-in page now open, and types the code that arrives. */
export async function signInWithCode(agent: Agent, email: string) {
  const asked = new Date();
  await agent.act(ASK_FOR_CODE, { params: { email: unique(email) } });
  await agent.act(TYPE_CODE, { params: { code: unique(await latestCode(email, asked)) } });
}

/** Types {code} and stops once it has been checked, whatever the result: for a code that may be refused. */
export const TRY_CODE = 'click the first of the six code boxes and type the whole code {code} there in one go, so that the boxes fill one after another; if the screen does not check the code by itself, press the button that signs in, once. Stop as soon as the code is being checked or has been checked, whatever the screen then shows; type nothing more';

/**
 * For a person who must not get in: asks for a code for `email` on the sign-in page now open and, if one arrives
 * within a minute, types it and waits until it has been checked. Returns whether a code was sent: no email is one of
 * the outcomes, not a failure (any other Mailosaur error is).
 */
export async function tryToSignIn(agent: Agent, email: string): Promise<boolean> {
  const asked = new Date();
  await agent.act(ASK_FOR_CODE, { params: { email: unique(email) } });
  const code = await latestCode(email, asked).catch((error: Error) => {
    if (/^Mailosaur: no /.test(error.message)) return undefined;
    throw error;
  });
  if (code === undefined) return false;
  await agent.act(TRY_CODE, { params: { code: unique(code) } });
  await agent.waitFor('the screen has finished checking the code: it no longer says it is verifying');
  return true;
}

/**
 * A signed-out browser asks for the console by its address (`path`, the Users page of the tenant by default) and has
 * to be shown sign-in instead. It opens an address in the middle of a test because that is the check: someone
 * without a way in typing the console's address, not a way to move.
 */
export async function expectNotSignedIn({ app, agent }: Pick<TestFixtures, 'app' | 'agent'>, path = '/users') {
  await app.open(path);
  await agent.waitFor('the page has finished loading and shows either a sign-in page or the Users list');
  expect(await namesShown(agent, 'the email of every person in a Users table')).toEqual([]);
  await agent.assert('this is a sign-in page that asks the person to sign in; the console did not open: no Users list and no "Settings" navigation is shown');
}

/** A client organisation of the test's own: its name, and the slug `createFromEssentials` returned for it. */
export interface Client { name: string; slug: string }

/**
 * BEH-IAM-02: a person of a client "signs in only through its link". So a person of a client of the test's own signs in
 * through that client's link (clientLink), never through the tenant's own sign-in page, which is the MSP
 * organisation's: in a cleared browser, by code, naming themselves "E2E <last>", and left working in the client.
 */
export async function signInThroughLink(fx: Ctx, agent: Agent, client: Client, email: string, last: string): Promise<void> {
  await fx.app.clearState();
  await fx.app.open(clientLink(client.slug));
  await signInWithCode(agent, email);
  await completeWelcome(fx, 'E2E', last);
  expect((await currentOrganization(agent)).toLowerCase(), `${email} works in ${client.name}`).toBe(client.name.toLowerCase());
}
