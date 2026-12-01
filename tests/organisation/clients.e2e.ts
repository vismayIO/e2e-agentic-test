import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { knownBug, onlyOn } from '../../lib/suites.ts';
import {
  CANCEL_CREATE, ORGANISATION_CONTEXT, ORGANISATION_SESSION, SKIP_SETUP, contactsShown, createFromEssentials, marksShown, openClient,
  organisationNames, policyShown, portalAddress, rowsShown, searchClients, sharedClient, slugInForm, slugShown, startCreate,
  statusShown, suspendNow,
} from './organisation.ts';

/**
 * Brief area "Creating and finding clients": BEH-OM-03, BEH-OM-04, BEH-OM-07, BEH-OM-10 and the situations and
 * examples about them. Every client made here is the test's own (`organisation-e2e-…`); the setup's shared client
 * is read and named in a create form, never changed; acme and My Organization are only read.
 *
 * Each test starts on the console's first page (`openPage`) and moves only through the navigation and the page's
 * own controls: no reload, no new tab.
 */
const { name, address } = organisationNames();

const TABS = z.object({ tabs: z.array(z.string()) });
const TAGGED_ROWS = z.object({ rows: z.array(z.object({ name: z.string(), tags: z.array(z.string()) })) });
const TEXTS = z.object({ texts: z.array(z.string()) });
const SITES = z.object({ sites: z.array(z.object({ name: z.string(), headquarters: z.boolean() })) });
const PAGING = z.object({ total: z.number(), perPage: z.number() });
const HEALTH = z.object({ done: z.number(), items: z.array(z.string()) });

/** On a client's Overview: the Configuration health card's count of what is done, and the name of every item it counts. */
const healthShown = async (agent: Parameters<typeof marksShown>[0]) =>
  agent.extract('on the "Configuration health" card: how many of its items are done, as a number, and the name of every item it counts, each exactly as written', { schema: HEALTH });

