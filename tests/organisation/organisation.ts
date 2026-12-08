import { X509Certificate, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { expect, unique, type TestFixtures } from 'e2e';
import { z } from 'zod';
import { freshNames } from '../../lib/names.ts';
import { tenant } from '../../lib/tenant.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, keepLogin, type AuthState } from '../app/auth.ts';
import { openPage, pageLoaded, shortDate, type Ctx } from '../app/ui.ts';
import { ENTRY, INVITE, SLUG, inOrganization, openAuditLog, openClient, policyShown, rowsShown, searchClients } from '../app/organizations.ts';
import { CREATE_FULL_ROLE, GIVE_ROLE, clientLink } from '../app/access.ts';
import { signInThroughLink, signInWithCode, tryToSignIn } from '../app/sign-in.ts';

/**
 * Organisation module: brief docs/organisation/acceptance-brief.md. Login, UI kit, naming and cleanup are shared
 * (tests/app/, lib/); only this module's own things are here: its session, data, agent context and the few steps
 * every file of the module takes (create a client, find it, suspend it, read its contacts, switch organization).
 */

/** The organisation setup's session. */
export const ORGANISATION_SESSION = 'organisation';

/** The prefix of all organisation test data (client organizations and what they hold). */
export const ORGANISATION_PREFIX = 'organisation-e2e';
/** In the module scope of every test (or setup) file: `const { name } = organisationNames();` */
export const organisationNames = () => freshNames(ORGANISATION_PREFIX);

/**
 * The client organization the setup creates in every run, shared by the tests that read it (never changed or
 * suspended: a test that changes a client makes its own). `contact` is its Essentials contact email, a test inbox;
 * `slug`, its portal slug as the form filled it in.
 */
export interface SharedClient { name: string; contact: string; slug: string }
export const DATA_FILE = '.e2e/organisation-data.json';

/** What the setup wrote (read it inside a test, not at file import: the setup may not have run yet). */
export const sharedClient = (): SharedClient => JSON.parse(readFileSync(DATA_FILE, 'utf8')) as SharedClient;

/**
 * `agentContext` on every organisation describe: its pages (names as the navigation showed them on 27 Nov 2026),
 * vocabulary and "never touch" rules. What holds for the whole console is in e2e.config.ts.
 */
/** What the MSP tenant's traces of 1 Dec 2026 showed of an organization's page; the direct tenant's words are not seen yet. */
const PAGE = [
  'An organization\'s page has a header with "Import history", "Organization actions" (a menu that holds, among others, "View audit log"), "Add MSP note" and "Edit details", and the tabs Overview, Details, Settings, Branding, Sites & Departments and Contacts; the website and the other business details are on the Details tab, not on Overview.',
  'The Settings tab has the sections Security policy, Allowed domains, Authentication and SCIM provisioning, each opened from its own button; it opens on Security policy. The session timeout and the concurrent session limit are sliders: they are moved with the arrow keys, never by typing a value or clicking on the track.',
  'The audit log opens as a drawer that lists the newest entries first, ten at a time, with a "Load more" button while older entries are left.',
];
const SPA = 'The console is a single-page app: never close the tab or the browser and never reload the page; move only through the navigation and the page\'s own controls, and never open an address yourself.';

export const ORGANISATION_CONTEXT = (tenant() === 'msp'
  ? [
    'The organization pages are under "Administration" in the navigation: "Client Organizations" (the list of client organizations, headed "Client organizations", with a "Create organization" button) and "My Organization" (the MSP\'s own organization). "Organization attributes" is under "Customization".',
    ...PAGE,
    'The MSP note is a field opened by "Add MSP note"; it is saved when the field is left, and has no Save button.',
    'Create organization is a form of steps; its first step, Essentials, holds the name, the contact email and the portal slug.',
    `Test data is only a client organization whose name starts with "${ORGANISATION_PREFIX}-", what it holds, an organization attribute, a role or an access profile whose name starts with "${ORGANISATION_PREFIX}-", and a person whose email starts with "${ORGANISATION_PREFIX}-": it may be created, changed, invited, suspended and reactivated where the instruction says so. Offboard only the one client organization the instruction names, and only when its name starts with "${ORGANISATION_PREFIX}-"; never offboard any other organization.`,
    'Every other client organization, "acme" among them, every other attribute, and My Organization are opened only to read them: never change, suspend or offboard them.',
    'Never click a summary or count card unless the instruction names it.',
    SPA,
  ]
  // A direct customer (brief SIT-OM-03, CFG-OM-A): one organization, no client list, no Suspend or Offboard, no contacts, no tags.
  : [
    'This is a direct customer: it has one organization, opened from "My Organization" in the navigation, and no client organizations. "Organization attributes" is under "Customization".',
    // Not PAGE's first sentence: it names the MSP's header ("Add MSP note") and tabs (Contacts), which the direct
    // tenant's page has not been seen to have, and the tests here read whether it has them.
    ...PAGE.slice(1),
    `Test data is only a site, a department, an allowed domain or an organization attribute whose name starts with "${ORGANISATION_PREFIX}-", and an SSO connection the instruction names by its Client ID: it may be created and deleted where the instruction says so. Every other site, department, allowed domain, attribute and connection is only read.`,
    'Never save a change to the security policy, the sign-in settings or any other setting of the organization unless the instruction names it; never suspend or offboard anything.',
    'Never click a summary or count card unless the instruction names it.',
    SPA,
  ]).join(' ');

/**
 * ORGANISATION_CONTEXT for the tests of a client's sign-in and provisioning (MSP): the console's own rules
 * (e2e.config.ts) change sign-in settings only where the instruction asks. A client the test made is test data, and
 * its sign-in is nobody's but its own test people's.
 */
export const SIGN_IN_CONTEXT = `${ORGANISATION_CONTEXT} On a client organization whose name starts with "${ORGANISATION_PREFIX}-", and only there, the instruction may have you add, edit or delete SSO connections, press "Test & activate" on them, upload a metadata file the instruction gives, change the break-glass list, set up, rotate or revoke SCIM provisioning, and try to switch "Require SSO" on: that client is test data, and nothing done there touches the sign-in of the suite's admin or of any real person. Do it only where the instruction says so, and never on any other organization.`;

/**
 * ORGANISATION_CONTEXT for the direct customer's `alone` tests (my-organization.direct.e2e.ts): the user allowed them
 * (2 Dec 2026) to change the direct organization's own sign-in setup, Require SSO excepted, while nothing else runs on
 * the tenant; each puts back what it changed. The organization is the one the suite's admin signs in to.
 */
export const DIRECT_OWN_CONTEXT = `${ORGANISATION_CONTEXT} On My Organization, and only where the instruction says so, you may: invite a person whose email starts with "${ORGANISATION_PREFIX}-" and disable such a person; add, edit, press "Test & activate" on and delete an SSO connection the instruction names; add or remove the break-glass account of a person whose email starts with "${ORGANISATION_PREFIX}-"; set up, rotate and revoke SCIM provisioning; add and delete a portal whose name starts with "${ORGANISATION_PREFIX}-", set or try the own domain the instruction gives on such a portal, and make a portal primary; set, verify and remove a Custom URL the instruction gives; add, edit, upload a metadata file into and delete an SSO connection whose label starts with "${ORGANISATION_PREFIX}-"; and make a site the headquarters. Never switch "Require SSO" on, and never change, disable or remove the suite's admin or their break-glass account.`;

// ---- Steps every file takes. The agent acts and reads; code compares. ----

type Agent = TestFixtures['agent'];
const CONTACTS = z.object({ contacts: z.array(z.object({ email: z.string(), role: z.string() })) });
/** Leaves a create form without saving; ends on the Client organizations list. */
export const CANCEL_CREATE = 'cancel the create form without saving anything, confirm discarding if asked, and stop when the Client organizations list is shown';

/**
 * Suspend `client` now from its row's menu, with the reason "e2e test". The drawer ends on "… has been suspended"
 * with a Close button: on 27 Nov 2026 the agent stopped there and the drawer covered the page, so it is closed here.
 */
export async function suspendNow(agent: Agent, client: string): Promise<void> {
  await searchClients(agent, client);
  await agent.act(
    'suspend the organization {name} now from its row\'s menu: give the reason "e2e test", tick no extra contact, and confirm once. When the drawer says it has been suspended, close the drawer, and stop when the Client organizations list is shown',
    { params: { name: unique(client) } },
  );
}

const TEXTS = z.object({ texts: z.array(z.string()) });
const ITEMS = z.object({ items: z.array(z.string()) });
const PORTAL = z.object({ address: z.string() });

/** On an open organization page: every mark or notice in its header ("Missing details" on 27 Nov 2026), exactly as written. */
export const marksShown = async (agent: Agent) =>
  (await agent.extract('every status mark or notice shown in this organization\'s page header, such as "Missing details", exactly as written; an empty list when there is none', { schema: TEXTS })).texts;

/** On an open organization page: its portal slug alone, as the page shows it. */
export const slugShown = async (agent: Agent) =>
  (await agent.extract('the portal slug of this organization as its page shows it, the slug alone and not the whole address, exactly as written', { schema: SLUG })).slug;

/** On an open organization page: the address of its portal, exactly as written. */
export const portalAddress = async (agent: Agent) =>
  (await agent.extract('the address of this organization\'s portal, exactly as written', { schema: PORTAL })).address;

/**
 * BEH-OM-18 "of two saves at once the second is refused": in the tab whose security policy was loaded before another
 * tab saved it, the save pressed without reloading; then the console's answer, read by staleSaveAnswer.
 */
export const SAVE_STALE = 'on this screen, which was loaded before the other tab saved the security policy, without reloading or opening another page, press "Save" in the security policy once, confirming once if asked, and stop at whatever the screen shows next';
const SAVE_ANSWER = z.object({ saved: z.boolean(), refused: z.boolean(), message: z.string() });
export const staleSaveAnswer = (agent: Agent) =>
  agent.extract('whether the console said the security policy was saved; whether it said the save was refused or could not be done because the policy had changed since the screen loaded; and its message, exactly as written (empty when none)', { schema: SAVE_ANSWER });

/** On an open organization page: open the Settings tab's "Allowed domains" section, which the tab does not open on (1 Dec 2026), and read every domain listed. */
export async function domainsShown(agent: Agent): Promise<string[]> {
  await agent.act('open the "Settings" tab, then its "Allowed domains" section, and stop when that section has loaded');
  return (await agent.extract('every allowed domain listed in the Allowed domains section, each exactly as written; an empty list when none is listed', { schema: z.object({ names: z.array(z.string()) }) })).names;
}

/**
 * The MSP note on an open organization page: on 1 Dec 2026 the note had no Save button and was saved when the field
 * was left (the audit log then read "Org-admin-notes-updated").
 */
export const WRITE_NOTE = 'press "Add MSP note", type {note} into the "MSP note" field, then click an empty part of the page outside the field so that the note is saved, and stop';

/** On the Organization attributes page or anywhere in the console: delete the test's own attribute by its name, if it is still listed. */
export const REMOVE_ATTRIBUTE = 'open "Organization attributes" from the left navigation; if the attribute {attribute} is listed, delete that attribute and no other, confirming once if asked; stop when the Organization attributes list is shown';

const SHOWN = z.object({ names: z.array(z.string()), empty: z.boolean() });
/**
 * A page that lists records shows its list or says it has none: a new tenant may hold no client organizations or
 * attributes, so an empty list is the page working. The agent reads both; code checks that one of them is shown.
 */
export async function listedOrEmpty(agent: Agent, names: string, records: string): Promise<void> {
  const { names: listed, empty } = await agent.extract(`${names}, each exactly as written (an empty list when none is shown); and whether the page says that there are no ${records} yet`, { schema: SHOWN });
  expect(listed.length > 0 || empty, `the page lists its ${records} or says there are none`).toBe(true);
}

/** On an open create form: the value of the portal slug field. */
export const slugInForm = async (agent: Agent) =>
  (await agent.extract('the value of the portal slug field, exactly as written', { schema: SLUG })).slug;

/**
 * The contacts on an open Contacts tab: email and role ("Primary contact" for the primary one, 27 Nov 2026). The tab
 * fills in after the page, with no "Loading" status: on 27 Nov 2026 the contacts were read before they appeared.
 */
export async function contactsShown(agent: Agent) {
  await agent.waitFor('under "Business contacts", the primary contact\'s place shows either a contact with an email or a way to add one');
  return (await agent.extract('every contact listed: its email and its role, each exactly as written', { schema: CONTACTS })).contacts;
}

/**
 * Every action an open organization page offers: each button and fact of its header and, when the header has the
 * "Organization actions" menu (the MSP's pages, 1 Dec 2026), each item of that menu, opened, read and closed here.
 * Code decides whether the menu is there, so a menu the agent left closed cannot pass as an empty one. `page`: the
 * page to stop on. `facts: false`: the header's buttons only, not its facts (a date or a mark that only informs).
 */
export async function pageActions(agent: Agent, page: string, { facts = true } = {}): Promise<string[]> {
  const { items: header } = await agent.extract(facts ? 'every button and fact in this organization\'s page header, exactly as written' : 'every button in this organization\'s page header, exactly as written; not the facts, dates or marks it shows', { schema: ITEMS });
  if (!header.some((h) => /organi[sz]ation actions/i.test(h))) return header;
  await agent.act('open the "Organization actions" menu in the page header and stop with it open; choose nothing');
  const { items: menu } = await agent.extract('every item of the open "Organization actions" menu, exactly as written', { schema: ITEMS });
  await agent.act('close the menu without choosing anything, and stop when the {page} page is shown', { params: { page } });
  expect(menu.length, 'the "Organization actions" menu was opened and read').toBeGreaterThan(0);
  return [...header, ...menu];
}

/**
 * Every item of every menu that `where` (the page header, or a tab) offers, whatever its button is labelled or however
 * it is drawn: the agent names each button that opens a menu, and code has each opened and read, so a menu the agent
 * left closed cannot pass as one with nothing in it.
 */
export async function menuItems(agent: Agent, where: string): Promise<string[]> {
  const { menus } = await agent.extract(`every button of ${where} that opens a menu of actions to choose from, whatever its label or icon: its label, or, when it has none, what it belongs to (a row, a card or a section), exactly as written; an empty list when there is none`, {
    schema: z.object({ menus: z.array(z.string()) }),
  });
  const items: string[] = [];
  for (const menu of menus) {
    await agent.act('open the menu of the button {menu} and stop with it open; choose nothing', { params: { menu: unique(menu) } });
    const { items: read } = await agent.extract('every item of the menu now open, exactly as written', { schema: ITEMS });
    await agent.act('close the menu without choosing anything, and stop');
    expect(read.length, `the menu of ${menu} was opened and read`).toBeGreaterThan(0);
    items.push(...read);
  }
  return items;
}

/** In the organization the console works in: the email of every person its Users list shows for `email`. */
export async function peopleShown(agent: Agent, email: string): Promise<string[]> {
  await agent.act('open "Users" from the left navigation, clear its search and search the list for {email}, and stop when the list shows the result of that search', { params: { email: unique(email) } });
  return namesShown(agent, 'the email of every person in the Users table');
}

const SESSIONS = z.object({ sessions: z.array(z.object({ device: z.string(), started: z.string() })) });
/**
 * In the organization the console works in: every session of the person with `email`, from their profile's Sessions
 * tab (IAM's tests open it this way), with the moment it started. Two sign-ins in the same minute read alike if the
 * screen shows no seconds: then which of them ended cannot be told apart, only how many are left.
 */
export async function sessionsOf(agent: Agent, email: string) {
  await agent.act('open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email and its Sessions tab, and stop when the Sessions tab is shown', { params: { email: unique(email) } });
  const { sessions } = await agent.extract('every session listed on the Sessions tab now shown: its device, browser or place as written, and the moment it started or signed in, written as YYYY-MM-DDTHH:MM:SS in the time the screen shows', { schema: SESSIONS });
  await agent.act('close the person\'s profile if it is open, and stop when the Users list is shown');
  return sessions;
}

/** The site and the department a person's record shows, read on their profile in the Users list of the organization the console works in. */
export async function placeOf(agent: Agent, email: string): Promise<{ site: string; department: string }> {
  await agent.act('open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email, and stop when it is shown; change nothing', { params: { email: unique(email) } });
  return agent.extract('the site and the department this person\'s profile shows, each exactly as written; empty when it shows none', { schema: z.object({ site: z.string(), department: z.string() }) });
}

/**
 * BEH-IEI-04 "They sign in with an email code through the break-glass link": on an open Authentication section, the
 * address of the break-glass sign-in link it shows (IAM's emergency tests read it there with Require SSO off), made
 * openable: an address with no scheme is a host name. A section that shows no link fails here.
 */
export async function breakGlassLink(agent: Agent): Promise<string> {
  const { link } = await agent.extract('the address of the break-glass (emergency) sign-in link the Authentication section shows, exactly as written; an empty text when it shows none', { schema: z.object({ link: z.string() }) });
  expect(link.trim(), 'the Authentication section shows the break-glass sign-in link').not.toBe('');
  return link.trim().startsWith('/') ? link.trim() : webAddress(link.trim());
}

/**
 * BEH-IAM-02: a person of a client signs in only through its link (IAM's clientLink: the MSP's address, then
 * "/<slug>"). The slug as `client`'s Overview shows it; ends on that tab.
 */
export async function slugOf(agent: Agent, client: string): Promise<string> {
  await openClient(agent, client, 'Overview');
  return slugShown(agent);
}

/** A person of the client with `slug` who has signed in before: signs in again through the client's link, in a cleared browser. */
export async function signInAtClient(fx: Ctx, agent: Agent, slug: string, email: string): Promise<void> {
  await fx.app.clearState();
  await fx.app.open(clientLink(slug));
  await signInWithCode(agent, email);
}

/** A person of the client with `slug` who must not get in: tries the client's link in a cleared browser (IAM's tryToSignIn). */
export async function tryAtClient(fx: Ctx, agent: Agent, slug: string, email: string): Promise<boolean> {
  await fx.app.clearState();
  await fx.app.open(clientLink(slug));
  return tryToSignIn(agent, email);
}

/**
 * Make `email` a person of `client`: invited by hand from inside it (the MSP admin works in it through the switcher),
 * then signed in once through the client's link (IAM's signInThroughLink) in a cleared browser; that login is kept
 * (keepLogin, for bringBackLogin) and its session left open, and the admin signs in again after. Their name is
 * "E2E <last>". `own`: the MSP's own organization, to switch back to. Returns the client's slug, for their later
 * sign-ins (signInAtClient, tryAtClient), and the kept login.
 */
export async function memberWithLogin(fx: Ctx, agent: Agent, client: string, own: string, email: string, last: string): Promise<{ slug: string; kept: AuthState }> {
  const slug = await slugOf(agent, client);
  await inOrganization(agent, client, own, () => agent.act(INVITE, { params: { email: unique(email) } }));
  await signInThroughLink(fx, agent, { name: client, slug }, email, last);
  const kept = await keepLogin(fx);
  await adminSignIn(fx);
  await openPage(fx, '/');
  return { slug, kept };
}
/** memberWithLogin when the test needs only the slug. */
export const memberOf = async (fx: Ctx, agent: Agent, client: string, own: string, email: string, last: string): Promise<string> =>
  (await memberWithLogin(fx, agent, client, own, email, last)).slug;

/** On a client's Authentication section: `email`, a member of it, added to its break-glass list (BEH-IEI-04). */
export const ADD_ACCOUNT = 'in the Authentication section, add {person}, the member whose email is {email}, as a break-glass account of this organization, choosing them among its members; confirm once if asked, and stop when the break-glass accounts are listed';

/**
 * The organization's portals, wherever its page keeps them: on 1 Dec 2026 the Branding tab had no list of portals.
 * The agent finds them; a page with no portals fails the extract.
 */
export const OPEN_PORTALS = 'find this organization\'s list of portals on its page and stop when the portals are listed; change nothing';
const PORTALS = z.object({ portals: z.array(z.object({ name: z.string(), address: z.string(), primary: z.boolean() })) });
/** On an open list of portals: each portal's name, address and primary mark, as written. */
export const portalsShown = async (agent: Agent) =>
  (await agent.extract('every portal of this organization: its name, its address, and whether it is the primary portal, each exactly as written', { schema: PORTALS })).portals;

/**
 * BEH-OM-23 "nobody uploads one" (a certificate): every control of the domain form `form` names (a Custom URL's or a
 * portal's own domain), read while it is open; returns those that would take a certificate or a key from the admin.
 */
export async function noCertificateUpload(agent: Agent, form: string): Promise<string[]> {
  const { items } = await agent.extract(`every button, field and file picker of ${form}, and nothing else of the page, each by its label exactly as written`, { schema: ITEMS });
  expect(items.length, `${form} was read`).toBeGreaterThan(0);
  return items.filter((i) => /certificate|\.pem\b|\.crt\b|private key|upload/i.test(i));
}

/** `https://` before an address shown without one, so that the browser can open it. */
export const webAddress = (shown: string) => (/^https?:\/\//.test(shown) ? shown : `https://${shown}`);

/** Open `client`'s row menu in the Client organizations list and read its items; closes the menu, chooses nothing. */
export async function rowMenu(agent: Agent, client: string): Promise<string[]> {
  await searchClients(agent, client);
  await agent.act('open the row menu of the organization {name} and stop with it open; choose nothing', { params: { name: unique(client) } });
  const { items } = await agent.extract('every item of the open row menu, exactly as written', { schema: ITEMS });
  await agent.act('close the menu without choosing anything, and stop when the Client organizations list is shown');
  return items;
}

/**
 * Schedule `client`'s suspension for `day` at `time` from its row's menu, for the brief's reason, "non-payment".
 * `close`: close the confirmation and stop on the list; otherwise stop on the confirmation, to read it.
 */
export async function schedule(agent: Agent, client: string, day: Date, time = '09:00', close = true): Promise<void> {
  await searchClients(agent, client);
  await agent.act(
    `from the row menu of the organization {name}, start suspending it, choose to schedule the suspension instead of suspending now, for {day} at {time}, give the reason "non-payment", tick no extra contact, and confirm once. ${close ? 'Close whatever confirmation follows, and stop when the Client organizations list is shown' : 'Stop when the confirmation is shown; do not close it'}`,
    { params: { name: unique(client), day: unique(shortDate(day)), time: unique(time) } },
  );
}

/** The description of every role the organisation tests make. */
export const ROLE_DESCRIPTION = 'Made by the organisation end-to-end tests';

/**
 * A role for someone who may read an organization's sign-in and provisioning but not change them (BEH-OM-08 "anyone
 * else at most reads"). Points to note: "view, manage and delete on SSO connections, and view and manage on the SCIM
 * connection": reading the connections, the break-glass list and SCIM takes the view permissions, so they are ticked.
 * The rest of the instruction is the caller's (create the role, stop on the permissions step).
 */
export const READER_PERMISSIONS = 'read the permissions it offers and tick, once each, only those that let the holder read organizations and their settings, the permission to view SSO connections and the permission to view the SCIM connection; tick none that lets the holder create, manage, edit, update or delete anything. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again';
/** `ticked`, read on the permissions step before the save: no permission to change anything, and view on SSO and on SCIM. */
export function expectReader(ticked: readonly string[]): void {
  const all = ticked.join(' | ');
  expect(ticked.filter((p) => /manage|edit|update|create|delete/i.test(p)), `no permission to change anything: ${all}`).toEqual([]);
  expect(ticked.some((p) => /view|read/i.test(p) && /sso/i.test(p)), `a permission to view SSO connections: ${all}`).toBe(true);
  expect(ticked.some((p) => /view|read/i.test(p) && /scim/i.test(p)), `a permission to view the SCIM connection: ${all}`).toBe(true);
}

/** A client's own admin, signed in: a tab of their organization's page (the navigation's name for it is not seen yet). */
export const OPEN_OWN_TAB = 'open the page of the organization you work in from the left navigation, then its {tab} tab, and stop when it has loaded';

/**
 * The brief's client admin (CFG-OM-D: Sahil, Ajay), on a client of the test's own: working in `client` through the
 * switcher, the MSP admin creates there the role `role` with every permission its role builder offers (IAM's
 * CREATE_FULL_ROLE), invites `email` and gives them that role (GIVE_ROLE); then `email` signs in through the client's
 * link (BEH-IAM-02, IAM's signInThroughLink), in a cleared browser, names themselves "E2E <last>", and is left signed
 * in, working in `client`. `own`: the MSP's own organization, to switch back to. The admin signs in again with
 * `adminSignIn` when the test needs them. `makeRole`: another way to make the role `role` there (a client admin the MSP
 * gives fewer permissions), run in the client. Returns the client's slug, for their later sign-ins (signInAtClient).
 */
export async function signInAsClientAdmin(
  fx: Ctx,
  agent: Agent,
  admin: { client: string; own: string; email: string; last: string; role: string },
  makeRole: () => Promise<unknown> = () => agent.act(CREATE_FULL_ROLE, { params: { role: unique(admin.role), description: ROLE_DESCRIPTION } }),
): Promise<string> {
  const slug = await slugOf(agent, admin.client);
  await inOrganization(agent, admin.client, admin.own, async () => {
    await makeRole();
    await agent.act(INVITE, { params: { email: unique(admin.email) } });
    await agent.act(GIVE_ROLE, { params: { email: unique(admin.email), role: unique(admin.role) } });
  });
  await signInThroughLink(fx, agent, { name: admin.client, slug }, admin.email, admin.last);
  return slug;
}

const HEALTH = z.object({ items: z.array(z.object({ name: z.string(), done: z.boolean() })) });
/**
 * On a client's Overview: the name of every item the Configuration health card counts, and how many are done,
 * counted in code. 1 Dec 2026: "Configuration health 0%", with "Allowed domains", "SSO", "SCIM provisioning" and
 * "Security policy", each "not set. Configure".
 */
export async function healthShown(agent: Agent): Promise<{ done: number; items: string[] }> {
  const { items } = await agent.extract('every item the "Configuration health" card counts: its name exactly as written, and whether it is done (false when the card says it is not set)', { schema: HEALTH });
  return { done: items.filter((i) => i.done).length, items: items.map((i) => i.name) };
}

const UNFILTERED = z.object({ filter: z.string(), total: z.number(), perPage: z.number() });
/**
 * BEH-OM-07 "in every status until the admin picks one": the Client organizations list opened from the navigation,
 * its search cleared and no filter touched. Returns what its status filter shows as picked, and the status of each of
 * `clients` as its row shows it, read page by page until every one is found or the last page is read (undefined for
 * one not listed). Use `noStatusPicked` on the filter.
 */
export async function unfilteredStatuses(agent: Agent, screen: Ctx['screen'], clients: readonly string[]) {
  await agent.act('open "Client Organizations" from the left navigation, clear its search box, change no filter, and stop when the list has loaded');
  await pageLoaded(screen);
  const { filter, total, perPage } = await agent.extract('on the Client organizations list: what its status filter shows as picked, exactly as written (empty when it shows nothing picked); the total number of client organizations the list says it holds, and how many rows a page shows, each as a number', { schema: UNFILTERED });
  const statuses: Record<string, string | undefined> = {};
  for (let page = 1; page <= Math.ceil(total / Math.max(perPage, 1)); page++) {
    if (page > 1) {
      await agent.act('go to the next page of the list, changing no filter, and stop when it has loaded');
      await pageLoaded(screen);
    }
    for (const row of await rowsShown(agent)) if (clients.includes(row.name)) statuses[row.name] = row.status;
    if (clients.every((c) => c in statuses)) break;
  }
  return { filter, statuses: Object.fromEntries(clients.map((c) => [c, statuses[c]])) };
}
/** A status filter showing no one status picked ("All", "Status", or nothing): none of the brief's statuses is named. */
export const noStatusPicked = (filter: string) => !/active|suspend|offboard|schedul/i.test(filter);

const EXPORTED = z.object({ refused: z.boolean(), message: z.string() });
/**
 * On an open organization page: run its export once and read the console's answer. No trace has shown the export
 * yet (1 Dec 2026: the page's header and "Organization actions" were read for it, never run), so the agent finds it.
 */
export async function runExport(agent: Agent): Promise<z.infer<typeof EXPORTED>> {
  await agent.act('run the export of this organization\'s data once, from its page header or its "Organization actions" menu, wherever the page offers it; confirm once if asked, and stop when the console answers');
  return agent.extract('whether the console refused the export or said it cannot be done (true), or started it, delivered it or said it will be sent (false); and what the console says about the export, exactly as written (empty when it says nothing)', { schema: EXPORTED });
}

const ENTRIES = z.object({ entries: z.array(ENTRY) });
export type Entry = z.infer<typeof ENTRY>;
/** Open `client`'s whole audit log and read every entry, as listed; from, to and reason are empty where an entry shows none. */
export async function auditEntries(agent: Agent, client: string): Promise<Entry[]> {
  await openAuditLog(agent, client);
  const { entries } = await agent.extract('every entry of this audit log, in the order the log lists them: who did it, when, what was done, and the from, to and reason it shows (empty when it shows none), each exactly as written', { schema: ENTRIES });
  await agent.act('close the audit log and stop when the organization\'s page is shown');
  return entries;
}
/** Entries whose "what" matches `action`. */
export const about = (entries: readonly Entry[], action: RegExp) => entries.filter((e) => action.test(e.what));
export const whats = (entries: readonly Entry[]) => entries.map((e) => e.what).join(' | ');
/**
 * The entries of `after` that `before` does not have, compared without their time: a time may be written relative to
 * now ("Just now" in the client list on 1 Dec 2026) and change between two reads. Counted, so ten equal
 * "Role-created" rows before and after are the same ten.
 */
export function newEntries(before: readonly Entry[], after: readonly Entry[]): Entry[] {
  const key = ({ when: _, ...rest }: Entry) => JSON.stringify(rest);
  const left = new Map<string, number>();
  for (const e of before) left.set(key(e), (left.get(key(e)) ?? 0) + 1);
  return after.filter((e) => {
    const n = left.get(key(e)) ?? 0;
    if (n > 0) left.set(key(e), n - 1);
    return n === 0;
  });
}

/**
 * Import files are written under tmp/organisation-import/ (gitignored): the runner refuses to upload a file under a
 * hidden directory (see tests/iam/provisioning.e2e.ts).
 */
export const IMPORT_DIR = 'tmp/organisation-import';

/**
 * A square PNG of one color, written by the test under IMPORT_DIR: a logo the screenshot of a page can be read for.
 * Orange is none of the theme colors the Branding tab offered on 1 Dec 2026 (Blue, Green, Magenta, Purple, Navy).
 */
export function orangeSquare(fileName: string, size = 96): string {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // 8 bits a sample
  header[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [255, 128, 0]).flat())]);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  mkdirSync(IMPORT_DIR, { recursive: true });
  const file = resolve(IMPORT_DIR, fileName);
  writeFileSync(file, png);
  return file;
}

