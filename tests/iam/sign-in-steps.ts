import { unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { adminSignIn } from '../app/auth.ts';
import { openPage, type Ctx } from '../app/ui.ts';
import { INVITE, inOrganization } from '../app/organizations.ts';
import { CREATE_FULL_ROLE, GIVE_ROLE } from '../app/access.ts';
import { type Client, signInThroughLink } from '../app/sign-in.ts';
import { DESCRIPTION } from './roles.ts';

/**
 * Signing in as another person, step by step through the agent, for the files whose clauses are about signing in
 * (sign-in.e2e.ts, client.msp.e2e.ts, emergency.msp.e2e.ts). The kit's `signIn` (tests/app/auth.ts) is for a person
 * who only needs to be signed in; these steps are for a test that checks what the sign-in itself shows.
 */
type Agent = TestFixtures['agent'];

const CODE_SCREEN = z.object({ heading: z.string(), sentences: z.array(z.string()), buttons: z.array(z.string()), footer: z.string() });

/**
 * What the screen after "ask for a code" says, with the person's address taken out, so that code can compare
 * two people's screens. The notification that disappears by itself is left out: it may be gone before it is read.
 * The page's footer has a field of its own: asked for "every sentence below the heading", the agent once counted
 * the footer ("Powered by Motadata") for one person and not for the other, on two identical screens (27 Nov 2026).
 */
export async function codeScreen(agent: Agent, email: string) {
  await agent.waitFor('the screen asks for the 6-digit code that was sent by email');
  const seen = await agent.extract(
    'from the sign-in screen, each exactly as written: the heading of the sign-in card; every sentence of the card between that heading and the code boxes; the label of every button and link of the card, adding " (disabled)" to one that cannot be pressed; and, apart from those, the text at the foot of the page, outside the card (empty if there is none). Leave out a notification that disappears by itself',
    { schema: CODE_SCREEN },
  );
  const blank = (text: string) => text.replaceAll(email, '(the address)');
  return { heading: blank(seen.heading), sentences: seen.sentences.map(blank).sort(), buttons: seen.buttons.map(blank).sort(), footer: blank(seen.footer) };
}

const NOTES = z.object({ notes: z.array(z.string()) });
/**
 * BEH-IAM-01: "no message … gives either away". Every notification the screen shows outside the sign-in card right
 * after a code was asked for (a toast that goes by itself), with the address blanked, so that code compares two people's.
 * Read at once, before it goes: a toast gone before one read and not the other is a difference this check reports.
 */
export async function notesShown(agent: Agent, email: string) {
  const { notes } = await agent.extract('every notification, toast or message the screen shows now outside the sign-in card, each exactly as written; an empty list when none is shown', { schema: NOTES });
  return notes.map((note) => note.replaceAll(email, '(the address)')).sort();
}

/**
 * The code screen has six boxes of one digit each ("OTP digit 1 of 6" … "6 of 6", 27 Nov 2026): typing all six digits
 * into the first box left five of them empty and the code unchecked. The step ends once the code is sent: on 1 Dec 2026
 * the screen checked the six digits by itself ("Verifying…"), and a step that had to stop at the result stopped before
 * it and called itself blocked. Waiting is waitFor's.
 */
export const WRONG_CODE = 'enter the wrong code 000000: one 0 in each of the six code boxes, until all six are filled. If the screen does not start checking the code by itself, press the button that signs in, once. Stop as soon as the code is being checked or has been checked; do not wait for the result and type nothing more';
export const CHECKED = 'the screen has finished checking the code: it no longer says it is verifying';

const REPLY = z.object({ heading: z.string(), sentences: z.array(z.string()), notes: z.array(z.string()) });
/**
 * On the code screen now shown: the wrong code 000000 is typed, and once it has been checked, the card's heading, its
 * sentences and errors, and any notification are read with the address blanked, so that code compares two people's.
 */
export async function wrongCodeReply(agent: Agent, email: string) {
  await agent.act(WRONG_CODE);
  await agent.waitFor(CHECKED);
  const seen = await agent.extract('from the sign-in screen now, each exactly as written: the heading of the sign-in card; every sentence, error and notice of the card; and every notification shown outside the card (an empty list when there is none)', { schema: REPLY });
  const blank = (text: string) => text.replaceAll(email, '(the address)');
  return { heading: blank(seen.heading), sentences: seen.sentences.map(blank).sort(), notes: seen.notes.map(blank).sort() };
}

const CURRENT = z.object({ organisation: z.string(), offered: z.array(z.string()) });

/**
 * The organisation the signed-in person is in, as the navigation's "Organization switcher and account" button shows it
 * ("MSP Wide View" and the signed-in email, 1 Dec 2026), and every organisation its menu offers. The menu is opened
 * and closed again; nothing is chosen.
 */
export async function organisationsShown(agent: Agent) {
  await agent.act('press "Organization switcher and account" in the navigation and stop when its menu is shown; choose nothing');
  const seen = await agent.extract('the name of the organization the "Organization switcher and account" button shows as the current one, and the name of every organization its open menu offers to switch to, each exactly as written; an empty list when it offers none', { schema: CURRENT });
  await agent.act('close the organization switcher without choosing anything, and stop when it has closed');
  return { organisation: seen.organisation.trim().toLowerCase(), offered: seen.offered.map((name) => name.trim().toLowerCase()) };
}

/**
 * The organisation module's `memberOf`, signing in through the client's link: invited from inside the client by the
 * admin, signed in once (signInThroughLink), then the admin signs in again. `own`: the MSP's own organization.
 */
export async function memberThroughLink(fx: Ctx, agent: Agent, client: Client, own: string, email: string, last: string): Promise<void> {
  await inOrganization(agent, client.name, own, () => agent.act(INVITE, { params: { email: unique(email) } }));
  await signInThroughLink(fx, agent, client, email, last);
  await adminSignIn(fx);
  await openPage(fx, '/');
}

/**
 * The organisation module's `signInAsClientAdmin`, signing in through the client's link: the admin, working in the
 * client, makes `role` there with every permission (CREATE_FULL_ROLE), invites `email` and gives them that role; then
 * they sign in (signInThroughLink) and are left signed in, working in the client.
 */
export async function clientAdminThroughLink(fx: Ctx, agent: Agent, admin: Client & { own: string; email: string; last: string; role: string }): Promise<void> {
  await inOrganization(agent, admin.name, admin.own, async () => {
    await agent.act(CREATE_FULL_ROLE, { params: { role: unique(admin.role), description: DESCRIPTION } });
    await agent.act(INVITE, { params: { email: unique(admin.email) } });
    await agent.act(GIVE_ROLE, { params: { email: unique(admin.email), role: unique(admin.role) } });
  });
  await signInThroughLink(fx, agent, admin, admin.email, admin.last);
}
