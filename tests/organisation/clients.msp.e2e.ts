import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { adminSignIn } from '../app/auth.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { ALONE, knownBug } from '../../lib/suites.ts';
import { expectNotSignedIn } from '../app/sign-in.ts';
import {
  CANCEL_CREATE, OPEN_OWN_TAB, ORGANISATION_CONTEXT, ORGANISATION_PREFIX, ORGANISATION_SESSION, REMOVE_ATTRIBUTE, WRITE_NOTE, contactsShown, domainsShown,
  healthShown, marksShown, noStatusPicked, organisationNames, portalAddress, sharedClient, signInAsClientAdmin, slugInForm, slugShown, suspendNow, tryAtClient,
  unfilteredStatuses,
} from './organisation.ts';
import {
  SET_POLICY, SKIP_SETUP, createFromEssentials, currentOrganization, openClient, policyShown, rowsShown, searchClients, startCreate, statusShown,
} from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';

/**
 * Brief area "Creating and finding clients", on the MSP tenant: BEH-OM-03, BEH-OM-04, BEH-OM-07, BEH-OM-10 and the
 * situations and examples about them. A direct customer has no client organizations, no client list and no contacts,
 * so every test here is the MSP's. Every client made here is the test's own (`organisation-e2e-…`); the setup's
 * shared client is read and named in a create form, never changed; acme and My Organization are only read. Attributes
 * made here are the test's own and are deleted by their names after the checks; each applies to the test's own client
 * only, but for the one `alone` test's, which applies to all client organizations for a few minutes.
 *
 * Each test starts on the console's first page (`openPage`) and moves only through the navigation and the page's
 * own controls: no reload, no new tab.
 */
const { id, name, address } = organisationNames();
/** BEH-OM-04: "A portal slug is 2 to 40 lowercase letters, digits or hyphens." */
const VALID_SLUG = /^[a-z0-9-]{2,40}$/;

const TABS = z.object({ tabs: z.array(z.string()) });
const ITEMS = z.object({ items: z.array(z.string()) });
const TAGGED_ROWS = z.object({ rows: z.array(z.object({ name: z.string(), tags: z.array(z.string()) })) });
const TEXTS = z.object({ texts: z.array(z.string()) });
const SITES = z.object({ sites: z.array(z.object({ name: z.string(), headquarters: z.boolean() })) });
const PAGING = z.object({ total: z.number(), perPage: z.number() });

const PICKED = z.object({ industry: z.string(), employeeRange: z.string() });
const COLOR = z.object({ color: z.string() });
const DETAILS = z.object({ website: z.string(), address: z.string(), industry: z.string(), employeeRange: z.string(), tags: z.array(z.string()) });
type Agent = Parameters<typeof marksShown>[0];

/** A website as compared: the scheme and a trailing slash are how it is written, not which site it is. */
const bare = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/**
 * From a filled Essentials step, every step of Create organization before Tags & attributes (brief, "Points to note":
 * Essentials, Profile, Security policy, Allowed domains, Sites, Branding & portal, Tags & attributes), each filled as
 * SIT-OM-01 step 2 has it (its business details are the four system fields: website, address, industry, employee range); stops on Tags & attributes. Returns what the form showed as picked, for code to compare
 * after the save: the industry and employee range, the session timeout before it was lowered, and the theme color.
 */
async function fillStepsBeforeTags(agent: Agent, values: { website: string; street: string; domain: string; site: string }) {
  await agent.act('press "Next" and, on the Profile step, fill the website {website} and the address {street}, and pick any industry and any employee range; stop on the Profile step', { params: { website: unique(values.website), street: unique(values.street) } });
  const profile = await agent.extract('the industry and the employee range picked on the Profile step, each exactly as written', { schema: PICKED });
  await agent.act('press "Next" and stop when the Security policy step is shown');
  const { timeout } = await policyShown(agent);
  await agent.act('move the "Session timeout" slider one step down with the arrow keys, press "Next", and stop when the Allowed domains step is shown');
  await agent.act('add the allowed domain {domain}, press "Next", and stop when the Sites step is shown', { params: { domain: unique(values.domain) } });
  await agent.act('add a first site named {site} as the headquarters, press "Next", and stop when the Branding & portal step is shown', { params: { site: unique(values.site) } });
  const PICKED_COLOR = 'the theme color picked on the Branding & portal step, exactly as written; empty when none is picked';
  const { color: preset } = await agent.extract(PICKED_COLOR, { schema: COLOR });
  await agent.act('pick a theme color other than {color} and stop on the Branding & portal step', { params: { color: unique(preset) } });
  const { color } = await agent.extract(PICKED_COLOR, { schema: COLOR });
  expect(color, 'a theme color other than the preset one is picked').not.toBe(preset);
  await agent.act('press "Next" and stop when the Tags & attributes step is shown');
  return { ...profile, timeout, color };
}

/** On Tags & attributes: the one save of a full create. On 27 Nov 2026 the agent did not wait for it, opened "/organizations" by its address and got a blank page. */
const SAVE_CREATE = 'press "Save & create organization" once. The save can take several seconds: wait until it has finished, and stop when the new organization\'s page is shown. Never open an address yourself';
/** From a filled Essentials step to Tags & attributes, the steps between left as they are. */
const NEXT_TO_TAGS = 'press "Next" on each step of the form, filling nothing, and stop when the Tags & attributes step is shown';

/**
 * BEH-OM-03, the name of My Organization tried for a client: the one exception to ORGANISATION_CONTEXT's data rule,
 * for that one test, stated in the context rather than in an instruction.
 */
const OWN_NAME_TRY = 'In this test only, the create form may be given the name of My Organization, the MSP\'s own organization, and "Skip setup & create" pressed once where the instruction says so: the console is expected to refuse it. If a client of that name is created anyway, change, suspend and offboard nothing about it.';

