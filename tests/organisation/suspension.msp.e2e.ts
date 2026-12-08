import { randomUUID } from 'node:crypto';
import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { ADMIN_NAME, adminSignIn, bringBackLogin, completeWelcome, keepLogin, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, pageLoaded, shortDate, type Ctx } from '../app/ui.ts';
import { CREATE_ALL_ORGS_PROFILE, CREATE_PROFILE_OVER, CREATE_ROLE, GIVE_UNTIL, LEAVE, REVOKE_HOLDER } from '../app/access.ts';
import { mailsSince, waitForMail, type Mail } from '../../lib/mailosaur.ts';
import { expectNotSignedIn, tryToSignIn } from '../app/sign-in.ts';
import {
  ADD_ACCOUNT, COLOR, OPEN_PORTALS, OPEN_PORTAL_LIST, OPEN_SECTION, ORGANISATION_SESSION, REOPEN, STATE, attributeOn, configuration, isoDay, scheduleMark, tryEveryChange, auditEntries, REMOVE_ATTRIBUTE, SIGN_IN_CONTEXT, WRITE_NOTE, breakGlassLink, contactsShown,
  memberOf, memberWithLogin, organisationNames, peopleShown, portalsShown, rowMenu, runExport, schedule, sharedClient, signInAtClient, slugShown,
  suspendNow, tryAtClient, webAddress, newEntries, whats,
} from './organisation.ts';
import {
  ENTRY, INVITE, SET_POLICY, createFromEssentials, currentOrganization, inOrganization, openAuditLog, openClient, policyShown, searchClients,
  statusShown,
} from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';

/**
 * Brief area "Suspension and offboarding", on the MSP tenant: BEH-OM-11, BEH-OM-12, BEH-OM-13 and their situations
 * and examples. Suspend, Reactivate and Offboard are lifecycle actions on a client organization, which only an MSP has.
 * Every client suspended, scheduled or reactivated here is the test's own, made by the test. Offboarding is in
 * offboarding.msp.e2e.ts.
 *
 * The words, from the traces of 27 Nov and 1 Dec 2026: the row menu's "Suspend" opens the drawer "Suspend <name>" with
 * the tabs "Suspend now" and "Schedule"; "Schedule" has an "Effective date" picker (a calendar, then times such as
 * "01:00" and "09:00", then "Apply"), a "Reason" and "Schedule suspension"; the drawer ends on "… has been suspended"
 * with "Notified" and "Close" (a schedule: "Suspension of … is scheduled", "takes effect 12/2/2026, 9:00 AM"). A
 * scheduled row reads "Suspension scheduled for 12/2/2026". A suspended client's page shows the notice "Workspace
 * suspended … Settings are frozen until the workspace is reactivated." The row menu's "Reactivate" opens a drawer with
 * a "Reactivate" button. The Settings tab's "SCIM provisioning" read "not set. Configure" on a new client.
 *
 * SIT-OM-06's people: a person of the client ("every Voltaic session") is a test inbox invited into it from inside
 * it, who signs in (memberOf); Kevin, the technician, is a person of the MSP's own organization holding an access
 * profile over that one client, with a role of one permission (IAM's helpers, as its client tests use them).
 */
const { id, name, address } = organisationNames();
const ITEMS = z.object({ items: z.array(z.string()) });
const TEXTS = z.object({ texts: z.array(z.string()) });
const SCHEDULED = z.object({ date: z.string(), time: z.string() });
const TIMES = z.object({ times: z.array(z.string()) });
const WORKING = z.object({ working: z.boolean() });
const TEAMS = z.object({ teams: z.array(z.object({ name: z.string(), members: z.string() })) });
const DESCRIPTION = 'Made by the organisation end-to-end tests';
/** A person signed in: one step in the console, whatever it then shows. */
const WORK_ON = 'if the left navigation is shown, open "Users" from it; stop when a page has loaded, whatever it shows, and change nothing';
const STILL_WORKING = 'whether the console is open and working for this person: its left navigation and a page of the console are shown, and not a sign-in page or a message that they cannot get in';
/** Sessions and sign-ins of SIT-OM-06 step 3 are watched for this long after the agreed minute. */
const WATCH_AFTER = 3 * 60_000;
/** One minute for the agreed minute itself, and one read of the screen (about 10 s, 1 Dec 2026) and a margin. */
const ON_THE_MINUTE = 90_000;

