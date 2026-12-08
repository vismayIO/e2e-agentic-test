import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { type AuthState, adminSignIn, bringBackLogin, keepLogin, signIn } from '../app/auth.ts';
import { type Ctx, openPage } from '../app/ui.ts';
import { expectNotSignedIn } from '../app/sign-in.ts';

/** Sessions, for the files that end them (sessions.e2e.ts, sessions.msp.e2e.ts). The words are those of the 27 Nov 2026 runs. */
type Agent = TestFixtures['agent'];

/** From the console's first page to one person's Sessions tab, the way an admin goes there. */
export const OPEN_SESSIONS = 'open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email and its Sessions tab, and stop when the Sessions tab is shown';

/** One line per session the open Sessions tab lists: its count is what code compares. */
export const sessionsShown = (agent: Agent) =>
  namesShown(agent, 'one entry for every session listed in the Sessions tab now shown (its device, browser or place, as written)');

export const MY_SESSIONS = z.object({ sessions: z.array(z.object({ description: z.string(), current: z.boolean() })) });

/** The signed-in person ends every session of their own, the one in use included (SIT-IAM-14 step 2). */
export const END_ALL_OWN = 'you are signed in as {email}. From your own profile or "My sessions" (under "Account"), end all of your own sessions, the one in use now included, confirm it, and stop at whatever the screen shows next';

/** Given: the person signs in once in a browser of their own, which leaves them a session; then the admin is back. */
export async function personSignsIn(fx: Ctx, email: string) {
  await fx.app.clearState();
  await signIn(fx, email);
  await adminSignIn(fx);
  await openPage(fx, '/');
}

/**
 * As `personSignsIn`, keeping the person's login (the kit's keepLogin) before the admin is back: the session is tried
 * itself later, in this browser, once something should have ended it (`expectSessionEnded`).
 */
export async function personSignsInKept(fx: Ctx, email: string): Promise<AuthState> {
  await fx.app.clearState();
  await signIn(fx, email);
  const kept = await keepLogin(fx);
  await adminSignIn(fx);
  await openPage(fx, '/');
  return kept;
}

/**
 * A kept login whose session should have ended, brought back into this browser (bringBackLogin): the console must not
 * open with it. The browser is left signed out; a test that goes on as the admin signs the admin in again.
 */
export async function expectSessionEnded(fx: Ctx, agent: Agent, kept: AuthState) {
  await bringBackLogin(fx, kept);
  await expectNotSignedIn({ app: fx.app, agent });
}

/**
 * Guard before a step that ends every session of the account in this browser: a recorded step may be replayed there,
 * and it must be the person's, never the admin's (that would also sign out every test running beside this one). A pool
 * user's console names its account, by its email, in the account menu of the navigation (27 Nov 2026); read straight
 * after the sign-in, the page was still only its title, so the read waits for the navigation first.
 */
export async function expectSignedInAs(agent: Agent, email: string) {
  await agent.waitFor('the console has finished loading: its navigation is shown, with the account menu that names the account signed in');
  const { email: signedInAs } = await agent.extract('the email of the account this browser is signed in to, exactly as the screen shows it (for example in the account menu of the navigation)', { schema: z.object({ email: z.string() }) });
  expect(signedInAs, 'this browser is signed in as the test person, not the admin').toBe(email);
}

/** The number of sessions the person with `email` has, read on their Sessions tab by the admin. */
export async function sessionCount(agent: Agent, email: string): Promise<number> {
  await agent.act(OPEN_SESSIONS, { params: { email: unique(email) } });
  return (await sessionsShown(agent)).length;
}
