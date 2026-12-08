import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { createFromEssentials, currentOrganization, inOrganization, searchClients, statusShown } from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';
import { IAM_SESSION, iamNames, ownersProfileName, poolUser, setupRoles } from './iam.ts';
import { DESCRIPTION, roleCount } from './roles.ts';
import { CREATE_ALL_ORGS_PROFILE, CREATE_FULL_ROLE, CREATE_ROLE, GIVE_ROLE, GIVE_UNTIL, LEAVE, REVOKE_HOLDER, clientLink } from '../app/access.ts';
import { offboard, removeProfile } from './clients.ts';
import { expectSignedInAs } from './sessions.ts';
import { signInWithCode } from '../app/sign-in.ts';
import { clientAdminThroughLink, memberThroughLink } from './sign-in-steps.ts';
import {
  AFRESH, CANCEL_CREATE, CREATE, DISABLE_KEY, DROP_OWNER_CHANGE, FINISH_CREATE, OPEN_USER, OWNER_OPTIONS, REASSIGN, SA_CONTEXT,
  SEARCH_NEW_OWNER, START_CREATE, TRY_OWNER, accountRow, accountRows, addKey, credentials, details, expectStoppedFor, onlyActiveOwners, openAccount,
  revokeKeys, userStatus,
} from './service-accounts.ts';

/**
 * SIT-IAM-09 where its brief tells it (CFG-IAM-E): in a client organisation of the MSP, Acme Healthcare, whose member
 * Liam owns the HL7 Interface Bot "with one active key", whose admin Marcus tries to disable him, reassigns the bot to
 * Sofia and then disables him, and whose admin Sofia rotates the bot's key. Client organisations are the MSP's, so this
 * file is too. The same story in the admin's own organisation, on both tenants, is service-accounts.e2e.ts.
 * Brief: SIT-IAM-09 · BEH-IAM-14 ("an active human owner in its own organisation"; and, in the MSP organisation, the
 * owner who is not active or not a person)
 *
 * The client is the test's own (`iam-e2e-…`, made with the organisation module's steps), and stays on the tenant until
 * a sweep of client organisations exists (clients.ts). Liam is invited into it by the admin working in it and signs in
 * once through the client's link (memberThroughLink); he is given a role of the client's own, so that the owner picker
 * offers him (it lists only members who hold access of their own, iam.ts OWNERS). Marcus and Sofia are the client's
 * admins: each holds a client role with every permission its role builder offers and signs in through the client's
 * link (clientAdminThroughLink). 'shared' is a person of the MSP organisation whom the MSP organisation's owner picker
 * offers. Nobody outside the client is ever made its bot's owner on purpose: when a picker offers a person of the other
 * organisation, the test tries the move once and then reads, in code, that it did not happen.
 * The keys are revoked at the end by the suite's admin, whatever the checks found (`thenRemove`).
 */
const data = iamNames();
const lower = (name: string) => name.trim().toLowerCase();