/** A moment as HH:MM on a 24-hour clock, in this machine's time zone (the browser's). */
const hhmm = (at: Date) => `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;

/**
 * An email that speaks of what happened (`about`, the brief's word: suspend, reactivate). Picked by recipient and time
 * too: every contact address is this run's and this test's own (address(label)), so no other test's email reaches it.
 * The client's name is not required: the brief does not say a notice names it.
 */
const about = (what: RegExp) => (mail: Mail) => what.test(`${mail.subject}\n${mail.text}`);
/** BEH-OM-10 "tell": the email about `what` that reached `contact` since `since`, or the test fails saying so. */
const told = (contact: string, since: Date, what: RegExp) => waitForMail(contact, since, about(what), 3 * 60_000);
const SUSPENDED = /suspend/i;
const REACTIVATED_MAIL = /reactivat/i;

/** On an open client page: change its website through Edit details, then read it back from the Details tab opened again. */
async function changeWebsite(agent: Parameters<typeof suspendNow>[0], website: string): Promise<string[]> {
  await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the organization\'s page is shown again', { params: { website: unique(website) } });
  await agent.act(REOPEN, { params: { tab: 'Details' } });
  return (await agent.extract('the website shown on the Details tab, and every other value shown there, each exactly as written', { schema: TEXTS })).texts;
}

type Agent = Parameters<typeof suspendNow>[0];

/**
 * Kevin, SIT-OM-06's technician: a person of the MSP's own organization (`address(label)`, signed in once) holding,
 * until tomorrow, an access profile over `client` alone with a role of one permission (IAM's helpers, as its client
 * tests use them). `body` runs with his email; the profile is revoked after, and the admin is signed in again.
 */
async function withTechnician(fx: Ctx, agent: Agent, client: string, label: string, body: (email: string) => Promise<void>): Promise<void> {
  const kevin = { email: address(label), last: `${label}-${id}` };
  const person = `E2E ${kevin.last}`;
  const [role, profile] = [name(`${label}-role`), name(`${label}-profile`)];
  await agent.act(INVITE, { params: { email: unique(kevin.email) } });
  await fx.app.clearState();
  await signIn(fx, kevin.email);
  await completeWelcome(fx, 'E2E', kevin.last);
  await adminSignIn(fx);
  await openPage(fx, '/');
  await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
  await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(role), organisation: unique(client) } });
  await thenRemove(async () => {
    await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(kevin.email), person: unique(person), date: unique(shortDate(daysFromNow(1))) } });
    await body(kevin.email);
  }, async () => {
    await adminSignIn(fx);
    await openPage(fx, '/');
    await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(person) } });
  });
}

/** `email` signs in (a cleared browser) and chooses `client` in the switcher if it is offered; returns the organization they are then in, lower case. */
async function reachedAs(fx: Ctx, agent: Agent, email: string, client: string): Promise<string> {
  await fx.app.clearState();
  await signIn(fx, email);
  await agent.act('press "Organization switcher and account" in the navigation, type {client} in its "Search organizations", choose {client} if it is offered, and stop at whatever the console then shows', { params: { client: unique(client) } });
  return (await currentOrganization(agent)).toLowerCase();
}
/** A role of every permission its builder offers but those to suspend, reactivate or offboard; stops before saving. */
const CREATE_ALL_BUT_LIFECYCLE = LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step give the role every permission it offers except those to suspend, reactivate or offboard organizations: if the step has a choice that selects them all, use it once and then untick those; otherwise tick each other permission once. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Stop on the permissions step with them ticked; do not save yet';

// SIGN_IN_CONTEXT: these tests add SSO connections and set up SCIM on clients of their own, and try to on suspended ones.
describe('A suspended client', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // 1 Dec 2026: a suspended client's header still showed "Edit details", with no mark that it cannot be used, under
  // the notice "Settings are frozen". Whether a change is kept is what the brief asks, so the test reads the whole
  // configuration once suspended, tries one change in each part, saves it once, and reads it all again: "can be read
  // but not changed". The client holds an attribute value and a site of its own, set before the suspension.
  test('a suspended client\'s configuration can be read but not changed', {
    tags: ['sanity', 'BEH-OM-11', 'EX-OM-11.1', 'SIT-OM-06', 'P0'],
    timeout: 30 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('read-only');
    const attribute = name('read-only-attr');
    const site = `${client} site`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('read-only'));
    await thenRemove(async () => {
      await attributeOn(agent, client, attribute, `${client} value`);
      await agent.act('open the "Sites & Departments" tab, add a site named {site} and save it once, and stop when it is listed', { params: { site: unique(site) } });
      await suspendNow(agent, client);
      await searchClients(agent, client);
      await pageLoaded(screen);
      expect(await statusShown(agent, client), 'the client is suspended').toBe('Suspended');

      const was = await configuration(agent, screen, client);
      expect(was.details.attributes.find((a) => a.name === attribute)?.value, 'the attribute value is read').toBe(`${client} value`);
      expect(was.structure, 'the site is read').toContain(site);
      await tryEveryChange(agent, client, was, attribute, site);
      expect(await configuration(agent, screen, client), 'nothing of the configuration changed').toEqual(was);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // EX-OM-11.1 "read-only, for them and for everyone else". Hardik is a person of the MSP's own organization who
  // holds, until tomorrow, an access profile over all organizations with a role of every permission but those to
  // suspend, reactivate or offboard (read and checked in code before it is saved): an MSP admin without "the matching
  // permissions". Before the suspension he changes the client's website, and it is kept: he may change the client.
  // Once it is suspended he tries one change in each part; the suite's admin reads the configuration before and after.
  // The client's own people (refused at sign-in) and a technician reaching it through an access profile over it alone
  // (who no longer reaches it) are in the tests of the cut and of Kevin.
  test('on a suspended client, an MSP admin not allowed to suspend changes nothing of its configuration either', {
    tags: ['BEH-OM-11', 'EX-OM-11.1', 'P1'],
    timeout: 50 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('read-only-other');
    const attribute = name('read-only-other-attr');
    const site = `${client} site`;
    const hardik = { email: address('read-only-hardik'), last: `read-only-hardik-${id}` };
    const person = `E2E ${hardik.last}`;
    const role = name('read-only-role');
    const profile = name('read-only-profile');
    const asHardik = async () => {
      await app.clearState();
      await signIn(fx, hardik.email);
    };
    const asAdmin = async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
    };
    await openPage(fx, '/');
    await createFromEssentials(agent, client, address('read-only-other'));
    await agent.act(INVITE, { params: { email: unique(hardik.email) } });
    await asHardik();
    await completeWelcome(fx, 'E2E', hardik.last);
    await asAdmin();
    await agent.act(CREATE_ALL_BUT_LIFECYCLE, { params: { role: unique(role), description: DESCRIPTION } });
    const { items: ticked } = await agent.extract('every permission ticked on this permissions step, exactly as written', { schema: ITEMS });
    expect(ticked.filter((p) => /offboard|suspend|reactivat/i.test(p)), `no permission to suspend or offboard: ${ticked.join(' | ')}`).toEqual([]);
    expect(ticked.some((p) => /edit|manage|update/i.test(p)), `permissions to change organizations: ${ticked.join(' | ')}`).toBe(true);
    await agent.act('press "Save role" once and stop when the role has been saved');
    await agent.act(CREATE_ALL_ORGS_PROFILE, { params: { profile: unique(profile), role: unique(role) } });
    await thenRemove(async () => {
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(hardik.email), person: unique(person), date: unique(shortDate(daysFromNow(1))) } });
      await attributeOn(agent, client, attribute, `${client} value`);
      await agent.act('open the "Sites & Departments" tab, add a site named {site} and save it once, and stop when it is listed', { params: { site: unique(site) } });

      await asHardik();
      await openClient(agent, client, 'Details');
      expect((await changeWebsite(agent, `https://${client}.example.com`)).some((t) => t.includes(`${client}.example.com`)), 'before the suspension, Hardik changes the client').toBe(true);

      await asAdmin();
      await suspendNow(agent, client);
      await searchClients(agent, client);
      await pageLoaded(screen);
      expect(await statusShown(agent, client), 'the client is suspended').toBe('Suspended');
      const was = await configuration(agent, screen, client);

      await asHardik();
      await tryEveryChange(agent, client, was, attribute, site);
      await asAdmin();
      expect(await configuration(agent, screen, client), 'nothing Hardik tried changed the configuration').toEqual(was);
    }, async () => {
      await asAdmin();
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(person) } });
      await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });

  // SIT-OM-06 step 4 "its portals show a paused page", BEH-OM-11 "Its portals show a paused page". Each portal is
  // opened, signed in as the admin, at the address the console gives it; the brief gives no wording, so the page is
  // judged. The console is opened again after.
  test('a suspended client\'s portals show a paused page', { tags: ['SIT-OM-06', 'BEH-OM-11', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('paused');
    await openPage(fx, '/');
    await createFromEssentials(agent, client, address('paused'));
    await openClient(agent, client, 'Overview');
    await agent.act(OPEN_PORTALS);
    const portals = await portalsShown(agent);
    expect(portals.length, 'the client has a portal').toBeGreaterThan(0);
    await suspendNow(agent, client);
    for (const portal of portals) {
      await app.open(webAddress(portal.address));
      await agent.assert('this page says the portal is paused, because its organization is suspended: it is neither the portal working as normal nor an error page', { vision: true });
    }
    await openPage(fx, '/');
  });

  // SIT-OM-06 step 4 "Kevin no longer reaches Voltaic", BEH-OM-11 "removes MSP staff access". Kevin is a person of the
  // MSP's own organization holding, until tomorrow, an access profile over this one client (withTechnician); the
  // profile is revoked after. Before the suspension he chooses the client in the switcher and works in it; after it,
  // the same choice does not take him into it (it is not offered, or choosing it leaves him elsewhere).
  test('a technician who reaches a client through an access profile no longer reaches it once it is suspended', {
    tags: ['SIT-OM-06', 'BEH-OM-11', 'EX-OM-11.1', 'P0'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('kevin');
    await openPage(fx, '/');
    await createFromEssentials(agent, client, address('kevin'));
    await withTechnician(fx, agent, client, 'technician', async (kevin) => {
      expect(await reachedAs(fx, agent, kevin, client), 'before the suspension, Kevin reaches the client').toBe(client.toLowerCase());

      await adminSignIn(fx);
      await openPage(fx, '/');
      await suspendNow(agent, client);
      expect(await reachedAs(fx, agent, kevin, client), 'Kevin no longer reaches the suspended client').not.toBe(client.toLowerCase());
    });
  });

  // SIT-OM-06 step 5 "Every other client carries on" and its watch-for "another client affected", BEH-OM-11 "Every
  // other organization carries on": client B, with a person of its own, while A is suspended. The person's session,
  // open since before the suspension, still works in B after it; then B's details change and the person signs in afresh.
  test('suspending a client leaves every other client Active and working', { tags: ['SIT-OM-06', 'BEH-OM-11', 'P0'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const [cut, other] = [name('cut'), name('carries-on')];
    const member = address('carries-on-member');
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, cut, address('cut'));
    await createFromEssentials(agent, other, address('carries-on'));
    const { slug: otherSlug, kept } = await memberWithLogin(fx, agent, other, own, member, `carries-on-${id}`);
    await suspendNow(agent, cut);

    await searchClients(agent, cut);
    await pageLoaded(screen);
    expect(await statusShown(agent, cut), 'the one client is suspended').toBe('Suspended');
    for (const client of [other, sharedClient().name]) {
      await searchClients(agent, client);
      await pageLoaded(screen);
      expect(await statusShown(agent, client), `${client} stays Active`).toBe('Active');
    }
    await bringBackLogin(fx, kept);
    await agent.act(WORK_ON);
    expect((await agent.extract(STILL_WORKING, { schema: WORKING })).working, 'the other client\'s open session still works').toBe(true);
    expect((await currentOrganization(agent)).toLowerCase(), 'in the other client').toBe(other.toLowerCase());
    await adminSignIn(fx);
    await openPage(fx, '/');
    await openClient(agent, other, 'Details');
    expect((await changeWebsite(agent, `https://${other}.example.com`)).some((t) => t.includes(`${other}.example.com`)), 'the other client\'s details can still be changed').toBe(true);
    await signInAtClient(fx, agent, otherSlug, member);
    expect((await currentOrganization(agent)).toLowerCase(), 'the other client\'s people still sign in to it').toBe(other.toLowerCase());
    await adminSignIn(fx);
  });

  // SIT-OM-06's watch-for "the suspension lifting by itself" and BEH-OM-13 "A suspension never lifts by itself", over
  // the hour a night's run can watch (longer is in coverage.ts): a client of the test's own, with a person who has
  // signed in, is suspended now. For STAY it is read Suspended in the list every STAY_STEP or so; between two reads a
  // waitFor on its row showing Active must run to its end. Then the person's sign-in through its link is still refused.
  test('a suspension stays in force: an hour later the client is still Suspended and its people are still refused', {
    tags: ['SIT-OM-06', 'BEH-OM-13', 'P0'],
    timeout: 100 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const [STAY, STAY_STEP] = [60 * 60_000, 10 * 60_000];
    const client = name('stays');
    const member = address('stays-member');
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, address('stays'));
    const slug = await memberOf(fx, agent, client, own, member, `stays-${id}`);
    await suspendNow(agent, client);
    const suspended = Date.now();
    for (;;) {
      await searchClients(agent, client);
      await pageLoaded(screen);
      expect(await statusShown(agent, client), `still Suspended ${Math.round((Date.now() - suspended) / 60_000)} minutes after the suspension`).toBe('Suspended');
      if (Date.now() >= suspended + STAY) break;
      const lifted = await agent.waitFor('the row of the organization {name} shows the status Active', { params: { name: unique(client) }, timeout: Math.min(STAY_STEP, suspended + STAY - Date.now()), interval: 60_000 })
        .then(() => 'Active', (error: { code?: string }) => error.code);
      expect(lifted, 'the suspension did not lift meanwhile: the wait ran to its end').toBe('STEP_TIMEOUT');
    }
    await tryAtClient(fx, agent, slug, member);
    await expectNotSignedIn({ app, agent });
    await adminSignIn(fx);
  });

  test('on a suspended client the MSP can still change the MSP note, tags and contacts', {
    tags: ['BEH-OM-11', 'EX-OM-11.1', 'P0'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('annotate');
    const note = `${client} note`;
    const tag = `${client}-tag`;
    const billing = address('annotate-billing');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('annotate'));
    await suspendNow(agent, client);
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client), 'the client is suspended').toBe('Suspended');

    await openClient(agent, client, 'Overview');
    await agent.act(WRITE_NOTE, { params: { note: unique(note) } });
    await agent.act('add the tag {tag} to this organization, creating it if it does not exist, and stop when the tag is shown on the organization', { params: { tag: unique(tag) } });
    // Read after the page is opened again: what is shown then is what was saved.
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    const { texts } = await agent.extract('the MSP note and every tag shown on this organization\'s page, each exactly as written', { schema: TEXTS });
    expect(texts).toEqual(expect.arrayContaining([note, tag]));

    await agent.act('open the "Contacts" tab, add a Billing contact with the email {email} and the name "E2E Billing", save it once, and stop when the Contacts tab lists it', { params: { email: unique(billing) } });
    await pageLoaded(screen);
    expect((await contactsShown(agent)).map((c) => c.email)).toContain(billing);
  });

  // 1 Dec 2026: the header's buttons were "Import history", "Organization actions", "Add MSP note" and "Edit details";
  // "View audit log" is in the "Organization actions" menu, so the export is looked for there too. Reactivate and
  // Offboard are read from the row menu here; a suspended client is reactivated in "reactivation brings back …" and
  // offboarded in offboarding.msp.e2e.ts. The export is run, and the console's answer read.
  test('a suspended client can be reactivated or offboarded, its audit log opened and its data exported', {
    tags: ['EX-OM-11.1', 'BEH-OM-11', 'SIT-OM-06', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('suspended-actions');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('suspended-actions'));
    await suspendNow(agent, client);
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client), 'the client is suspended').toBe('Suspended');

    expect(await rowMenu(agent, client)).toEqual(expect.arrayContaining(['Reactivate', 'Offboard']));
    await openClient(agent, client, 'Overview');
    await agent.act('open the "Organization actions" menu and stop with it open; choose nothing');
    const { items } = await agent.extract('every button in the organization\'s header and every item of the open "Organization actions" menu, exactly as written', { schema: ITEMS });
    expect(items.filter((i) => /export/i.test(i)), `an export of this organization's data is offered: ${items.join(' | ')}`).not.toHaveLength(0);
    await agent.act('choose "View audit log" from the open menu and stop when the audit log has loaded');
    await agent.assert('the audit log of this organization is shown and lists its events, with no error message');
    await agent.act('close the audit log and stop when the organization\'s page is shown');
    const exported = await runExport(agent);
    expect(exported.refused, `the export of the suspended client goes through: ${exported.message}`).toBe(false);

    // Every other organization carries on.
    await searchClients(agent, sharedClient().name);
    await pageLoaded(screen);
    expect(await statusShown(agent, sharedClient().name)).toBe('Active');
  });

  // BEH-OM-10 "Suspend, reactivate and offboard always tell the primary contact, plus any contacts the admin ticks"
  // (offboard: offboarding.msp.e2e.ts). The client has a Billing contact too, ticked in the suspension and in the
  // reactivation. Both are test inboxes: being told is an email about the suspension (or the reactivation) reaching each of them.
  test('suspending and reactivating a client tell its primary contact, plus the contacts the admin ticks', { tags: ['BEH-OM-10', 'SIT-OM-06', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('notified');
    const [contact, billing] = [address('notified'), address('notified-billing')];
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, contact);
    await openClient(agent, client, 'Contacts');
    await agent.act('add a Billing contact with the email {email} and the name "E2E Billing", save it once, and stop when the Contacts tab lists it', { params: { email: unique(billing) } });

    const suspendedAt = new Date();
    await searchClients(agent, client);
    await agent.act(
      'suspend the organization {name} now from its row\'s menu: give the reason "e2e test", tick the contact {email} to be told as well, and confirm once. When the drawer says it has been suspended, close the drawer, and stop when the Client organizations list is shown',
      { params: { name: unique(client), email: unique(billing) } },
    );
    await told(contact, suspendedAt, SUSPENDED);
    await told(billing, suspendedAt, SUSPENDED);

    const reactivatedAt = new Date();
    await searchClients(agent, client);
    await agent.act(
      'reactivate the organization {name} from its row\'s menu: give the reason "e2e test" if the form asks for one, tick the contact {email} to be told as well, enter nothing else, and confirm once. Close whatever confirmation follows, and stop when the Client organizations list is shown',
      { params: { name: unique(client), email: unique(billing) } },
    );
    await told(contact, reactivatedAt, REACTIVATED_MAIL);
    await told(billing, reactivatedAt, REACTIVATED_MAIL);
  });

  // BEH-OM-10 "replacing it changes who gets the notices": the primary contact is replaced, then the client suspended;
  // the new one is told; once that email is in, the old one has none about the suspension (nothing is ticked).
  test('replacing the primary contact changes who is told of a suspension', { tags: ['BEH-OM-10', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('notified-new');
    const [old, replacement] = [address('notified-old'), address('notified-new')];
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, old);
    await openClient(agent, client, 'Contacts');
    await agent.act('replace the primary contact with a new person named "E2E Replacement" whose email is {email}; save once and stop when the Contacts tab lists the contacts', { params: { email: unique(replacement) } });
    await pageLoaded(screen);
    expect((await contactsShown(agent)).filter((c) => c.role === 'Primary contact').map((c) => c.email), 'the primary contact is replaced').toEqual([replacement]);

    const suspendedAt = new Date();
    await suspendNow(agent, client);
    await told(replacement, suspendedAt, SUSPENDED);
    expect((await mailsSince(old, suspendedAt)).filter(about(SUSPENDED)), 'the old primary contact is not told').toEqual([]);
  });
});