describe('Creating clients', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  // "Halfway through": every step up to the last holds data (business details, a lowered timeout, an allowed domain,
  // a site, a theme color, a tag) when Cancel is pressed. Then nothing of it is found: no client by its name or by its
  // domain, no tag offered by the tag filter, and its name and slug are free for a new client.
  test('a create cancelled halfway through leaves nothing behind', { tags: ['sanity', 'BEH-OM-03', 'SIT-OM-01', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('cancelled');
    // Shares no text with the name, so only the domain can match a search by it.
    const label = `d${Math.random().toString(36).slice(2, 10)}`;
    const tag = `${client}-tag`;
    await openPage({ app, browser, screen }, '/');
    const slug = await startCreate(agent, client, address('cancelled'));
    await fillStepsBeforeTags(agent, { website: `https://www.${client}-site.example.org`, street: `1 ${client} Street`, domain: `${label}.example.net`, site: `${client} HQ` });
    await agent.act('add the tag {tag} on the Tags & attributes step, and stop there without saving', { params: { tag: unique(tag) } });
    await agent.act(CANCEL_CREATE);

    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table'), 'no client by the cancelled name').not.toContain(client);
    await searchClients(agent, label);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table'), 'no client by the cancelled allowed domain').toEqual([]);
    await agent.act('clear the search, open the list\'s filter by tag, and stop with the tags it offers shown; choose nothing');
    const { texts: tags } = await agent.extract('every tag the tag filter offers, exactly as written; an empty list when it offers none', { schema: TEXTS });
    await agent.act('close the filter without choosing anything and stop when the Client organizations list is shown');
    expect(tags, 'the cancelled tag is not offered').not.toContain(tag);

    // The cancelled name and slug are still free: a new client takes exactly both.
    await startCreate(agent, client, address('reuser'));
    await agent.act('clear the portal slug field and type {slug} into it; press nothing else, and stop', { params: { slug: unique(slug) } });
    expect(await slugInForm(agent)).toBe(slug);
    await agent.act(SKIP_SETUP);
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect((await namesShown(agent, 'every organization name in the Client organizations table')).filter((n) => n === client), 'the name is taken once, by the new client').toHaveLength(1);
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    expect(await slugShown(agent)).toBe(slug);
  });

  test('Skip setup & create makes the client Active at once with Missing details, and filling Edit details clears the mark', {
    tags: ['sanity', 'BEH-OM-03', 'SIT-OM-01', 'P1'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('essentials');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('essentials'));
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Active');

    await agent.act('open the organization {name} from the list and stop when its page has loaded', { params: { name: unique(client) } });
    await pageLoaded(screen);
    expect(await marksShown(agent)).toContain('Missing details');

    // SIT-OM-01 step 6: the system fields (BEH-OM-03; EX-OM-03.1 names them: website, address, industry, employee range)
    await agent.act(
      'press "Edit details", fill the website with {website}, the address with {street}, and pick any industry and any employee range; leave every other field as it is. Save once and stop when the organization\'s page is shown again',
      { params: { website: unique(`https://${client}.example.com`), street: unique(`1 ${client} Street`) } },
    );
    await pageLoaded(screen);
    expect(await marksShown(agent)).not.toContain('Missing details');
    await searchClients(agent, client);
    expect(await statusShown(agent, client)).toBe('Active');
  });

  // The slug the form fills in from the name is the shared client's own, so it is replaced first with a slug no
  // organization holds, read back: only the name can then be refused.
  test('the name of a client is unique in the tenant', { tags: ['BEH-OM-03', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const shared = sharedClient();
    const slug = name('same-name-slug');
    await openPage({ app, browser, screen }, '/');
    await startCreate(agent, shared.name, address('same-name'));
    await agent.act('clear the portal slug field and type {slug} into it; press nothing else, and stop', { params: { slug: unique(slug) } });
    expect(await slugInForm(agent), 'a slug no organization holds').toBe(slug);
    await agent.act('press "Skip setup & create" once and stop when the form answers; do not change anything');
    await agent.assert('the create form refuses the name {name} because another organization already has it, and no organization was created', { params: { name: unique(shared.name) } });
    await agent.act(CANCEL_CREATE);

    await searchClients(agent, shared.name);
    await pageLoaded(screen);
    expect((await namesShown(agent, 'every organization name in the Client organizations table')).filter((n) => n === shared.name)).toHaveLength(1);
  });

  // BEH-OM-03 "The name is unique in the tenant": My Organization, the MSP's own, is an organization of the tenant too
  // (as for the slug: 'the slug of the MSP's own organization is refused for a client as taken'). Its name is read from
  // its page; a create given that name and a slug no organization holds is refused, so no client of that name is
  // listed (My Organization itself is never in the list: 'My Organization is never in the client list').
  // The name cannot carry the module's prefix, so the context's data rule is widened for this one test (OWN_NAME_TRY):
  // the one create, which the console is to refuse. If the console breaks the clause, a client named like My Organization
  // is left on the tenant: it is not test data, no prefix-based cleanup removes it and no test offboards it.
  // The test then fails naming it, so that a person removes it; and while it is there, the next night's run fails
  // before trying again (the check before the create), rather than read the name as refused because that client holds it.
  test('the name of the MSP\'s own organization is refused for a client', { tags: ['BEH-OM-03', 'P1'], timeout: 6 * 60_000, agentContext: OWN_NAME_TRY }, async ({ app, browser, screen, agent }) => {
    const slug = name('own-name-slug');
    const LISTED = 'every organization name in the Client organizations table';
    const LEFT = (own: string) => `a client named ${own}, like My Organization, is listed: the console created it, and no cleanup removes it (no "${ORGANISATION_PREFIX}-" prefix); a person must offboard it`;
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    const [own] = await namesShown(agent, 'the organization name in the page heading');
    expect(own ?? '', 'My Organization\'s page names it').not.toBe('');
    await searchClients(agent, own);
    await pageLoaded(screen);
    expect((await namesShown(agent, LISTED)).filter((n) => n === own), `before the create: ${LEFT(own)}`).toEqual([]);
    await startCreate(agent, own, address('own-name'));
    await agent.act('clear the portal slug field and type {slug} into it; press nothing else, and stop', { params: { slug: unique(slug) } });
    expect(await slugInForm(agent), 'a slug no organization holds').toBe(slug);
    await agent.act('press "Skip setup & create" once and stop when the form answers; do not change anything');
    await agent.act('if the create form is still open, cancel it without saving anything, confirming discarding if asked; stop when the Client organizations list is shown');

    await searchClients(agent, own);
    await pageLoaded(screen);
    expect((await namesShown(agent, LISTED)).filter((n) => n === own), LEFT(own)).toEqual([]);
  });

  // SIT-OM-01 steps 2-3 and "One save and the client is ready": every step filled, one save, then every value the
  // steps held read back and compared. The website's host differs from the allowed domain, so neither can pass for
  // the other. The same save answered a site request with 400 on 27 Nov 2026. BEH-OM-03 "exists only once the admin
  // presses Save & create organization": with every step filled and the form still open on Tags & attributes, a second
  // tab searches the client list for the name, which must find nothing; the form's tab then saves. The required Account Manager, an
  // attribute that applies to every client, is filled in a full create by the `alone` test 'a required attribute with
  // no default for all clients …' below.
  test('a client exists once Save & create organization is pressed after every step', {
    tags: ['sanity', 'BEH-OM-03', 'SIT-OM-01', 'P1'],
    timeout: 10 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('full');
    const website = `https://www.${client}-site.example.org`;
    const street = `1 ${client} Street`;
    const domain = `${client}.example.com`;
    const hq = `${client} HQ`;
    const tag = `${client}-tag`;
    await openPage({ app, browser, screen }, '/');
    await startCreate(agent, client, address('full'));
    const picked = await fillStepsBeforeTags(agent, { website, street, domain, site: hq });
    await agent.act('add the tag {tag} on the Tags & attributes step, and stop there without saving', { params: { tag: unique(tag) } });
    const form = browser.tabs().find((t) => t.isActive())!;
    await browser.newTab();
    await openPage({ app, browser, screen }, '/');
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table'), 'no client while its form is still open').not.toContain(client);
    await form.activate();
    await agent.act(SAVE_CREATE);

    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).toContain(client);
    // "One save and the client is ready": Active, with no Missing details (every system field was filled in the create).
    expect(await statusShown(agent, client), 'the client is Active').toBe('Active');
    await openClient(agent, client, 'Details');
    await pageLoaded(screen);
    expect(await marksShown(agent), 'the client is ready: no Missing details').not.toContain('Missing details');
    const details = await agent.extract('on this organization\'s Details tab: its website, its address, its industry and its employee range, and every tag shown on its page, each exactly as written', { schema: DETAILS });
    expect(bare(details.website), 'the website').toBe(bare(website));
    expect(details.address, 'the address').toContain(street);
    expect(details.industry, 'the industry').toBe(picked.industry);
    expect(details.employeeRange, 'the employee range').toBe(picked.employeeRange);
    expect(details.tags, 'the tag').toContain(tag);
    await agent.act('open the "Settings" tab and stop when it has loaded');
    await pageLoaded(screen);
    expect((await policyShown(agent)).timeout, 'the lowered session timeout').toBeLessThan(picked.timeout);
    expect(await domainsShown(agent), 'the allowed domain').toContain(domain);
    await agent.act('open the "Sites & Departments" tab and stop when its sites have loaded');
    await pageLoaded(screen);
    expect((await agent.extract('every site listed: its name, and whether it is marked as the headquarters', { schema: SITES })).sites).toEqual([{ name: hq, headquarters: true }]);
    await agent.act('open the "Branding" tab and stop when it has loaded; change nothing');
    await pageLoaded(screen);
    expect((await agent.extract('the theme color picked on the Branding tab, exactly as written', { schema: COLOR })).color, 'the theme color').toBe(picked.color);
  });

  // SIT-OM-01 step 3 "The client exists, with its portal at northbridge.motadata.com/gamma-solutions", and the brief's
  // "Portal slug. A client's address under its MSP, as in northbridge.motadata.com/gamma-solutions": the MSP's own
  // address, then "/<slug>", on a client made with Save & create organization (its Branding & portal step is the one
  // that could change it). The MSP's address is My Organization's portal address.
  test('a client made with Save & create organization has its portal at its MSP\'s address followed by its slug', {
    ...knownBug('27 Nov 2026, seen on the client "organisation-e2e-mwyy6gc7gl-full" made by "a client exists once Save & create organization is pressed after every step": its portal address read "organisation-e2e-mwyy6gc7gl-full.motadata.com", the slug as a subdomain, not a path under the MSP\'s address. 1 Dec 2026: every client\'s Branding tab showed its "Default address" as "<slug>.motadata.com"', 'SIT-OM-01', 'P1'),
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('portal');
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when the address of its portal is shown; do not click anything else');
    const msp = bare(await portalAddress(agent));
    const slug = await startCreate(agent, client, address('portal'));
    await agent.act(NEXT_TO_TAGS);
    await agent.act(SAVE_CREATE);
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    expect(await slugShown(agent), 'the slug the create form filled in').toBe(slug);
    expect(bare(await portalAddress(agent))).toBe(`${msp}/${slug}`);
  });

  // Account Manager for every client: SIT-OM-01 step 2's "the required Account Manager" filled in a full create and its
  // watch-for "Skip setup & create refusing while a required attribute is empty", EX-OM-03.1's Given (Account Manager,
  // required with no default, existing before the create), BEH-OM-03 "Skip setup & create works once Essentials is
  // filled, even with required attributes empty" and "A required attribute added later with no default puts older
  // clients into Missing details too", and SIT-OM-13 step 2 "each of the 50 clients shows Missing details until it is
  // filled". A client not yet made is reached only by an attribute applied to all client organizations, so while it
  // exists every client of the tenant is marked (acme too: allowed by the user for a few minutes, 2 Dec 2026) and every
  // MSP Edit details save waits on it (BEH-OM-24): the test runs `alone`, and removes the attribute itself. "Each of the
  // 50 clients": with Account Manager empty everywhere, every Active client of the tenant, read page by page from the
  // list filtered to Active, must show Missing details: in the list if its rows show the mark (code reads whether they
  // do), otherwise on each client's page. EX-OM-03.1 on the client made by Skip setup & create while Account Manager
  // existed: its own admin (who does not see Account Manager, kept for the MSP) fills website, address, industry and
  // employee range; read back filled, the mark stays, and it goes once the MSP admin fills Account Manager.
  test('a required attribute with no default for all clients marks an older client until it is filled, never stops Skip setup & create, and Save & create organization takes its value', {
    tags: [ALONE, 'SIT-OM-01', 'SIT-OM-13', 'BEH-OM-03', 'EX-OM-03.1', 'P1'],
    timeout: 90 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const [older, skipped, full] = [name('all-older'), name('all-skipped'), name('all-full')];
    const attribute = name('all-manager');
    const OPEN = 'open the organization {name} from the list and stop when its page has loaded';
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, older, address('all-older'));
    await agent.act(OPEN, { params: { name: unique(older) } });
    await agent.act(
      'press "Edit details", fill the website with {website}, the address with {street}, and pick any industry and any employee range; leave every other field as it is. Save once and stop when the organization\'s page is shown again',
      { params: { website: unique(`https://${older}.example.com`), street: unique(`1 ${older} Street`) } },
    );
    await pageLoaded(screen);
    expect(await marksShown(agent), 'the older client: every system field filled, before the attribute').not.toContain('Missing details');

    await thenRemove(async () => {
      await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, make it required with no default, keep it for the MSP: clients do not see it, apply it to all client organizations, save it once, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute) } });

      // An older client is marked until Account Manager is filled.
      await openClient(agent, older, 'Overview');
      await pageLoaded(screen);
      expect(await marksShown(agent), 'the older client, Account Manager empty').toContain('Missing details');

      // Every Active client of the tenant, Account Manager empty on each.
      await agent.act('open "Client Organizations" from the left navigation, clear the search, filter the list to the status "Active", and stop when the first page of the result is shown');
      await pageLoaded(screen);
      const { total, perPage } = await agent.extract('the total number of client organizations the filtered list says it holds, and how many rows a page shows, each as a number', { schema: PAGING });
      const { marks } = await agent.extract('whether the rows of the Client organizations table show a "Missing details" mark, on any row or in a column of their own', { schema: z.object({ marks: z.boolean() }) });
      const rows: { name: string; missing: boolean }[] = [];
      for (let page = 1; page <= Math.ceil(total / perPage); page++) {
        if (page > 1) {
          await agent.act('go to the next page of the list, keeping the filter, and stop when it has loaded');
          await pageLoaded(screen);
        }
        rows.push(...(await agent.extract('every row of the Client organizations table: the organization name, exactly as written, and whether the row shows "Missing details"', { schema: z.object({ rows: z.array(z.object({ name: z.string(), missing: z.boolean() })) }) })).rows);
      }
      expect(new Set(rows.map((r) => r.name)).size, `every Active client was read: ${total}`).toBe(total);
      const unmarked: string[] = [];
      for (const row of rows) {
        if (marks) {
          if (!row.missing) unmarked.push(row.name);
          continue;
        }
        await openClient(agent, row.name, 'Overview');
        await pageLoaded(screen);
        if (!(await marksShown(agent)).includes('Missing details')) unmarked.push(row.name);
      }
      expect(unmarked, `every Active client shows Missing details while Account Manager is empty (${marks ? 'read in the list' : 'read on each page'})`).toEqual([]);

      await openClient(agent, older, 'Overview');
      await pageLoaded(screen);
      await agent.act('press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the organization\'s page is shown again', { params: { attribute: unique(attribute), value: unique(`${older} manager`) } });
      await pageLoaded(screen);
      expect(await marksShown(agent), 'the older client, Account Manager filled').not.toContain('Missing details');

      // Skip setup & create with Account Manager empty: created, Active, Missing details.
      await startCreate(agent, skipped, address('all-skipped'));
      await agent.act(SKIP_SETUP);
      await searchClients(agent, skipped);
      await pageLoaded(screen);
      expect(await statusShown(agent, skipped), 'Skip setup & create makes it, Active, with Account Manager empty').toBe('Active');
      await agent.act(OPEN, { params: { name: unique(skipped) } });
      await pageLoaded(screen);
      expect(await marksShown(agent), 'and it shows Missing details').toContain('Missing details');
      await signInAsClientAdmin(fx, agent, { client: skipped, own, email: address('all-skipped-admin'), last: 'Client admin', role: `${skipped}-admin` });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Details' } });
      await agent.act(
        'press "Edit details", fill the website with {website}, the address with {street}, and pick any industry and any employee range; leave every other field as it is. Save once and stop when the Details tab is shown again',
        { params: { website: unique(`https://${skipped}.example.com`), street: unique(`1 ${skipped} Street`) } },
      );
      await adminSignIn(fx);
      await openPage(fx, '/');
      await openClient(agent, skipped, 'Details');
      await pageLoaded(screen);
      const four = await agent.extract('on this organization\'s Details tab: its website, its address, its industry and its employee range, each exactly as written (empty when it shows none)', { schema: z.object({ website: z.string(), address: z.string(), industry: z.string(), employeeRange: z.string() }) });
      expect(Object.entries(four).filter(([, v]) => !v.trim()), `the four system fields are filled: ${JSON.stringify(four)}`).toEqual([]);
      expect(await marksShown(agent), 'the four filled, Account Manager empty: the mark stays').toContain('Missing details');
      await agent.act('press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { attribute: unique(attribute), value: unique(`${skipped} manager`) } });
      await pageLoaded(screen);
      expect(await marksShown(agent), 'Account Manager has a value too: the mark goes').not.toContain('Missing details');

      // Save & create organization with every step filled, Account Manager among them: ready, holding its value.
      await startCreate(agent, full, address('all-full'));
      await fillStepsBeforeTags(agent, { website: `https://www.${full}-site.example.org`, street: `1 ${full} Street`, domain: `${full}.example.com`, site: `${full} HQ` });
      await agent.act(`set the attribute {attribute} to {value}, then ${SAVE_CREATE}`, { params: { attribute: unique(attribute), value: unique(`${full} manager`) } });
      await openClient(agent, full, 'Details');
      await pageLoaded(screen);
      const { attributes } = await agent.extract('every attribute shown on the Details tab: its name and its value, each exactly as written (empty when it shows no value)', { schema: z.object({ attributes: z.array(z.object({ name: z.string(), value: z.string() })) }) });
      expect(attributes.find((a) => a.name === attribute)?.value, 'Account Manager holds the value given in the create').toBe(`${full} manager`);
      expect(await marksShown(agent), 'every step and Account Manager filled: the client is ready, with no Missing details').not.toContain('Missing details');
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });

  // SIT-OM-01 watch-for "the mark clearing too early or never", EX-OM-03.1 "The mark stays once website, address,
  // industry and employee range are filled, and goes only when Account Manager has a value too", and BEH-OM-03 "A
  // required attribute added later with no default puts older clients into Missing details too". The attribute applies
  // to this test's client only, so no other client is touched; it is added once the system fields are filled.
  test('Missing details stays until every system field and required attribute is filled', {
    tags: ['BEH-OM-03', 'EX-OM-03.1', 'SIT-OM-01', 'P1'],
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('mark');
    const attribute = name('mark-manager');
    const EDIT = (fields: string) => `press "Edit details", ${fields}; leave every other field as it is. Save once and stop when the organization's page is shown again`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('mark'));
    await agent.act('open the organization {name} from the list and stop when its page has loaded', { params: { name: unique(client) } });
    await pageLoaded(screen);
    expect(await marksShown(agent), 'a new client from Essentials').toContain('Missing details');

    await agent.act(EDIT('fill the website with {website} and the address with {street}'), { params: { website: unique(`https://${client}.example.com`), street: unique(`1 ${client} Street`) } });
    await pageLoaded(screen);
    expect(await marksShown(agent), 'two of the four system fields filled').toContain('Missing details');
    await agent.act(EDIT('pick any industry and any employee range'));
    await pageLoaded(screen);
    expect(await marksShown(agent), 'all four system fields filled, no required attribute').not.toContain('Missing details');

    await thenRemove(async () => {
      await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, make it required with no default, keep it for the MSP, apply it only to the client organization {client}, not to all client organizations, save it once, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute), client: unique(client) } });
      await openClient(agent, client, 'Overview');
      await pageLoaded(screen);
      expect(await marksShown(agent), 'the system fields filled, the required attribute empty').toContain('Missing details');
      await agent.act(EDIT('set the attribute {attribute} to {value}'), { params: { attribute: unique(attribute), value: unique(`${client} manager`) } });
      await pageLoaded(screen);
      expect(await marksShown(agent), 'every system field and the required attribute filled').not.toContain('Missing details');
      await searchClients(agent, client);
      await pageLoaded(screen);
      expect(await statusShown(agent, client), 'the client stays Active').toBe('Active');
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // SIT-OM-01 watch-for "the mark clearing too early", field by field: on each of four clients of the test's own, three
  // of the four system fields (BEH-OM-03; EX-OM-03.1 names them) are filled in one Edit details save and the fourth is
  // left empty: the mark stays. Filling the fourth then clears it, which also shows the first save was kept.
  test('Missing details stays while any one system field is empty, and goes once it is filled', {
    tags: ['BEH-OM-03', 'SIT-OM-01', 'P1'],
    timeout: 30 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const EDIT = (fields: string) => `press "Edit details", ${fields}; leave every other field as it is. Save once and stop when the organization's page is shown again`;
    await openPage({ app, browser, screen }, '/');
    for (const [i, empty] of ['website', 'address', 'industry', 'employee range'].entries()) {
      const client = name(`one-empty-${i}`);
      const fill = {
        website: { step: 'fill the website with {website}', params: { website: unique(`https://${client}.example.com`) } },
        address: { step: 'fill the address with {street}', params: { street: unique(`1 ${client} Street`) } },
        industry: { step: 'pick any industry', params: {} },
        'employee range': { step: 'pick any employee range', params: {} },
      } as const;
      const others = Object.entries(fill).filter(([field]) => field !== empty).map(([, f]) => f);
      await createFromEssentials(agent, client, address(`one-empty-${i}`));
      await agent.act('open the organization {name} from the list and stop when its page has loaded', { params: { name: unique(client) } });
      await pageLoaded(screen);
      await agent.act(EDIT(others.map((f) => f.step).join(', ')), { params: Object.assign({}, ...others.map((f) => f.params)) });
      await pageLoaded(screen);
      expect(await marksShown(agent), `every system field but the ${empty} filled`).toContain('Missing details');
      await agent.act(EDIT(fill[empty as keyof typeof fill].step), { params: fill[empty as keyof typeof fill].params });
      await pageLoaded(screen);
      expect(await marksShown(agent), `the ${empty} filled too`).not.toContain('Missing details');
    }
  });

  // EX-OM-03.1's second sentence, in its order: the four system fields are filled while Account Manager (required,
  // no default, kept for the MSP) is already empty, and the mark goes only once it holds a value. Who fills the four:
  // BEH-OM-24 has Edit details save only once every required attribute that person may edit has a value, so the MSP
  // admin's save would wait on Account Manager; the client's own admin (signInAsClientAdmin), who does not see it
  // (EX-OM-24.1), fills them. Account Manager applies to this client only, added just after the create (one applied
  // to every client would mark every client of the tenant; one that exists before the create is the `alone` test 'a
  // required attribute with no default for all clients …' above).
  test('Missing details stays once the four system fields are filled with Account Manager empty, and goes only when it has a value too', {
    tags: ['EX-OM-03.1', 'BEH-OM-03', 'P1'],
    timeout: 25 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('mark-order');
    const attribute = name('mark-order-manager');
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, address('mark-order'));
    await thenRemove(async () => {
      await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, make it required with no default, keep it for the MSP: clients do not see it, apply it only to the client organization {client}, not to all client organizations, save it once, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute), client: unique(client) } });
      await searchClients(agent, client);
      await pageLoaded(screen);
      expect(await statusShown(agent, client), 'the client is Active').toBe('Active');
      await openClient(agent, client, 'Overview');
      await pageLoaded(screen);
      expect(await marksShown(agent), 'Essentials only, Account Manager empty').toContain('Missing details');

      await signInAsClientAdmin(fx, agent, { client, own, email: address('mark-order-admin'), last: 'Client admin', role: `${client}-admin` });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Details' } });
      await agent.act(
        'press "Edit details", fill the website with {website}, the address with {street}, and pick any industry and any employee range; leave every other field as it is. Save once and stop when the Details tab is shown again',
        { params: { website: unique(`https://${client}.example.com`), street: unique(`1 ${client} Street`) } },
      );
      await adminSignIn(fx);
      await openPage(fx, '/');
      await openClient(agent, client, 'Details');
      await pageLoaded(screen);
      const details = await agent.extract('on this organization\'s Details tab: its website, its address, its industry and its employee range, each exactly as written (empty when it shows none)', { schema: z.object({ website: z.string(), address: z.string(), industry: z.string(), employeeRange: z.string() }) });
      expect(Object.entries(details).filter(([, v]) => !v.trim()), `the four system fields are filled: ${JSON.stringify(details)}`).toEqual([]);
      expect(await marksShown(agent), 'the four filled, Account Manager empty').toContain('Missing details');

      await agent.act('press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { attribute: unique(attribute), value: unique(`${client} manager`) } });
      await pageLoaded(screen);
      expect(await marksShown(agent), 'Account Manager has a value too').not.toContain('Missing details');
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });
});