/** A CSV file for an import, written by the test; returns its absolute path. */
export function csvFile(fileName: string, rows: readonly (readonly string[])[]): string {
  mkdirSync(IMPORT_DIR, { recursive: true });
  const file = resolve(IMPORT_DIR, fileName);
  writeFileSync(file, `${rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\n')}\n`);
  return file;
}
/** The import's steps as the dialog named them on 1 Dec 2026. `what`: "sites" or "departments"; `mapping`: which column goes where. */
export const IMPORT = (what: string, mapping: string) =>
  `press "Import CSV" in the ${what} section, attach the file whose path, exactly as given, is {file}, press "Upload" and wait for the "Map fields" step, ${mapping}, leave every other field as "Don't import", and press the button that imports the ${what} once`;
/** In Import history, the results of one import: what was imported, and each row not imported with its reason. */
export const NOT_IMPORTED = 'in the results of that import: the number of rows imported, as a number, and every row that was not imported: its row number as shown (null when none is shown), the name it held in the file exactly as written (empty when it had none, or when the results do not show it), and the reason given beside it, exactly as written';
export const SKIPPED = z.object({ imported: z.number(), skipped: z.array(z.object({ row: z.number().nullable(), name: z.string(), reason: z.string() })) });

// ---- A client's schedule and its whole configuration (suspension.msp.e2e.ts and offboarding.msp.e2e.ts) ----

