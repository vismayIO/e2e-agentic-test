import { readFileSync } from 'node:fs';
import { expect, unique, type TestFixtures } from 'e2e';
import { z } from 'zod';
import { freshNames } from '../../lib/names.ts';
import { tenant } from '../../lib/tenant.ts';

/**
 * Organisation module: brief docs/organisation/acceptance-brief.md. Login, UI kit, naming and cleanup are shared
 * (tests/app/, lib/); only this module's own things are here: its session, data, agent context and the few steps
 * every file of the module takes (create a client, find it, suspend it, read its contacts).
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
export const ORGANISATION_CONTEXT = (tenant() === 'msp'
  ? [
    'The organization pages are under "Administration" in the navigation: "Client Organizations" (the list of client organizations, headed "Client organizations", with a "Create organization" button) and "My Organization" (the MSP\'s own organization). "Organization attributes" is under "Customization".',
    'A client organization\'s page has the tabs Overview, Details, Settings, Branding, Sites & Departments and Contacts. A page\'s audit log is opened from its "View audit log" link.',
    'Create organization is a form of steps; its first step, Essentials, holds the name, the contact email and the portal slug.',
    `Test data is only a client organization whose name starts with "${ORGANISATION_PREFIX}-", what it holds, and an organization attribute whose name starts with "${ORGANISATION_PREFIX}-": it may be created, changed, suspended and reactivated where the instruction says so. Never offboard any organization.`,
    'Every other client organization, "acme" among them, every other attribute, and My Organization are opened only to read them: never change, suspend or offboard them.',
    'Never click a summary or count card unless the instruction names it.',
    'The console is a single-page app: never close the tab or the browser and never reload the page; move only through the navigation and the page\'s own controls, and never open an address yourself.',
  ]
  // A direct customer (brief SIT-OM-03): one organization, no client list, no Suspend or Offboard, no contacts, no tags.
  : [
    'This is a direct customer: it has one organization, "My Organization", and no client organizations. My Organization is opened only to read it, unless the instruction names a change.',
    'Never click a summary or count card unless the instruction names it.',
    'The console is a single-page app: never close the tab or the browser and never reload the page; move only through the navigation and the page\'s own controls, and never open an address yourself.',
  ]).join(' ');

// ---- Steps every file takes. The agent acts and reads; code compares. ----

type Agent = TestFixtures['agent'];
export const SLUG = z.object({ slug: z.string() });
const ROWS = z.object({ rows: z.array(z.object({ name: z.string(), status: z.string() })) });
const CONTACTS = z.object({ contacts: z.array(z.object({ email: z.string(), role: z.string() })) });
const SEARCH = z.object({ text: z.string() });

/** Leaves a create form without saving; ends on the Client organizations list. */
export const CANCEL_CREATE = 'cancel the create form without saving anything, confirm discarding if asked, and stop when the Client organizations list is shown';

/** Open "Client Organizations", press "Create organization" and type Essentials' name and contact email; stops on Essentials. Returns the slug as it filled in. */
export async function startCreate(agent: Agent, client: string, contact: string): Promise<string> {
  await agent.act(
    'open "Client Organizations" from the left navigation, press "Create organization", and on the Essentials step type the name {name} and the contact email {contact}. Leave the portal slug as it fills in, and stop on the Essentials step without pressing anything else',
    { params: { name: unique(client), contact: unique(contact) } },
  );
  return (await agent.extract('the portal slug in the Essentials step, exactly as written', { schema: SLUG })).slug;
}

/** Press "Skip setup & create" on a filled Essentials step; stops when the client exists. */
export const SKIP_SETUP = 'press "Skip setup & create" once, without filling the other steps, and stop when the organization has been created';

/** A client made from Essentials alone, the brief's "Skip setup & create"; ends on the Client organizations list searched for it. Returns its slug. */
export async function createFromEssentials(agent: Agent, client: string, contact: string): Promise<string> {
  const slug = await startCreate(agent, client, contact);
  await agent.act(SKIP_SETUP);
  await searchClients(agent, client);
  return slug;
}

/**
 * The Client organizations list, searched for `text`; stops when the result is shown. The search box is cleared
 * first (27 Nov 2026: a second search, with the box still holding the first, typed nothing), and read back (the
 * same day the agent typed a name with one letter missing, and the list was empty): a typo fails here, not later.
 */
export async function searchClients(agent: Agent, text: string): Promise<void> {
  await agent.act('open "Client Organizations" from the left navigation, clear the search box and type exactly {text} into it, character for character, and stop when the list shows the result of that search', { params: { text: unique(text) } });
  expect((await agent.extract('the text in the search box of the Client organizations list, exactly as written', { schema: SEARCH })).text, 'the search box holds the text asked for').toBe(text);
}

/** Find `client` in the list and open its page on the tab `tab`; stops when that tab has loaded. */
export async function openClient(agent: Agent, client: string, tab: string): Promise<void> {
  await searchClients(agent, client);
  await agent.act('open the organization {name} from the list, open its {tab} tab, and stop when that tab has loaded', { params: { name: unique(client), tab } });
}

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

const POLICY = z.object({ timeout: z.number(), timeoutUnit: z.string(), limit: z.number() });
/** Minutes in one `unit` as the screen writes it ("minutes", "hours", "days"); a unit this does not know fails the test. */
export function minutes(value: number, unit: string): number {
  const per = [[/^sec/i, 1 / 60], [/^min/i, 1], [/^h/i, 60], [/^day/i, 1440]] as const;
  const found = per.find(([pattern]) => pattern.test(unit.trim()));
  if (!found) throw new Error(`a session timeout unit this test does not know: "${unit}"`);
  return value * found[1];
}
/**
 * The security policy shown (a create step or the Settings tab): the session timeout in minutes (read with its unit
 * and converted in code, so 1 hour and 45 minutes compare right) and the concurrent session limit.
 */
export async function policyShown(agent: Agent): Promise<{ timeout: number; limit: number }> {
  const p = await agent.extract('the session timeout shown in the security policy, as a number and its unit exactly as written, and the concurrent session limit as a number', { schema: POLICY });
  return { timeout: minutes(p.timeout, p.timeoutUnit), limit: p.limit };
}

/** On an open create form: the value of the portal slug field. */
export const slugInForm = async (agent: Agent) =>
  (await agent.extract('the value of the portal slug field, exactly as written', { schema: SLUG })).slug;

/** Every row of the Client organizations table as shown: name and status. */
export const rowsShown = async (agent: Agent) =>
  (await agent.extract('every row of the Client organizations table: the organization name and its status, each exactly as written; an empty list when no row is shown', { schema: ROWS })).rows;

/** The status the list shows for `client` (search for it first); undefined when it is not listed. */
export const statusShown = async (agent: Agent, client: string) => (await rowsShown(agent)).find((r) => r.name === client)?.status;

/**
 * The contacts on an open Contacts tab: email and role ("Primary contact" for the primary one, 27 Nov 2026). The tab
 * fills in after the page, with no "Loading" status: on 27 Nov 2026 the contacts were read before they appeared.
 */
export async function contactsShown(agent: Agent) {
  await agent.waitFor('under "Business contacts", the primary contact\'s place shows either a contact with an email or a way to add one');
  return (await agent.extract('every contact listed: its email and its role, each exactly as written', { schema: CONTACTS })).contacts;
}