describe('Portal slugs', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  // SIT-OM-01 step 1: "Gamma Solutions" fills in as gamma-solutions. Nothing is created.
  test('the slug fills in from the name', { tags: ['sanity', 'SIT-OM-01', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const client = name('Gamma Co');
    await openPage({ app, browser, screen }, '/');
    expect(await startCreate(agent, client, address('gamma'))).toBe(client.toLowerCase().replaceAll(' ', '-'));
    await agent.act(CANCEL_CREATE);
  });

  test('a slug another organization holds is refused as taken',
    knownBug('27 Nov 2026: with the shared client\'s slug typed, "Skip setup & create" created the client anyway; the toast read "Created organisation-e2e-mwyy8nvn92-Gamma Co — \\"organisation-e2e-mwyy0whku8-shared\\" was taken, its portal subdomain is \\"organisation-e2e-mwyy0whku8-shared-3\\""', 'BEH-OM-04', 'SIT-OM-01', 'P0'),
    async ({ app, browser, screen, agent }) => {
    const shared = sharedClient();
    const client = name('taken-slug');
    await openPage({ app, browser, screen }, '/');
    await startCreate(agent, client, address('taken-slug'));

    await agent.act('replace the portal slug with {slug}, press "Skip setup & create" once, and stop when the form answers', { params: { slug: unique(shared.slug) } });
    await agent.assert('the form refuses the portal slug {slug} as taken, and no organization was created', { params: { slug: unique(shared.slug) } });
    await agent.act(CANCEL_CREATE);
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).not.toContain(client);
  });

  // SIT-OM-01 watch-for "two clients with one slug", apart from the refusal the test above marks as a known bug: with
  // the shared client's slug typed and "Skip setup & create" pressed, the slug of every client then listed by the new
  // name is read (none when nothing was made), and none is the shared client's; the shared client keeps its slug.
  test('a create with another organization\'s slug typed never gives a second client that slug', { tags: ['BEH-OM-04', 'SIT-OM-01', 'P0'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const shared = sharedClient();
    const client = name('slug-once');
    await openPage({ app, browser, screen }, '/');
    await startCreate(agent, client, address('slug-once'));
    await agent.act('replace the portal slug with {slug}, press "Skip setup & create" once, and stop when the form answers or the organization has been created', { params: { slug: unique(shared.slug) } });
    await agent.act('if the create form is still open, cancel it without saving anything, confirming discarding if asked; stop when the Client organizations list is shown');
    await searchClients(agent, client);
    await pageLoaded(screen);
    const slugs: string[] = [];
    for (const made of (await namesShown(agent, 'every organization name in the Client organizations table')).filter((n) => n === client)) {
      await openClient(agent, made, 'Overview');
      await pageLoaded(screen);
      slugs.push(await slugShown(agent));
    }
    expect(slugs, 'no new client holds the shared client\'s slug').not.toContain(shared.slug);
    await openClient(agent, shared.name, 'Overview');
    await pageLoaded(screen);
    expect(await slugShown(agent), 'the shared client keeps its slug').toBe(shared.slug);
  });

  // BEH-OM-04 "of two admins racing, one wins": two create forms, in two tabs of the admin's browser, hold the same new
  // slug before either is submitted. The second tab's is submitted first and makes its client; the first tab's form,
  // filled before that, is then submitted and must be refused as taken, and no client of its name is made. The winner
  // holds the slug. Two admins on two logins at once are in coverage.ts. Not marked: a taken slug was suffixed instead
  // of refused on 27 Nov 2026 ("a slug another organization holds is refused as taken"), and this may fail the same
  // way; a run's trace decides.
  test('of two create forms holding the same new slug, the one submitted second is refused as taken', { tags: ['BEH-OM-04', 'SIT-OM-01', 'P0'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const [loser, winner] = [name('race-second'), name('race-first')];
    const slug = name('race');
    await openPage(fx, '/');
    await startCreate(agent, loser, address('race-second'));
    await agent.act('replace the portal slug with {slug}, and stop; press nothing else', { params: { slug: unique(slug) } });
    expect(await slugInForm(agent), 'the first form holds the slug').toBe(slug);
    const staleTab = browser.tabs().find((t) => t.isActive())!;

    await browser.newTab();
    await openPage(fx, '/');
    await startCreate(agent, winner, address('race-first'));
    await agent.act(`replace the portal slug with {slug}, then ${SKIP_SETUP}`, { params: { slug: unique(slug) } });

    await staleTab.activate();
    await agent.act('on this create form, which was filled before the other tab created its organization, without reloading or opening another page, press "Skip setup & create" once, and stop when the form answers');
    await agent.assert('the form refuses the portal slug {slug} as taken, and no organization was created', { params: { slug: unique(slug) } });
    await agent.act(CANCEL_CREATE);
    await searchClients(agent, loser);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table'), 'the second submitted is not made').not.toContain(loser);
    await openClient(agent, winner, 'Overview');
    await pageLoaded(screen);
    expect(await slugShown(agent), 'the first submitted holds the slug').toBe(slug);
  });

  // BEH-OM-04 "another organization in the tenant": the MSP's own organization is one, and its slug is read from its page.
  test('the slug of the MSP\'s own organization is refused for a client as taken', { tags: ['BEH-OM-04', 'P0'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('own-slug');
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    const own = await slugShown(agent);
    expect(own, 'My Organization\'s page shows its slug').not.toBe('');
    await startCreate(agent, client, address('own-slug'));
    await agent.act('replace the portal slug with {slug}, press "Skip setup & create" once, and stop when the form answers', { params: { slug: unique(own) } });
    await agent.assert('the form refuses the portal slug {slug} as taken, and no organization was created', { params: { slug: unique(own) } });
    await agent.act(CANCEL_CREATE);
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).not.toContain(client);
  });

  // The brief defines what a slug is, not what the field does with a value typed into it: refusing it and reshaping it
  // into a valid slug (lowercased, cut at 40) both keep every slug valid. So each value is typed into its own create
  // form and "Skip setup & create" is pressed once: when a client is made, the slug it got must be valid; when none
  // is made, the value was refused. The field is read after typing: on 27 Nov 2026 the step for the 41-character value
  // typed nothing, and the field still held the slug filled in from the name.
  test('no client gets a portal slug that is not 2 to 40 lowercase letters, digits or hyphens', { tags: ['BEH-OM-04', 'P0'], timeout: 20 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const bad = (i: number) => name(`bad-slug-${i}`);
    await openPage({ app, browser, screen }, '/');
    for (const [i, slug] of ['a', bad(1).padEnd(41, 'z'), `Upper-${id}`, `under_${id}`, `spa ce-${id}`].entries()) {
      const client = bad(i);
      const filled = await startCreate(agent, client, address(`bad-slug-${i}`));
      await agent.act('clear the portal slug field and type {slug} into it; press nothing else, and stop', { params: { slug: unique(slug) } });
      const typed = await slugInForm(agent);
      expect(typed, `${slug} was typed over the slug filled in from the name`).not.toBe(filled);
      expect(typed === slug || VALID_SLUG.test(typed), `the field holds ${slug} as typed, or a valid slug: ${typed}`).toBe(true);
      await agent.act('press "Skip setup & create" once, and stop when the form answers or the organization has been created');
      await agent.act('if the create form is still open, cancel it without saving anything, confirming discarding if asked; stop when the Client organizations list is shown');
      await searchClients(agent, client);
      await pageLoaded(screen);
      if (!(await namesShown(agent, 'every organization name in the Client organizations table')).includes(client)) continue; // refused: nothing made
      await openClient(agent, client, 'Overview');
      await pageLoaded(screen);
      expect(await slugShown(agent), `the slug of the client made after ${slug} was typed`).toMatch(VALID_SLUG);
    }
  });

  // The other side of "2 to 40". The 40-character slug is made from the test's own name, so no other organization can
  // hold it: the client is made with it and gets exactly it.
  test('a portal slug of 40 lowercase letters, digits or hyphens is accepted', { tags: ['BEH-OM-04', 'P0'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('edge-long');
    const slug = name('edge-slug').padEnd(40, 'x').slice(0, 40);
    await openPage({ app, browser, screen }, '/');
    await startCreate(agent, client, address('edge-long'));
    await agent.act('clear the portal slug field and type {slug} into it; press nothing else, and stop', { params: { slug: unique(slug) } });
    expect(await slugInForm(agent), 'the slug field holds the value typed').toBe(slug);
    await agent.act(SKIP_SETUP);
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    expect(await slugShown(agent)).toBe(slug);
  });

  // The lower edge, as the 40-character one: a client is made with a 2-character slug and its page shows exactly that
  // slug. The slug is drawn at random (two of 36 characters), so that runs do not reuse one: a created client holds its
  // slug until its purge, 7 days after the sweep offboards it. No screen tells whether a slug is free (the list has no
  // slug column), so a slug another organization holds could be drawn, about once in a few hundred runs.
  test('a portal slug of 2 lowercase letters or digits is accepted',
    { ...knownBug('27 Nov 2026: the 2-character slug "ug", typed in the create form, was refused with "Enter 3–40 characters."', 'BEH-OM-04', 'P0'), timeout: 6 * 60_000 },
    async ({ app, browser, screen, agent }) => {
      const client = name('edge-short');
      const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      const slug = Array.from({ length: 2 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
      await openPage({ app, browser, screen }, '/');
      await startCreate(agent, client, address('edge-short'));
      await agent.act('clear the portal slug field and type {slug} into it; press nothing else, and stop', { params: { slug: unique(slug) } });
      expect(await slugInForm(agent), 'the slug field holds the value typed').toBe(slug);
      await agent.act('press "Skip setup & create" once, without filling the other steps, and stop when the form answers or the organization has been created');
      await searchClients(agent, client);
      await pageLoaded(screen);
      expect(await namesShown(agent, 'every organization name in the Client organizations table'), 'the client is made').toContain(client);
      await openClient(agent, client, 'Overview');
      await pageLoaded(screen);
      expect(await slugShown(agent), 'its slug is the 2 characters typed').toBe(slug);
    });

  // SIT-OM-01 watch-for "a slug edited after create", on a client of the test's own: an edit saved (its name, from which
  // the create form fills the slug, and its website) leaves the slug as it was, and a try to change the slug wherever
  // the page offers it leaves it too. The slug is read and compared in code each time.
  test('a slug never changes after create', { tags: ['BEH-OM-04', 'SIT-OM-01', 'P0'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('slug-fixed');
    await openPage({ app, browser, screen }, '/');
    const slug = await createFromEssentials(agent, client, address('slug-fixed'));
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    expect(await slugShown(agent), 'the slug as created').toBe(slug);

    await agent.act('press "Edit details" and stop when that form is shown; change nothing');
    await agent.act(
      'in this form, change the organization\'s name to {renamed} where the form holds the name, and the website to {website}; leave every other field as it is. Save once and stop when the organization\'s page is shown again',
      { params: { renamed: unique(`${client}-renamed`), website: unique(`https://${client}.example.com`) } },
    );
    await pageLoaded(screen);
    const [shown] = await namesShown(agent, 'the organization name in the page heading');
    expect(shown, 'the edit was saved: the new name').toBe(`${client}-renamed`);
    await openClient(agent, shown, 'Details');
    await pageLoaded(screen);
    const { website } = await agent.extract('the website shown on the Details tab, exactly as written; empty when none is shown', { schema: z.object({ website: z.string() }) });
    expect(bare(website), 'the edit was saved: the new website').toBe(bare(`https://${client}.example.com`));
    await agent.act('open the "Overview" tab and stop when it has loaded');
    await pageLoaded(screen);
    expect(await slugShown(agent), 'the slug after an edit was saved').toBe(slug);

    await agent.act(
      'look for a way to change this organization\'s portal slug on its "Edit details" form, its "Branding" tab and its "Settings" tab. If one of them offers it, change the slug to {other} there and save once; if none offers it, change nothing. Close whatever is left open without saving anything else, open the "Overview" tab and stop when it has loaded',
      { params: { other: unique(`${slug}-x`) } },
    );
    await pageLoaded(screen);
    expect(await slugShown(agent), 'the slug after a try to change it').toBe(slug);
  });

  test('suspension never frees a slug', {
    ...knownBug('27 Nov 2026: with a suspended client\'s slug typed, "Skip setup & create" created the client anyway; the toast read "Created organisation-e2e-mwyyzds45s-slug-taker" and said the slug "organisation-e2e-mwyyzds45s-suspended-sl" was taken, so the portal subdomain became "organisation-e2e-mwyyzds45s-suspended-sl-2"', 'BEH-OM-04', 'EX-OM-04.1', 'P0'),
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const suspended = name('suspended-slug');
    const other = name('slug-taker');
    await openPage({ app, browser, screen }, '/');
    const slug = await createFromEssentials(agent, suspended, address('suspended-slug'));
    await suspendNow(agent, suspended);
    await pageLoaded(screen);
    expect(await statusShown(agent, suspended)).toBe('Suspended');

    await startCreate(agent, other, address('slug-taker'));
    await agent.act('replace the portal slug with {slug}, press "Skip setup & create" once, and stop when the form answers', { params: { slug: unique(slug) } });
    await agent.assert('the form refuses the portal slug {slug} as taken, and no organization was created', { params: { slug: unique(slug) } });
    await agent.act(CANCEL_CREATE);
    await searchClients(agent, other);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).not.toContain(other);
  });
});

describe('Finding clients', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  // The list as the navigation opens it, with no search and no filter touched, is read page by page until both
  // clients are found (unfilteredStatuses), and its status filter read as picking none. The Suspended result is read on
  // every page it has: suspended clients of earlier runs may fill more than one.
  test('the client list holds every status until a status is picked, and the Suspended filter shows only suspended clients', {
    tags: ['sanity', 'BEH-OM-07', 'SIT-OM-11', 'P1'],
    timeout: 40 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const shared = sharedClient();
    const suspended = name('suspended-filter');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, suspended, address('suspended-filter'));
    await suspendNow(agent, suspended);

    // No status picked: the list as the navigation opens it, unsearched, holds the Suspended and the Active client.
    const { filter, statuses } = await unfilteredStatuses(agent, screen, [suspended, shared.name]);
    expect(noStatusPicked(filter), `no status is picked until the admin picks one: "${filter}"`).toBe(true);
    expect(statuses, 'the Suspended and the Active client are both listed').toEqual({ [suspended]: 'Suspended', [shared.name]: 'Active' });

    await agent.act('clear the search, filter the Client organizations list to the status Suspended, and stop when the first page of the result is shown');
    await pageLoaded(screen);
    const { total, perPage } = await agent.extract('the total number of client organizations the filtered list says it holds, and how many rows a page shows, each as a number', { schema: PAGING });
    const filtered: Awaited<ReturnType<typeof rowsShown>> = [];
    for (let page = 1; page <= Math.ceil(total / perPage); page++) {
      if (page > 1) {
        await agent.act('go to the next page of the list, keeping the filter, and stop when it has loaded');
        await pageLoaded(screen);
      }
      filtered.push(...await rowsShown(agent));
    }
    expect(filtered.map((r) => r.name)).toContain(suspended);
    expect(filtered.filter((r) => r.status !== 'Suspended'), 'no row of any page has another status').toEqual([]);
  });

  // SIT-OM-11 step 3 "He opens Finserve Bank. Its header and facts appear": a client of the test's own, opened from
  // the list; its header names it, and the page shows facts about it. The brief names no fact, so none is required by
  // name. "At once" is measured against a slow source (coverage.ts).
  test('a client\'s page opens with its name in its header and facts about it', { tags: ['SIT-OM-11', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('opened');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('opened'));
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    const shown = await agent.extract('the organization name in the page header, exactly as written; and every fact the page shows about this organization in its header and on its Overview tab (such as a status, a date, a count or a figure), each exactly as written, leaving out buttons', { schema: z.object({ name: z.string(), facts: z.array(z.string()) }) });
    expect(shown.name, 'the header names the client opened').toBe(client);
    expect(shown.facts, 'the page shows facts about the client').not.toEqual([]);
  });

  // Not run on the app yet (27 Nov 2026): the tag and domain controls come from no trace.
  test('the tag filter shows only clients with that tag', { tags: ['BEH-OM-07', 'SIT-OM-11', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const tagged = name('tagged');
    const tag = `${tagged}-renewal`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, tagged, address('tagged'));
    await agent.act('edit the tags of the organization {name} from its row, add the tag {tag}, creating it if it does not exist, save once, and stop when the row shows the tag', { params: { name: unique(tagged), tag: unique(tag) } });

    await agent.act('clear the search, filter the Client organizations list to the tag {tag}, and stop when the list shows the result of that filter', { params: { tag: unique(tag) } });
    await pageLoaded(screen);
    const { rows } = await agent.extract('every row of the Client organizations table: the organization name and every tag it shows, each exactly as written', { schema: TAGGED_ROWS });
    expect(rows.map((r) => r.name)).toContain(tagged);
    expect(rows.filter((r) => !r.tags.includes(tag)), 'every row carries the tag').toEqual([]);
  });

  // SIT-OM-11 step 2: he searches "finserve" and finds the client by its domain: the domain's first label, not the whole domain.
  test('search finds a client by its allowed domain', { tags: ['BEH-OM-07', 'SIT-OM-11', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('by-domain');
    // Shares no text with the name, so only the domain can match the search.
    const label = `d${Math.random().toString(36).slice(2, 10)}`;
    const domain = `${label}.example.net`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('by-domain'));
    await agent.act('open the organization {name} from the list, open its "Settings" tab and then its "Allowed domains" section, add the allowed domain {domain}, save it once, and stop when the allowed domains list it', { params: { name: unique(client), domain: unique(domain) } });

    await searchClients(agent, label);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).toContain(client);
  });

  // "not only the page loaded": a client from beyond the first page is found by search from the first page. The test
  // makes its own clients until the list holds more than a page, so it does not rest on other runs' leftovers.
  test('search and filters run over all clients, not only the page loaded', { tags: ['BEH-OM-07', 'P1'], timeout: 30 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const LIST = 'open "Client Organizations" from the left navigation, clear the search, and stop when the list has loaded; do not click anything else';
    await openPage({ app, browser, screen }, '/');
    await agent.act(LIST);
    await pageLoaded(screen);
    const { total, perPage } = await agent.extract('the total number of client organizations the list says it holds, and how many rows a page shows, each as a number', { schema: PAGING });
    for (let i = 1; i <= perPage + 1 - total; i++) await createFromEssentials(agent, name(`paging-${i}`), address(`paging-${i}`));
    await agent.act(LIST);
    await pageLoaded(screen);
    const now = await agent.extract('the total number of client organizations the list says it holds, and how many rows a page shows, each as a number', { schema: PAGING });
    expect(now.total, 'more clients than one page holds').toBeGreaterThan(now.perPage);
    const firstPage = await namesShown(agent, 'every organization name in the Client organizations table');

    await agent.act('go to the last page of the list and stop when it has loaded');
    await pageLoaded(screen);
    const beyond = (await rowsShown(agent)).find((r) => !firstPage.includes(r.name));
    expect(beyond, 'a client that is not on the first page').toBeDefined();
    await agent.act('go back to the first page of the list and stop when it has loaded');
    await searchClients(agent, beyond!.name);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).toContain(beyond!.name);

    // The filter alone, from the first page: the far client is in its results, read page by page.
    await agent.act('clear the search, filter the Client organizations list to the status {status}, and stop when the first page of the result is shown', { params: { status: unique(beyond!.status) } });
    await pageLoaded(screen);
    const filtered = await agent.extract('the total number of client organizations the filtered list says it holds, and how many rows a page shows, each as a number', { schema: PAGING });
    const pages = Math.ceil(filtered.total / filtered.perPage);
    const seen: string[] = [];
    for (let page = 1; page <= pages; page++) {
      if (page > 1) {
        await agent.act('go to the next page of the list, keeping the filter, and stop when it has loaded');
        await pageLoaded(screen);
      }
      seen.push(...await namesShown(agent, 'every organization name in the Client organizations table'));
      if (seen.includes(beyond!.name)) break;
    }
    expect(seen, `the ${beyond!.status} filter's ${filtered.total} results`).toContain(beyond!.name);
  });

  // BEH-OM-07: "Configuration health counts allowed domains, SSO, SCIM and security policy". The card must name an
  // item for each of the four; adding a domain makes one more done. SSO and SCIM counted or not are tried in
  // sign-in-setup.msp.e2e.ts, where a client's sign-in may be changed. Whether a default security policy counts as
  // done is not in the brief (an open question in coverage.ts), so the policy is not changed here.
  test('Configuration health names allowed domains, SSO, SCIM and the security policy, and counts an added allowed domain', { tags: ['BEH-OM-07', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('health');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('health'));
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    const before = await healthShown(agent);
    for (const item of [/domain/i, /\bSSO\b|single sign-on/i, /\bSCIM\b/i, /security/i]) {
      expect(before.items.filter((i) => item.test(i)), `Configuration health names an item for ${item}: ${before.items.join(' | ')}`).toHaveLength(1);
    }

    await agent.act('open the "Settings" tab and then its "Allowed domains" section, add the allowed domain {domain}, save it once, then open the "Overview" tab and stop when it has loaded', { params: { domain: unique(`${client}.example.com`) } });
    await pageLoaded(screen);
    const after = await healthShown(agent);
    expect(after.done, `Configuration health counts the allowed domain: ${JSON.stringify({ before, after })}`).toBe(before.done + 1);
  });

  // BEH-OM-07 "Configuration health counts … security policy": whether the default policy a client is made with counts
  // is an open question (coverage.ts); a policy the admin has changed and saved counts under any reading. The policy
  // is saved one step shorter, and the card's security policy item must then be done.
  test('Configuration health counts a security policy the admin has saved', { tags: ['BEH-OM-07', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('health-policy');
    const HEALTH = z.object({ items: z.array(z.object({ name: z.string(), done: z.boolean() })) });
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('health-policy'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const start = await policyShown(agent);
    const saved = { ...start, timeout: start.timeout - 15 };
    await agent.act(SET_POLICY, { params: { timeout: unique(String(saved.timeout)), limit: unique(String(saved.limit)) } });
    await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when it is saved');
    await agent.act('open the "Overview" tab, then the "Settings" tab again, and stop when it has loaded');
    await pageLoaded(screen);
    expect(await policyShown(agent), 'the changed security policy is saved').toEqual(saved);
    await agent.act('open the "Overview" tab and stop when it has loaded');
    await pageLoaded(screen);
    const { items } = await agent.extract('every item the "Configuration health" card counts: its name exactly as written, and whether it is done (false when the card says it is not set)', { schema: HEALTH });
    expect(items.filter((i) => /security/i.test(i.name)).map((i) => i.done), `the security policy item is done: ${JSON.stringify(items)}`).toEqual([true]);
  });

  test('My Organization is never in the client list', { tags: ['BEH-OM-07', 'EX-OM-08.1', 'SIT-OM-11', 'P1'] }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    const [own] = await namesShown(agent, 'the organization name in the page heading');

    await agent.act('open "Client Organizations" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).not.toContain(own);
    await searchClients(agent, own);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).not.toContain(own);
  });

  // BEH-OM-08 and SIT-OM-11's watch-for "My Organization suspendable by any path", on the screen: it is never in the
  // client list (above), so its row menu is not a path; its page header and its "Organization actions" menu are. On
  // the MSP the menu holds "View audit log" (1 Dec 2026), so it is opened whatever the header shows, and "View audit
  // log" read in it proves it was read. EX-OM-08.1's "stays Active" (the MSP's own organization) is read here too. The
  // direct customer's version is in my-organization.direct.e2e.ts.
  test('My Organization offers no Suspend and no Offboard, and stays Active', { tags: ['sanity', 'BEH-OM-08', 'EX-OM-08.1', 'SIT-OM-11', 'P0'] }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    expect((await agent.extract('the status of this organization as its page header shows it, exactly as written', { schema: z.object({ status: z.string() }) })).status, 'My Organization stays Active').toBe('Active');
    const { items: header } = await agent.extract('every button and fact in this organization\'s page header, exactly as written', { schema: ITEMS });
    expect(header.filter((item) => /suspend|offboard/i.test(item)), 'no lifecycle action in the header').toEqual([]);
    await agent.act('open the "Organization actions" menu in the page header and stop with it open; choose nothing');
    const { items: menu } = await agent.extract('every item of the open "Organization actions" menu, exactly as written', { schema: ITEMS });
    await agent.act('close the menu without choosing anything, and stop when the {page} page is shown', { params: { page: 'My Organization' } });
    expect(menu, 'the "Organization actions" menu was opened and read').toContain('View audit log');
    expect(menu.filter((item) => /suspend|offboard/i.test(item)), 'no lifecycle action in "Organization actions"').toEqual([]);
  });
});