// SIGN_IN_CONTEXT: the cut's test adds a break-glass account to a client of its own.
describe('Scheduled suspension', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // SIT-OM-06 step 1, with "the 1st" as tomorrow: the confirmation is read for the moment it takes effect and whom it
  // tells, and the audit log for the reason. 1 Dec 2026: the row showed "Suspension scheduled for 12/2/2026", and the
  // judge, reading the semantic tree only, could not see whether a clock was drawn: the mark is read exactly, and the
  // clock is judged on the screenshot.
  test('a scheduled suspension keeps the client Active with a clock, and offers Suspend now and Cancel suspension', {
    tags: ['sanity', 'BEH-OM-12', 'SIT-OM-06', 'SIT-OM-16', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('scheduled');
    const contact = address('scheduled');
    const day = daysFromNow(1);
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, contact);
    await schedule(agent, client, day, '09:00', false);
    const effect = await agent.extract('in the confirmation now shown: the date the suspension takes effect, written as YYYY-MM-DD, and the time it takes effect, written as HH:MM on a 24-hour clock', { schema: SCHEDULED });
    await agent.act('close the confirmation and stop when the Client organizations list is shown');
    expect(effect, 'it takes effect on the day and at the time scheduled').toEqual({ date: isoDay(day), time: '09:00' });

    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Active');
    const { mark, date } = await scheduleMark(agent, client);
    expect(mark, 'the row shows a scheduled suspension').not.toBe('');
    expect(date, 'for the day it was scheduled for').toBe(isoDay(day));
    await agent.assert('the row of {name} shows a clock for its scheduled suspension', { params: { name: unique(client) }, vision: true });
    expect(await rowMenu(agent, client)).toEqual(expect.arrayContaining(['Suspend now', 'Cancel suspension']));

    // "for non-payment": the reason given is the one kept.
    await openAuditLog(agent, client);
    await agent.act('open the audit log entry of the suspension scheduled for this organization to show its details, if the log lets an entry be opened; change nothing, and stop');
    const entry = await agent.extract('for the audit log entry of the suspension scheduled for this organization: who did it, when, what was done, and the from, to and reason it shows (empty when it shows none), each exactly as written', { schema: ENTRY });
    await agent.act('close whatever is open and stop when the organization\'s page is shown');
    expect(entry.reason, 'scheduled for non-payment').toBe('non-payment');
  });

  // SIT-OM-06 step 2 "Until the 1st it works as normal": scheduled for tomorrow (read back: Active, the row marked for
  // that day), it does none of what the suspension does (step 3 and 4): its details and its structure are changed and
  // kept, its portals work, a person of the client signs in to it, and Kevin, a technician holding an access profile
  // over it alone, reaches it.
  test('until its scheduled suspension a client works as normal: its details can be changed, its portals work, its people sign in to it and its technician reaches it', {
    tags: ['SIT-OM-06', 'BEH-OM-12', 'P1'],
    timeout: 35 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('until-then');
    const member = address('until-then-member');
    const site = `${client} site`;
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, address('until-then'));
    const slug = await memberOf(fx, agent, client, own, member, `until-then-${id}`);
    const day = daysFromNow(1);
    await schedule(agent, client, day);
    // The client really is waiting for its suspension: Active, its row marked for the day scheduled.
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client), 'Active until its scheduled suspension').toBe('Active');
    expect((await scheduleMark(agent, client)).date, 'its suspension is scheduled for the day chosen').toBe(isoDay(day));

    await openClient(agent, client, 'Details');
    expect((await changeWebsite(agent, `https://${client}.example.com`)).some((t) => t.includes(`${client}.example.com`)), 'its details can still be changed').toBe(true);
    await agent.act('open the "Sites & Departments" tab, add a site named {site} and save it once, and stop when it is listed', { params: { site: unique(site) } });
    await agent.act(REOPEN, { params: { tab: 'Sites & Departments' } });
    expect(await namesShown(agent, 'the name of every site listed on the Sites & Departments tab'), 'its structure can still be changed').toContain(site);
    await agent.act(OPEN_PORTAL_LIST);
    const portals = await portalsShown(agent);
    expect(portals.length, 'the client has a portal').toBeGreaterThan(0);
    for (const portal of portals) {
      await app.open(webAddress(portal.address));
      await agent.assert('this page is a portal of the organization {client}, working: not an error page and not a page saying the portal is paused or unavailable', { params: { client: unique(client) }, vision: true });
    }
    await signInAtClient(fx, agent, slug, member);
    expect((await currentOrganization(agent)).toLowerCase(), 'its people still sign in to it').toBe(client.toLowerCase());
    await adminSignIn(fx);
    await openPage(fx, '/');
    await withTechnician(fx, agent, client, 'until-then-technician', async (kevin) => {
      expect(await reachedAs(fx, agent, kevin, client), 'its technician still reaches it').toBe(client.toLowerCase());
    });
  });

  /**
   * SIT-OM-06 step 3 and "The cut happens on the agreed minute and hits only Voltaic", with the watch-fors "the
   * suspension firing early or never" and "a live session after 09:00". The agreed minute is the earliest time the
   * Effective date picker offers, today or tomorrow (so that a run late in the evening still finds one), at least LEAD
   * ahead (time for the client's people to sign in first). Two people of the client each have a session open: the
   * first, signed in after the schedule, is left in the browser and must keep working before the minute and stop
   * within the minute; the second, signed in before, is kept aside (keepLogin), read working just before the minute,
   * and read again after it: it must have ended too. Then the first is refused at sign-in by emailed code through the
   * client's link, and through its break-glass link (the first is its break-glass account, added before; Require SSO
   * stays off). Another client, B, stays Active, and its person's session, open since before the schedule and read
   * working just before the minute, still works after the cut. The wait is up to the picker's step (the picker showed "01:00" and
   * "09:00" on 1 Dec 2026; its step is not known): an hourly picker always offers a time within MAX_WAIT. If the
   * earliest time it offers is further than that, the test fails naming the picker's step and the times it offered,
   * as a wait the night's budget does not hold.
   */
  test('a scheduled suspension cuts the client on its minute, ends its live sessions and refuses its sign-in, and only that client', {
    tags: ['SIT-OM-06', 'SIT-OM-16', 'BEH-OM-11', 'EX-OM-11.1', 'P0'],
    timeout: 125 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    /** The second session is read this long before the minute. */
    const SECOND_READ = 6 * 60_000;
    /** Time after the schedule for a read of the audit log and the first person's sign-in, before SECOND_READ. */
    const LEAD = 14 * 60_000;
    const MAX_WAIT = 74 * 60_000;
    const [voltaic, other] = [name('on-the-minute'), name('not-cut')];
    const [member, second, contact, otherMember] = [address('on-the-minute-member'), address('on-the-minute-second'), address('on-the-minute'), address('not-cut-member')];
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, voltaic, contact);
    await createFromEssentials(agent, other, address('not-cut'));
    const slug = await memberOf(fx, agent, voltaic, own, member, `on-the-minute-${id}`);
    let { kept: secondLogin } = await memberWithLogin(fx, agent, voltaic, own, second, `on-the-minute-second-${id}`);
    let { kept: otherLogin } = await memberWithLogin(fx, agent, other, own, otherMember, `not-cut-member-${id}`);

    // The first person is the client's break-glass account; the link is read from its Authentication section.
    await openClient(agent, voltaic, 'Settings');
    await agent.act(OPEN_SECTION, { params: { section: 'Authentication' } });
    await agent.act(ADD_ACCOUNT, { params: { person: unique(`E2E on-the-minute-${id}`), email: unique(member) } });
    const { accounts } = await agent.extract('every break-glass account the Authentication section lists: the person\'s email, exactly as written; an empty list when none is listed', { schema: z.object({ accounts: z.array(z.string()) }) });
    expect(accounts.map((a) => a.trim().toLowerCase()), 'the person is the client\'s break-glass account').toContain(member.toLowerCase());
    const breakGlass = await breakGlassLink(agent);

    // The times the picker offers today and tomorrow, each as the moment it stands for.
    const offered: { day: Date; time: string; at: number }[] = [];
    for (const day of [new Date(), daysFromNow(1)]) {
      await searchClients(agent, voltaic);
      await agent.act('from the row menu of the organization {name}, start suspending it, choose to schedule the suspension instead of suspending now, open the "Effective date" picker, pick the day {day}, and stop with the times it offers for that day shown; choose no time and confirm nothing', { params: { name: unique(voltaic), day: unique(shortDate(day)) } });
      const { times } = await agent.extract('every time the open picker offers for the day picked, written as HH:MM on a 24-hour clock, leaving out any time it shows as not available; an empty list when it offers none', { schema: TIMES });
      await agent.act('close the picker and the suspension form without confirming anything, and stop when the Client organizations list is shown');
      for (const time of times) {
        const [h, m] = time.split(':').map(Number);
        const moment = new Date(day);
        moment.setHours(h, m, 0, 0);
        offered.push({ day, time, at: moment.getTime() });
      }
    }
    const pick = offered.filter((o) => o.at >= Date.now() + LEAD).sort((x, y) => x.at - y.at)[0];
    const clock = [...new Set(offered.map((o) => o.time))].sort();
    const step = clock.map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))).reduce((s, t, i, all) => (i ? Math.min(s, t - all[i - 1]) : s), Infinity);
    expect(pick, `the picker offers a time today or tomorrow at least ${LEAD / 60_000} minutes ahead: ${clock.join(' | ')}`).toBeDefined();
    expect(pick!.at - Date.now(), `the earliest time the picker offers, ${shortDate(pick!.day)} ${pick!.time}, is within the night's wait of ${MAX_WAIT / 60_000} minutes; the picker's step is ${Number.isFinite(step) ? `${step} minutes` : 'unknown (one time offered)'}: ${clock.join(' | ')}`).toBeLessThanOrEqual(MAX_WAIT);
    const minute = pick!.at;
    const scheduledAt = new Date();
    await schedule(agent, voltaic, pick!.day, pick!.time);
    // The log as the schedule left it (its own entry included), so that the change that fires later is read as new.
    const scheduledLog = await auditEntries(agent, voltaic);

    // The first person signs in, and their session stays open.
    await signInAtClient(fx, agent, slug, member);
    expect((await currentOrganization(agent)).toLowerCase(), 'the person works in the client').toBe(voltaic.toLowerCase());
    const firstLogin = await keepLogin(fx);
    expect(Date.now(), 'signed in before the agreed minute').toBeLessThan(minute - SECOND_READ);
    // Not early: until shortly before, the console never sends them out (a waitFor that must time out).
    const early = await agent.waitFor('the console has signed this person out, or says they can no longer get in', { timeout: minute - SECOND_READ - Date.now(), interval: 60_000 })
      .then(() => 'signed out', (error: { code?: string }) => error.code);
    expect(early, 'not signed out before the agreed minute: the wait ran to its end').toBe('STEP_TIMEOUT');
    // The second person's session, open since before the schedule, works just before the minute.
    await bringBackLogin(fx, secondLogin);
    await agent.act(WORK_ON);
    expect((await agent.extract(STILL_WORKING, { schema: WORKING })).working, 'the second session works before the minute').toBe(true);
    expect((await currentOrganization(agent)).toLowerCase(), 'the second person works in the client').toBe(voltaic.toLowerCase());
    secondLogin = await keepLogin(fx);
    // B's person's session works just before the minute too.
    await bringBackLogin(fx, otherLogin);
    await agent.act(WORK_ON);
    expect((await agent.extract(STILL_WORKING, { schema: WORKING })).working, 'the other client\'s session works before the minute').toBe(true);
    expect((await currentOrganization(agent)).toLowerCase(), 'in the other client').toBe(other.toLowerCase());
    otherLogin = await keepLogin(fx);
    await bringBackLogin(fx, firstLogin);
    expect(Date.now(), 'both sessions read before the agreed minute').toBeLessThan(minute);
    // Then one step at a time, each read with the moment it was made, until WATCH_AFTER past the minute.
    const reads: { at: number; working: boolean }[] = [];
    while (Date.now() < minute + WATCH_AFTER && !reads.some((r) => !r.working)) {
      await agent.act(WORK_ON);
      const seen = Date.now();
      reads.push({ at: seen, working: (await agent.extract(STILL_WORKING, { schema: WORKING })).working });
    }
    expect(reads.filter((r) => r.at < minute).every((r) => r.working), `working until the minute: ${JSON.stringify(reads)}`).toBe(true);
    const cut = reads.find((r) => !r.working);
    expect(cut, `the live session ended within ${WATCH_AFTER / 60_000} minutes of the minute`).toBeDefined();
    expect(cut!.at - minute, 'the live session ended on the agreed minute').toBeLessThanOrEqual(ON_THE_MINUTE);
    expect(cut!.at, 'and not before it').toBeGreaterThanOrEqual(minute);
    // Every session: the second one has ended too.
    await bringBackLogin(fx, secondLogin);
    await agent.act(WORK_ON);
    expect((await agent.extract(STILL_WORKING, { schema: WORKING })).working, 'the second session has ended too').toBe(false);

    // Sign-in by emailed code is refused, through the client's link and through its break-glass link.
    await tryAtClient(fx, agent, slug, member);
    await expectNotSignedIn({ app, agent });
    await app.clearState();
    await app.open(breakGlass);
    await tryToSignIn(agent, member);
    await expectNotSignedIn({ app, agent });

    // Only that client: it is Suspended, B is Active.
    await adminSignIn(fx);
    await openPage(fx, '/');
    await searchClients(agent, voltaic);
    await pageLoaded(screen);
    expect(await statusShown(agent, voltaic), 'the client is suspended').toBe('Suspended');
    // SIT-OM-16 watch-for "a lifecycle change with no actor or reason": the change that fired on its minute, with no
    // one pressing a button then, is in the client's audit log from Active to Suspended, naming an actor and keeping
    // the reason given when it was scheduled. Which actor it names is coverage.ts's open question. Read as new since the
    // log read right after the schedule, so the scheduling's own entry is not taken for it.
    const fired = newEntries(scheduledLog, await auditEntries(agent, voltaic)).filter((e) => e.to.trim() === 'Suspended');
    expect(fired.map((e) => ({ from: e.from.trim(), reason: e.reason.trim(), actor: e.who.trim() !== '' })), `one entry for the suspension that fired, from Active, with an actor and the reason: ${whats(fired)}`).toEqual([{ from: 'Active', reason: 'non-payment', actor: true }]);
    // SIT-OM-06 step 1 "The primary contact will be told": by the time the suspension has taken effect, whether the
    // email went out at the schedule or at the cut (coverage.ts: an open question for the brief's author).
    await told(contact, scheduledAt, SUSPENDED);
    await searchClients(agent, other);
    await pageLoaded(screen);
    expect(await statusShown(agent, other), 'another client is not').toBe('Active');
    // Only that client's sessions: B's person's session still works after the cut.
    await bringBackLogin(fx, otherLogin);
    await agent.act(WORK_ON);
    expect((await agent.extract(STILL_WORKING, { schema: WORKING })).working, 'the other client\'s session still works after the cut').toBe(true);
    expect((await currentOrganization(agent)).toLowerCase(), 'in the other client').toBe(other.toLowerCase());
    await adminSignIn(fx);
  });

  // 1 Dec 2026: the day before could not be picked (the picker's day was not enabled), and today at 09:00, already
  // past, read "Effective date cannot be in the past.": the agent tries the day, and the form is judged as it stands.
  // Refused: yesterday, today at the hour before the current one (past, but a day the picker offers), and 366 days
  // ahead at 09:00 (beyond 365 days from any moment of today). Accepted: the last day, 365 days ahead, at the earliest
  // time the picker offers that is within 365 days of now, read from the times it offers and chosen in code.
  test('a suspension is never scheduled in the past or more than 365 days ahead, and is up to 365 days ahead', { tags: ['BEH-OM-12', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('schedule-range');
    const pastHour = new Date();
    pastHour.setMinutes(0, 0, 0);
    pastHour.setHours(pastHour.getHours() - 1); // yesterday's last hour when the test runs before 01:00
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('schedule-range'));
    await searchClients(agent, client);
    await agent.act(
      'from the row menu of the organization {name}, start suspending it, choose to schedule the suspension instead of suspending now, give the reason "e2e test", and stop when the date and time can be chosen; confirm nothing',
      { params: { name: unique(client) } },
    );
    for (const [day, time] of [[daysFromNow(-1), '09:00'], [pastHour, hhmm(pastHour)], [daysFromNow(366), '09:00']] as const) {
      await agent.act('open the "Effective date" picker and try to pick {day} at {time}; if that day or time cannot be picked, close the picker. Stop without confirming anything', { params: { day: unique(shortDate(day)), time: unique(time) } });
      await agent.assert('the suspension cannot be scheduled for {day} at {time}: that day or time cannot be picked, or the form says the date is not allowed and "Schedule suspension" cannot be used', { params: { day: unique(shortDate(day)), time: unique(time) }, vision: true });
    }

    const last = daysFromNow(365);
    await agent.act('open the "Effective date" picker, pick the day {day}, and stop with the times it offers for that day shown; choose no time and confirm nothing', { params: { day: unique(shortDate(last)) } });
    const { times } = await agent.extract('every time the open picker offers for the day picked, written as HH:MM on a 24-hour clock, leaving out any time it shows as not available', { schema: TIMES });
    await agent.act('cancel the suspension form without confirming anything, and stop when the Client organizations list is shown');
    const at = (time: string) => {
      const [h, m] = time.split(':').map(Number);
      const moment = new Date(last);
      moment.setHours(h, m, 0, 0);
      return moment;
    };
    const within = times.map(at).filter((t) => t.getTime() <= Date.now() + 365 * 24 * 60 * 60_000).sort((x, y) => x.getTime() - y.getTime())[0];
    expect(within, `the picker offers a time 365 days ahead that is within 365 days of now: ${times.join(' | ')}`).toBeDefined();
    await schedule(agent, client, last, hhmm(within!));
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Active');
    expect((await scheduleMark(agent, client)).date, 'scheduled for that day').toBe(isoDay(last));
    await agent.act('choose "Cancel suspension" from the row menu of the organization {name}, confirm once if asked, close whatever confirmation follows, and stop when the Client organizations list is shown', { params: { name: unique(client) } });
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Active');
    expect((await scheduleMark(agent, client)).mark, 'no suspension is scheduled').toBe('');
  });

  // EX-OM-12.1. The schedule is read first (Active, the day scheduled). The two admins' screens are two tabs of one
  // browser, both showing the client's row: in the first, the row's menu is opened and read (it offers Cancel
  // suspension) and left open; Suspend now is pressed in the second. Back on the first, Cancel suspension is chosen
  // from the menu still open: it must cancel nothing, and the console must refuse it. One browser holds one login, so
  // both tabs are the suite's admin (coverage.ts). The audit log, read before Suspend now and at the end, holds an entry
  // for Suspend now with its actor and its reason (SIT-OM-16 "a lifecycle change with no actor or reason").
  test('a lifecycle change cancels the schedule: Suspend now leaves no scheduled suspension, and a Cancel suspension from a screen loaded before it is refused', {
    tags: ['BEH-OM-12', 'EX-OM-12.1', 'SIT-OM-16', 'P1'],
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('schedule-cancelled');
    const day = daysFromNow(1);
    await openPage(fx, '/');
    await createFromEssentials(agent, client, address('schedule-cancelled'));
    await schedule(agent, client, day);
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client), 'Active until its scheduled suspension').toBe('Active');
    expect((await scheduleMark(agent, client)).date, 'the suspension is scheduled for the day chosen').toBe(isoDay(day));
    const logged = await auditEntries(agent, client);
    await searchClients(agent, client);
    await pageLoaded(screen);

    await agent.act('open the row menu of the organization {name} and stop with it open; choose nothing and do not close it', { params: { name: unique(client) } });
    const { items: staleMenu } = await agent.extract('every item of the open row menu, exactly as written', { schema: ITEMS });
    expect(staleMenu, 'the first screen offers Cancel suspension before Suspend now').toContain('Cancel suspension');
    const stale = browser.tabs().find((t) => t.isActive())!;
    await browser.newTab();
    await openPage(fx, '/');
    await searchClients(agent, client);
    await agent.act(
      'choose "Suspend now" from the row menu of the organization {name}, give the reason "e2e test", tick no extra contact, and confirm once. Close whatever confirmation follows, and stop when the Client organizations list is shown',
      { params: { name: unique(client) } },
    );
    await stale.activate();
    await agent.act('in the row menu of the organization {name} that is open on this screen, without searching again, opening another page or reloading, choose "Cancel suspension", confirming once if asked. Stop at whatever the screen shows next', { params: { name: unique(client) } });
    const second = await agent.extract('whether the console said the scheduled suspension was cancelled; whether it said the action was refused or could not be done because the organization had changed; and its message, exactly as written (empty when none)', {
      schema: z.object({ cancelled: z.boolean(), refused: z.boolean(), message: z.string() }),
    });
    expect(second.cancelled, `the second action cancels nothing: ${second.message}`).toBe(false);
    expect(second.refused, `the second action, from the screen loaded before, is refused: ${second.message}`).toBe(true);

    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Suspended');
    expect((await scheduleMark(agent, client)).mark, 'no suspension is scheduled').toBe('');
    await agent.assert('the row of {name} shows no clock: no suspension is scheduled', { params: { name: unique(client) }, vision: true });
    expect(await rowMenu(agent, client)).not.toContain('Cancel suspension');

    // SIT-OM-16 "a lifecycle change with no actor or reason": Suspend now's entry names the admin and the reason given.
    const added = newEntries(logged, await auditEntries(agent, client));
    const suspendedNow = added.filter((e) => /suspend/i.test(`${e.what} ${e.to}`) && !/schedul|cancel/i.test(e.what));
    expect(suspendedNow.length, `an entry for Suspend now: ${whats(added)}`).toBeGreaterThan(0);
    for (const e of suspendedNow) {
      expect(e.who, `Suspend now's entry names who did it: ${e.what}`).toContain(ADMIN_NAME);
      expect(e.reason, `Suspend now's entry keeps the reason given: ${e.what}`).toBe('e2e test');
    }
  });
});