describe('Creating clients', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('a create cancelled halfway through leaves nothing behind', { tags: ['sanity', 'BEH-OM-03', 'SIT-OM-01', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const client = name('cancelled');
    const reuser = name('slug-reuser');
    await openPage({ app, browser, screen }, '/');
    const slug = await startCreate(agent, client, address('cancelled'));
    await agent.act('press "Next" once and stop when the next step of the form is shown');
    await agent.act(CANCEL_CREATE);

    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).not.toContain(client);

    // Nothing left: the cancelled create's slug is still free, so a new client gets exactly that slug.
    await startCreate(agent, reuser, address('slug-reuser'));
    await agent.act('clear the portal slug field and type {slug} into it; press nothing else, and stop', { params: { slug: unique(slug) } });
    expect(await slugInForm(agent)).toBe(slug);
    await agent.act(SKIP_SETUP);
    await openClient(agent, reuser, 'Overview');
    await pageLoaded(screen);
    expect(await slugShown(agent)).toBe(slug);
  });

  test('Skip setup & create makes the client Active at once with Missing details, and filling Edit details clears the mark', {
    tags: ['sanity', 'BEH-OM-03', 'EX-OM-03.1', 'SIT-OM-01', 'P1'],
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

  test('the name of a client is unique in the tenant', { tags: ['BEH-OM-03', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const shared = sharedClient();
    await openPage({ app, browser, screen }, '/');
    await startCreate(agent, shared.name, address('same-name'));
    await agent.act('press "Skip setup & create" once and stop when the form answers; do not change anything');
    await agent.assert('the create form refuses the name {name} because another organization already has it, and no organization was created', { params: { name: unique(shared.name) } });
    await agent.act(CANCEL_CREATE);

    await searchClients(agent, shared.name);
    await pageLoaded(screen);
    expect((await namesShown(agent, 'every organization name in the Client organizations table')).filter((n) => n === shared.name)).toHaveLength(1);
  });

  test('a client exists once Save & create organization is pressed after every step', {
    tags: ['sanity', 'BEH-OM-03', 'SIT-OM-01', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('full');
    const website = `https://${client}.example.com`;
    const domain = `${client}.example.com`;
    const site = `${client} HQ`;
    const tag = `${client}-tag`;
    await openPage({ app, browser, screen }, '/');
    await startCreate(agent, client, address('full'));
    // SIT-OM-01 step 2, one step of the form at a time. The required Account Manager is not on this tenant (no such attribute).
    await agent.act('press "Next" and, on the Profile step, fill the business details: the website {website}, any industry and any employee range. Press "Next" and stop when the Security policy step is shown', { params: { website: unique(website) } });
    const before = await policyShown(agent);
    await agent.act('lower the session timeout by one step, press "Next", and stop when the Allowed domains step is shown');
    await agent.act('add the allowed domain {domain}, press "Next", and stop when the Sites step is shown', { params: { domain: unique(domain) } });
    await agent.act('add a first site named {site} as the headquarters, press "Next", and stop when the Branding & portal step is shown', { params: { site: unique(site) } });
    await agent.act('pick any theme color, press "Next", and stop when the Tags & attributes step is shown');
    // The save takes several seconds and then opens the new organization's page. On 27 Nov 2026 the agent did not
    // wait, opened "/organizations" by its address and got a blank page.
    await agent.act(
      'add the tag {tag}, then press "Save & create organization" once. The save can take several seconds: wait until it has finished, and stop when the new organization\'s page is shown. Never open an address yourself',
      { params: { tag: unique(tag) } },
    );

    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).toContain(client);
    // "One save and the client is ready": everything the steps held is there. The same save answered a site request
    // with 400 on 27 Nov 2026.
    await openClient(agent, client, 'Details');
    await pageLoaded(screen);
    const { texts } = await agent.extract('the website and every tag shown on this organization\'s page, each exactly as written', { schema: TEXTS });
    expect(texts).toContain(tag);
    expect(texts.some((t) => t.includes(domain)), `the website is ${website}: ${texts.join(' | ')}`).toBe(true);
    await agent.act('open the "Settings" tab and stop when it has loaded');
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every allowed domain listed')).toContain(domain);
    expect((await policyShown(agent)).timeout).toBeLessThan(before.timeout);
    await agent.act('open the "Sites & Departments" tab and stop when its sites have loaded');
    await pageLoaded(screen);
    expect((await agent.extract('every site listed: its name, and whether it is marked as the headquarters', { schema: SITES })).sites).toEqual([{ name: site, headquarters: true }]);
  });

  // SIT-OM-01 step 3 "with its portal at northbridge.motadata.com/gamma-solutions"; the brief's "Portal slug. A
  // client's address under its MSP, as in northbridge.motadata.com/gamma-solutions": the MSP's own address, then
  // "/<slug>". Read on the setup's client; the MSP's address is My Organization's portal address.
  // The known-bug reason was seen on another client: this test itself has not run yet.
  test('a client\'s portal is at its MSP\'s address followed by its slug',
    knownBug('27 Nov 2026, seen on the client "organisation-e2e-mwyy6gc7gl-full" made by "a client exists once Save & create organization is pressed after every step", not yet by this test: its portal address read "organisation-e2e-mwyy6gc7gl-full.motadata.com", the slug as a subdomain, not a path under the MSP\'s address', 'SIT-OM-01', 'P1'),
    async ({ app, browser, screen, agent }) => {
      const shared = sharedClient();
      await openPage({ app, browser, screen }, '/');
      await agent.act('open "My Organization" from the left navigation and stop when the address of its portal is shown; do not click anything else');
      const msp = (await portalAddress(agent)).replace(/^https?:\/\//, '').replace(/\/$/, '');
      await openClient(agent, shared.name, 'Overview');
      await pageLoaded(screen);
      expect((await portalAddress(agent)).replace(/^https?:\/\//, '').replace(/\/$/, '')).toBe(`${msp}/${shared.slug}`);
    });
});

describe('Portal slugs', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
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

  test('a portal slug that is not 2 to 40 lowercase letters, digits or hyphens is refused', { tags: ['BEH-OM-04', 'P0'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('bad-slug');
    await openPage({ app, browser, screen }, '/');
    await startCreate(agent, client, address('bad-slug'));
    // Each value is read back from the field: on 27 Nov 2026 the step for the 41-character value typed nothing, and
    // the judge saw the previous "a". The brief: the slug "is refused". A field that reshapes the typed value fails
    // here, and the run will show what it did.
    for (const slug of ['a', client.padEnd(41, 'z'), 'Upper-Case', 'under_score', 'spa ce']) {
      await agent.act('clear the portal slug field and type {slug} into it; press nothing else, and stop', { params: { slug: unique(slug) } });
      expect(await slugInForm(agent), 'the slug field holds the value typed').toBe(slug);
      await agent.assert('the form refuses the portal slug {slug}', { params: { slug: unique(slug) } });
    }
    await agent.act(CANCEL_CREATE);
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).not.toContain(client);
  });

  // The other side of "2 to 40": a client is made with the shortest and with the longest slug, and gets exactly it.
  // The 2-character slug is random: a fixed one would be taken by the first run's client.
  test('a portal slug of 2 and of 40 lowercase letters, digits or hyphens is accepted', {
    ...knownBug('27 Nov 2026: the 2-character slug "ug" was refused with "Enter 3–40 characters." (seen when the test only typed it; the test now also creates the client)', 'BEH-OM-04', 'P0'),
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    // Random, 1 in 1,296: no screen tells whether a slug is free (the list has no slug column, and on 27 Nov 2026 the
    // create form warned of no taken slug, the app suffixed it at create). A collision fails below with "<slug>-2".
    const short = Math.random().toString(36).slice(2, 4).padEnd(2, '7');
    const long = name('edge-slug').padEnd(40, 'x').slice(0, 40);
    await openPage({ app, browser, screen }, '/');
    for (const [label, slug] of [['edge-short', short], ['edge-long', long]] as const) {
      const client = name(label);
      await startCreate(agent, client, address(label));
      await agent.act('clear the portal slug field and type {slug} into it; press nothing else, and stop', { params: { slug: unique(slug) } });
      expect(await slugInForm(agent), 'the slug field holds the value typed').toBe(slug);
      await agent.act(SKIP_SETUP);
      await openClient(agent, client, 'Overview');
      await pageLoaded(screen);
      expect(await slugShown(agent)).toBe(slug);
    }
  });

  test('a slug never changes after create', { tags: ['BEH-OM-04', 'SIT-OM-01', 'P0'] }, async ({ app, browser, screen, agent }) => {
    const shared = sharedClient();
    await openPage({ app, browser, screen }, '/');
    await searchClients(agent, shared.name);
    await agent.act('open the organization {name} from the list, press "Edit details", and stop when that form is shown; change nothing', { params: { name: unique(shared.name) } });
    await agent.assert('nothing in this form lets the portal slug {slug} be changed', { params: { slug: unique(shared.slug) } });
    await agent.act('close the form without saving, open the "Branding" tab, and stop when it has loaded; change nothing');
    await agent.assert('nothing on this tab lets the portal slug {slug} be changed', { params: { slug: unique(shared.slug) } });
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

describe('Finding clients', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('the client list holds every status until a status is picked, and the Suspended filter shows only suspended clients', {
    tags: ['sanity', 'BEH-OM-07', 'SIT-OM-11', 'P1'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const shared = sharedClient();
    const suspended = name('suspended-filter');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, suspended, address('suspended-filter'));
    await suspendNow(agent, suspended);

    // No status picked: an Active and a Suspended client are both listed.
    await searchClients(agent, suspended);
    await pageLoaded(screen);
    expect(await statusShown(agent, suspended)).toBe('Suspended');
    await searchClients(agent, shared.name);
    await pageLoaded(screen);
    expect(await statusShown(agent, shared.name)).toBe('Active');

    await agent.act('clear the search, filter the Client organizations list to the status Suspended, and stop when the list shows the result of that filter');
    await pageLoaded(screen);
    const filtered = await rowsShown(agent);
    expect(filtered.map((r) => r.name)).toContain(suspended);
    expect(filtered.filter((r) => r.status !== 'Suspended')).toEqual([]);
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

  test('search finds a client by its allowed domain', { tags: ['BEH-OM-07', 'SIT-OM-11', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('by-domain');
    // Shares no text with the name, so only the domain can match the search.
    const domain = `${Math.random().toString(36).slice(2, 10)}.example.net`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('by-domain'));
    await agent.act('open the organization {name} from the list, open its "Settings" tab, add the allowed domain {domain}, save it once, and stop when the allowed domains list it', { params: { name: unique(client), domain: unique(domain) } });

    await searchClients(agent, domain);
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every organization name in the Client organizations table')).toContain(client);
  });

  // "not only the page loaded": a client from beyond the first page is found by search from the first page. Every
  // run leaves its clients (no cleanup yet), so the tenant holds more than a page; if it does not, the first check
  // says so.
  test('search and filters run over all clients, not only the page loaded', { tags: ['BEH-OM-07', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "Client Organizations" from the left navigation and stop when the list has loaded; do not click anything else');
    await pageLoaded(screen);
    const { total, perPage } = await agent.extract('the total number of client organizations the list says it holds, and how many rows a page shows, each as a number', { schema: PAGING });
    expect(total, 'more clients than one page holds (today they are earlier runs\' leftovers: there is no cleanup yet)').toBeGreaterThan(perPage);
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

  // BEH-OM-07: "Configuration health counts allowed domains, SSO, SCIM and security policy". SSO and SCIM are IEI.
  // The card must count a domain item and a security policy item; adding a domain makes one more done. Whether a
  // default security policy counts as done is not in the brief (an open question in coverage.ts), so the policy is
  // not changed here.
  test('Configuration health counts allowed domains and the security policy', { tags: ['BEH-OM-07', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('health');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('health'));
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    const before = await healthShown(agent);
    expect(before.items.map((i) => i.toLowerCase())).toEqual(expect.arrayContaining([expect.stringContaining('domain'), expect.stringContaining('security')]));

    await agent.act('open the "Settings" tab, add the allowed domain {domain}, save it once, then open the "Overview" tab and stop when it has loaded', { params: { domain: unique(`${client}.example.com`) } });
    await pageLoaded(screen);
    const after = await healthShown(agent);
    expect(after.done, `Configuration health counts the allowed domain: ${JSON.stringify({ before, after })}`).toBe(before.done + 1);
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
});

describe('Contacts', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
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
  // an enabled "Remove contact"; whether the removal goes through is what this checks.
  test('the primary contact can never be removed', { tags: ['BEH-OM-10', 'P1'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('primary-contact');
    const contact = address('primary-contact');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, contact);
    await agent.act(
      'open the organization {name} from the list, open its "Contacts" tab, and remove the contact {email} with "Remove contact" from its menu, confirming once if asked. Stop when the Contacts tab answers',
      { params: { name: unique(client), email: unique(contact) } },
    );
    await agent.act('open "Client Organizations" from the left navigation, open the organization {name}, open its "Contacts" tab, and stop when the contacts have loaded', { params: { name: unique(client) } });
    await pageLoaded(screen);
    expect((await contactsShown(agent)).filter((c) => c.role === 'Primary contact')).toEqual([{ email: contact, role: 'Primary contact' }]);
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

  test('contacts exist on client organizations only: My Organization has none',
    knownBug('27 Nov 2026: My Organization\'s page has the tabs Overview, Details, Settings, Branding, Sites & Departments and Contacts', 'BEH-OM-10', 'P1'),
    async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    expect((await agent.extract('the name of every tab of this organization\'s page, exactly as written', { schema: TABS })).tabs).not.toContain('Contacts');
    });
});