describe('IAM service accounts in a client organisation', { session: IAM_SESSION, agentContext: SA_CONTEXT }, () => {
  // Time limit: a client, three people who each sign in, two more sign-ins, roles, an account and its keys, a refused
  // disable, two owner pickers, a reassignment, a rotation, readings afresh and a disable: about seventy agent steps.
  // retries 0: it disables Liam; a second attempt would start from a disabled person.
  test('in a client organisation, its admin reassigns a leaver\'s service account only to another member of that client, it keeps its active key and roles, the new owner rotates its key, and the leaver is then disabled', {
    tags: ['SIT-IAM-09', 'BEH-IAM-14', 'BEH-IAM-23', 'P1'],
    retries: 0,
    timeout: 60 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('acme-sa');
    const role = data.name('acme-sa-role');
    const bot = data.name('hl7-bot');
    const key = data.name('hl7-bot-key');
    const newKey = data.name('hl7-bot-key-new');
    const mspBot = data.name('msp-bot');
    const keys = [key]; // the keys made, for the clean-up
    const liam = { email: data.address('liam'), name: `E2E liam-${data.id}` };
    const sofia = { email: data.address('sofia'), name: `E2E sofia-${data.id}` };
    const marcus = { email: data.address('marcus'), name: `E2E marcus-${data.id}` };
    const outsider = poolUser('shared'); // of the MSP organisation, offered by its owner picker (one of the OWNERS)
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const made = { name: client, slug: await createFromEssentials(agent, client, data.address('acme-sa')) };
    /** One of the client's people signs in again through its link, by code, and works in the client. */
    const signInToClient = async (email: string) => {
      await app.clearState();
      await app.open(clientLink(made.slug));
      await signInWithCode(agent, email);
      expect(lower(await currentOrganization(agent)), `${email} works in the client`).toBe(lower(client));
    };

    // Given: the client, with Liam, a member, and Sofia, an admin of the client
    await memberThroughLink(fx, agent, made, own, liam.email, `liam-${data.id}`);
    await clientAdminThroughLink(fx, agent, { ...made, own, email: sofia.email, last: `sofia-${data.id}`, role: data.name('acme-sa-sofia-role') });
    await adminSignIn(fx);
    await openPage(fx, '/');

    // Watch for "ownership moves to another organisation", at creation: an account of the MSP organisation is not given
    // Liam, of the client, as its owner
    await agent.act(START_CREATE, { params: { name: unique(mspBot), owner: unique(liam.name) } });
    const liamOffered = (await namesShown(agent, OWNER_OPTIONS)).includes(liam.name);
    if (liamOffered) await agent.act(FINISH_CREATE, { params: { owner: unique(liam.name), role: unique(setupRoles().main) } });
    else await agent.act(CANCEL_CREATE);
    expect((await accountRows(agent, mspBot)).map((row) => row.owner), `no account of the MSP organisation is owned by a person of the client${liamOffered ? ' (its owner picker offered Liam)' : ''}`).not.toContain(liam.name);

    // Given: Liam owns the bot, a live integration with one active key
    await inOrganization(agent, client, own, async () => {
      await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      await agent.act(GIVE_ROLE, { params: { email: unique(liam.email), role: unique(role) } });
      expect(await roleCount(agent, liam.email), `${liam.name} holds the client's role`).toBe(1);
      await agent.act(CREATE, { params: { name: unique(bot), owner: unique(liam.name), role: unique(role) } });
      expect((await accountRows(agent, bot)).map((row) => ({ name: row.name, owner: row.owner })), 'exactly one bot, owned by Liam').toEqual([{ name: bot, owner: liam.name }]);
      await openAccount(agent, bot);
      await addKey(agent, key);
    });

    await thenRemove(async () => {
      // Given: Marcus, an admin of the client, signed in through its link and working in it
      await clientAdminThroughLink(fx, agent, { ...made, own, email: marcus.email, last: `marcus-${data.id}`, role: data.name('acme-sa-marcus-role') });
      await openAccount(agent, bot, AFRESH);
      const before = await details(agent);
      expect(before.owner).toBe(liam.name);
      expect(before.credentials, 'one active key').toEqual([{ name: key, status: 'Active' }]);
      const status = (await accountRow(agent, bot))?.status;

      // When: Marcus tries to disable Liam. Then: stopped, by a message that names the bot
      await agent.act(`${OPEN_USER}. In the profile press "More actions", choose "Disable user", and stop at whatever the screen shows next. Confirm nothing, type nothing and press nothing in what opens`, { params: { email: unique(liam.email) } });
      await expectStoppedFor(agent, liam.name, bot);
      await agent.act('close what is shown without disabling anyone (with "Got it" where it is offered), and stop when it has closed');
      expect(await userStatus(agent, liam.email), 'Liam is still active').toBe('Active');

      // Watch for "ownership moves to another organisation", on a reassignment: not to 'shared', of the MSP organisation
      await openAccount(agent, bot, AFRESH);
      await agent.act(SEARCH_NEW_OWNER, { params: { owner: unique(outsider.name) } });
      const outsiderOffered = (await namesShown(agent, OWNER_OPTIONS)).includes(outsider.name);
      if (outsiderOffered) await agent.act(TRY_OWNER, { params: { owner: unique(outsider.name) } });
      else await agent.act(DROP_OWNER_CHANGE);
      await openAccount(agent, bot, AFRESH);
      expect((await details(agent)).owner, `the bot stays with a person of the client${outsiderOffered ? ' (the owner picker offered a person of the MSP organisation)' : ''}`).toBe(liam.name);

      // When: Marcus opens the bot and reassigns it to Sofia, an eligible owner in the client
      await agent.act(REASSIGN, { params: { owner: unique(sofia.name) } });

      // Then, read afresh from the list: Sofia owns it, with the same roles, the same key still active, the same status
      await openAccount(agent, bot, AFRESH);
      expect(await details(agent)).toEqual({ ...before, owner: sofia.name });
      expect(await accountRow(agent, bot)).toMatchObject({ owner: sofia.name, status });

      // When: Sofia issues a new key beside the old one, then disables the old one
      await signInToClient(sofia.email);
      await openAccount(agent, bot, AFRESH);
      await addKey(agent, newKey);
      keys.push(newKey);
      const side = await credentials(agent);
      const keyStatus = (listed: typeof side, k: string) => listed.find((credential) => credential.name === k)?.status;
      expect(keyStatus(side, newKey), 'the new key is active').toBe('Active');
      expect(keyStatus(side, key), 'the old key is still active beside it').toBe('Active');
      await agent.act(DISABLE_KEY, { params: { key: unique(key) } });
      // Then, read afresh: the old key stays on record, no longer active; the new one is active
      await openAccount(agent, bot, AFRESH);
      const rotated = await credentials(agent);
      expect(keyStatus(rotated, key), 'the disabled key stays on record').toBeDefined();
      expect(keyStatus(rotated, key), 'the old key is no longer active').not.toBe('Active');
      expect(keyStatus(rotated, newKey), 'the new key is still active').toBe('Active');
      const kept = await details(agent);

      // When / Then: Marcus goes back to Liam and disables him (read as switched off: the word "Disabled" is
      // lifecycle.e2e.ts's known bug)
      await signInToClient(marcus.email);
      await agent.act(`${OPEN_USER}. In the profile press "More actions", choose "Disable user", confirm the disable, and stop when the confirmation has closed`, { params: { email: unique(liam.email) } });
      const after = await userStatus(agent, liam.email);
      expect(after, 'Liam is still listed').toBeDefined();
      expect(after, 'Liam is switched off').not.toBe('Active');

      // Then: "no integration stops because a person left": read afresh after Liam's disable, the bot is still listed
      // with the status it had, owned by Sofia, with the same roles and keys (the new one still active)
      await openAccount(agent, bot, AFRESH);
      expect(await details(agent), 'the bot is as it was before Liam left').toEqual(kept);
      expect(await accountRow(agent, bot)).toMatchObject({ owner: sofia.name, status });
    }, async () => {
      // The clean-up runs as the suite's admin, in the client
      await adminSignIn(fx);
      await openPage(fx, '/');
      await inOrganization(agent, client, own, () => revokeKeys(agent, bot, keys));
    });
  });

  /**
   * SIT-IAM-09 Watch for: "Liam is disabled or deleted while he owns an active bot, by any path". This path: the
   * offboarding of his client, which ends every member's access (organisation brief, BEH-OM-15). Liam, a member of a
   * client of the test's own, owns its active bot with one active key. 'sa-offboarder', given until tomorrow a
   * full-admin access profile over all organisations, offboards the client with the code emailed to them (the Tier 3
   * steps of sessions.msp.e2e.ts, clients.ts). The suite's admin then works in the client, whose data stays readable
   * for the MSP's admins after an offboarding (organisation brief, BEH-OM-17), and reads Liam's status and the bot's.
   * Whether the offboarding should be refused while Liam owns the bot, or switch the bot off with him, the brief does
   * not say; either way Liam switched off (or gone) while his bot is still active breaks the clause, and code fails on
   * exactly that. retries 0: the client is offboarded.
   */
  test('offboarding a client does not leave a member switched off while the active service account they own stays active', {
    tags: ['SIT-IAM-09', 'BEH-IAM-14', 'P1'],
    retries: 0,
    timeout: 45 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const offboarder = poolUser('sa-offboarder');
    const client = data.name('offboard-sa');
    const role = data.name('offboard-sa-role');
    const bot = data.name('offboard-bot');
    const key = data.name('offboard-bot-key');
    const fullRole = data.name('offboard-full-role');
    const profile = data.name('offboard-profile');
    const liam = { email: data.address('offboard-liam'), name: `E2E offboard-liam-${data.id}` };
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const made = { name: client, slug: await createFromEssentials(agent, client, data.address('offboard-sa')) };

    // Given: Liam, a member of the client, owns its bot, active, with one active key
    await memberThroughLink(fx, agent, made, own, liam.email, `offboard-liam-${data.id}`);
    const active = await inOrganization(agent, client, own, async () => {
      await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      await agent.act(GIVE_ROLE, { params: { email: unique(liam.email), role: unique(role) } });
      await agent.act(CREATE, { params: { name: unique(bot), owner: unique(liam.name), role: unique(role) } });
      expect((await accountRows(agent, bot)).map((row) => ({ name: row.name, owner: row.owner })), 'one bot, owned by Liam').toEqual([{ name: bot, owner: liam.name }]);
      await openAccount(agent, bot);
      await addKey(agent, key);
      await openAccount(agent, bot, AFRESH);
      expect((await details(agent)).credentials, 'one active key').toEqual([{ name: key, status: 'Active' }]);
      expect(await userStatus(agent, liam.email), 'Liam is active').toBe('Active');
      return (await accountRow(agent, bot))?.status;
    });
    expect(active, 'the bot is listed').toBeDefined();

    await agent.act(CREATE_FULL_ROLE, { params: { role: unique(fullRole), description: DESCRIPTION } });
    await agent.act(CREATE_ALL_ORGS_PROFILE, { params: { profile: unique(profile), role: unique(fullRole) } });
    await thenRemove(async () => {
      // Given: the offboarder holds the full-admin profile until tomorrow
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(offboarder.email), person: unique(offboarder.name), date: unique(shortDate(daysFromNow(1))) } });
      expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'the offboarder holds the full-admin profile').toEqual([offboarder.name]);

      // When: the offboarder offboards Liam's client
      await app.clearState();
      await signIn(fx, offboarder.email);
      await expectSignedInAs(agent, offboarder.email);
      await offboard(agent, offboarder.email, client);

      // Then: Liam is not left switched off, or gone, while the bot he owns is still active
      await adminSignIn(fx);
      await openPage(fx, '/');
      const after = await inOrganization(agent, client, own, async () => ({ liam: await userStatus(agent, liam.email), bot: (await accountRow(agent, bot))?.status }));
      expect(after.liam !== 'Active' && after.bot === active, `Liam: ${after.liam}; the bot: ${after.bot} (active: ${active})`).toBe(false);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(offboarder.name) } });
      await removeProfile(agent, profile);
      await searchClients(agent, client);
      // A client the offboarding left Active keeps a live key: it is revoked
      if ((await statusShown(agent, client)) === 'Active') await inOrganization(agent, client, own, () => revokeKeys(agent, bot, [key]));
    });
  });

  /**
   * BEH-IAM-14: "Every service account always has an active human owner" (service-accounts.ts, onlyActiveOwners), in the
   * MSP organisation. The access its owner list asks of an owner is the setup's owners' access profile, given directly
   * (iam.setup.e2e.ts); code reads it on the person's Access profiles tab. The direct customer's version gives a role
   * (service-accounts.direct.e2e.ts).
   */
  test('a disabled person, an invited person who never signed in and a service account cannot become a service account\'s owner', {
    tags: ['BEH-IAM-14', 'P1'],
    retries: 0,
    timeout: 25 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    await onlyActiveOwners({ app, browser, screen, agent }, data, async (email) => {
      await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", open that access profile and its "People" tab, and press "Add people"; do not press "Edit". Type {email} in "Search people", tick the person with exactly that email and nobody else, and press "Next". Leave "Set an expiry" off, so that there is no end date, and press "Assign 1 person" once. Other people the profile lists were given it on purpose before this step. Stop when the "People" tab lists the people who hold it', {
        params: { profile: unique(ownersProfileName()), email: unique(email) },
      });
      await agent.act(LEAVE + 'open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email and its Access profiles tab, and stop when that tab has finished loading', { params: { email: unique(email) } });
      expect(await namesShown(agent, 'the name of every access profile listed on this Access profiles tab'), `${email} holds the owners' access profile`).toContain(ownersProfileName());
    });
  });
});