// SIT-OM-11 step 6 and its watch-for "the MSP note visible to the client". The note is written on an Active client of
// the test's own and read back from the page opened again; then the client's own admin (signInAsClientAdmin: a test
// inbox holding, in that client, a role with every permission its builder offers) signs in and reads their own
// organization's page: its header and every tab it shows, and the entries of the audit log they can open. The note's
// text must be on none, and no MSP note control on the page.
describe('The MSP note', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  test('an MSP note on a client is kept, and the client\'s own admin never sees it', { tags: ['SIT-OM-11', 'BEH-OM-02', 'P1'], timeout: 20 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('msp-note');
    const note = `${client} note`;
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, address('msp-note'));
    await openClient(agent, client, 'Overview');
    await agent.act(WRITE_NOTE, { params: { note: unique(note) } });
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    expect((await agent.extract('the MSP note shown on this organization\'s page, exactly as written; empty when none is shown', { schema: z.object({ note: z.string() }) })).note, 'the note is kept').toBe(note);

    await signInAsClientAdmin(fx, agent, { client, own, email: address('msp-note-admin'), last: 'Client admin', role: `${client}-admin` });
    await agent.act(OPEN_OWN_TAB, { params: { tab: 'Overview' } });
    await pageLoaded(screen);
    const { tabs } = await agent.extract('the name of every tab of this organization\'s page, exactly as written', { schema: TABS });
    expect(tabs, 'the tabs of the page were read').toContain('Overview');
    for (const tab of tabs) {
      await agent.act(OPEN_OWN_TAB, { params: { tab } });
      await pageLoaded(screen);
      const { texts } = await agent.extract(`every button and fact of this organization's page header, and every text shown on its ${tab} tab, each exactly as written`, { schema: TEXTS });
      expect(texts.length, `the ${tab} tab was read`).toBeGreaterThan(0);
      expect(texts.filter((t) => t.includes(note)), `the note is not on the ${tab} tab or the header`).toEqual([]);
      expect(texts.filter((t) => /msp note/i.test(t)), `no MSP note on the ${tab} tab or the header`).toEqual([]);
    }
    // The audit log the client's admin can open (BEH-OM-02): what the audit module lets them read may be nothing, so no
    // entry is required; none of those shown may carry the note.
    await agent.act('choose "View audit log" for this organization, from the "Organization actions" menu of the page header if the header has one; in the audit log, press "Load more" until it is no longer offered, and stop when the whole log is shown');
    const { organization } = await agent.extract('the name of the organization whose audit log is shown, as the log\'s heading names it, exactly as written', { schema: z.object({ organization: z.string() }) });
    expect(organization.toLowerCase(), 'the audit log of their own organization is open').toBe(client.toLowerCase());
    const { texts: entries } = await agent.extract('every entry of this audit log, each as one text holding everything it shows (who, when, what was done, and every detail and value), exactly as written; an empty list when it lists none', { schema: TEXTS });
    expect(entries.filter((e) => e.includes(note)), 'the note is in no entry of the audit log they read').toEqual([]);
    await agent.act('close the audit log and stop when the organization\'s page is shown');
    await adminSignIn(fx);
  });
});