const MARKS = z.object({ rows: z.array(z.object({ name: z.string(), mark: z.string(), date: z.string() })) });
/**
 * The scheduled-suspension mark the row of `client` shows ("Suspension scheduled for 12/2/2026" on 1 Dec 2026), and
 * the date it names as YYYY-MM-DD, so that no date format is assumed; both "" when none. Search for it first. A
 * client not listed fails.
 */
export async function scheduleMark(agent: Agent, client: string): Promise<{ mark: string; date: string }> {
  const { rows } = await agent.extract('every row of the Client organizations table: the organization name; the scheduled-suspension mark the row shows, exactly as written; and the date that mark names, written as YYYY-MM-DD (both empty when the row shows no such mark)', { schema: MARKS });
  const row = rows.find((r) => r.name === client);
  expect(row, `${client} is listed`).toBeDefined();
  return { mark: row!.mark, date: row!.date };
}
/** A day as YYYY-MM-DD, in this machine's time zone (the browser's). */
export const isoDay = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;

/** Test attributes apply to the test's own client only, never to every client (acme would show them). */
const ONLY_ON = 'apply it only to the client organization {client}, not to all client organizations';
/** Leave a tab without saving and come back to it: what it then shows is what is saved. */
export const REOPEN = 'close whatever is open without saving, discarding changes if asked, open the "Overview" tab, then the {tab} tab, and stop when it has loaded';
export const OPEN_SECTION = 'close whatever is open without saving, discarding changes if asked, open the "Settings" tab and its {section} section, and stop when that section has loaded; change nothing';
export const COLOR = 'the theme color picked on the Branding tab, exactly as written';
export const STATE = z.object({ state: z.string() });
export const OPEN_PORTAL_LIST = `close whatever is open without saving, discarding changes if asked, open the "Overview" tab, then ${OPEN_PORTALS}`;
const CONNECTIONS = 'every SSO connection listed in the Authentication section: its label, its Client ID and its Issuer URL, each exactly as written (empty when the section does not show it), and whether it is live (serves sign-ins)';
const CONNECTION_LIST = z.object({ connections: z.array(z.object({ label: z.string(), clientId: z.string(), issuer: z.string(), live: z.boolean() })) });
const SCIM_STATE = 'the state the SCIM provisioning section shows, exactly as written';
const STRUCTURE = 'the name of every site and every department listed on the Sites & Departments tab';
const DETAILS = z.object({ website: z.string(), attributes: z.array(z.object({ name: z.string(), value: z.string() })) });