describe('Reactivation', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // SIT-OM-06 step 6 "People, teams, settings, portals, slug and SSO are as they were", BEH-OM-13 and EX-OM-13.1. Before
  // the suspension the client is given a website, a tag, a value of an attribute of the test's own (applied to it
  // only), a security policy of its own, an allowed domain, a site, a department, a theme color other than the preset
  // one, a person of its own who has signed in (memberOf), a team holding that person and an SSO connection (made-up
  // values, never tested); each is read before the suspension and again after the reactivation, and the person signs
  // in again. The client is read Suspended just before Reactivate: nothing lifted it before. 1 Dec 2026: the website
  // was read on Overview, which does not show it; it is read on the Details tab.
  test('reactivation brings back exactly what was there, with nothing to re-enter', {
    tags: ['sanity', 'BEH-OM-13', 'EX-OM-13.1', 'EX-OM-11.1', 'SIT-OM-06', 'P0'],
    timeout: 35 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('reactivated');
    const contact = address('reactivated');
    const member = address('reactivated-member');
    const tag = `${client}-tag`;
    const team = name('reactivated-team');
    const website = `https://${client}.example.com`;
    const sso = { issuer: `https://login.microsoftonline.com/${randomUUID()}/v2.0`, clientId: randomUUID(), secret: `${name('secret')}-${randomUUID()}` };
    const attribute = name('reactivated-attr');
    const [site, department] = [`${client} site`, `${client} department`];
    const teamsShown = async () => {
      await agent.act('open "Teams" from the left navigation and stop when the Teams list is shown');
      return (await agent.extract('every team listed: its name and its number of members, each exactly as written', { schema: TEAMS })).teams;
    };
    /** Everything the clause names, read on the client: its configuration, and its people and teams. */
    const readAll = async () => {
      const config = await configuration(agent, screen, client);
      const { people, teams } = await inOrganization(agent, client, own, async () => ({ people: await peopleShown(agent, member), teams: await teamsShown() }));
      return { ...config, people, teams };
    };

    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, contact);
    await thenRemove(async () => {
      await attributeOn(agent, client, attribute, `${client} value`);
      await openClient(agent, client, 'Overview');
      await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the organization\'s page is shown again', { params: { website: unique(website) } });
      await agent.act('add the tag {tag} to this organization, creating it if it does not exist, and stop when the tag is shown on the organization', { params: { tag: unique(tag) } });
      await agent.act('open the "Sites & Departments" tab, add a site named {site} and save it once, then add a department named {department} and save it once, and stop when both are listed', { params: { site: unique(site), department: unique(department) } });
      await agent.act('open the "Branding" tab and stop when it has loaded; change nothing');
      const { state: preset } = await agent.extract(COLOR, { schema: STATE });
      await agent.act('pick a theme color other than {color}, press "Apply" once, and stop when the branding shows as applied', { params: { color: unique(preset) } });
      await agent.act('open the "Settings" tab and stop when it has loaded');
      const start = await policyShown(agent);
      await agent.act(SET_POLICY, { params: { timeout: unique(String(start.timeout === 30 ? 45 : 30)), limit: unique(String(start.limit === 2 ? 3 : 2)) } });
      await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when the security policy is shown saved');
      await agent.act('open the "Allowed domains" section, add the allowed domain {domain}, save it once, and stop when the allowed domains list it', { params: { domain: unique(`${client}.example.com`) } });
      await agent.act('open the "Authentication" section, add an SSO connection for Microsoft Entra ID (OIDC), and enter the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}. Save it once without testing it; if the form saves only through "Test & activate", press that once. Do not turn on "Require SSO". Stop when the Authentication section lists the connection', {
        params: { issuer: unique(sso.issuer), clientId: unique(sso.clientId), secret: unique(sso.secret) },
      });
      await memberOf(fx, agent, client, own, member, `reactivated-${id}`);
      await inOrganization(agent, client, own, () => agent.act('open "Teams" from the left navigation and create a team named {team} whose only member is the person with the email {email}. Add nobody else, and stop when the team has been created', { params: { team: unique(team), email: unique(member) } }));
      const before = await readAll();
      expect(before.connections.map((c) => c.clientId), 'the SSO connection is there before the suspension').toContain(sso.clientId);
      expect(before.people, 'the person is there before the suspension').toContain(member);
      expect(before.teams.map((t) => t.name), 'the team is there before the suspension').toContain(team);
      expect(before.structure, 'the site and the department are there before the suspension').toEqual(expect.arrayContaining([site, department]));
      expect(before.details.attributes.find((a) => a.name === attribute)?.value, 'the attribute value is there before the suspension').toBe(`${client} value`);
      expect(before.color, 'a theme color other than the preset one').not.toBe(preset);
      await suspendNow(agent, client);
      await searchClients(agent, client);
      await pageLoaded(screen);
      expect(await statusShown(agent, client), 'suspended until the admin reactivates it').toBe('Suspended');

      // Any readiness lines are information only: the instruction goes through them.
      await agent.act(
        'reactivate the organization {name} from its row\'s menu: read any readiness lines the form shows, enter nothing, and confirm once. Close whatever confirmation follows, and stop when the Client organizations list is shown',
        { params: { name: unique(client) } },
      );
      await searchClients(agent, client);
      await pageLoaded(screen);
      expect(await statusShown(agent, client)).toBe('Active');

      await openClient(agent, client, 'Details');
      await pageLoaded(screen);
      const { texts } = await agent.extract('the website shown on the Details tab and every tag shown on this organization\'s page, each exactly as written', { schema: TEXTS });
      expect(texts).toEqual(expect.arrayContaining([tag]));
      expect(texts.some((t) => t.includes(`${client}.example.com`)), `the website is still ${website}: ${texts.join(' | ')}`).toBe(true);
      expect(await slugShown(agent)).toBe(slug);
      await agent.act('open the "Contacts" tab and stop when it has loaded');
      expect((await contactsShown(agent)).filter((c) => c.role === 'Primary contact').map((c) => c.email)).toEqual([contact]);
      expect(await readAll(), 'details, settings, structure, branding, portals, SSO, people and teams are as they were').toEqual(before);
      await signInAtClient(fx, agent, slug, member);
      expect((await currentOrganization(agent)).toLowerCase(), 'the client\'s person signs in to it again').toBe(client.toLowerCase());
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });
});
