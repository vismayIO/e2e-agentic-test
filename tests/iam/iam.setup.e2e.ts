import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, unique } from 'e2e';
import { test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, completeWelcome, rememberAdmin, signIn } from '../app/auth.ts';
import { sweepIam } from '../app/cleanup-iam.ts';
import { openPage, shortDate } from '../app/ui.ts';
import { IAM_CONTEXT, IAM_PREFIX, IAM_SESSION, INVITE_BY_EMAIL, OWNERS, POOL, POOL_FILE, iamNames, type PoolFile, type PoolLabel, type PoolUser } from './iam.ts';
import { DESCRIPTION, SEARCH_ROLES, rolesListed } from './roles.ts';
import { CREATE_ROLE, GIVE_ROLE } from '../app/access.ts';
import { tenant } from '../../lib/tenant.ts';

/**
 * IAM setup, once per run:
 *   1. admin login (the kit): the saved login if it works, otherwise one OTP
 *   2. remove the `iam-e2e-` data of finished runs: `sweepIam` (the kit, tests/app/cleanup-iam.ts), in code
 *   3. the pool of disposable users: one invite → each one's first sign-in (Mailosaur OTP, the kit) → name
 *   4. two roles of the setup's own (`roles` in the pool file), which every test that needs a role uses: a new tenant
 *      holds only its built-in roles, and "Approver" or "Vendor" are not the brief's. Then access of their own for the
 *      OWNERS (iam.ts), so that the service-account owner picker lists them: on the MSP
 *      tenant an access profile given directly (the picker listed only members with one, not even the admin, 23 Nov
 *      2026); on the direct tenant, which has no access profiles (brief, "Words used here"), a role given directly
 *      from the person's "Roles" tab (1 Dec 2026: the picker listed a pool user once it held a role, and not before).
 *      Code then checks the owner picker itself: every OWNER is offered.
 *   5. session save — every IAM test reuses it
 *
 * Names are made in this file's scope: a retry imports the file again, so a retry makes a new pool. The
 * half-made pool of the previous attempt is removed once it is older than 3 hours.
 *
 * Time limit, 45 minutes.
 *   - Timed on 27 Nov 2026 with a pool of 8 and nothing old to remove: 216 s to 240 s for the whole setup, of
 *     which about 155 s were the 8 code sign-ins with their name page (about 19 s each, in code). The rest is
 *     the agent's: the invite, the search for the pool, the owners' access and its holders.
 *   - With the pool of 21 (one invite of 21 addresses, 21 code sign-ins): about 9 to 10 minutes (1 Dec 2026).
 *   - step 2: on a normal night, the data of one run (the pool, the owners' access, what the tests left). A
 *     backlog costs about 10 seconds a person: 60 old users took 590 s (27 Nov 2026).
 * The nightly's regression stage has 45 minutes for this setup and every test (nightly.config.ts), so that
 * backlog does not fit into a nightly. Lower the number once a run without a backlog has been timed.
 */
