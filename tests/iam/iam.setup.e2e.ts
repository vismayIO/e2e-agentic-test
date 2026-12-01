import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, unique } from 'e2e';
import { test } from '@e2e-dev/web';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, completeWelcome, rememberAdmin, signIn } from '../app/auth.ts';
import { sweepIam } from '../app/cleanup-iam.ts';
import { openPage, shortDate } from '../app/ui.ts';
import { IAM_CONTEXT, IAM_PREFIX, IAM_SESSION, INVITE_BY_EMAIL, POOL, POOL_FILE, iamNames, type PoolFile, type PoolLabel, type PoolUser } from './iam.ts';
import { tenant } from '../../lib/tenant.ts';

/**
 * IAM setup, once per run:
 *   1. admin login (the kit): the saved login if it works, otherwise one OTP
 *   2. remove the `iam-e2e-` data of finished runs: `sweepIam` (the kit, tests/app/cleanup-iam.ts), in code
 *   3. the pool of disposable users: one invite → each one's first sign-in (Mailosaur OTP, the kit) → name
 *   4. on the MSP tenant only: an access profile of its own for the OWNERS ('sa-owner', 'shared', 'sa-leaver'): the
 *      service-account owner picker listed only members with a direct access profile (not even the admin, 23 Nov
 *      2026). Access profiles are the MSP's way of giving roles (brief, "Words used here"): a direct customer has none,
 *      and what its owner picker asks of a person has not been seen yet.
 *   5. session save — every IAM test reuses it
 *
 * Names are made in this file's scope: a retry imports the file again, so a retry makes a new pool. The
 * half-made pool of the previous attempt is removed once it is older than 3 hours.
 *
 * Time limit, 45 minutes.
 *   - Timed on 27 Nov 2026 with a pool of 8 and nothing old to remove: 216 s to 240 s for the whole setup, of
 *     which about 155 s were the 8 code sign-ins with their name page (about 19 s each, in code). The rest is
 *     the agent's: the invite, the search for the pool, the owners' profile and its holders.
 *   - With the pool of 21 (one invite of 21 addresses, 21 code sign-ins): an estimate of 9 to 10 minutes, not
 *     timed yet (run 7 passed with 16). Every sign-in asks Mailosaur for one code; the invite is one send of the form.
 *   - step 2: on a normal night, the data of one run (the pool, the owners' profile, what the tests left). A
 *     backlog costs about 10 seconds a person: 60 old users took 590 s (27 Nov 2026).
 * The nightly's regression stage has 45 minutes for this setup and every test (nightly.config.ts), so that
 * backlog does not fit into a nightly. Lower the number once a run without a backlog has been timed.
 */
const { id, address, name } = iamNames();
const pool = Object.fromEntries(
  POOL.map((label) => [label, { email: address(label), name: `E2E ${label}-${id}` }]),
) as Record<PoolLabel, PoolUser>;
const emails = POOL.map((label) => pool[label].email);
/** The pool users a service account may be given to: they hold `ownersProfile` directly. */
const OWNERS = ['sa-owner', 'shared', 'sa-leaver'] as const;
const ownersProfile = name('owners');

test.setup('sign in as the admin and prepare IAM test users', {
  sessions: [IAM_SESSION],
  timeout: 45 * 60_000,
  agentContext: IAM_CONTEXT,
}, async ({ app, browser, screen, session, agent }) => {
  const fx = { app, browser, screen };
  console.log(`[iam setup] admin login: ${(await adminSignIn(fx)) === 'reused' ? 'saved login reused, no OTP' : 'new OTP login'}`);

  await sweepIam(fx, IAM_PREFIX);

  // The pool. The agent starts on the console's first page, as in every test: the cleanup leaves the screen of
  // its last removal (26 Nov 2026: the "Invitations & imports" drawer, after a cancelled invitation).
  await openPage(fx, '/');
  // The pool's addresses are new in this run, so "already in use" can only mean that this step has sent them
  // already: on 27 Nov 2026 a replay sent them, the agent took over and sent them again, was refused, and failed
  // the step. Whether every address is listed is the exact check below.
  await agent.act(
    `${INVITE_BY_EMAIL}. If the form answers that these addresses are already in use, they were sent by this step a moment ago: do not send them again; close the invite form and stop when the Users list is shown`,
    { params: { emails: unique(emails.join(', ')) } },
  );
  await agent.act('search the Users list for {run} and stop when the list shows the result of that search', { params: { run: unique(`${IAM_PREFIX}-${id}-`) } });
  expect(await namesShown(agent, 'the email of every person in the Users table'), 'every pool address is listed after the invite').toEqual(expect.arrayContaining(emails));

  await rememberAdmin(fx); // the current tokens into the file — after the pool sign-ins the admin comes back from it
  for (const label of POOL) {
    await app.clearState();
    await signIn(fx, pool[label].email);
    await completeWelcome(fx, 'E2E', `${label}-${id}`); // = pool[label].name
  }
  await adminSignIn(fx);

  const made: PoolFile = { ...pool, ...(tenant() === 'msp' ? await ownersProfileOnMsp() : {}) };
  mkdirSync(dirname(POOL_FILE), { recursive: true });
  writeFileSync(POOL_FILE, JSON.stringify(made, null, 2));
  await rememberAdmin(fx);
  await session.save(IAM_SESSION);

  /** Step 4: the owners' access profile, and the day it was given (read by ownersProfileName / ownersProfileGrantedOn). */
  async function ownersProfileOnMsp(): Promise<Pick<PoolFile, 'ownersProfile' | 'ownersProfileGrantedOn'>> {
    // "Approver": a role the Roles list showed on 26 Nov 2026, and the one the earlier setup gave this profile.
    // The order of the form is spelled out: on 27 Nov 2026 the open list of roles covered the form, taps were
    // refused, and "Create access profile" was pressed while it was still disabled.
    await agent.act(
      'open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role "Approver" for the MSP owner organization. In the form, choose "Approver" in the list of roles and close that list before you choose the organization; choose "MSP owner organization" and close that list too, then create the profile once. Stop when the profile has been created',
      { params: { profile: unique(ownersProfile) } },
    );
    // Both holders in one step: given one person per step, "give it to nobody else" was read as "nobody else may
    // hold it", and the second step took the first holder for a mistake and stopped (27 Nov 2026).
    const [first, second, third] = OWNERS.map((label) => pool[label]);
    await agent.act(
      'give the access profile {profile} directly to exactly these three people, with no end date: {first} (email {firstEmail}), {second} (email {secondEmail}) and {third} (email {thirdEmail}). Give it to nobody else, and stop when all three of them are listed among the people who hold the profile',
      {
        params: {
          profile: unique(ownersProfile),
          first: unique(first.name), firstEmail: unique(first.email),
          second: unique(second.name), secondEmail: unique(second.email),
          third: unique(third.name), thirdEmail: unique(third.email),
        },
      },
    );
    const ownersProfileGrantedOn = shortDate(new Date()); // the day of the grant, for "who gave it and when" (audit.e2e.ts)
    expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'all three owners hold the profile').toEqual(expect.arrayContaining(OWNERS.map((label) => pool[label].name)));
    return { ownersProfile, ownersProfileGrantedOn };
  }
});