describe('Contacts', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  test('a client has one primary contact, made from the Essentials email', { tags: ['sanity', 'BEH-OM-10', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const shared = sharedClient();
    await openPage({ app, browser, screen }, '/');
    await searchClients(agent, shared.name);
    await agent.act('open the organization {name} from the list, open its "Contacts" tab, and stop when the contacts have loaded', { params: { name: unique(shared.name) } });
    await pageLoaded(screen);
    // The Contacts tab labels the primary contact's role "Primary contact" (trace of 27 Nov 2026).
    expect((await contactsShown(agent)).filter((c) => c.role === 'Primary contact')).toEqual([{ email: shared.contact, role: 'Primary contact' }]);
  });

  // "never removed": the test tries it, on a client of its own. On 27 Nov 2026 the primary contact's menu offered
  // an enabled "Remove contact"; whether the removal goes through is what this checks. A page that offers no removal
  // keeps the contact too (SIT-OM-14: "Removing it is not offered"), so the removal is tried only where it is offered.
  test('the primary contact can never be removed', { tags: ['BEH-OM-10', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('primary-contact');
    const contact = address('primary-contact');
    const primary = async () => (await contactsShown(agent)).filter((c) => c.role === 'Primary contact');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, contact);
    await openClient(agent, client, 'Contacts');
    expect(await primary(), 'the primary contact from Essentials').toEqual([{ email: contact, role: 'Primary contact' }]);
    // Code decides whether the row has a menu and opens it, and has any removal it offers used (27 Nov 2026: the menu
    // offered "Remove contact", and a dialog then refused it): a removal the agent left alone cannot pass.
    const { menu } = await agent.extract('whether the primary contact\'s row shows a button that opens a menu of actions', { schema: z.object({ menu: z.boolean() }) });
    if (menu) await agent.act('open the menu of actions on the row of the contact {email} and stop with it open; choose nothing', { params: { email: unique(contact) } });
    const { items } = await agent.extract(menu ? 'every item of the menu now open on the primary contact\'s row, exactly as written' : 'every button on the primary contact\'s row, exactly as written; an empty list when it has none', { schema: ITEMS });
    if (menu) expect(items.length, 'the primary contact\'s menu was opened and read').toBeGreaterThan(0);
    const removal = items.find((i) => /remove|delete/i.test(i));
    if (removal) await agent.act(`${menu ? 'choose {item} from the open menu' : 'press {item} on the primary contact\'s row'}, confirming once if asked, close whatever the screen answers, and stop when the Contacts tab is shown`, { params: { item: removal } });
    else if (menu) await agent.act('close the menu without choosing anything, and stop when the contacts are listed');
    await openClient(agent, client, 'Contacts');
    await pageLoaded(screen);
    expect(await primary(), `the primary contact is still there${removal ? ` after "${removal}"` : ''}`).toEqual([{ email: contact, role: 'Primary contact' }]);
  });

  // Not run on the app yet (27 Nov 2026). The dialog that refuses a removal says "You can edit 's details or replace them with someone else".
  test('the primary contact can be replaced', { tags: ['BEH-OM-10', 'P1'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('replace-contact');
    const replacement = address('replace-contact-new');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('replace-contact'));
    await agent.act(
      'open the organization {name} from the list, open its "Contacts" tab, and replace the primary contact with a new person named "E2E Replacement" whose email is {email}; save once and stop when the Contacts tab lists the contacts',
      { params: { name: unique(client), email: unique(replacement) } },
    );
    await pageLoaded(screen);
    expect((await contactsShown(agent)).filter((c) => c.role === 'Primary contact').map((c) => c.email)).toEqual([replacement]);
  });

  // BEH-OM-10 "Contacts … with no platform access": a client's primary contact and a Billing contact, both test
  // inboxes the client's page holds and nobody invited, try to sign in with an emailed code in a cleared browser,
  // through the client's own link (BEH-IAM-02);
  // neither gets in (no code arrives, or the code is refused). The admin signs in again after.
  test('a client\'s contacts have no platform access', { tags: ['BEH-OM-10', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('contact-access');
    const [primary, billing] = [address('contact-access'), address('contact-access-billing')];
    await openPage(fx, '/');
    const slug = await createFromEssentials(agent, client, primary);
    await openClient(agent, client, 'Contacts');
    await agent.act('add a Billing contact with the email {email} and the name "E2E Billing", save it once, and stop when the Contacts tab lists it', { params: { email: unique(billing) } });
    await pageLoaded(screen);
    expect((await contactsShown(agent)).map((c) => c.email), 'both are the client\'s contacts').toEqual(expect.arrayContaining([primary, billing]));
    await thenRemove(async () => {
      for (const contact of [primary, billing]) {
        await tryAtClient(fx, agent, slug, contact);
        await expectNotSignedIn({ app, agent });
      }
    }, () => adminSignIn(fx));
  });

  // My Organization exists on every tenant, but the bug was seen on the MSP's: a direct customer's is checked, with no
  // mark, by "a direct customer sees no client list, no Suspend or Offboard, no contacts, no tags and no setup wizard".
  test('contacts exist on client organizations only: My Organization has none',
    knownBug('27 Nov 2026: My Organization\'s page has the tabs Overview, Details, Settings, Branding, Sites & Departments and Contacts', 'BEH-OM-10', 'P1'),
    async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    expect((await agent.extract('the name of every tab of this organization\'s page, exactly as written', { schema: TABS })).tabs).not.toContain('Contacts');
    });
});
