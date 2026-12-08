import { expect, unique } from 'e2e';
import type { Agent } from 'e2e';
import { z } from 'zod';
import { latestCode } from '../../lib/mailosaur.ts';
import { namesShown } from '../app/agent.ts';
import { ESCAPE, LEAVE } from '../app/access.ts';
import { searchClients } from '../app/organizations.ts';
import { IAM_PREFIX } from './iam.ts';

/**
 * Client organisations of the tests' own and the access that reaches them, for the MSP files that need a client
 * (access.msp.e2e.ts, client.msp.e2e.ts, custom-fields.msp.e2e.ts, emergency.msp.e2e.ts, provisioning.msp.e2e.ts, sessions.msp.e2e.ts). A client is made with the organisation module's own
 * steps (createFromEssentials, tests/app/organizations.ts: "Skip setup & create"), named `iam-e2e-…`, and is
 * never the read-only "acme". The tests do not offboard them: removing prefixed clients of earlier runs (offboarding
 * them) is the shared cleanup's (tests/app/cleanup-iam.ts, decided 2 Dec 2026, not written yet), so until it is they
 * stay on the tenant. Two tests offboard a client of their own, as what they check: the Tier 3 test (sessions.msp.e2e.ts)
 * and the owner of an active service account in an offboarded client (service-accounts.msp.e2e.ts).
 *
 * The words are those the traces showed: the role builder ("Create role", "Description", "Next", "Save role"), the
 * access-profile form ("Access to all organizations", "Select organizations"), the add-holder form ("Add people",
 * "Search people", "Set an expiry", "Assign 1 person") and the switcher ("Organization switcher and account",
 * "Search organizations"), runs 2 to 7 and 1 Dec 2026.
 */

/** The Access profiles list searched for {profile} (a name or a prefix). */
export const SEARCH_PROFILES = LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds and stop when the list shows the result of that search';

/** Deletes the test's own access profile {profile} by its name, with no replacement, and reads that it is gone. */
export async function removeProfile(agent: Agent, profile: string) {
  await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds; if {profile} is listed, delete that access profile, which this test made: remove it without a replacement, confirm it, typing the word the dialog asks for if it asks for one. Stop when the Access profiles list is shown again', { params: { profile: unique(profile) } });
  await agent.act(SEARCH_PROFILES, { params: { profile: unique(profile) } });
  expect(await namesShown(agent, 'the name of every access profile in the Access profiles list'), 'the test\'s profile is removed').not.toContain(profile);
}

/**
 * An access profile carrying {role} over the MSP's own organisation and the test's own clients {clients} (their names,
 * "and" between them), "Access to all organizations" off: a test person who works in the MSP organisation for those
 * clients, and in each of them through the switcher.
 */
export const CREATE_PROFILE_OVER_CLIENTS = LEAVE + `open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for "MSP owner organization" and the client organizations {clients}, and no other organization. In the form, choose {role} in the list of roles and close that list; leave the switch "Access to all organizations" off; open "Select organizations", choose "MSP owner organization" and each of {clients}, and close that list too; then create the profile once. ${ESCAPE}. Stop when the profile has been created`;

/** Moves the signed-in person into {client} through the switcher. */
export const SWITCH_TO = LEAVE + 'press "Organization switcher and account" in the navigation, type {client} in its "Search organizations", choose {client}, and stop when the console shows that organization as the current one';

/**
 * The Tier 3 action: offboarding a client organisation (brief "Words used here": "Tier 3 asks for a fresh one-time code
 * sent to the admin's email"; organisation brief SIT-OM-08 step 4, "enters a fresh code"). No trace has shown the
 * offboarding's own screens yet ("Offboard" in a client's row menu was seen on 1 Dec 2026): the steps are named as the
 * organisation brief has them (a summary naming the client, a reason, the consent, the emailed code), and the agent
 * finds them. Only a client this test made is ever offboarded: its name is read on the offboarding and checked in code
 * before any code is entered.
 */
export const START_OFFBOARD = 'choose "Offboard" from the row menu of the organization {client} in the Client organizations list now shown, and stop when the first step of the offboarding is shown; pick, tick and type nothing yet';
export const SUMMARY_NAMES = 'the name of the organization this offboarding is about, as its summary or first step names it, exactly as written';
export const TO_CODE = 'pick any reason for the offboarding where one is asked, and go on through its steps, ticking the consent where it is asked, to the step that asks for the six-digit code sent by email, and stop there. If that step has a button that sends the code, press it once; type no code';
export const ENTER_CODE = 'type the six-digit code {code} into the offboarding\'s code field, replacing whatever it holds; if the step does not check the code by itself, press the button that checks it, once. Stop as soon as the code has been checked, whatever the screen then shows';
export const CODE_CHECKED = 'whether the offboarding accepted the code just entered and went ahead (true), or did not accept it and still asks for a code (false); and the message the step shows about the code, exactly as written (empty when none)';
export const FINISH = 'if the offboarding asks for anything more to finish, confirm it once; stop when it says the organization has been offboarded, or when the Client organizations list is shown';
export const CANCEL = 'cancel the offboarding without going any further, confirming that you leave it if asked, and stop when the Client organizations list is shown';
export const CHECKED = z.object({ accepted: z.boolean(), message: z.string() });

/** Opens the offboarding of `client` (one of the test's own) and reads that it is about that client. */
export async function startOffboarding(agent: Agent, client: string) {
  expect(client.startsWith(`${IAM_PREFIX}-`), `${client} is a client this test made`).toBe(true);
  await searchClients(agent, client);
  await agent.act(START_OFFBOARD, { params: { client: unique(client) } });
  expect((await agent.extract(SUMMARY_NAMES, { schema: z.object({ name: z.string() }) })).name, 'the offboarding is about the test\'s own client').toBe(client);
}

/** On the offboarding's code step: types `code` and reads whether it was accepted. */
export async function enterCode(agent: Agent, code: string) {
  await agent.act(ENTER_CODE, { params: { code: unique(code) } });
  return agent.extract(CODE_CHECKED, { schema: CHECKED });
}

/**
 * The code of an offboarding just asked for: the newest email with a code that `email` received after `since`, the
 * moment the offboarding's code step was reached. The brief says only that the code is "sent to the admin's email",
 * not what that email says, so nothing in it is required. Each caller's inbox is one only that test signs in with,
 * and `since` is after its sign-in code arrived; the caller compares the code with the codes it read before.
 */
export const offboardCode = (email: string, since: Date) => latestCode(email, since);

/**
 * `email` (a person signed in by code, holding the power to offboard; their inbox is a Mailosaur one) offboards
 * `client`, one of the test's own, with the code sent for it; code reads that the code was accepted.
 */
export async function offboard(agent: Agent, email: string, client: string) {
  await startOffboarding(agent, client);
  const asked = new Date();
  await agent.act(TO_CODE);
  expect(await enterCode(agent, await offboardCode(email, asked)), 'the code sent for this offboarding is accepted').toMatchObject({ accepted: true });
  await agent.act(FINISH);
}
