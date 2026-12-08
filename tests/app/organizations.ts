// Shared by tests/iam/ and tests/organisation/: client organizations, the organization switcher, the security policy, inviting a person, a client's audit log.
import { expect, unique, type TestFixtures } from 'e2e';
import { z } from 'zod';

type Agent = TestFixtures['agent'];
export const SLUG = z.object({ slug: z.string() });
const ROWS = z.object({ rows: z.array(z.object({ name: z.string(), status: z.string() })) });
const SEARCH = z.object({ text: z.string() });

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

/**
 * Set the security policy's two sliders to `timeout` minutes and `limit`, without saving. On 1 Dec 2026 the agent,
 * asked to "lower by one step", tapped each slider and moved it to the middle of its track (60 → 128 min, 3 → 6):
 * the values are named, and the arrow keys move a slider one step at a time.
 */
export const SET_POLICY = 'in the security policy, move the "Session timeout" slider to {timeout} minutes and the "Concurrent session limit" slider to {limit}, each with the arrow keys and watching the value it shows; do not save, and stop';

/** Every row of the Client organizations table as shown: name and status. */
export const rowsShown = async (agent: Agent) =>
  (await agent.extract('every row of the Client organizations table: the organization name and its status, each exactly as written; an empty list when no row is shown', { schema: ROWS })).rows;

/** The status the list shows for `client` (search for it first); undefined when it is not listed. */
export const statusShown = async (agent: Agent, client: string) => (await rowsShown(agent)).find((r) => r.name === client)?.status;

/**
 * The organization the console is working in, as the navigation's "Organization switcher and account" button names
 * it (both tenants, 1 Dec 2026). On the MSP, before any switch, it is the MSP's own organization.
 */
export const currentOrganization = async (agent: Agent) =>
  (await agent.extract('the name of the organization that the "Organization switcher and account" button in the navigation shows, exactly as written', { schema: z.object({ name: z.string() }) })).name;

/**
 * Work in `organization` (a client, or the MSP's own to come back) through the organization switcher, as IAM's
 * tests opened it on 1 Dec 2026 ("Organization switcher and account" → "Search organizations"); read back after.
 */
export async function switchTo(agent: Agent, organization: string): Promise<void> {
  await agent.act('press "Organization switcher and account" in the navigation, type {organization} in its "Search organizations", choose the organization {organization}, and stop when the console shows that organization', { params: { organization: unique(organization) } });
  expect((await currentOrganization(agent)).toLowerCase(), 'the console works in the organization chosen').toBe(organization.toLowerCase());
}

/** Run `work` with the console switched to `organization`, then switch back to `own` (the MSP's), whatever `work` found. */
export async function inOrganization<T>(agent: Agent, organization: string, own: string, work: () => Promise<T>): Promise<T> {
  await switchTo(agent, organization);
  try {
    return await work();
  } finally {
    await switchTo(agent, own);
  }
}

/** In the organization the console works in: invite `email` by hand, by email address (IAM's invite, as its tests word it). */
export const INVITE = 'open "Users" from the left navigation and invite {email} by email address, not by a file. It is a test inbox made for this run, not a real person. If the form warns that the address is outside the allowed domains, allow it for this invite. Send the invitation once, close the invite form, and stop when the Users list is shown';

export const ENTRY = z.object({ who: z.string(), when: z.string(), what: z.string(), from: z.string(), to: z.string(), reason: z.string() });
/** Open `client`'s audit log and load it to its end; the drawer stays open. */
export async function openAuditLog(agent: Agent, client: string): Promise<void> {
  await openClient(agent, client, 'Overview');
  await agent.act('open the "Organization actions" menu and choose "View audit log"; in the audit log, press "Load more" until it is no longer offered, and stop when the whole log is shown');
}