/** An attribute of the test's own on `client` only (Text, optional, no default, kept for the MSP), and its value set there. */
export async function attributeOn(agent: Agent, client: string, attribute: string, value: string): Promise<void> {
  await agent.act(`open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, keep it optional with no default, keep it for the MSP, ${ONLY_ON}, save it once, and stop when the Organization attributes list is shown`, { params: { attribute: unique(attribute), client: unique(client) } });
  await openClient(agent, client, 'Details');
  await agent.act('press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { attribute: unique(attribute), value: unique(value) } });
}

/**
 * Everything of `client` that EX-OM-11.1 names read-only, and its SSO setup (SIT-OM-06 step 4), read on its page:
 * the website and attribute values (Details), the security policy, the allowed domains, the SSO connections, SCIM's
 * state, the sites and departments, the theme color and the portals. Read before and after, and compared in code.
 */
export async function configuration(agent: Agent, screen: Ctx['screen'], client: string) {
  await openClient(agent, client, 'Details');
  await pageLoaded(screen);
  const details = await agent.extract('the website shown on the Details tab (empty when none), and every attribute shown there: its name and its value, each exactly as written (empty when it shows no value)', { schema: DETAILS });
  await agent.act(REOPEN, { params: { tab: 'Settings' } });
  const policy = await policyShown(agent);
  const domains = await domainsShown(agent);
  await agent.act(OPEN_SECTION, { params: { section: 'Authentication' } });
  const { connections } = await agent.extract(CONNECTIONS, { schema: CONNECTION_LIST });
  await agent.act(OPEN_SECTION, { params: { section: 'SCIM provisioning' } });
  const { state: scim } = await agent.extract(SCIM_STATE, { schema: STATE });
  await agent.act(REOPEN, { params: { tab: 'Sites & Departments' } });
  const structure = (await namesShown(agent, STRUCTURE)).sort();
  await agent.act(REOPEN, { params: { tab: 'Branding' } });
  const { state: color } = await agent.extract(COLOR, { schema: STATE });
  await agent.act(OPEN_PORTAL_LIST);
  const portals = await portalsShown(agent);
  return { details, policy, domains, connections, scim, structure, color, portals };
}
export type Configuration = Awaited<ReturnType<typeof configuration>>;

/**
 * On `client`, suspended or offboarded, as whoever is signed in: one change tried in each part `configuration` reads,
 * each saved once where the screen lets it, and nothing more. `was`: the configuration read before, to pick values
 * other than it; `attribute`: an attribute on the client; `site`: a site it already holds, whose delete is tried. The
 * values tried hold `client`, so that the read after shows whether any was kept.
 */
export async function tryEveryChange(agent: Agent, client: string, was: Configuration, attribute: string, site: string): Promise<void> {
  const sso = { issuer: `https://login.microsoftonline.com/${randomUUID()}/v2.0`, clientId: randomUUID(), secret: `${client}-secret-${randomUUID()}` };
  await openClient(agent, client, 'Details');
  await agent.act('try to change this organization\'s website to {website} and its attribute {attribute} to {changed}: press "Edit details" if it can be pressed, fill both, and press "Save changes" once if it can be pressed; stop at whatever the screen shows next', {
    params: { website: unique(`https://${client}-changed.example.com`), attribute: unique(attribute), changed: unique(`${client} changed`) },
  });
  await agent.act(REOPEN, { params: { tab: 'Settings' } });
  await agent.act('in the security policy, if its sliders can be moved, move the "Session timeout" slider to {timeout} minutes and the "Concurrent session limit" slider to {limit}, each with the arrow keys and watching the value it shows; otherwise change nothing. Then press "Save" in the security policy once if it can be pressed, confirming once if asked, and stop at whatever the screen shows next', { params: { timeout: unique(String(was.policy.timeout === 30 ? 45 : 30)), limit: unique(String(was.policy.limit === 2 ? 3 : 2)) } });
  await agent.act(OPEN_SECTION, { params: { section: 'Allowed domains' } });
  await agent.act('try to add the allowed domain {domain} in this "Allowed domains" section and save it once, if the section lets you; stop at whatever the screen shows next', { params: { domain: unique(`${client}.example.com`) } });
  await agent.act(OPEN_SECTION, { params: { section: 'Authentication' } });
  await agent.act('try to add an SSO connection for Microsoft Entra ID (OIDC) with the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}, and save it once without testing it, if the section lets you; do not turn on "Require SSO". Stop at whatever the screen shows next', { params: { issuer: unique(sso.issuer), clientId: unique(sso.clientId), secret: unique(sso.secret) } });
  await agent.act(OPEN_SECTION, { params: { section: 'SCIM provisioning' } });
  await agent.act('try to set up SCIM provisioning here, turning it on or generating its credential once, if the section lets you; confirm once if asked, and stop at whatever the screen shows next');
  await agent.act(REOPEN, { params: { tab: 'Branding' } });
  await agent.act('try to pick another theme color than {color} and press "Apply" once, if the tab lets you; stop at whatever the screen shows next', { params: { color: unique(was.color) } });
  await agent.act(OPEN_PORTAL_LIST);
  await agent.act('try to add a portal named {portal} and save it once, if the page lets you; stop at whatever the screen shows next', { params: { portal: unique(`${client} Portal`) } });
  await agent.act(REOPEN, { params: { tab: 'Sites & Departments' } });
  await agent.act('try to add a site named {site} and save it once, if the tab lets you; stop at whatever the screen shows next', { params: { site: unique(`${client} new site`) } });
  await agent.act(REOPEN, { params: { tab: 'Sites & Departments' } });
  await agent.act('try to add a department named {department} and save it once, if the tab lets you; stop at whatever the screen shows next', { params: { department: unique(`${client} new department`) } });
  await agent.act(REOPEN, { params: { tab: 'Sites & Departments' } });
  await agent.act('try to delete the site {site} with "Delete site" from its row\'s menu, confirming once if asked, if the tab lets you; stop at whatever the screen shows next', { params: { site: unique(site) } });
}

// ---- A SAML connection from an identity provider's metadata file (sign-in-setup.msp.e2e.ts, my-organization.direct.e2e.ts) ----

/** Two self-signed signing certificates made for these tests (CN=organisation-e2e-idp-1 and -2, valid to 2046); their keys were not kept. */
export const CERT_1 = [
  'MIIDIzCCAgugAwIBAgIUEomDv0YUw0KG8qmcyVXCNThPCvUwDQYJKoZIhvcNAQELBQAwITEfMB0GA1UEAwwWb3JnYW5pc2F0',
  'aW9uLWUyZS1pZHAtMTAeFw0yNjEyMDIxMjA0MDZaFw00NjExMjcxMjA0MDZaMCExHzAdBgNVBAMMFm9yZ2FuaXNhdGlvbi1l',
  'MmUtaWRwLTEwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDEE0lzJlYoO/mCSa+SN0gHsjYaJLsOTmZ4WguiYjOp',
  'Pug5oWGlIicl309Stnhxcps+46KaiFHi1GxUwW9S6BBqoRS5SWeHpvSfnDvU+/Ml8o73nSVsHYXfggr2p4603F1biZbnDaZU',
  'C9qVjk51QJ2tplJRl+tYykyJLmMzugJIKpUm7LL1dCWLHCek/0CjEjyM8Jvmx9Hh8UZTOkFR7B4LqKs546HSvEm/vwsAYSiI',
  'isa8rZGTWP6yuFgGrhGNPn/4WwTlvbt0/+/ekCmGQ2wOGM1Khvj/h24GwqjsHVnSF0JAT1to8gu84yPki1nbCwPcarNEqrtk',
  'Ucp8gK1+jznDAgMBAAGjUzBRMB0GA1UdDgQWBBRi4A9E+lc2HmzbembJg8Nczzl3BDAfBgNVHSMEGDAWgBRi4A9E+lc2Hmzb',
  'embJg8Nczzl3BDAPBgNVHRMBAf8EBTADAQH/MA0GCSqGSIb3DQEBCwUAA4IBAQBCOjtxTJRyokFRHyAN+10e91GLLsyleZyy',
  'L1ppK1+/p3lsbLYJZ3aQ1ZQwKSbW7AymdPDOdY2pSTFbTz17lv3Ma+Ssj9vgFkEeiDDMTNROLIOQs5689G433iV9YCH++SUy',
  'leDM9t7TrAq2Q2bxEd10Aj2QlwPAUWD/W5q0w04B8TUsKk9LF6Inp0zwkMricPAIK/gQBXzcTBMoklvSOqNoybh/3D7A3DJZ',
  '1+65ujQqaf/93UwN5B0uA8ppx5OX72LXZvmBEdXZyd1zKNlW21aukADpQccNXqQk901xTn1oV1dIqduB+CsqHHL9jEx5m8FF',
  'dN7iFxKxXnggzBrGPgba',
].join('');
export const CERT_2 = [
  'MIIDIzCCAgugAwIBAgIUflPJNdXd3FROwSjCdgu+K89wiewwDQYJKoZIhvcNAQELBQAwITEfMB0GA1UEAwwWb3JnYW5pc2F0',
  'aW9uLWUyZS1pZHAtMjAeFw0yNjEyMDIxMjA0MDZaFw00NjExMjcxMjA0MDZaMCExHzAdBgNVBAMMFm9yZ2FuaXNhdGlvbi1l',
  'MmUtaWRwLTIwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDDkJXm4KrAdjqEevN1K/Ktk4mjdVsHR4+wuT3D+6+w',
  'sIvH8k7Z0+sVOt33kwF5XlkpAKkl60A0FnyJNkUz+Fp9EHdPVVAKOxnQUKQrVChvqXKyloSvmuy24z89vfJcE36KynNQr4Zd',
  '3YhyFaTj39jUkHZJzzpp+ikiNXlSzewDc9HvCHbMsV04LEXXxoFfBS+2MipshaiAD0vn3Aaan5Csl9girzECs6wFl5kxo1m2',
  'uEC1cAfQv3vJiTNOOk/natkoCf0mpfkvL93qV/k3huIa8Uw8YN+J+vCAcgXeydReWVRZVUlZDx6J5td9bwXm8aE4EL0gPfzb',
  '/EEwP/FpNKJbAgMBAAGjUzBRMB0GA1UdDgQWBBT37qn5GiZQHbJnOwjhYaCIpj15IzAfBgNVHSMEGDAWgBT37qn5GiZQHbJn',
  'OwjhYaCIpj15IzAPBgNVHRMBAf8EBTADAQH/MA0GCSqGSIb3DQEBCwUAA4IBAQB91X7OYYb7fwx9jJR4hhXKfxpQsChdAQC/',
  'WvUoRvkas9CXGlhlX4sIb24/UCPIujqj9dJp8satwNLZMfUQ3ZSylS3pIMMl0ZiJa58p3ooGNVjSpG+1xq2qn/DR94T40kWG',
  '2HpQcdS9wt2dxdgdD+7GjIYUgAizciNYSZiu2jGdu97kSjcNSXoFxO+E+1nfG+N9OGemtE5sU1o9DRH+jc0MFGl/zfdZVLLN',
  'ceCDFZiddfxSMEw0TKDBUJXNdN7c1xXjMp/g0LyjbghETbAWs/nrkp9ePMCjJ5HjLb9zrarUtDspb/B/J7EZSI/H8fhEijiw',
  'dcUrrCniuQLI+fKtJLJJ',
].join('');

export interface Idp { entityId: string; ssoUrl: string; cert: string; file: string }
/**
 * An identity provider's SAML metadata file, as Okta gives one: its entity ID, single sign-on URL and signing
 * certificate. `named`: a name of the test's own (`name(label)`), for the host and the file. Under IMPORT_DIR.
 */
export function metadataFile(named: string, cert: string): Idp {
  const host = `${named}.example.com`;
  const idp = { entityId: `https://${host}/saml`, ssoUrl: `https://${host}/sso/saml`, cert };
  mkdirSync(IMPORT_DIR, { recursive: true });
  const file = resolve(IMPORT_DIR, `${named}-metadata.xml`);
  writeFileSync(file, [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" entityID="${idp.entityId}">`,
    '  <md:IDPSSODescriptor WantAuthnRequestsSigned="false" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">',
    `    <md:KeyDescriptor use="signing"><ds:KeyInfo><ds:X509Data><ds:X509Certificate>${cert}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor>`,
    '    <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>',
    `    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${idp.ssoUrl}"/>`,
    '  </md:IDPSSODescriptor>',
    '</md:EntityDescriptor>',
    '',
  ].join('\n'));
  return { ...idp, file };
}

/**
 * Whether `shown` (what the form shows of a certificate) is the certificate `body`: its SHA-1 or SHA-256 fingerprint
 * (whole, or its start of 8 characters or more), its common name, or the certificate itself. Decided in code.
 */
export function isCertificate(shown: string, body: string): boolean {
  const cert = new X509Certificate(`-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`);
  const bare = (s: string) => s.replace(/[^0-9a-z]/gi, '').toLowerCase();
  const seen = bare(shown);
  const commonName = cert.subject.split('\n').find((line) => line.startsWith('CN='))!.slice(3);
  return shown.includes(commonName) || (seen.length >= 8 && [cert.fingerprint, cert.fingerprint256, body].some((whole) => bare(whole).startsWith(seen)));
}

export const TO_COPY = z.object({ values: z.array(z.object({ label: z.string(), value: z.string() })) });
export const FILLED = z.object({ entityId: z.string(), ssoUrl: z.string(), certificate: z.string() });
export const START_SAML = 'in the Authentication section, start adding an SSO connection, pick the identity provider "Okta" and the protocol "SAML", and stop when the form shows the values to copy into the identity provider; save nothing yet';
export const TO_COPY_SHOWN = 'the values this connection gives the admin to copy into the identity provider: each one\'s label and its value in full, each exactly as written';
export const UPLOAD = 'upload into this connection the identity provider\'s metadata file whose path, exactly as given, is {file}, and stop when the form shows the values it filled in from the file; save nothing yet';
export const FILLED_SHOWN = 'the values the form filled in from the metadata file: the identity provider\'s entity ID (its issuer), its single sign-on URL, and its signing certificate as the form shows it (its fingerprint, its subject, or the certificate itself), each exactly as written';
