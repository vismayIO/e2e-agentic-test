import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { ADMIN_NAME, adminSignIn, bringBackLogin, completeWelcome, keepLogin, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { ENTRY, INVITE, createFromEssentials, currentOrganization, inOrganization, openAuditLog, switchTo } from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';
import { SEARCH_PROFILES, SWITCH_TO } from './clients.ts';
import {
  CREATE_FULL_ROLE, CREATE_PROFILE_OVER, CREATE_ROLE, ESCAPE, GIVE_ROLE, GIVE_UNTIL, LEAVE, REVOKE_HOLDER, SWITCHER, SWITCHER_NAMES,
  clientLink,
} from '../app/access.ts';
import { IAM_CONTEXT, IAM_PREFIX, IAM_SESSION, INVITE_BY_EMAIL, iamNames, poolUser, setupRoles } from './iam.ts';
import { EDIT_NAME_AND_DESCRIPTION, NAME_AND_DESCRIPTION, READ_NAME_AND_DESCRIPTION } from './audit-log.ts';
import { MAPPING_ONLY, UPLOAD_WAIT, emailsFound, personRow, writeCsv } from './imports.ts';
import { CREATE_EMPTY_TEAM, removeTeams } from './teams.ts';
import { DESCRIPTION, onlyRoleName, roleCount } from './roles.ts';
import { sayingAccessProfile, singleOrgScreens } from './screens.ts';
import { clientAdminThroughLink, codeScreen, memberThroughLink, notesShown, organisationsShown, wrongCodeReply } from './sign-in-steps.ts';
import { ASK_FOR_CODE, expectNotSignedIn, signInWithCode, tryToSignIn } from '../app/sign-in.ts';

/**
 * A client organisation of the test's own, without an identity provider: who gets in through its sign-in link, and
 * an MSP admin who works on it through an access profile. Client organisations are the MSP's, so this file is too.
 * Brief: SIT-IAM-03 (step 1 "creates the client organisation and its sign-in link", the contractor of step 6, step 7,
 * and the Watch for "a sign-in to one organisation opens another" and "Natasha needs an account or a sign-in in the
 * client") · BEH-IAM-02 (EX-IAM-02.1) · SIT-IAM-08 (Watch for "a person still sees a client they no longer reach") ·
 * SIT-IAM-11 step 10 and BEH-IAM-24 ("when two admins save the same record, the last save wins … and both saves are audited") ·
 * BEH-IAM-01 and EX-IAM-01.1 on a client's own link (the tenant's own sign-in page, and the rate limit, are sign-in.e2e.ts's)
 *
 * Each test makes its own clients (`iam-e2e-…`, clients.ts), which stay on the tenant until a sweep removes them. The
 * sign-in link is the brief's, the MSP's address followed by the slug (clientLink); no run has opened it yet. A person
 * of a client signs in through it with an emailed code, step by step through the agent (sign-in-steps.ts); the
 * first sign-in's name page is the kit's (completeWelcome). Nothing here needs SSO: the Entra and JIT steps of SIT-IAM-03
 * are in coverage (clauses-clients.ts).
 */
const data = iamNames();
const lower = (name: string) => name.trim().toLowerCase();

describe('IAM a client organisation of the test\'s own', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  /**
   * SIT-IAM-03 step 6: "A contractor with no account who opens the link cannot get in until someone invites her." ·
   * Watch for: "a sign-in to one organisation opens another" · BEH-IAM-02: "A person has an account only in their own
   * organisation and signs in only through its link; … a sign-in never opens another organisation". Two clients, A and
   * B; the contractor is invited into A only. Signed in to A, in the same browser she opens B's link and the MSP
   * organisation's console (its Users page): each must show a sign-in page or A, never B or the MSP organisation. Her
   * login is kept after the sign-in to A and brought back before the second, so each starts from her session in A.
   */
  test('a person with no account cannot get in through a client\'s sign-in link until she is invited, and then gets in to that client only', {
    tags: ['SIT-IAM-03', 'BEH-IAM-02', 'P1'],
    timeout: 24 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const a = data.name('client-a');
    const b = data.name('client-b');
    const contractor = data.address('contractor');
    const last = `contractor-${data.id}`;
    await openPage(fx, '/');
    const own = await currentOrganization(agent); // the MSP's own organization
    const slugA = await createFromEssentials(agent, a, data.address('client-a'));
    const slugB = await createFromEssentials(agent, b, data.address('client-b'));

    // Given: she has no account anywhere, and opens A's link. A code may be sent or not: either way she stays out.
    await app.clearState();
    await app.open(clientLink(slugA));
    await tryToSignIn(agent, contractor);
    await expectNotSignedIn({ app, agent });

    // When: the admin invites her into A, working in A
    await adminSignIn(fx);
    await switchTo(agent, a);
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(contractor) } });
    expect(await personRow(agent, contractor), 'invited into A').toMatchObject({ status: 'Invited' });

    // Then: through A's link she gets in, and into A only: not the MSP organisation, not B
    await app.clearState();
    await app.open(clientLink(slugA));
    await signInWithCode(agent, contractor);
    await completeWelcome(fx, 'E2E', last);
    const shown = await organisationsShown(agent);
    expect(shown.organisation, 'she works in A').toBe(lower(a));
    expect(shown.offered.filter((org) => org !== lower(a)), 'no other organisation is offered to her').toEqual([]);

    // Watch for: "a sign-in to one organisation opens another". Her sign-in to A, then B's link and the MSP
    // organisation's console opened in the same browser: a sign-in page, or A, and never the other organisation.
    const kept = await keepLogin(fx);
    const opened = async (where: string) => {
      await agent.waitFor('the page has finished loading and shows a sign-in page or the console');
      const seen = await agent.extract('whether this is a sign-in page that asks the person to sign in (true) or the console (false); and the name of the organization the "Organization switcher and account" button in the navigation shows, exactly as written, or an empty text when no such button is shown', { schema: z.object({ signIn: z.boolean(), organisation: z.string() }) });
      const current = lower(seen.organisation);
      expect(seen.signIn || current === lower(a), `${where}: a sign-in page or A, not ${JSON.stringify(seen)}`).toBe(true);
      return current;
    };
    await app.open(clientLink(slugB));
    expect(await opened('B\'s link'), 'B\'s link does not open B with her sign-in to A').not.toBe(lower(b));
    await bringBackLogin(fx, kept);
    await app.open('/users');
    expect(await opened('the MSP organisation\'s console'), 'the MSP organisation\'s console does not open with her sign-in to A').not.toBe(lower(own));

    // Then: through B's link, where she has no account, she does not get in
    await app.clearState();
    await app.open(clientLink(slugB));
    await tryToSignIn(agent, contractor);
    await expectNotSignedIn({ app, agent });

    // Then (BEH-IAM-02: "signs in only through its link"): nor through the MSP organisation's own link, the tenant's
    // sign-in page, where she has no account either
    await app.clearState();
    await app.open('/login');
    await tryToSignIn(agent, contractor);
    await expectNotSignedIn({ app, agent });
  });

  /**
   * BEH-IAM-01: "On an organisation's sign-in link, a known and an unknown email look exactly the same until the person
   * proves their inbox; no message, sign-in method … gives either away." · EX-IAM-01.1, told on "Acme's sign-in link".
   * On a client of the test's own, three addresses ask for a code through its link, each in a browser of its own: a
   * person of the client (invited from inside it and signed in once), a person of the MSP organisation who has no account
   * in the client ('shared', which may be given a wrong code), and an address with no account. For each, code reads the
   * notifications, the code screen (its sentences and its ways to go on) and the reply to a wrong code, with the address
   * blanked, and compares the three.
   */
  test('on a client\'s sign-in link, a person of the client, a person of another organisation and an unknown email see the same code screen and the same reply to a wrong code', {
    tags: ['BEH-IAM-01', 'EX-IAM-01.1', 'P0'],
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('link-same');
    const member = { email: data.address('link-member'), last: `link-member-${data.id}` };
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const made = { name: client, slug: await createFromEssentials(agent, client, data.address('link-same')) };
    await memberThroughLink(fx, agent, made, own, member.email, member.last);

    const seen = async (email: string) => {
      await app.clearState();
      await app.open(clientLink(made.slug));
      await agent.act(ASK_FOR_CODE, { params: { email: unique(email) } });
      const notes = await notesShown(agent, email);
      return { notes, screen: await codeScreen(agent, email), wrongCode: await wrongCodeReply(agent, email) };
    };
    const forMember = await seen(member.email);
    expect(await seen(poolUser('shared').email), 'a person of another organisation sees what the client\'s person sees').toEqual(forMember);
    expect(await seen(data.address('link-nobody')), 'an unknown email sees what the client\'s person sees').toEqual(forMember);
  });

  /**
   * SIT-IAM-03 step 7: "Natasha, working on the client from the MSP organisation through her access profile, gives the
   * IT lead a role that lets him manage people, and he assigns roles to his own staff." · Watch for: "Natasha needs an
   * account or a sign-in in the client" · BEH-IAM-02: "MSP staff reach a client's data only from the MSP organisation,
   * through their access profiles, with no account or sign-in in the client."
   * Natasha is the pool user 'natasha', given a profile over this client only, with a role of every permission, until
   * tomorrow; the grant is revoked at the end whatever the checks found. The IT lead's and the staff's roles are made by
   * Natasha in the client; the permissions are picked by what they do (their labels have not been seen for these).
   * That the lead's role lets him manage people is shown by his use of it: he invites his staff member himself, then
   * gives her a role.
   */
  test('an MSP admin working on a client through an access profile, with no account in it, gives its IT lead a role, and he gives his staff a role', {
    tags: ['SIT-IAM-03', 'BEH-IAM-02', 'P1'],
    timeout: 32 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const natasha = poolUser('natasha');
    const client = data.name('client-it');
    const fullRole = data.name('natasha-role');
    const profile = data.name('natasha-profile');
    const leadRole = data.name('it-lead-role');
    const staffRole = data.name('staff-role');
    const lead = { email: data.address('it-lead'), last: `it-lead-${data.id}` };
    const staff = data.address('staff');
    await openPage(fx, '/');
    const slug = await createFromEssentials(agent, client, data.address('client-it'));
    await agent.act(CREATE_FULL_ROLE, { params: { role: unique(fullRole), description: DESCRIPTION } });
    await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(fullRole), organisation: unique(client) } });

    await thenRemove(async () => {
      // Given: Natasha holds the profile over this client, until tomorrow
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(natasha.email), person: unique(natasha.name), date: unique(shortDate(daysFromNow(1))) } });

      // When: she signs in to the MSP organisation and works on the client from there, with no sign-in to it
      await app.clearState();
      await signIn(fx, natasha.email);
      await agent.act('you are signed in as {email}. ' + SWITCH_TO, { params: { email: unique(natasha.email), client: unique(client) } });
      expect(lower(await currentOrganization(agent)), 'Natasha works in the client').toBe(lower(client));

      // She makes the two roles, invites the IT lead, and gives him his role
      await agent.act(LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step, read the permissions it offers and tick, once each, those that let the holder invite and manage people (users) and give roles to people; tick nothing else. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved', {
        params: { role: unique(leadRole), description: DESCRIPTION },
      });
      await agent.act(CREATE_ROLE, { params: { role: unique(staffRole), description: DESCRIPTION } });
      await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(lead.email) } });
      expect(await personRow(agent, lead.email), 'the IT lead is invited into the client').toMatchObject({ status: 'Invited' });
      await agent.act(GIVE_ROLE, { params: { email: unique(lead.email), role: unique(leadRole) } });
      expect(await roleCount(agent, lead.email), 'the IT lead holds one role').toBe(1);
      expect(await onlyRoleName(agent), 'the role Natasha gave').toBe(leadRole);

      // When: the IT lead signs in through the client's link, invites a member of his staff (managing people) and
      // gives her a role
      await app.clearState();
      await app.open(clientLink(slug));
      await signInWithCode(agent, lead.email);
      await completeWelcome(fx, 'E2E', lead.last);
      await agent.act('you are signed in as {me}. ' + INVITE_BY_EMAIL, { params: { me: unique(lead.email), emails: unique(staff) } });
      expect(await personRow(agent, staff), 'the IT lead invited his staff member').toMatchObject({ status: 'Invited' });
      await agent.act('you are signed in as {me}. ' + GIVE_ROLE, { params: { me: unique(lead.email), email: unique(staff), role: unique(staffRole) } });

      // Then: Natasha has no account in the client, so its link does not let her in
      await app.clearState();
      await app.open(clientLink(slug));
      await tryToSignIn(agent, natasha.email);
      await expectNotSignedIn({ app, agent });

      // Then, as the admin in the client: the staff member holds the role the IT lead gave, and Natasha is not a person there
      await adminSignIn(fx);
      await switchTo(agent, client);
      expect(await emailsFound(agent, natasha.email), 'Natasha has no account in the client').toEqual([]);
      expect(await roleCount(agent, staff), 'the staff member holds one role').toBe(1);
      expect(await onlyRoleName(agent), 'the role the IT lead gave').toBe(staffRole);
    }, async () => {
      await adminSignIn(fx);
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(natasha.name) } });
      expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'Natasha holds the profile no longer').not.toContain(natasha.name);
    });
  });

  const PRESSABLE = z.object({ canPress: z.boolean() });
  const PRESS_INVITE = 'whether the "Invite users" button on this page can be pressed: false when it is disabled or not on the page';
  const PRESS_CREATE_ROLE = 'whether the "Create role" button on this page can be pressed: false when it is disabled or not on the page';

  /**
   * EX-IAM-02.1: "Given Natasha signs in on the MSP organisation's link and holds an access profile over Acme
   * Technologies and Beta Innovations · When she opens Acme's people, then Beta's · Then she works on both with the
   * profile's permissions and is never asked to sign in again; Gamma Solutions does not appear anywhere; she has no
   * account in Acme or Beta." Three clients of the test's own stand for Acme, Beta and Gamma. 'two-clients' holds, until
   * tomorrow, a profile over the first two with a role of the test's own that reads people, access profiles, assignments
   * and teams, so that the places where another organisation could appear are hers to open: the organization switcher,
   * the Access profiles list (a second profile of the test's own, over Gamma, is held by nobody) and the organization
   * pickers of that list and of the Users list. A person of Acme's own and one of Beta's, invited by the admin working in
   * each, are what she finds there. The row is revoked at the end, whatever the checks found.
   */
  test('a person whose access profile names two clients works on the people of each with no new sign-in and no account there, and is never offered the third', {
    tags: ['EX-IAM-02.1', 'BEH-IAM-02', 'BEH-IAM-16', 'P1'],
    timeout: 32 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const natasha = poolUser('two-clients');
    const labels = ['two-acme', 'two-beta', 'two-gamma'];
    const [acme, beta, gamma] = labels.map((label) => data.name(label));
    const prefix = `${IAM_PREFIX}-${data.id}-two-`; // finds these three clients and no other
    const profile = data.name('two-clients-profile');
    const gammaProfile = data.name('two-gamma-profile'); // over Gamma, held by nobody; found by the same prefix
    const role = data.name('two-clients-role');
    const offered = async () => (await namesShown(agent, SWITCHER_NAMES)).map(lower);
    // One person of Acme's own and one of Beta's, invited by the admin working in each: "she works on both" is read as
    // finding each of them from her view (lower-cased, as emailsFound reads them)
    const people = { [acme]: data.address('two-acme-person'), [beta]: data.address('two-beta-person') };
    await openPage(fx, '/');
    const adminOwn = await currentOrganization(agent);
    for (const label of labels) await createFromEssentials(agent, data.name(label), data.address(label));
    for (const client of [acme, beta]) {
      await inOrganization(agent, client, adminOwn, async () => {
        await agent.act(INVITE, { params: { email: unique(people[client]) } });
        expect(await emailsFound(agent, people[client]), `a person of ${client}'s own is invited`).toEqual([people[client]]);
      });
    }
    // The permission labels are the role builder's (runs 2 to 7, access.msp.e2e.ts; "Read Team", CREATE_ROLE_WITH_TEAMS)
    await agent.act(LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step tick each of these checkboxes once: "Read User", "Read Access Profile", "Read Assignment" and "Read Team"; tick nothing else; a panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved', {
      params: { role: unique(role), description: DESCRIPTION },
    });
    await agent.act(LEAVE + `open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for two organizations, {a} and {b}, and no other. In the form, choose {role} in the list of roles and close that list; leave the switch "Access to all organizations" off; open "Select organizations", choose {a} and {b}, and close that list too; then create the profile once. ${ESCAPE}. Stop when the profile has been created`, {
      params: { profile: unique(profile), role: unique(role), a: unique(acme), b: unique(beta) },
    });
    await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(gammaProfile), role: unique(setupRoles().second), organisation: unique(gamma) } });

    await thenRemove(async () => {
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(natasha.email), person: unique(natasha.name), date: unique(shortDate(daysFromNow(1))) } });
      expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'Natasha holds the profile').toEqual([natasha.name]);

      // Given: she signs in on the MSP organisation's link
      await app.clearState();
      await signIn(fx, natasha.email);
      const own = await currentOrganization(agent);
      await agent.act('you are signed in as {email}. ' + LEAVE + SWITCHER, { params: { email: unique(natasha.email), client: unique(prefix) } });
      const reach = await offered();
      expect(reach, 'Acme and Beta are offered').toEqual(expect.arrayContaining([lower(acme), lower(beta)]));
      expect(reach, 'Gamma is not').not.toContain(lower(gamma));
      await agent.act('close the organization switcher without choosing anything, and stop');

      // Then, "Gamma Solutions does not appear anywhere": not on the Access profiles list, not in the organizations its
      // rows name, and not offered by an organization filter or picker of that list or of the Users list
      await agent.act('you are signed in as {email}. ' + SEARCH_PROFILES, { params: { email: unique(natasha.email), profile: unique(prefix) } });
      const listed = await namesShown(agent, 'the name of every access profile in the Access profiles list');
      expect(listed, 'her own profile is listed').toContain(profile);
      expect(listed, 'the profile over Gamma is not').not.toContain(gammaProfile);
      expect((await namesShown(agent, 'the name of every organization that the rows of the Access profiles list name')).map(lower), 'no listed profile names Gamma').not.toContain(lower(gamma));
      for (const page of ['Access profiles', 'Users']) {
        await agent.act('you are signed in as {email}. ' + LEAVE + `open "${page}" from the left navigation. If the page offers a filter or a picker of organizations, open it, type {client} into its search if it has one, and stop when the organizations it offers are shown; if the page offers none, stop. Choose nothing`, {
          params: { email: unique(natasha.email), client: unique(prefix) },
        });
        expect((await namesShown(agent, 'the name of every organization the open filter or picker offers; an empty list when none is open')).map(lower), `Gamma is not offered on ${page}`).not.toContain(lower(gamma));
        await agent.act('close the open filter or picker without choosing anything, if one is open, and stop');
      }

      // When: she opens Acme's people, then Beta's
      for (const client of [acme, beta]) {
        await agent.act('you are signed in as {email}. ' + SWITCH_TO, { params: { email: unique(natasha.email), client: unique(client) } });
        expect(lower(await currentOrganization(agent)), `she works in ${client}`).toBe(lower(client));
        // Then: the people of the client are hers to read (its own person is found), she has no account there, and
        // nothing asks her to sign in
        expect(await emailsFound(agent, people[client]), `she reads ${client}'s people`).toEqual([people[client]]);
        expect(await emailsFound(agent, natasha.email), `no account in ${client}`).toEqual([]);
        expect(await agent.extract('whether the screen now asks the person to sign in (a sign-in page, an email, code or password asked for); and whether it says that the people of this organization cannot be shown to them (access denied, forbidden, not allowed)', {
          schema: z.object({ signIn: z.boolean(), refused: z.boolean() }),
        }), `she works on ${client}'s people with no new sign-in`).toEqual({ signIn: false, refused: false });
        // Then, "with the profile's permissions" and no more: the role reads only, so in the client nothing invites a
        // person (on the Users page she is on) and nothing creates a role (the Roles page, opened by its address
        // whether or not the navigation offers it, still in the client)
        const invites = (await agent.extract(PRESS_INVITE, { schema: PRESSABLE })).canPress;
        await app.open('/roles');
        await agent.waitFor('the page has finished loading');
        expect(lower(await currentOrganization(agent)), `still in ${client}`).toBe(lower(client));
        const creates = (await agent.extract(PRESS_CREATE_ROLE, { schema: PRESSABLE })).canPress;
        expect({ invites, creates }, `in ${client}, only what a role that reads gives: no invite, no new role`).toEqual({ invites: false, creates: false });
        await agent.act('you are signed in as {email}. ' + LEAVE + SWITCHER, { params: { email: unique(natasha.email), client: unique(prefix) } });
        expect(await offered(), `Gamma is not offered from ${client} either`).not.toContain(lower(gamma));
        await agent.act('close the organization switcher without choosing anything, and stop');
      }
      await agent.act('you are signed in as {email}. ' + SWITCH_TO, { params: { email: unique(natasha.email), client: unique(own) } });
    }, async () => {
      await adminSignIn(fx);
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(natasha.name) } });
      expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'Natasha holds the profile no longer').not.toContain(natasha.name);
    });
  });

  /**
   * SIT-IAM-08, Watch for: "a person still sees a client they no longer reach". 'client-reach' reaches the test's own
   * client through one access profile only (the setup's second role, "Read User", over that client, until tomorrow), and
   * holds no other. The switcher is searched for the client before and after that row is revoked; the person signs in
   * again for the second look. That the client drops out "at once, with no new sign-in" is checked in the session the
   * person already has, once an admin revokes their last way in (sessions.msp.e2e.ts).
   */
  test('a person whose only access profile over a client is revoked is no longer offered that client', {
    tags: ['SIT-IAM-08', 'P1'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = poolUser('client-reach');
    const client = data.name('client-reach');
    const profile = data.name('client-reach-profile');
    const offered = async () => (await namesShown(agent, SWITCHER_NAMES)).map(lower);
    await openPage(fx, '/');
    await createFromEssentials(agent, client, data.address('client-reach'));
    await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(setupRoles().second), organisation: unique(client) } });
    await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(person.email), person: unique(person.name), date: unique(shortDate(daysFromNow(1))) } });
    expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'the person holds the profile').toEqual([person.name]);

    // Given: through that profile, the person reaches the client
    await app.clearState();
    await signIn(fx, person.email);
    await agent.act('you are signed in as {email}. ' + SWITCHER, { params: { email: unique(person.email), client: unique(client) } });
    expect(await offered(), 'the person reaches the client').toContain(lower(client));

    // When: the admin revokes that row, the person's only way into the client
    await adminSignIn(fx);
    await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(person.name) } });
    expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'revoked').not.toContain(person.name);

    // Then: the client is no longer among what the person can reach
    await app.clearState();
    await signIn(fx, person.email);
    await agent.act('you are signed in as {email}. ' + SWITCHER, { params: { email: unique(person.email), client: unique(client) } });
    expect(await offered(), 'the client is no longer offered to the person').not.toContain(lower(client));
  });

  /**
   * SIT-IAM-11 step 10: "At Acme Healthcare, an MSP engineer working on Acme from the MSP organisation and Marcus both
   * edit the same client role. The last save wins, and both edits are audited." A client of the test's own stands in
   * for Acme Healthcare (acme itself is read-only). The MSP engineer is the suite's admin, working in the client through
   * the switcher; Marcus is the client's own admin, made with the organisation module's steps and signed in through the
   * client's link (clientAdminThroughLink). The two saves follow each other (one browser); Marcus saves last. The client's audit log is
   * the organisation module's ("System Role-created · Role" rows, 1 Dec 2026): each edit is found by who made it and by
   * the description it saved. Each save changes two things of the role, its name and its description (audit-log.ts,
   * EDIT_NAME_AND_DESCRIPTION), so that BEH-IAM-24's "nothing is left half-changed" can be seen: the role must show
   * exactly the last save's pair.
   */
  test('an MSP admin and a client\'s own admin edit one client role in turn: the last save wins, and both edits are audited', {
    tags: ['SIT-IAM-11', 'BEH-IAM-24', 'P1'],
    timeout: 30 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('acme-health');
    const role = data.name('client-role');
    const marcus = { email: data.address('marcus'), last: `marcus-${data.id}`, role: data.name('marcus-role') };
    const first = { name: `${role}-msp`, description: `MSP edit ${data.id}` };
    const last = { name: `${role}-client`, description: `Client edit ${data.id}` };
    const shown = async () => {
      const read = await agent.extract(READ_NAME_AND_DESCRIPTION, { schema: NAME_AND_DESCRIPTION });
      return { name: read.name.trim(), description: read.description.trim() };
    };
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, data.address('acme-health'));

    // The MSP engineer, from the MSP organisation: makes the client role and saves an edit of it
    await inOrganization(agent, client, own, async () => {
      await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      await agent.act(EDIT_NAME_AND_DESCRIPTION, { params: { role: unique(role), name: unique(first.name), text: unique(first.description) } });
      expect(await shown(), 'the MSP engineer\'s edit is saved').toEqual(first);
    });

    // Marcus, the client's own admin, signs in and saves his edit of the same role, last
    await clientAdminThroughLink(fx, agent, { name: client, slug, own, ...marcus });
    await agent.act('you are signed in as {email}. ' + EDIT_NAME_AND_DESCRIPTION, { params: { email: unique(marcus.email), role: unique(role), name: unique(last.name), text: unique(last.description) } });

    // Then: the last save wins, whole: its name and its description, nothing of the first left
    await adminSignIn(fx);
    await inOrganization(agent, client, own, async () => {
      await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open the one role whose name begins with {role}, and stop when it is shown; change nothing', { params: { role: unique(role) } });
      expect(await shown(), 'the last save wins, nothing of the first left').toEqual(last);
    });

    // Then: both edits are in the client's audit log, each under the one who made it
    await openAuditLog(agent, client);
    const { entries } = await agent.extract('every entry of this audit log, in the order the log lists them: who did it, when, what was done, and the from, to and reason it shows (empty when it shows none), each exactly as written', { schema: z.object({ entries: z.array(ENTRY) }) });
    await agent.act('close the audit log and stop when the organization\'s page is shown');
    // Each edit is told apart from every other entry by the text it saved, which the entry shows (BEH-IAM-24: "with
    // before and after"), and by who made it
    const text = (e: z.infer<typeof ENTRY>) => `${e.what} ${e.from} ${e.to} ${e.reason}`;
    const seen = entries.map((e) => `${e.who}: ${text(e)}`).join(' | ');
    expect(entries.filter((e) => e.who.includes(ADMIN_NAME) && text(e).includes(first.description)), `the MSP engineer's edit: ${seen}`).not.toEqual([]);
    expect(entries.filter((e) => e.who.includes(marcus.last) && text(e).includes(last.description)), `Marcus's edit: ${seen}`).not.toEqual([]);
  });

  /**
   * SIT-IAM-11 Watch for: "a single-organisation screen says \"access profile\"", in a client organisation's own view
   * ("A client organisation's view works like a direct customer's", brief, "Points to note"). A client of the test's own
   * and its own admin, signed in through the client's link (clientAdminThroughLink); the IAM screens they work on are
   * read word by word (screens.ts): among them a team the admin makes (removed at the end), the delete dialog of the role
   * they hold (nothing deleted), and the import's mapping step of a file with a role column (cancelled there; the file
   * has no column whose own name would say "access profile").
   */
  test('no screen of a client organisation\'s own admin says "access profile"', {
    tags: ['SIT-IAM-11', 'P2'],
    timeout: 40 * 60_000 + UPLOAD_WAIT,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('single-view');
    const team = data.name('single-view-team');
    const admin = { email: data.address('single-view-admin'), last: `single-view-admin-${data.id}`, role: data.name('single-view-role') };
    const importFile = writeCsv(data.name(`single-view${MAPPING_ONLY}`), [['first_name', 'last_name', 'email', 'role'], ['E2E', `single-view-${data.id}`, data.address('single-view-row'), admin.role]]);
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, data.address('single-view'));
    await clientAdminThroughLink(fx, agent, { name: client, slug, own, ...admin });

    await thenRemove(async () => {
      await agent.act('you are signed in as {email}. ' + CREATE_EMPTY_TEAM, { params: { email: unique(admin.email), team: unique(team) } });
      const shown = await singleOrgScreens(agent, { person: admin.email, role: admin.role, team, heldRole: admin.role, importFile });
      expect(Object.entries(shown).filter(([, texts]) => !texts.length).map(([name]) => name), 'every screen was read').toEqual([]);
      expect(sayingAccessProfile(shown)).toEqual({});
    }, async () => {
      await removeTeams(agent, [team]);
      await adminSignIn(fx);
    });
  });
});