const { id, address, name } = iamNames();
const pool = Object.fromEntries(
  POOL.map((label) => [label, { email: address(label), name: `E2E ${label}-${id}` }]),
) as Record<PoolLabel, PoolUser>;
const emails = POOL.map((label) => pool[label].email);
const owners = OWNERS.map((label) => pool[label]);
const ownersAccess = name('owners');
/** The two roles every test that needs a role uses (iam.ts, PoolFile): a new tenant holds only its built-in roles. */
const roles = { main: name('role-main'), second: name('role-second') };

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
  await openPage(fx, '/');

  // The setup's two roles, on every tenant, with the builder's words (roles.ts); code checks both are listed.
  for (const role of [roles.main, roles.second]) {
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
  }
  await agent.act(SEARCH_ROLES, { params: { role: unique(`${IAM_PREFIX}-${id}-role-`) } });
  expect(await rolesListed(agent), 'the setup\'s roles exist').toEqual(expect.arrayContaining([roles.main, roles.second]));

  // The only branch on the tenant: what gives the OWNERS access (an access profile on the MSP, a role on a direct
  // customer). Everything else the setup does is the same on both.
  const made: PoolFile = { ...pool, roles, ...(tenant() === 'msp' ? await ownersProfileOnMsp() : await ownersRoleOnDirect()) };

  // Step 4's check: the owner picker of a new service account offers every OWNER. Nothing is created. From the first
  // page: on 1 Dec 2026 a step that began "close any drawer …" closed the profile's drawer and called itself done.
  await openPage(fx, '/');
  await agent.act('open "Service accounts" from the left navigation, press "Create service account", open the owner list ("Select an owner"), type {run} into "Search members", and stop when the list shows the result of that search; pick nothing', {
    params: { run: unique(id) },
  });
  expect(await namesShown(agent, 'every option the open owner list offers'), 'the owner picker offers every OWNER').toEqual(expect.arrayContaining(owners.map((owner) => owner.name)));
  await agent.act('close the owner list with Escape, press "Cancel" in the "Create service account" form, discarding unsaved changes if asked, and stop when the form has closed');

  mkdirSync(dirname(POOL_FILE), { recursive: true });
  writeFileSync(POOL_FILE, JSON.stringify(made, null, 2));
  await rememberAdmin(fx);
  await session.save(IAM_SESSION);

  /** Step 4 on the MSP tenant: the owners' access profile, and the day it was given (read by ownersProfileName / ownersGrantedOn). */
  async function ownersProfileOnMsp(): Promise<Pick<PoolFile, 'ownersProfile' | 'ownersGrantedOn'>> {
    // It carries the setup's main role. The order of the form is spelled out: on 27 Nov 2026 the open list of roles
    // covered the form, taps were refused, and "Create access profile" was pressed while it was still disabled.
    await openPage(fx, '/');
    await agent.act(
      'open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for the MSP owner organization. In the form, choose {role} in the list of roles and close that list before you choose the organization; choose "MSP owner organization" and close that list too, then create the profile once. Stop when the profile has been created',
      { params: { profile: unique(ownersAccess), role: unique(roles.main) } },
    );
    // One person per step, by the whole email, with the words of the add-holder form (access.msp.e2e.ts, runs 2 to 7).
    // Given all five in one step on 1 Dec 2026, the agent gave it to "E2E import-…" instead of "E2E shared-…". Given one
    // per step with the same words, every second step saw the first one's grant on screen and called it its own wrong
    // grant (1 Dec 2026, both tenants). So each person's step has words of its own (the pool label) and starts on the
    // console's first page.
    // After each grant code reads the holders: exactly the owners given it so far, so a grant to the wrong person stops
    // the setup at that grant.
    const given: string[] = [];
    for (const label of OWNERS) {
      const owner = pool[label];
      await openPage(fx, '/');
      await agent.act(
        `give the access profile {profile} to the test person "${label}" (name {person}, email {email}). Open "Access profiles" from the left navigation, type {profile} in "Search access profiles", open that access profile and its "People" tab, and press "Add people"; do not press "Edit". Type {email} in "Search people", tick {person} and nobody else, and press "Next". Leave "Set an expiry" off, so that there is no end date, and press "Assign 1 person" once. Other people the profile lists were given it on purpose before this step. Stop when the "People" tab lists {person} under "Assigned directly"`,
        { params: { profile: unique(ownersAccess), email: unique(owner.email), person: unique(owner.name) } },
      );
      given.push(owner.name);
      expect((await namesShown(agent, 'the name of every person who holds this access profile directly')).sort(), `the profile is held by exactly the owners given it so far, ${label} last`).toEqual([...given].sort());
    }
    // The day of the grant, for "who gave it and when" (audit*.e2e.ts)
    return { ownersProfile: ownersAccess, ownersGrantedOn: shortDate(new Date()) };
  }

  /** Step 4 on the direct tenant: the setup's main role, given directly to each OWNER from their "Roles" tab. */
  async function ownersRoleOnDirect(): Promise<Pick<PoolFile, 'ownersGrantedOn'>> {
    // One person per step, each with words of its own and from the console's first page (see ownersProfileOnMsp). On
    // 1 Dec 2026 a step for 'shared' found the screen of 'sa-owner', given the role by the step before, and refused.
    // After each grant code checks whose profile is open and that its "Roles" tab holds one role: a pool person has none
    // but this one. The role's name is not compared: the tab's row did not show it on 1 Dec 2026.
    for (const label of OWNERS) {
      const owner = pool[label];
      await openPage(fx, '/');
      await agent.act(`give the role {role} to the test person "${label}" (email {email}). ${GIVE_ROLE}`, { params: { email: unique(owner.email), role: unique(roles.main) } });
      const { email, rows } = await agent.extract('the email of the person whose profile is open, exactly as written; and the number of roles listed on its "Roles" tab', { schema: z.object({ email: z.string(), rows: z.number() }) });
      expect({ email: email.trim().toLowerCase(), rows }, `the role was given to ${label}, and to nobody else on this step`).toEqual({ email: owner.email, rows: 1 });
    }
    return { ownersGrantedOn: shortDate(new Date()) };
  }
});
