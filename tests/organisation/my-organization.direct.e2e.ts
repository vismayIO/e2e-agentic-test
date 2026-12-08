import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, unique, type TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { ADMIN_NAME, ADMIN_SESSION, adminSignIn, bringBackLogin, completeWelcome, keepLogin, signIn } from '../app/auth.ts';
import { openPage, pageLoaded, type Ctx } from '../app/ui.ts';
import { parseCsv } from '../../lib/csv.ts';
import { ALONE } from '../../lib/suites.ts';
import { tenantEnv } from '../../lib/tenant.ts';
import { expectNotSignedIn, signInWithCode, tryToSignIn } from '../app/sign-in.ts';
import {
  CERT_1, CERT_2, DIRECT_OWN_CONTEXT, FILLED, FILLED_SHOWN, IMPORT, NOT_IMPORTED, START_SAML, TO_COPY, TO_COPY_SHOWN, UPLOAD, isCertificate, metadataFile, portalsShown, webAddress, ORGANISATION_CONTEXT, ORGANISATION_PREFIX, REMOVE_ATTRIBUTE, ROLE_DESCRIPTION, SAVE_STALE, SKIPPED, breakGlassLink, csvFile, domainsShown,
  READER_PERMISSIONS, expectReader, menuItems, noCertificateUpload, organisationNames, pageActions, peopleShown, placeOf, sessionsOf, staleSaveAnswer,
} from './organisation.ts';
import { INVITE, SET_POLICY, currentOrganization, minutes, policyShown } from '../app/organizations.ts';
import { GIVE_ROLE, LEAVE, SWITCHER_NAMES } from '../app/access.ts';
import { thenRemove } from '../app/cleanup.ts';

/**
 * A direct customer's own organization: brief SIT-OM-03 ("We signed up directly. Our organization should just be
 * there.", CFG-OM-A) and the behaviours it relies on (BEH-OM-03, 08, 10, 18, 20, 22, 24, 25). The tenant has one
 * organization, My Organization, and no client organizations; the setup's session is the MSP's, so these run on the
 * kit's `admin` session.
 *
 * Not run yet: the direct tenant has not been seen. The words are the brief's, and the page's are those the MSP
 * tenant's traces showed for an organization's page (1 Dec 2026: the tabs, the Settings tab's sections, "Add site",
 * "Delete site", "Create attribute", "Organization actions" → "View audit log"); the combined run will show whether a
 * direct customer's page uses the same.
 *
 * What this file changes on the tenant's own organization: sites, departments, attributes and an allowed domain named
 * `organisation-e2e-…`, and an SSO connection with made-up values found by its Client ID, each deleted by its name by
 * the test that made it, after the checks and whatever they found (`thenRemove`); the security policy's session
 * timeout and concurrent session limit, each raised for a while and set back to what it was (only to that value,
 * which was already in force: the two BEH-OM-18 tests that set one back on a test person's sessions see to it that the
 * suite's admin has no session that value would end; below it, it would end the admin's); its website, changed and set
 * back after; sites and departments a file import adds (BEH-OM-20's file limits), left for the shared sweep; portals of the
 * test's own, with own domains and a Motadata host tried on them, deleted after; and, only if the app wrongly keeps
 * one, a Custom URL of the test's own or a Motadata host as its Custom URL, removed after. Require SSO is never turned
 * on: this is the organization the suite's admin signs in to. "Test & activate" is pressed only by the test of the
 * hour's ten tests: every other connection is saved untested, so it uses none of them, and a form that saves only
 * through it fails that test with that said.
 *
 * The tests tagged `alone` change what the whole tenant sees for a while, or read what another test changes (the
 * user allowed them, 2 Dec 2026: the direct organization's own sign-in setup, Require SSO excepted): the security
 * policy (saved, and read as a draft); an allowed domain, which IAM's "with no allowed domains, …" reads; SSO
 * connections, the break-glass list, SCIM and the hour's ten connection tests; a required attribute, which every Edit
 * details save waits on; the headquarters and the primary portal; and exact audit counts, which another test's
 * entries would spoil. The nightly runs them after the rest, one at a time, and each puts back what it changed.
 */
const { id, name, address } = organisationNames();
type Agent = TestFixtures['agent'];
const ITEMS = z.object({ items: z.array(z.string()) });
const STATUS = z.object({ status: z.string() });
const ADDRESS = z.object({ address: z.string() });
const CURRENT = z.object({ page: z.string() });
const WARNED = z.object({ count: z.number().nullable() });
const RANGE = z.object({ min: z.number(), max: z.number(), unit: z.string() });
const RANGES = z.object({ timeout: RANGE, limit: RANGE });
const PORTALS = z.object({ portals: z.array(z.object({ name: z.string(), primary: z.boolean() })) });
const AUDIT = z.object({ entries: z.array(z.object({ who: z.string(), what: z.string(), at: z.string() })), more: z.boolean() });
const DETAILS = z.object({ website: z.string(), industry: z.string(), address: z.string(), attributes: z.array(z.object({ name: z.string(), value: z.string() })) });
const FIELDS = z.object({ fields: z.array(z.object({ name: z.string(), value: z.string() })) });

/** The default address a direct customer's portal should have, as in the brief's "lighthouse.motadata.com": named by a person, as no screen of the tenant fixes it. */
const PORTAL_HOST = tenantEnv('ORGANISATION_PORTAL_HOST', 'direct');

const CONNECTION = z.object({ provider: z.string(), issuer: z.string(), clientId: z.string(), secret: z.string() });

const OPEN_MY_ORGANIZATION = 'open "My Organization" from the left navigation and stop when that page is shown; do not click anything else';
const OPEN_SETTINGS = 'open "My Organization" from the left navigation, open its "Settings" tab, and stop when its security policy has loaded; change nothing';
const RANGES_SHOWN = 'the smallest and the largest session timeout, and the smallest and the largest concurrent session limit, that the security policy allows, as the screen states them: each range as two numbers and the unit they are in, exactly as written (empty when there is none)';
/**
 * A save of the organization's security policy that moves the session timeout alone. The concurrent session limit is
 * moved only by the test that pushes it past its top, which sets it back to the value that was in force: lowering it
 * below that would end the oldest sessions of people above it, and this is the organization the suite's admin signs
 * in to.
 */
const SAVE_TIMEOUT = 'in the security policy, move only the "Session timeout" slider to {timeout} minutes with the arrow keys, watching the value it shows; leave the "Concurrent session limit" slider as it is. Then press "Save" in the security policy once, confirming once if asked, and stop when it is saved';
const REMOVE_DOMAIN = 'open "My Organization" from the left navigation, its "Settings" tab and its "Allowed domains" section; if the allowed domain {domain} is listed, delete that domain and no other, confirming once if asked; stop when the allowed domains are listed';
const REMOVE_CONNECTION = 'close whatever is open without saving, open "My Organization" from the left navigation, its "Settings" tab and its "Authentication" section; if an SSO connection whose Client ID is {clientId} is there, delete that connection and no other, confirming once if asked; stop when the Authentication section is shown';
/** Leave the Settings tab without saving and come back: what the policy then shows is what is saved. */
const RELOAD_SETTINGS = 'leave without saving: open the "Overview" tab, discarding the changes if asked, then open the "Settings" tab again and stop when it has loaded';
const REMOVE_SITE = 'open "My Organization" from the left navigation and its "Sites & Departments" tab; if the site {site} is listed, delete that site and no other with "Delete site" from its row\'s menu, confirming once if asked; stop when the sites are listed';
const REMOVE_DEPARTMENT = 'open "My Organization" from the left navigation and its "Sites & Departments" tab; if the department {department} is listed, delete that department and no other, confirming once if asked; stop when the departments are listed';
/**
 * Saving an SSO connection without a test: the hour's ten tests (BEH-IEI-01) are the FAILING test's alone, so no other
 * test presses "Test & activate"; a form that saves only through it is closed unsaved, and the test then fails on
 * the connection missing from the list.
 */
const SAVE_UNTESTED = 'Save it once without testing it. Never press "Test & activate": if the form can be saved only through it, close the form without saving. Do not turn on "Require SSO". Stop when the Authentication section is shown';
const UNTESTED_SAVED = 'the connection is saved without "Test & activate", so it uses none of the hour\'s ten tests';
/** On an open Authentication section: the Client ID of every SSO connection listed. */
const clientIdsListed = (agent: Agent) => namesShown(agent, 'the Client ID of every SSO connection listed in the Authentication section');
/** My Organization's Details tab, opened afresh after closing whatever is open: what it then shows is what is saved. */
const OPEN_DETAILS = 'close whatever is open without saving, discarding changes if asked; open "My Organization" from the left navigation and its "Details" tab, and stop when it has loaded; change nothing';
const READ_DETAILS = 'on the Details tab: the website, the industry and the address, and every attribute with its value, each exactly as written (empty when a field shows no value)';
/** My Organization's website set back to {website} through Edit details (cleared when that is empty). */
const SET_WEBSITE_BACK = 'open "My Organization" from the left navigation and its "Details" tab, press "Edit details", set the website back to {website} (clear the field if that is empty), leave every other field as it is, save once, and stop when the Details tab is shown again';
/** A Text attribute of the test's own, optional with no default: a direct customer's attribute has no scope to choose. */
const CREATE_OPTIONAL = 'open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, keep it optional with no default, save it once, and stop when the Organization attributes list is shown';
const SET_ATTRIBUTE = 'open "My Organization" from the left navigation and its "Details" tab, press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again';
const DELETE_ATTRIBUTE = 'open "Organization attributes" from the left navigation, delete the attribute {attribute}, confirming once if asked, and stop when the Organization attributes list is shown';
/** A save of the security policy that moves the concurrent session limit alone, to {limit}; the timeout is left as it is. */
const SAVE_LIMIT = 'in the security policy, move only the "Concurrent session limit" slider to {limit} with the arrow keys, watching the value it shows; leave the "Session timeout" slider as it is. Then press "Save" in the security policy once, confirming once if asked, and stop when it is saved';
/** The security policy's session timeout alone moved to {timeout} minutes, unsaved; the limit is left as it is. */
const SET_TIMEOUT = 'in the security policy, move only the "Session timeout" slider to {timeout} minutes with the arrow keys, watching the value it shows; leave the "Concurrent session limit" slider as it is; do not save, and stop';

/**
 * The entries of My Organization's audit log made by the admin since `since` (ms). The log lists the newest first, ten
 * at a time (1 Dec 2026, MSP): "Load more" is pressed, one page at a time, until the oldest entry read is older than
 * `since` or no more is offered, so that every entry since then is read. Each entry's time is read as a moment
 * (YYYY-MM-DDTHH:MM:SS, the time the screen shows), not as text, and compared in code.
 */
async function recentAudit(agent: Agent, since: number) {
  await agent.act('open "My Organization" from the left navigation, open its "Organization actions" menu and choose "View audit log"; stop when the audit log has loaded, without pressing "Load more"');
  for (let page = 1; ; page++) {
    const { entries, more } = await agent.extract('every entry the audit log shows: who did it, what was done, exactly as written, and its time written as YYYY-MM-DDTHH:MM:SS in the time the screen shows; and whether a "Load more" button is offered below them', { schema: AUDIT });
    const oldest = entries.at(-1);
    if (!more || !oldest || new Date(oldest.at).getTime() < since) {
      await agent.act('close the audit log and stop when the My Organization page is shown');
      return entries.filter((e) => e.who.includes(ADMIN_NAME) && new Date(e.at).getTime() >= since);
    }
    expect(page, 'the entries since the test started fit in twenty pages of the audit log').toBeLessThan(20);
    await agent.act('press "Load more" in the audit log once, and stop when the older entries it loads are shown');
  }
}
/**
 * BEH-OM-25 "writes one lasting audit entry": the entries `change` adds to My Organization's audit log by the admin,
 * read with recentAudit before and after it (newest first, so the new ones lead the second read). Each test that
 * uses it is `alone`, so no other test writes entries meanwhile.
 */
async function entriesOf(agent: Agent, change: () => Promise<unknown>) {
  const since = startedAt();
  const before = await recentAudit(agent, since);
  await change();
  const after = await recentAudit(agent, since);
  return after.slice(0, Math.max(0, after.length - before.length));
}
const whatOf = (entries: readonly { what: string }[]) => entries.map((e) => e.what).join(' | ');

/** On an open attribute form: the label of every setting it asks for, and of every choice it offers. */
const settingsShown = async (agent: Agent) =>
  (await agent.extract('the label of every setting this form asks for, and of every choice it offers for them, exactly as written', { schema: ITEMS })).items;
/** The labels that ask which organizations an attribute applies to (the MSP's scope). */
const noScope = (labels: readonly string[]) => labels.filter((l) => /scope|appl(y|ies)\b|client organi[sz]ation/i.test(l));

/** Time that must pass: wait until more than `ms` have gone by since `since` (Date.now()), by the clock. */
const waitPast = (since: number, ms: number) =>
  expect.poll(() => Date.now() - since, { timeout: ms + 2 * 60_000, interval: 5_000, message: `more than ${ms / 1000} s have passed` }).toBeGreaterThan(ms);

/** The moment a test starts, less two minutes for the server's clock. */
const startedAt = () => Date.now() - 2 * 60_000;

describe('A direct customer\'s organization', { session: ADMIN_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  // Step 1. "Lands on": the console's first page, before anything is clicked.
  test('a direct customer lands on My Organization, already Active', { tags: ['sanity', 'SIT-OM-03', 'BEH-OM-03', 'P1'] }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    expect((await agent.extract('the entry of the left navigation that is marked as the page now shown, exactly as written', { schema: CURRENT })).page).toBe('My Organization');
    expect((await agent.extract('the status of this organization as its page header shows it, exactly as written', { schema: STATUS })).status).toBe('Active');
  });

  // Step 1 "with its portal at lighthouse.motadata.com", in the form the brief gives it with no variable: a host of the
  // direct customer's own, not an address followed by a path (a client's "under its MSP" address carries "/<slug>").
  test('a direct customer\'s portal is at a host of its own, with no path after it', { tags: ['SIT-OM-03', 'P1'] }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_MY_ORGANIZATION);
    await agent.act('open the "Branding" tab and stop when it has loaded; change nothing');
    await pageLoaded(screen);
    const { address } = await agent.extract('the default address of this organization\'s portal as the Branding tab shows it, exactly as written', { schema: ADDRESS });
    const host = address.trim().replace(/^https?:\/\//, '').replace(/\/$/, '');
    expect(host, 'the Branding tab shows the portal\'s default address').not.toBe('');
    expect(host, `a host alone, with no path: ${address}`).not.toContain('/');
  });

  // Step 1 "with its portal at lighthouse.motadata.com": the address the tenant's portal should have is named in
  // ORGANISATION_PORTAL_HOST_DIRECT (on the MSP, a client's "Default address" was on its Branding tab, 1 Dec 2026).
  test('a direct customer\'s portal is at its own address', {
    tags: ['SIT-OM-03', 'P1'],
    skip: !PORTAL_HOST && 'ORGANISATION_PORTAL_HOST_DIRECT is not set: the address the direct tenant\'s portal should have',
  }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_MY_ORGANIZATION);
    await agent.act('open the "Branding" tab and stop when it has loaded; change nothing');
    await pageLoaded(screen);
    const { address } = await agent.extract('the default address of this organization\'s portal as the Branding tab shows it, exactly as written', { schema: ADDRESS });
    expect(address.replace(/^https?:\/\//, '').replace(/\/$/, '')).toBe(PORTAL_HOST!);
  });

  // Step 2, and what "sees nothing only an MSP needs" shows on these pages: no client list and no Create organization
  // in the navigation; on its own organization no Suspend or Offboard, no contact, no tag and no MSP note, read over
  // the header, the "Organization actions" menu when the header has one (pageActions), the tab names and every tab,
  // and the items of every menu of the header and of each tab, whatever its label (menuItems).
  test('a direct customer sees no client list, no Suspend or Offboard, no contacts, no tags and no setup wizard', { tags: ['sanity', 'SIT-OM-03', 'BEH-OM-08', 'BEH-OM-10', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    const nav = await namesShown(agent, 'every entry of the left navigation, under every section label');
    // A list of clients under any name: "Client organizations", "Clients", or a bare "Organizations".
    expect(nav.filter((n) => /client|^organi[sz]ations$/i.test(n)), 'no client list in the navigation').toEqual([]);

    await agent.act(OPEN_MY_ORGANIZATION);
    await pageLoaded(screen);
    const { items: tabs } = await agent.extract('the name of every tab of this organization\'s page, exactly as written', { schema: ITEMS });
    const actions = [...await pageActions(agent, 'My Organization'), ...await menuItems(agent, 'this organization\'s page header')];
    const fields: string[] = [];
    for (const tab of tabs) {
      await agent.act('open the {tab} tab and stop when it has loaded; change nothing', { params: { tab } });
      await pageLoaded(screen);
      fields.push(...(await agent.extract('the label of every field, card, fact, section and button on this tab, exactly as written', { schema: ITEMS })).items);
      fields.push(...await menuItems(agent, `this organization's ${tab} tab (its rows, cards and sections included)`));
    }
    const page = [...tabs, ...actions, ...fields];

    // "Client ID" (an SSO connection's, on the Settings tab) is not a client list: only the tab names are read for one.
    expect(tabs.filter((t) => /client/i.test(t)), 'no client list among the tabs').toEqual([]);
    // "suspen" also reads a scheduled suspension ("Schedule suspension", "Cancel suspension"): suspend covers scheduling.
    expect(page.filter((a) => /suspen|offboard/i.test(a)), 'no Suspend or Offboard').toEqual([]);
    expect(page.filter((a) => /\btags?\b/i.test(a)), 'no tags').toEqual([]);
    // The brief's contacts: a Contacts list and the primary contact, not a field such as a contact email.
    expect(page.filter((a) => /^contacts?$|primary contact|business contacts?|add contact/i.test(a)), 'no contacts').toEqual([]);
    expect(page.filter((a) => /msp note/i.test(a)), 'no MSP note').toEqual([]);
    // "Sees nothing only an MSP needs": what the brief gives a client alone. Reactivate (a lifecycle action), the Missing
    // details mark ("on a live client"), Export org data ("Create, annotate, suspend, offboard and export exist only for
    // the MSP"), and the hold and purge of an offboarded client. A portal slug is not read: whether a direct customer's
    // portal shows one is an open question for the brief's author (coverage.ts).
    expect(page.filter((a) => /reactivate/i.test(a)), 'no Reactivate').toEqual([]);
    expect([...nav, ...page].filter((a) => /missing details/i.test(a)), 'no Missing details mark').toEqual([]);
    expect(page.filter((a) => /\bpurge\b|offboarding hold/i.test(a)), 'no hold or purge').toEqual([]);
    expect(page.filter((a) => /\bexport\b.*\b(org|organi[sz]ation|data)\b/i.test(a)), 'no Export org data').toEqual([]);
    // The setup wizard is Create organization's steps ("Skip setup & create", "Save & create organization").
    expect([...nav, ...page].filter((a) => /create organi[sz]ation|setup wizard|skip setup/i.test(a)), 'no setup wizard').toEqual([]);
    await agent.assert('nothing on this page offers to create an organization or to go through a setup wizard');

    // No other organization to work in: the organization switcher offers none but this one.
    const own = await currentOrganization(agent);
    await agent.act('press "Organization switcher and account" in the navigation and stop when what it offers is shown; choose nothing');
    const offered = await namesShown(agent, SWITCHER_NAMES);
    await agent.act('close the organization switcher without choosing anything, and stop');
    expect(offered.filter((o) => o.toLowerCase() !== own.toLowerCase()), 'no other organization offered').toEqual([]);
  });

  // BEH-OM-08 "a direct organization can never be suspended or offboarded", the direct customer's version of the MSP's
  // test in clients.msp.e2e.ts: its page has not been seen yet, so pageActions opens and reads the "Organization
  // actions" menu wherever the header has it. Every organization's page offers its audit log (BEH-OM-25; this file's
  // recentAudit opens it from that menu): "View audit log" read among the actions shows the menu was read.
  test('My Organization offers no Suspend and no Offboard', { tags: ['sanity', 'BEH-OM-08', 'P0'] }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    const items = [...await pageActions(agent, 'My Organization', { facts: false }), ...await menuItems(agent, 'this organization\'s page header')];
    expect(items, 'every action of the page was read, the audit log among them').toContain('View audit log');
    expect(items.filter((item) => /suspen|offboard/i.test(item)), 'no lifecycle action on My Organization').toEqual([]);
  });

  // SIT-OM-03 watch-for "a lifecycle action reachable by link", and BEH-OM-08 "a direct organization can never be
  // suspended or offboarded": the address of an MSP's client list ("/organizations" opened it on the MSP, 27 Nov 2026),
  // typed into the direct customer's console. Whatever it shows, it lists no organization but this one and offers no
  // Suspend, Reactivate or Offboard, in any row or actions menu it has. By API is in coverage.ts.
  test('a direct customer reaches no client list and no lifecycle action by the client list\'s address', { tags: ['SIT-OM-03', 'BEH-OM-08', 'P0'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    const own = await currentOrganization(agent);
    // The check itself is a typed address: a not-found page may have no main region for openPage to wait for.
    await app.open('/organizations');
    await agent.waitFor('the page at this address has finished loading, whatever it shows');
    const listed = await namesShown(agent, 'the name of every organization this page lists');
    expect(listed.filter((n) => n.toLowerCase() !== own.toLowerCase()), 'no other organization is listed').toEqual([]);
    const { items: shown } = await agent.extract('every button and link this page shows, exactly as written', { schema: ITEMS });
    await agent.act('if this page has a row menu or an actions menu, open the first of them and stop with it open; choose nothing. If it has none, stop');
    const { items: menu } = await agent.extract('every item of the menu now open, exactly as written; an empty list when no menu is open', { schema: ITEMS });
    await agent.act('close any open menu without choosing anything, and stop');
    expect([...shown, ...menu].filter((i) => /suspen|reactivat|offboard/i.test(i)), 'no lifecycle action by link').toEqual([]);
    await openPage({ app, browser, screen }, '/');
  });

  // BEH-OM-18 "Edits are a draft until saved" on a direct organization. Each value moves one step to a value inside the
  // range the screen states, up where there is room, otherwise down; nothing is saved. The save is the next test.
  // `alone`: it reads the saved policy twice, and the tests that save this organization's policy (alone too) would
  // change it in between. BEH-OM-18 states no count of unsaved changes (SIT-OM-04's, an MSP story, is read on the MSP).
  test('a direct customer\'s security policy edits are a draft until saved', { tags: [ALONE, 'SIT-OM-03', 'BEH-OM-18', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_SETTINGS);
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const ranges = await agent.extract(RANGES_SHOWN, { schema: RANGES });
    const maxTimeout = minutes(ranges.timeout.max, ranges.timeout.unit);
    const edited = {
      timeout: before.timeout + 15 <= maxTimeout ? before.timeout + 15 : before.timeout - 15,
      limit: before.limit + 1 <= ranges.limit.max ? before.limit + 1 : before.limit - 1,
    };

    await agent.act(SET_POLICY, { params: { timeout: unique(String(edited.timeout)), limit: unique(String(edited.limit)) } });
    expect(await policyShown(agent), 'both values are changed on screen').toEqual(edited);
    await agent.act(RELOAD_SETTINGS);
    await pageLoaded(screen);
    expect(await policyShown(agent), 'nothing was saved').toEqual(before);
  });

  // Step 3 "He sets the security policy": a session timeout saved and read back as kept, the limit read unchanged. Only
  // the timeout is saved (SAVE_TIMEOUT), and only raised: a shorter one could end the idle sessions of the admin this
  // organization signs in. Set back as it was after the checks. A timeout already at the top of its range cannot be
  // raised: the test then stops with that said, and saves nothing. BEH-OM-25: the save writes one audit entry by the
  // admin. `alone`: the policy is the whole tenant's, and the draft test reads it.
  test('a direct customer\'s security policy is kept once saved', { tags: [ALONE, 'SIT-OM-03', 'BEH-OM-18', 'BEH-OM-25', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_SETTINGS);
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const ranges = await agent.extract(RANGES_SHOWN, { schema: RANGES });
    const maxTimeout = minutes(ranges.timeout.max, ranges.timeout.unit);
    if (before.timeout + 15 > maxTimeout) throw new Error(`the session timeout (${before.timeout} minutes) is within 15 minutes of the top of its range (${maxTimeout} minutes): it cannot be raised, and this test never lowers it`);
    const saved = { timeout: before.timeout + 15, limit: before.limit };
    const saveTimeout = (timeout: number) => agent.act(SAVE_TIMEOUT, { params: { timeout: unique(String(timeout)) } });
    await thenRemove(async () => {
      const added = await entriesOf(agent, async () => {
        await agent.act(OPEN_SETTINGS);
        await saveTimeout(saved.timeout);
      });
      expect(added, `the setting change writes one audit entry: ${whatOf(added)}`).toHaveLength(1);
      expect(whatOf(added), 'what: the setting change').toMatch(/polic|secur|session|setting/i);
      await agent.act(OPEN_SETTINGS);
      await agent.act(RELOAD_SETTINGS);
      await pageLoaded(screen);
      expect(await policyShown(agent), 'the saved timeout is kept, and the limit is as it was').toEqual(saved);
    }, async () => {
      await agent.act(OPEN_SETTINGS);
      await saveTimeout(before.timeout);
    });
  });

  // Step 3 "adds an allowed domain": the test's own domain, read back from the Allowed domains section after leaving it,
  // then deleted by its name; BEH-OM-25, the add writes one audit entry by the admin. `alone`: IAM's "with no allowed
  // domains, …" reads this organization's list, and the audit count is the organization's.
  test('a direct customer adds an allowed domain', { tags: [ALONE, 'SIT-OM-03', 'BEH-OM-19', 'BEH-OM-25', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const domain = `${name('direct-domain')}.example.com`;
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      const added = await entriesOf(agent, async () => {
        await agent.act(OPEN_MY_ORGANIZATION);
        await agent.act('open the "Settings" tab and its "Allowed domains" section, add the allowed domain {domain}, save it once, and stop when the allowed domains list it', { params: { domain: unique(domain) } });
      });
      expect(added, `the allowed domain's add writes one audit entry: ${whatOf(added)}`).toHaveLength(1);
      expect(whatOf(added), 'what: the allowed domain').toMatch(/domain/i);
      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act('open the "Overview" tab and stop when it has loaded');
      await pageLoaded(screen);
      expect(await domainsShown(agent), 'the allowed domain is kept').toContain(domain);
    }, () => agent.act(REMOVE_DOMAIN, { params: { domain: unique(domain) } }));
  });

  // Step 4 "He adds an SSO connection for Microsoft Entra and enters its Issuer URL, Client ID and secret", its
  // watch-for "the secret shown again" and BEH-IEI-02 "a saved secret is never shown again". The values are made up for
  // this run: the connection is saved without a test (SAVE_UNTESTED), so it is never live, changes nobody's sign-in and
  // uses none of the hour's ten tests (step 5, Test & activate passing, needs an identity provider: coverage.ts). It is
  // found by its Client ID and deleted after. BEH-OM-25: the add, a sign-in setup change, writes one audit entry by the
  // admin. `alone`: the organization's own sign-in setup.
  test('a direct customer adds a Microsoft Entra ID connection, and its secret is never shown again', { tags: [ALONE, 'SIT-OM-03', 'BEH-IEI-02', 'BEH-OM-25', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const issuer = `https://login.microsoftonline.com/${randomUUID()}/v2.0`;
    const clientId = randomUUID();
    const secret = `${name('secret')}-${randomUUID()}`;
    const OPEN_CONNECTION = 'close whatever is open without saving, open the "Settings" tab and its "Authentication" section, open the SSO connection whose Client ID is {clientId}, and stop when its settings are shown; change nothing';
    const READ = 'in the SSO connection now open: its identity provider, its Issuer URL, its Client ID, and the value its client secret field shows, each exactly as written (the secret empty when the field shows none)';
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      const added = await entriesOf(agent, async () => {
        await agent.act(OPEN_MY_ORGANIZATION);
        await agent.act(
          `open the "Settings" tab and its "Authentication" section, add an SSO connection for Microsoft Entra ID (OIDC), and enter the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}. ${SAVE_UNTESTED}`,
          { params: { issuer: unique(issuer), clientId: unique(clientId), secret: unique(secret) } },
        );
        expect(await clientIdsListed(agent), UNTESTED_SAVED).toContain(clientId);
      });
      expect(added, `the connection's add writes one audit entry: ${whatOf(added)}`).toHaveLength(1);
      expect(whatOf(added), 'what: the SSO connection').toMatch(/sso|connection|oidc|entra|identity/i);
      await agent.act(OPEN_CONNECTION, { params: { clientId: unique(clientId) } });
      const shown = await agent.extract(READ, { schema: CONNECTION });
      expect(shown.provider, 'the identity provider').toContain('Microsoft Entra');
      expect(shown.issuer, 'the Issuer URL').toBe(issuer);
      expect(shown.clientId, 'the Client ID').toBe(clientId);
      expect(shown.secret, 'the saved secret is not shown').not.toContain(secret);
      await agent.act('if the client secret field offers a way to show its value, use it once; change nothing else, and stop');
      expect((await agent.extract(READ, { schema: CONNECTION })).secret, 'the saved secret is not shown, even when asked for').not.toContain(secret);
    }, () => agent.act(REMOVE_CONNECTION, { params: { clientId: unique(clientId) } }));
  });

  // Step 3 "two sites" and BEH-OM-20's unique names (the first's name refused for the second). Their audit entries are
  // not counted: this module's sites import and IAM's tests (tests/iam/imports.ts, ADD_DEPARTMENT_AND_SITE) add sites
  // to this one organization as the same admin in the same run, and an audit row names no record (1 Dec 2026, MSP:
  // "Role-created · Role"), so this test's entries cannot be told from theirs (coverage.ts, BEH-OM-25).
  test('a direct customer adds two sites, each name once', { tags: ['SIT-OM-03', 'BEH-OM-20', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const [first, second] = [name('direct-site-a'), name('direct-site-b')];
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act('open the "Sites & Departments" tab, add a site named {site}, save it once, and stop when the sites list it', { params: { site: unique(first) } });
      await agent.act('press "Add site", type {site} as the site name, and stop; do not save', { params: { site: unique(first) } });
      await agent.assert('the form does not let a second site named {site} be added: its "Add site" button cannot be used, or the form says the name is already used', { params: { site: unique(first) } });
      await agent.act('replace the site name with {site}, save the site once, and stop when the sites list it', { params: { site: unique(second) } });
      // Read afresh: what the tab shows when opened again is what is kept.
      await agent.act('open the "Overview" tab, then the "Sites & Departments" tab again, and stop when its sites have loaded');
      await pageLoaded(screen);
      const listed = await namesShown(agent, 'the name of every site listed');
      expect(listed.filter((n) => n === first), 'the first site, once').toHaveLength(1);
      expect(listed.filter((n) => n === second), 'the second site, once').toHaveLength(1);
    }, async () => {
      for (const site of [first, second]) await agent.act(REMOVE_SITE, { params: { site: unique(site) } });
    });
  });

  // BEH-OM-20 on the direct customer's own organization: the test's own branch, which the check itself deletes.
  test('on a direct customer, deleting a department deletes its branch, after a warning with the count', { tags: ['BEH-OM-20', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const parent = name('direct-ops');
    const [childA, childB] = [`${parent} North`, `${parent} South`];
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act('open the "Sites & Departments" tab, add a department named {parent} at the top level, then two departments under it named {a} and {b}, saving each once, and stop when the departments list all three', { params: { parent: unique(parent), a: unique(childA), b: unique(childB) } });
      await agent.act('delete the department {parent} and stop when the warning before the deletion is shown; confirm nothing yet', { params: { parent: unique(parent) } });
      // "after a warning with the count": the branch is the parent and its two sub-departments. The brief does not say
      // whether the parent is counted (an open question in coverage.ts), so 2 and 3 are both the branch's count.
      expect([2, 3], 'the warning states the branch\'s count').toContain((await agent.extract('the number of departments the warning before the deletion says will be deleted, as a number; null when it states no number', { schema: WARNED })).count);
      await agent.act('confirm the deletion once and stop when the departments are listed');
      await pageLoaded(screen);
      expect((await namesShown(agent, 'the name of every department listed, at every level')).filter((n) => [parent, childA, childB].includes(n))).toEqual([]);
    }, async () => {
      // Only if a check failed before the delete: the parent takes its branch with it.
      await agent.act(REMOVE_DEPARTMENT, { params: { department: unique(parent) } });
    });
  });

  // Step 3 "defines an attribute with no scope to choose" and its watch-for "an attribute screen asking for a scope". On
  // the MSP the form asks which client organizations an attribute applies to; a direct admin "defines attributes the
  // same way, with no scope" (brief, "Points to note"). Its audit entry is counted by an `alone` test below.
  test('a direct customer defines an attribute with no scope to choose', { tags: ['sanity', 'SIT-OM-03', 'BEH-OM-24', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const attribute = name('direct-attr');
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", and stop when the first thing the form asks for is shown');
    const { label: first } = await agent.extract('the label of the first field or choice this form asks for, exactly as written', { schema: z.object({ label: z.string() }) });
    expect(first, 'the type is picked first').toMatch(/type/i);
    const { items: types } = await agent.extract('every attribute type the form offers to pick from, exactly as written', { schema: ITEMS });
    expect(types, 'twelve types to pick from first').toHaveLength(12);
    // Watch-for "an attribute screen asking for a scope": every screen of the attribute, read for one, from the first.
    expect(noScope(await settingsShown(agent)), 'no scope to choose on the first screen').toEqual([]);
    await agent.act('pick the type "Text", go on to the attribute\'s details, and stop there; save nothing yet');
    expect(noScope(await settingsShown(agent)), 'no scope to choose on the details').toEqual([]);
    await agent.assert('the form does not ask which organizations the attribute applies to');
    // BEH-OM-24 "Required and Default are separate", as on the MSP.
    await agent.assert('the form has a Required setting and a Default value as two separate settings');

    await thenRemove(async () => {
      await agent.act('name the attribute {attribute} and keep it optional with no default, and stop; press nothing yet', { params: { attribute: unique(attribute) } });
      // Every step from the details to the one that saves is read for a scope before "Next" is pressed on it.
      for (let step = 0; ; step++) {
        expect(noScope(await settingsShown(agent)), `no scope to choose on step ${step + 1} from the details`).toEqual([]);
        const { saves } = await agent.extract('whether this screen of the form has the button that saves the attribute (true), or only a "Next" that leads to a further step (false)', { schema: z.object({ saves: z.boolean() }) });
        if (saves) break;
        expect(step, 'the form reaches its save within six steps from the details').toBeLessThan(5);
        await agent.act('press "Next" once, choosing nothing on this step, and stop when the next step is shown; save nothing');
      }
      await agent.act('save the attribute once, and stop when the Organization attributes list is shown');
      await pageLoaded(screen);
      expect(await namesShown(agent, 'the name of every organization attribute listed'), 'the attribute is defined').toContain(attribute);

      // BEH-OM-24 "An attribute's type … never changes": a change to another type offered is tried, saved if the
      // form lets it, and the type read back.
      const other = types.find((t) => t !== 'Text');
      expect(other, 'another type than Text is offered').toBeDefined();
      await agent.act('open the attribute {attribute} to edit it, try to change its type to {type}; if the form then lets the attribute be saved, save it once, otherwise close the form without saving. Stop when the Organization attributes list is shown', { params: { attribute: unique(attribute), type: unique(other!) } });
      await agent.act('open the attribute {attribute} to edit it, and stop when its form is shown; change nothing', { params: { attribute: unique(attribute) } });
      expect((await agent.extract('the type of the attribute in the form now open, exactly as written', { schema: z.object({ type: z.string() }) })).type, 'the type never changes').toBe('Text');
      expect(noScope(await settingsShown(agent)), 'no scope to choose when the attribute is edited').toEqual([]);
      await agent.act('close the form without saving and stop when the Organization attributes list is shown');
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // BEH-OM-25 "Every … attribute change … writes one lasting audit entry", on a direct customer's organization: an
  // attribute of the test's own is defined, and My Organization's audit log, read before and after (entriesOf), holds
  // one new entry by the admin. `alone`: the count is of every entry by the admin, and another test's would spoil it.
  test('on a direct customer, defining an attribute writes one audit entry', { tags: [ALONE, 'BEH-OM-25', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const attribute = name('direct-attr-audit');
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      const added = await entriesOf(agent, async () => {
        await agent.act(CREATE_OPTIONAL, { params: { attribute: unique(attribute) } });
        await pageLoaded(screen);
        expect(await namesShown(agent, 'the name of every organization attribute listed'), 'the attribute is defined').toContain(attribute);
      });
      expect(added, `the attribute's definition writes one audit entry: ${whatOf(added)}`).toHaveLength(1);
      expect(whatOf(added), 'what: the attribute').toMatch(/attribut/i);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // BEH-OM-22 "Each organization has one primary portal", read only; "which cannot be deleted" is the `alone` test
  // below, on a portal of the test's own. Where the portals are listed is not known (the MSP's Branding tab had none on
  // 1 Dec 2026): the agent finds them.
  test('a direct customer\'s organization has one primary portal', { tags: ['BEH-OM-22', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_MY_ORGANIZATION);
    await agent.act('find this organization\'s list of portals on its page and stop when the portals are listed; change nothing');
    const { portals } = await agent.extract('every portal of this organization: its name, and whether it is the primary portal, each exactly as written', { schema: PORTALS });
    expect(portals.filter((p) => p.primary), 'one primary portal').toHaveLength(1);
  });

  // BEH-OM-23 on a direct customer's organization: a Motadata host entered as its Custom URL is refused, the Custom
  // URL form offers no certificate upload, and the Custom URL and the default address are read back unchanged. If the
  // app kept the host, the removal clears that Custom URL (only that one) after the checks.
  test('a direct customer\'s Motadata host is refused as a Custom URL, and no certificate is uploaded', { tags: ['BEH-OM-23', 'P0'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const host = `cu${Math.random().toString(36).slice(2, 10)}.motadata.com`;
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_BRANDING);
    await pageLoaded(screen);
    const before = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });
    await thenRemove(async () => {
      await agent.act('press "Use your own domain", enter {host} as the Custom URL, and stop; save and verify nothing yet', { params: { host: unique(host) } });
      expect(await noCertificateUpload(agent, 'the Custom URL form now open'), 'nobody uploads a certificate').toEqual([]);
      await agent.act('press save or verify once in the Custom URL form, and stop at whatever the screen shows next');
      await agent.assert('the hostname {host} is refused as the Custom URL', { params: { host: unique(host) } });
      await agent.act(OPEN_BRANDING);
      await pageLoaded(screen);
      expect(await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL }), 'nothing was kept').toEqual(before);
    }, () => agent.act('close whatever is open without saving, discarding changes if asked; open "My Organization" from the left navigation and its "Branding" tab; if its Custom URL is {host}, remove that Custom URL, confirming once if asked, and change nothing else; stop when the Branding tab is shown', { params: { host: unique(host) } }));
  });

  // BEH-OM-20 "Site and department names are unique within an organization", departments, on the direct customer's
  // own organization: the test's own department, then a second with its name, which the form must not add.
  test('on a direct customer, department names are unique within the organization', { tags: ['BEH-OM-20', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const department = name('direct-finance');
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act('open the "Sites & Departments" tab, add a department named {department} at the top level, save it once, and stop when the departments list it', { params: { department: unique(department) } });
      await agent.act('press "Add department", keep it at the top level, type {department} as the department name, and stop; do not save', { params: { department: unique(department) } });
      await agent.assert('the form does not let a second department named {department} be added: its "Add department" button cannot be used, or the form says the name is already used', { params: { department: unique(department) } });
      await agent.act('close the form without saving and stop when the departments are listed');
      await pageLoaded(screen);
      expect((await namesShown(agent, 'the name of every department listed, at every level')).filter((n) => n === department)).toHaveLength(1);
    }, () => agent.act(REMOVE_DEPARTMENT, { params: { department: unique(department) } }));
  });

  // BEH-OM-20 "A CSV import takes the good rows and skips the bad … and gives every row's reason", on the direct
  // customer's own organization: three sites of the test's own and a row with no name. Import history is read for the
  // count and the reason beside the bad row, and its results file is downloaded and read in code (as the MSP's
  // departments import reads its own: a reason from the columns whose name speaks of a reason, an error or a message);
  // the three sites are deleted by their names after. The sites import failed on the MSP on 1 Dec 2026
  // (settings.msp.e2e.ts); this test is not marked until a run shows it failing here.
  test('a direct customer\'s sites import takes the good rows and gives a reason beside the bad one', { tags: ['BEH-OM-20', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const sites = ['a', 'b', 'c'].map((s) => name(`direct-import-${s}`));
    const file = csvFile(`${name('direct-sites')}.csv`, [['name'], [sites[0]], [''], [sites[1]], [sites[2]]]);
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act(`open the "Sites & Departments" tab, ${IMPORT('sites', 'map its "name" column to Name')}, and stop when the screen says the import is complete`, { params: { file: unique(file) } });
      await pageLoaded(screen);
      expect(await namesShown(agent, 'the name of every site listed'), 'the good rows are sites').toEqual(expect.arrayContaining(sites));
      await agent.act('open "Import history" and stop when the import of {file} is shown with its results', { params: { file: unique(file.split('/').at(-1)!) } });
      const results = await agent.extract(NOT_IMPORTED, { schema: SKIPPED });
      expect(results.imported, 'three rows imported').toBe(3);
      expect(results.skipped, 'one row skipped').toHaveLength(1);
      expect(results.skipped[0].reason.trim(), 'with its reason').not.toBe('');

      // "its results file gives every row's reason": each of the three imported rows is in the file with a reason, and so
      // is the row with no name.
      const download = await browser.waitForDownload(async () => {
        await agent.act('in Import history, download the results file of the import of {file}; stop once the download has started', { params: { file: unique(file.split('/').at(-1)!) } });
      });
      const rows = parseCsv(readFileSync(download.absolutePath, 'utf8'));
      const reasonOf = (row: Record<string, string>) => Object.entries(row).filter(([column]) => /reason|error|message/i.test(column)).map(([, v]) => v.trim()).join(' ');
      const read = `the results file: ${JSON.stringify(rows)}`;
      const named = (site: string) => rows.find((r) => Object.values(r).some((v) => v.trim() === site));
      for (const site of sites) {
        expect(named(site), `${read}: the imported row ${site} is in the results file`).toBeDefined();
        expect(reasonOf(named(site)!), `${read}: a reason for the imported row ${site}`).toBeTruthy();
      }
      expect(rows.filter((r) => !sites.some((s) => Object.values(r).some((v) => v.trim() === s))).map(reasonOf).filter(Boolean), `${read}: a reason for the row with no name`).toHaveLength(1);
      await agent.act('close Import history and stop when the Sites & Departments tab is shown');
    }, async () => {
      for (const site of sites) await agent.act(REMOVE_SITE, { params: { site: unique(site) } });
    });
  });

  // BEH-OM-25 "Every … edit … writes one lasting audit entry saying who, when and what", on a direct customer's
  // organization: its website changed through Edit details writes one new entry by the admin, read before and after
  // (entriesOf); the website is set back after, whatever the checks found. `alone`: the count is of every entry by the
  // admin, and another test's edit of these details would spoil it.
  test('an edit of a direct customer\'s details writes one audit entry', { tags: [ALONE, 'BEH-OM-25', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const WEBSITE = z.object({ website: z.string() });
    const READ_WEBSITE = 'the website shown on the Details tab, exactly as written; empty when none is shown';
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_MY_ORGANIZATION);
    await agent.act('open the "Details" tab and stop when it has loaded; change nothing');
    const { website: before } = await agent.extract(READ_WEBSITE, { schema: WEBSITE });
    await thenRemove(async () => {
      const added = await entriesOf(agent, async () => {
        await agent.act(OPEN_MY_ORGANIZATION);
        await agent.act('open the "Details" tab, press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { website: unique(`https://${name('direct-site')}.example.com`) } });
      });
      expect(added, `the edit writes one audit entry: ${whatOf(added)}`).toHaveLength(1);
      expect(whatOf(added), 'what: the edit').toMatch(/updat|edit|detail/i);
    }, () => agent.act(SET_WEBSITE_BACK, { params: { website: unique(before) } }));
  });

  // BEH-IEI-03 "JIT is per connection and off by default", on the direct customer's own organization: two connections
  // with made-up values, saved without a test (SAVE_UNTESTED: never live, none of the hour's ten tests used), JIT left
  // as the form sets it; then JIT switched on for one only. Both are found by their Client IDs and deleted after.
  // `alone`: the organization's own sign-in setup.
  test('on a direct customer, JIT is per connection and off by default', { tags: [ALONE, 'BEH-IEI-03', 'BEH-OM-25', 'P1'], timeout: 16 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const ids = [randomUUID(), randomUUID()];
    const OPEN_AUTHENTICATION = 'close whatever is open without saving, open "My Organization" from the left navigation, its "Settings" tab and its "Authentication" section, and stop when that section has loaded; change nothing';
    const jitOf = async () => {
      await agent.act(OPEN_AUTHENTICATION);
      const { connections } = await agent.extract('every SSO connection listed in the Authentication section: its Client ID, exactly as written, and whether JIT is on for it', { schema: z.object({ connections: z.array(z.object({ clientId: z.string(), jit: z.boolean() })) }) });
      return ids.map((clientId) => connections.find((c) => c.clientId === clientId)?.jit);
    };
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      for (const clientId of ids) {
        await agent.act(OPEN_AUTHENTICATION);
        await agent.act(`add an SSO connection for Microsoft Entra ID (OIDC) with the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}, leaving every other setting as the form sets it. ${SAVE_UNTESTED}`, {
          params: { issuer: unique(`https://login.microsoftonline.com/${randomUUID()}/v2.0`), clientId: unique(clientId), secret: unique(`${name('secret')}-${randomUUID()}`) },
        });
        expect(await clientIdsListed(agent), UNTESTED_SAVED).toContain(clientId);
      }
      expect(await jitOf(), 'JIT is off by default on each').toEqual([false, false]);
      // BEH-OM-25 "every sign-in … setup change writes one … audit entry": the JIT switch, counted.
      const switched = await entriesOf(agent, async () => {
        await agent.act(OPEN_AUTHENTICATION);
        await agent.act(`open the SSO connection whose Client ID is {clientId}, turn JIT on for it, change nothing else. ${SAVE_UNTESTED}`, { params: { clientId: unique(ids[0]) } });
      });
      expect(switched, `the JIT switch writes one audit entry: ${whatOf(switched)}`).toHaveLength(1);
      expect(whatOf(switched), 'what: JIT on the connection').toMatch(/jit|sso|connection/i);
      expect(await jitOf(), 'JIT is on for that connection only').toEqual([true, false]);
    }, async () => {
      for (const clientId of ids) await agent.act(REMOVE_CONNECTION, { params: { clientId: unique(clientId) } });
    });
  });

  // BEH-OM-24 "Edit details … changes only the fields they changed", on a direct customer's own organization: an
  // optional attribute of the test's own is given a value; then the website alone, then the attribute alone, are
  // changed, each in its own Edit details save, and every other field is read back after each save. The attribute is
  // deleted and the website set back after, whatever the checks found.
  test('on a direct customer, Edit details changes only the fields that were changed', { tags: ['BEH-OM-24', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const attribute = name('direct-edit-only');
    const [value, changed] = [`${attribute} value`, `${attribute} changed`];
    await openPage({ app, browser, screen }, '/');
    const before = await detailsShown(agent, attribute);
    await thenRemove(async () => {
      await agent.act(CREATE_OPTIONAL, { params: { attribute: unique(attribute) } });
      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(attribute), value: unique(value) } });
      const set = await detailsShown(agent, attribute);
      expect(set, 'the attribute is saved, and nothing else changed').toEqual({ ...before, attribute: value });

      await agent.act(OPEN_DETAILS);
      await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { website: unique(`https://${attribute}.example.com`) } });
      const afterWebsite = await detailsShown(agent, attribute);
      expect(afterWebsite.website, 'the website is saved').toContain(`${attribute}.example.com`);
      expect({ ...afterWebsite, website: before.website }, 'every other field is kept when only the website changes').toEqual(set);

      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(attribute), value: unique(changed) } });
      expect(await detailsShown(agent, attribute), 'every other field is kept when only the attribute changes').toEqual({ ...afterWebsite, attribute: changed });
    }, async () => {
      await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
      await agent.act(SET_WEBSITE_BACK, { params: { website: unique(before.website) } });
    });
  });

  // BEH-OM-24 "… or deleting it, hides its values everywhere", on a direct customer's own organization: an attribute of
  // the test's own is given a value on My Organization, then deleted; neither its name nor its value is then on the
  // Details tab, in the Edit details form or on the Overview tab. A direct customer's attribute has no scope to narrow
  // (brief, "Points to note"), and no client list to filter.
  test('on a direct customer, deleting an attribute hides its values on the organization\'s pages', { tags: ['BEH-OM-24', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const attribute = name('direct-values-gone');
    const value = `${attribute} value`;
    const left = (texts: string[]) => texts.filter((t) => t.includes(attribute) || t.includes(value));
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(CREATE_OPTIONAL, { params: { attribute: unique(attribute) } });
      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(attribute), value: unique(value) } });
      expect((await detailsShown(agent, attribute)).attribute, 'the value is set before the delete').toBe(value);

      await agent.act(DELETE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
      await agent.act(OPEN_DETAILS);
      await pageLoaded(screen);
      expect(left((await agent.extract('every attribute name and attribute value shown on the Details tab, exactly as written', { schema: ITEMS })).items), 'not on the Details tab').toEqual([]);
      await agent.act('press "Edit details" and stop when its form is shown; change nothing');
      const { fields } = await agent.extract('every field of the Edit details form now open: its name and its value, each exactly as written', { schema: FIELDS });
      expect(fields.length, 'the Edit details form was read').toBeGreaterThan(0);
      expect(left(fields.flatMap((f) => [f.name, f.value])), 'not in the Edit details form').toEqual([]);
      await agent.act('close the Edit details form without saving, and stop when the Details tab is shown');
      await agent.act('open the "Overview" tab and stop when it has loaded; change nothing');
      await pageLoaded(screen);
      expect(left((await agent.extract('every text shown on the Overview tab, exactly as written', { schema: ITEMS })).items), 'not on the Overview tab').toEqual([]);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // BEH-OM-20 "A deleted site or department reads "Deleted site" or "Deleted department" elsewhere, and a renamed one
  // shows its new name", "elsewhere" being a person's record (SIT-OM-12 step 5), on a direct customer's own
  // organization: a test inbox made its member (directMember) is given a site and a department of the test's own; both
  // are renamed, then each deleted, and the record is read after each step. The brief's words are compared exactly. The
  // person stays (an `organisation-e2e-…` address; people are swept by shared code).
  test('on a direct customer, a person\'s record shows a renamed site and department by their new names, and "Deleted site" and "Deleted department" once they are deleted', { tags: ['BEH-OM-20', 'P1'], timeout: 20 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = address('direct-placed');
    const [site, department] = [name('direct-leeds'), name('direct-risk')];
    const [newSite, newDepartment] = [`${site} North`, `${department} Audit`];
    await openPage(fx, '/');
    await directMember(fx, agent, person, `placed-${id}`);
    await thenRemove(async () => {
      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act('open the "Sites & Departments" tab, add a site named {site} and save it once, then add a department named {department} at the top level and save it once, and stop when both are listed', { params: { site: unique(site), department: unique(department) } });
      await agent.act('open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email, set their site to {site} and their department to {department}, save once, and stop when the profile shows them', { params: { email: unique(person), site: unique(site), department: unique(department) } });
      expect(await placeOf(agent, person), 'the person is in the site and the department').toEqual({ site, department });

      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act('open the "Sites & Departments" tab, rename the site {site} to {newSite} and the department {department} to {newDepartment}, saving each once, and stop when both are listed under their new names', { params: { site: unique(site), newSite: unique(newSite), department: unique(department), newDepartment: unique(newDepartment) } });
      expect(await placeOf(agent, person), 'the record shows the new names').toEqual({ site: newSite, department: newDepartment });

      await agent.act('open "My Organization" from the left navigation and its "Sites & Departments" tab, delete the site {site} with "Delete site" from its row\'s menu, confirming once if asked, and stop when the sites are listed', { params: { site: unique(newSite) } });
      await pageLoaded(screen);
      expect(await namesShown(agent, 'the name of every site listed'), 'the site is deleted').not.toContain(newSite);
      expect((await placeOf(agent, person)).site, 'the record, once the site is deleted').toBe('Deleted site');

      await agent.act('open "My Organization" from the left navigation and its "Sites & Departments" tab, delete the department {department}, confirming once if asked, and stop when the departments are listed', { params: { department: unique(newDepartment) } });
      await pageLoaded(screen);
      expect(await namesShown(agent, 'the name of every department listed, at every level'), 'the department is deleted').not.toContain(newDepartment);
      expect((await placeOf(agent, person)).department, 'the record, once the department is deleted').toBe('Deleted department');
    }, async () => {
      for (const s of [site, newSite]) await agent.act(REMOVE_SITE, { params: { site: unique(s) } });
      for (const d of [department, newDepartment]) await agent.act(REMOVE_DEPARTMENT, { params: { department: unique(d) } });
    });
  });

  // BEH-OM-24 "Edit details saves only once every required attribute that person may edit has a value", on a direct
  // customer's own organization: a required attribute of the test's own, with no default, is defined; a website changed
  // with it left empty is not kept, and with both filled both are. `alone`: while the attribute exists, every Edit
  // details save on this organization waits on it. It is deleted, and the website set back, after.
  test('on a direct customer, Edit details saves only once every required attribute the admin may edit has a value', { tags: [ALONE, 'BEH-OM-24', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const attribute = name('direct-required');
    const website = `https://${attribute}.example.com`;
    const value = `${attribute} manager`;
    await openPage({ app, browser, screen }, '/');
    const before = await detailsShown(agent, attribute);
    await thenRemove(async () => {
      await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, make it required with no default, save it once, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute) } });
      // "Required and Default are separate": a required attribute is kept with no default.
      await agent.act('open the attribute {attribute} to edit it, and stop when its form is shown; change nothing', { params: { attribute: unique(attribute) } });
      const kept = await agent.extract('in the attribute form now open: whether the attribute is required, and its default value exactly as written (empty when it has none)', { schema: z.object({ required: z.boolean(), default: z.string() }) });
      await agent.act('close the form without saving and stop when the Organization attributes list is shown');
      expect(kept, 'required, with no default').toEqual({ required: true, default: '' });
      const empty = await detailsShown(agent, attribute);
      expect(empty.attribute, 'the required attribute is empty').toBe('');
      await agent.act(OPEN_DETAILS);
      await agent.act('press "Edit details", fill the website with {website}, leave the attribute {attribute} empty and every other field as it is, and press save once; stop at whatever the screen shows next', { params: { website: unique(website), attribute: unique(attribute) } });
      expect(await detailsShown(agent, attribute), 'nothing is saved while the required attribute is empty').toEqual(empty);

      await agent.act(OPEN_DETAILS);
      await agent.act('press "Edit details", fill the website with {website} and set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { website: unique(website), attribute: unique(attribute), value: unique(value) } });
      const after = await detailsShown(agent, attribute);
      expect(after.website, 'the website is saved').toContain(`${attribute}.example.com`);
      expect(after.attribute, 'with the required attribute').toBe(value);
    }, async () => {
      await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
      await agent.act(SET_WEBSITE_BACK, { params: { website: unique(before.website) } });
    });
  });

  // BEH-OM-18 "A value outside the range is refused", on a direct customer's own organization: the session timeout
  // slider is pushed past the top of the range the screen states, saved, and the value kept is read back within that
  // range, the limit unchanged; then the timeout is set back. The timeout's bottom would end every session of the
  // suite's admin idle that long, which the test cannot read (coverage.ts); the limit's ends are the next two tests'.
  // `alone`: the policy is the whole tenant's.
  test('on a direct customer, a session timeout pushed past the top of its range is kept within it', { tags: [ALONE, 'BEH-OM-18', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_SETTINGS);
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const ranges = await agent.extract(RANGES_SHOWN, { schema: RANGES });
    const [min, max] = [minutes(ranges.timeout.min, ranges.timeout.unit), minutes(ranges.timeout.max, ranges.timeout.unit)];
    await thenRemove(async () => {
      await agent.act('move the "Session timeout" slider past its largest value: press the Right arrow key on it until its value stops changing, then twice more; leave the "Concurrent session limit" slider as it is. Then press "Save" in the security policy once, confirming once if asked, and stop at whatever the screen shows next');
      await agent.act(RELOAD_SETTINGS);
      await pageLoaded(screen);
      const kept = await policyShown(agent);
      expect(kept.timeout, `the session timeout kept after pushing past its largest value is within ${min} to ${max} minutes`).toBeGreaterThanOrEqual(min);
      expect(kept.timeout).toBeLessThanOrEqual(max);
      expect(kept.limit, 'the concurrent session limit is as it was').toBe(before.limit);
    }, async () => {
      await agent.act(OPEN_SETTINGS);
      await agent.act(SAVE_TIMEOUT, { params: { timeout: unique(String(before.timeout)) } });
    });
  });

  // BEH-OM-18 "A value outside the range is refused", the concurrent session limit, on a direct customer's own
  // organization: its slider pushed past the top of the range the screen states, saved, and the value kept read back
  // within that range, the timeout unchanged. Raising the limit ends no session; it is set back after to the value that
  // was in force before. Its bottom is the next test's. `alone`: the policy is the whole tenant's.
  test('on a direct customer, a concurrent session limit pushed past the top of its range is kept within it', { tags: [ALONE, 'BEH-OM-18', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_SETTINGS);
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const ranges = await agent.extract(RANGES_SHOWN, { schema: RANGES });
    await thenRemove(async () => {
      await agent.act('move the "Concurrent session limit" slider past its largest value: press the Right arrow key on it until its value stops changing, then twice more; leave the "Session timeout" slider as it is. Then press "Save" in the security policy once, confirming once if asked, and stop at whatever the screen shows next');
      await agent.act(RELOAD_SETTINGS);
      await pageLoaded(screen);
      const kept = await policyShown(agent);
      expect(kept.limit, `the concurrent session limit kept after pushing past its largest value is within ${ranges.limit.min} to ${ranges.limit.max}`).toBeGreaterThanOrEqual(ranges.limit.min);
      expect(kept.limit).toBeLessThanOrEqual(ranges.limit.max);
      expect(kept.timeout, 'the session timeout is as it was').toBe(before.timeout);
    }, async () => {
      await agent.act(OPEN_SETTINGS);
      await agent.act(SAVE_LIMIT, { params: { limit: unique(String(before.limit)) } });
      await agent.act(RELOAD_SETTINGS);
      expect(await policyShown(agent), 'the security policy is as it was').toEqual(before);
    });
  });

  // BEH-OM-18 "A value outside the range is refused", the bottom of the concurrent session limit, on a direct
  // customer's own organization: its slider pushed past the smallest value the screen states, saved, and the value
  // kept read back within that range, the timeout unchanged; then set back to the value in force before, which ends no
  // session (it is not lower). A limit at its bottom ends the oldest sessions of anyone above it, the suite's admin
  // included: their sessions are read in code first (as in 'lowering the concurrent session limit ends the oldest
  // sessions …'), and if they hold more than the bottom value, the test stops with that said before changing anything.
  // `alone`: the policy is the whole tenant's.
  test('on a direct customer, a concurrent session limit pushed past the bottom of its range is kept within it', { tags: [ALONE, 'BEH-OM-18', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const admin = tenantEnv('APP_ADMIN_EMAIL') ?? '';
    expect(admin, 'the suite admin\'s email, to read their sessions').not.toBe('');
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_SETTINGS);
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const ranges = await agent.extract(RANGES_SHOWN, { schema: RANGES });
    const held = (await sessionsOf(agent, admin)).length;
    if (held > ranges.limit.min) throw new Error(`the suite's admin holds ${held} sessions, more than the bottom of the concurrent session limit (${ranges.limit.min}): a limit at its bottom would end some of theirs, so it is not tried`);
    await thenRemove(async () => {
      await agent.act(OPEN_SETTINGS);
      await agent.act('move the "Concurrent session limit" slider past its smallest value: press the Left arrow key on it until its value stops changing, then twice more; leave the "Session timeout" slider as it is. Then press "Save" in the security policy once, confirming once if asked, and stop at whatever the screen shows next');
      await agent.act(RELOAD_SETTINGS);
      await pageLoaded(screen);
      const kept = await policyShown(agent);
      expect(kept.limit, `the concurrent session limit kept after pushing past its smallest value is within ${ranges.limit.min} to ${ranges.limit.max}`).toBeGreaterThanOrEqual(ranges.limit.min);
      expect(kept.limit).toBeLessThanOrEqual(ranges.limit.max);
      expect(kept.timeout, 'the session timeout is as it was').toBe(before.timeout);
    }, async () => {
      await agent.act(OPEN_SETTINGS);
      await agent.act(SAVE_LIMIT, { params: { limit: unique(String(before.limit)) } });
      await agent.act(RELOAD_SETTINGS);
      expect(await policyShown(agent), 'the security policy is as it was').toEqual(before);
    });
  });

  // BEH-OM-18 "of two saves at once the second is refused", on a direct customer's own organization: two tabs of the
  // admin's browser open the security policy before either saves; each raises the session timeout to its own value
  // (raised only, as in the save test above), and they save in turn. The second save, from a screen loaded before the
  // first, must be refused, and the first's value is the one kept. BEH-OM-25 "A refused action is recorded": the
  // audit log, read after the first save and again after the refused one, holds exactly one new entry by the admin.
  // Set back after. `alone`: the policy is the tenant's, and the audit count is the organization's.
  test('on a direct customer, of two saves of the security policy at once the second is refused', { tags: [ALONE, 'BEH-OM-18', 'BEH-OM-25', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    await openPage(fx, '/');
    await agent.act(OPEN_SETTINGS);
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const ranges = await agent.extract(RANGES_SHOWN, { schema: RANGES });
    const maxTimeout = minutes(ranges.timeout.max, ranges.timeout.unit);
    if (before.timeout + 30 > maxTimeout) throw new Error(`the session timeout (${before.timeout} minutes) is within 30 minutes of the top of its range (${maxTimeout} minutes): two raised values do not fit, and this test never lowers it`);
    const [first, second] = [before.timeout + 15, before.timeout + 30];
    await thenRemove(async () => {
      await agent.act(SET_TIMEOUT, { params: { timeout: unique(String(first)) } });
      const firstTab = browser.tabs().find((t) => t.isActive())!;
      await browser.newTab();
      await openPage(fx, '/');
      await agent.act(OPEN_SETTINGS);
      await pageLoaded(screen);
      await agent.act(SET_TIMEOUT, { params: { timeout: unique(String(second)) } });
      const secondTab = browser.tabs().find((t) => t.isActive())!;
      await firstTab.activate();
      await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when it is saved');
      const since = startedAt();
      const saved = await recentAudit(agent, since);
      await secondTab.activate();
      await agent.act(SAVE_STALE);
      const answer = await staleSaveAnswer(agent);
      expect(answer.saved, `the second save is not applied: ${answer.message}`).toBe(false);
      expect(answer.refused, `the second save, from a screen loaded before the first, is refused: ${answer.message}`).toBe(true);
      await agent.act(RELOAD_SETTINGS);
      await pageLoaded(screen);
      expect((await policyShown(agent)).timeout, 'the first save is the one kept').toBe(first);
      const after = await recentAudit(agent, since);
      const refused = after.slice(0, Math.max(0, after.length - saved.length));
      expect(refused, `the refused save is recorded in one entry: ${whatOf(refused)}`).toHaveLength(1);
      expect(whatOf(refused), 'what: the security policy save').toMatch(/polic|secur|session|refus|reject|conflict/i);
    }, async () => {
      await agent.act(OPEN_SETTINGS);
      await agent.act(SAVE_TIMEOUT, { params: { timeout: unique(String(before.timeout)) } });
    });
  });

  // The two files of exactly 1,000 rows are held (the user, 4 Dec 2026): they would leave 2,000 records a night here.
  const HELD_FOR_SWEEP = 'held until a cleanup sweep can delete the 1,000 sites or departments it leaves on the direct organization';
  // BEH-OM-20 "A CSV import takes the good rows and skips the bad, up to 1,000 rows and 2 MB", on a direct customer's
  // own organization, as settings.msp.e2e.ts tries it on a client: a sites or departments file over 1,000 rows, or
  // over 2 MB (900 rows of 2,500 characters), is refused, and the organization's count of sites or departments is as it
  // was; a file of exactly 1,000 rows, far under 2 MB, is imported whole: the count grows by 1,000. Every row is named
  // `organisation-e2e-…`. What an import takes (the 1,000 rows, or a file over a limit wrongly taken) stays on the
  // organization for the shared sweep: a thousand rows cannot be deleted one by one. `alone`: what an import adds is
  // listed to every other test of this organization.
  for (const { what, over, columns, row } of [
    { what: 'sites', over: '1,000 rows', columns: ['name'], row: (n: string) => [n] },
    { what: 'sites', over: '2 MB', columns: ['name', 'description'], row: (n: string) => [n, 'x'.repeat(2500)] },
    { what: 'departments', over: '1,000 rows', columns: ['name', 'parent'], row: (n: string) => [n, ''] },
    { what: 'departments', over: '2 MB', columns: ['name', 'parent', 'description'], row: (n: string) => [n, '', 'x'.repeat(2500)] },
    { what: 'sites', over: '', columns: ['name'], row: (n: string) => [n] },
    { what: 'departments', over: '', columns: ['name', 'parent'], row: (n: string) => [n, ''] },
  ]) {
    const title = over ? `on a direct customer, a ${what} file over ${over} is refused` : `on a direct customer, a ${what} file of 1,000 rows under 2 MB is imported whole`;
    test(title, { tags: [ALONE, 'BEH-OM-20', 'P1'], timeout: (over ? 10 : 15) * 60_000, skip: !over && HELD_FOR_SWEEP }, async ({ app, browser, screen, agent }) => {
      const prefix = name(`direct-${what}-${over ? `over-${over.split(' ')[1].toLowerCase()}` : 'at-limit'}`);
      const count = over === '2 MB' ? 900 : over ? 1001 : 1000;
      const file = csvFile(`${prefix}.csv`, [columns, ...Array.from({ length: count }, (_, i) => row(`${prefix} ${i + 1}`))]);
      const COUNTED = `the number of ${what} this organization has, as the Sites & Departments tab states it, as a number`;
      await openPage({ app, browser, screen }, '/');
      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act('open the "Sites & Departments" tab and stop when it has loaded; change nothing');
      await pageLoaded(screen);
      const before = (await agent.extract(COUNTED, { schema: z.object({ count: z.number() }) })).count;
      if (over) {
        await agent.act(`press "Import CSV" in the ${what} section, attach the file whose path, exactly as given, is {file}, and press "Upload" once. If the "Map fields" step is shown, map the "name" column to Name and press the button that imports the ${what} once. Stop at whatever the import shows next`, { params: { file: unique(file) } });
        await agent.assert(`the import refuses the file because it is over ${over}, and nothing was imported`);
        await agent.act('close the import and stop when the Sites & Departments tab is shown');
      } else {
        await agent.act(`${IMPORT(what, what === 'sites' ? 'map its "name" column to Name' : 'map its "name" column to Name and its "parent" column to Parent Name')}, and stop when the screen says the import is complete`, { params: { file: unique(file) } });
      }
      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act('open the "Sites & Departments" tab and stop when it has loaded; change nothing');
      await pageLoaded(screen);
      const after = (await agent.extract(COUNTED, { schema: z.object({ count: z.number() }) })).count;
      expect(after - before, over ? `no row of the file is one of the ${what}` : `every row is one of the ${what}`).toBe(over ? 0 : 1000);
    });
  }
});

/** My Organization's Details tab, opened afresh: its website, industry and address, and `attribute`'s value ('' when it shows none). */
async function detailsShown(agent: Agent, attribute: string) {
  await agent.act(OPEN_DETAILS);
  const read = await agent.extract(READ_DETAILS, { schema: DETAILS });
  return { website: read.website, industry: read.industry, address: read.address, attribute: read.attributes.find((a) => a.name === attribute)?.value ?? '' };
}

/** A person of the direct organization: `email` invited by the admin, then signed in once at the tenant's sign-in page, named "E2E <last>"; the admin signs in again after. */
async function directMember(fx: Ctx, agent: Agent, email: string, last: string): Promise<void> {
  await agent.act(INVITE, { params: { email: unique(email) } });
  await fx.app.clearState();
  await signIn(fx, email);
  await completeWelcome(fx, 'E2E', last);
  await adminSignIn(fx);
  await openPage(fx, '/');
}

const OPEN_AUTHENTICATION = 'close whatever is open without saving, discarding changes if asked; open "My Organization" from the left navigation, its "Settings" tab and its {section} section, and stop when that section has loaded; change nothing';
const BUTTONS = z.object({ buttons: z.array(z.string()) });
const SITES = z.object({ sites: z.array(z.object({ name: z.string(), headquarters: z.boolean() })) });
const HEADQUARTERS = 'every site listed: its name, and whether it is marked as the headquarters';
const MAKE_HQ = 'make the site {site} the headquarters with "Make HQ" from its row\'s menu, saving or confirming once if asked, and stop when the sites are listed';
const OPEN = z.object({ open: z.boolean() });
const CONSOLE_OPEN = 'whether the console is open for the person who just signed in: its left navigation and a page of the console are shown, and not a sign-in page or a message that they cannot get in';
const PORTAL_LIST = 'close whatever is open without saving; open "My Organization" from the left navigation, find its list of portals on its page, and stop when the portals are listed; change nothing';
const ADD_PORTAL = 'add a portal named {portal}, save it once without making it the primary portal, and stop when the portals are listed';
const REMOVE_PORTAL = 'close whatever is open without saving; open "My Organization" from the left navigation and find its list of portals; if the portal {portal} is listed, delete that portal and no other, confirming once if asked; stop when the portals are listed';
const OPEN_BRANDING = 'close whatever is open without saving, discarding changes if asked; open "My Organization" from the left navigation and its "Branding" tab, and stop when it has loaded; change nothing';
const READ_CUSTOM_URL = 'on the Branding tab: the organization\'s Custom URL (empty when none is set) and its "Default address", each exactly as written';
const CUSTOM_URL = z.object({ customUrl: z.string(), defaultAddress: z.string() });
const REMOVE_CUSTOM_URL = 'close whatever is open without saving, discarding changes if asked; open "My Organization" from the left navigation and its "Branding" tab; if its Custom URL is {host}, remove that Custom URL, confirming once if asked, and change nothing else; stop when the Branding tab is shown';
/** BEH-OM-22 "proved by a CNAME record only": every kind of DNS record the screen asks for to prove `what`. */
const RECORD_KINDS = (what: string) => `the type of every DNS record the screen asks to be created to prove ${what} (such as CNAME, TXT or A), each exactly as written`;
const DOMAIN_STATUS = z.object({ domains: z.array(z.object({ domain: z.string(), status: z.string(), failed: z.boolean() })) });
const REMOVE_LABELLED = 'close whatever is open without saving, open "My Organization" from the left navigation, its "Settings" tab and its "Authentication" section; if an SSO connection labelled {label} is there, delete that connection and no other, confirming once if asked; stop when the Authentication section is shown';

/**
 * The direct customer's own organization, changed for a while (DIRECT_OWN_CONTEXT): each test is `alone`, and puts
 * back what it changed. Require SSO is never switched on here (the user's rule, 2 Dec 2026: the suite's admin signs
 * in to this organization, and a direct tenant has no other).
 */
describe('A direct customer\'s own setup, changed for a while', { session: ADMIN_SESSION, agentContext: DIRECT_OWN_CONTEXT }, () => {
  // BEH-OM-18 "Lowering the limit ends the oldest sessions of people above it", on a direct customer's own
  // organization, never below the limit in force (L): the limit is raised to L + 1 and saved; a test inbox made a
  // person of the organization signs in L + 1 times, more than a minute apart so that each session's start tells it
  // from the others, each in a cleared browser that leaves its session open; then the limit is set back to L, and the
  // person's sessions are read: the oldest has ended and the L newer ones stay. Setting it back to the value in force
  // ends only sessions opened above it while it was raised. The suite's admin opens none meanwhile (adminSignIn brings
  // back the saved login, which opens no session), and their session count is read in code before the limit is set
  // back, so that it never ends one of theirs: if they hold more than L, the test fails and the limit is left raised,
  // with that said. `alone`: the policy is the whole tenant's.
  test('on a direct customer, lowering the concurrent session limit ends the oldest sessions of a person above it', { tags: [ALONE, 'BEH-OM-18', 'P1'], timeout: 40 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = address('direct-limit-person');
    const admin = tenantEnv('APP_ADMIN_EMAIL') ?? '';
    expect(admin, 'the suite admin\'s email, to read their sessions').not.toBe('');
    const adminSessions = async () => (await sessionsOf(agent, admin)).length;
    await openPage(fx, '/');
    await agent.act(OPEN_SETTINGS);
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const ranges = await agent.extract(RANGES_SHOWN, { schema: RANGES });
    if (before.limit + 1 > ranges.limit.max) throw new Error(`the concurrent session limit (${before.limit}) is at the top of its range (${ranges.limit.max}): it cannot be raised, and this test never lowers it below the value in force`);
    expect(await adminSessions(), `the suite's admin holds no more sessions than the limit in force (${before.limit})`).toBeLessThanOrEqual(before.limit);
    const raised = before.limit + 1;
    await thenRemove(async () => {
      await agent.act(OPEN_SETTINGS);
      await agent.act(SAVE_LIMIT, { params: { limit: unique(String(raised)) } });
      await agent.act(RELOAD_SETTINGS);
      await pageLoaded(screen);
      expect(await policyShown(agent), 'the raised limit is saved, the timeout as it was').toEqual({ ...before, limit: raised });

      await agent.act(INVITE, { params: { email: unique(person) } });
      let last = 0;
      for (let i = 0; i < raised; i++) {
        if (i > 0) await waitPast(last, 61_000);
        await app.clearState();
        await signIn(fx, person);
        if (i === 0) await completeWelcome(fx, 'E2E', `limit-${id}`);
        last = Date.now();
      }
      await adminSignIn(fx);
      await openPage(fx, '/');
      const full = await sessionsOf(agent, person);
      expect(full, `one session per sign-in, up to the raised limit of ${raised}`).toHaveLength(raised);
      expect(new Set(full.map((s) => s.started)).size, `each session's start is its own: ${full.map((s) => s.started).join(' | ')}`).toBe(full.length);
      expect(await adminSessions(), 'the suite\'s admin opened no session while the limit was raised: setting it back ends none of theirs').toBeLessThanOrEqual(before.limit);

      await agent.act(OPEN_SETTINGS);
      await agent.act(SAVE_LIMIT, { params: { limit: unique(String(before.limit)) } });
      const after = await sessionsOf(agent, person);
      const newestFirst = full.map((s) => s.started).sort().reverse();
      expect(after.map((s) => s.started).sort().reverse(), 'the oldest session ended and the newer ones stay').toEqual(newestFirst.slice(0, before.limit));
    }, async () => {
      await openPage(fx, '/');
      await agent.act(OPEN_SETTINGS);
      if ((await policyShown(agent)).limit === before.limit) return;
      const held = await adminSessions();
      if (held > before.limit) throw new Error(`the concurrent session limit is left at ${raised}: the suite's admin holds ${held} sessions, and setting it back to ${before.limit} would end some of theirs`);
      await agent.act(OPEN_SETTINGS);
      await agent.act(SAVE_LIMIT, { params: { limit: unique(String(before.limit)) } });
    });
  });

  // BEH-OM-18 "A shorter timeout applies from each session's next check", on a direct customer's own organization,
  // never below the timeout in force (T): it is raised to T + 15 minutes and saved; a test inbox made a person of the
  // organization signs in under it, and that login is kept aside (keepLogin), working when brought back at once. The
  // timeout is set back to T and saved; the person's session then sits idle (no browser holds it) T minutes and one
  // more, counted from the save: time that must pass, and less than the T + 15 it started under, which code checks
  // when it is brought back. Its next check must end it. The suite's admin keeps working meanwhile (the console is
  // opened every minute), so the timeout in force ends no session of theirs. A timeout in force over two hours does
  // not fit the test's time, and the test then stops with that said before changing anything. `alone`: the policy is
  // the whole tenant's.
  test('on a direct customer, a shorter session timeout ends a session idle that long at its next check', { tags: [ALONE, 'BEH-OM-18', 'P1'], timeout: 150 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = address('direct-idle-person');
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await agent.act(OPEN_SETTINGS);
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const ranges = await agent.extract(RANGES_SHOWN, { schema: RANGES });
    const longer = before.timeout + 15;
    if (longer > minutes(ranges.timeout.max, ranges.timeout.unit)) throw new Error(`the session timeout (${before.timeout} minutes) is within 15 minutes of the top of its range: it cannot be raised, and this test never lowers it below the value in force`);
    if (before.timeout > 120) throw new Error(`the session timeout in force is ${before.timeout} minutes: the wait for it to pass does not fit this test's time`);
    await thenRemove(async () => {
      await agent.act(SAVE_TIMEOUT, { params: { timeout: unique(String(longer)) } });
      await agent.act(RELOAD_SETTINGS);
      await pageLoaded(screen);
      expect(await policyShown(agent), 'the longer timeout is saved').toEqual({ ...before, timeout: longer });

      await agent.act(INVITE, { params: { email: unique(person) } });
      await app.clearState();
      await signIn(fx, person);
      await completeWelcome(fx, 'E2E', `idle-${id}`);
      const kept = await keepLogin(fx);
      await bringBackLogin(fx, kept);
      expect((await currentOrganization(agent)).toLowerCase(), 'the kept login works when brought back at once').toBe(own.toLowerCase());
      const lastUse = Date.now();
      await app.clearState();

      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(OPEN_SETTINGS);
      await agent.act(SAVE_TIMEOUT, { params: { timeout: unique(String(before.timeout)) } });
      const savedAt = Date.now();
      await agent.act(RELOAD_SETTINGS);
      await pageLoaded(screen);
      expect(await policyShown(agent), 'the shorter timeout is saved').toEqual(before);
      await expect.poll(async () => {
        await openPage(fx, '/');
        return Date.now() - savedAt;
      }, { timeout: (before.timeout + 10) * 60_000, interval: 60_000, message: 'the session sits idle for the shorter timeout and a minute more, counted from the save' }).toBeGreaterThan((before.timeout + 1) * 60_000);

      expect(Date.now() - lastUse, 'the session is brought back before the longer timeout it started under would end it').toBeLessThan(longer * 60_000);
      await bringBackLogin(fx, kept);
      await expectNotSignedIn({ app, agent });
      await adminSignIn(fx);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(OPEN_SETTINGS);
      if ((await policyShown(agent)).timeout !== before.timeout) await agent.act(SAVE_TIMEOUT, { params: { timeout: unique(String(before.timeout)) } });
    });
  });


  // BEH-OM-19 on the direct organization: "No organization claims a person by domain (IAM)" and "Zero domains is valid
  // and means invite-only". The domain of the test inboxes is added for the test; a person of it whom nobody invited
  // tries to sign in and is neither let in nor listed among its people. The domain is then deleted, and the list,
  // empty as IAM's "with no allowed domains" test has it, is read with no error. "Means invite-only": with no allowed
  // domain, another test inbox nobody invited tries to sign in, and is neither let in nor listed.
  test('on a direct customer, an allowed domain places nobody, and an organization with no allowed domains is valid', { tags: [ALONE, 'BEH-OM-19', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const person = address('direct-placing');
    const domain = person.split('@')[1];
    const ADD = 'open "My Organization" from the left navigation, its "Settings" tab and its "Allowed domains" section, add the allowed domain {domain}, save it once, and stop when the allowed domains list it';
    await openPage(fx, '/');
    await thenRemove(async () => {
      await agent.act(ADD, { params: { domain: unique(domain) } });
      expect(await domainsShown(agent), 'the domain of the person is allowed').toContain(domain);
      await app.clearState();
      await app.open('/login');
      await tryToSignIn(agent, person);
      await expectNotSignedIn({ app, agent });
      await adminSignIn(fx);
      await openPage(fx, '/');
      expect(await peopleShown(agent, person), 'nobody is placed in the organization by domain').toEqual([]);

      await agent.act(REMOVE_DOMAIN, { params: { domain: unique(domain) } });
      await agent.act('open the "Overview" tab and stop when it has loaded');
      expect(await domainsShown(agent), 'no allowed domains').toEqual([]);
      await agent.assert('the allowed domains section shows no error and does not ask for a domain before the organization can be used');
      const uninvited = address('direct-zero-domains');
      await app.clearState();
      await app.open('/login');
      await tryToSignIn(agent, uninvited);
      await expectNotSignedIn({ app, agent });
      await adminSignIn(fx);
      await openPage(fx, '/');
      expect(await peopleShown(agent, uninvited), 'invite-only: nobody uninvited is in the organization').toEqual([]);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(REMOVE_DOMAIN, { params: { domain: unique(domain) } });
    });
  });

  // BEH-IEI-01 on the direct organization: a connection with made-up values, which no identity provider answers, is
  // tested ten times (each test fails), an eleventh within the hour is refused, it is not live, and the tenant's
  // sign-in screen, opened signed out, has no button for it. "Per organization": a second connection of the
  // organization, added then, is refused its first test within the hour. Both are deleted after. `alone`: the hour's ten tests. No
  // other test of this file presses "Test & activate" (SAVE_UNTESTED); if the screen says how many tests the hour still
  // allows, a number under what the loop needs fails here, before the loop, with that number. retries 0: a second
  // attempt within the hour would find the first attempt's tests used up, and fail for that.
  test('on a direct customer, a connection whose test fails is not live and puts no button on the sign-in screen, and an eleventh test within the hour is refused', { tags: [ALONE, 'BEH-IEI-01', 'P1'], retries: 0, timeout: 30 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const label = `${name('direct-failing')} SSO`;
    const clientId = randomUUID();
    const [secondLabel, secondId] = [`${name('direct-failing-2')} SSO`, randomUUID()];
    const RAN = z.object({ ran: z.boolean(), passed: z.boolean() });
    const RAN_SHOWN = 'whether the press just made ran a test of the connection (true when the screen shows that test\'s result, passed or failed; false when no test was run), and whether that test passed';
    const TEST = 'press "Test & activate" on the SSO connection {label} once, and stop when the screen shows what came of it; change nothing else';
    await openPage(fx, '/');
    await thenRemove(async () => {
      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      await agent.act('in the Authentication section, add an SSO connection for Microsoft Entra ID (OIDC) labelled {label}, with the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}, leaving every other setting as the form sets it. Save it once without testing it; if the form saves only through "Test & activate", press that once. Do not turn on "Require SSO". Stop when the Authentication section lists the connection', {
        params: { label: unique(label), issuer: unique(`https://${name('direct-failing')}.example.com`), clientId: unique(clientId), secret: unique(`${name('secret')}-${randomUUID()}`) },
      });
      const { tested } = await agent.extract('whether saving this connection ran a test of it: the screen showed a test result', { schema: z.object({ tested: z.boolean() }) });
      const { left } = await agent.extract('how many more connection tests the screen says this organization may still run this hour, as a number; null when it says nothing about it', { schema: z.object({ left: z.number().nullable() }) });
      const needed = tested ? 9 : 10;
      if (left !== null) expect(left, `the hour still allows the ${needed} tests this test runs (other tests used some within the hour)`).toBeGreaterThanOrEqual(needed);
      for (let runs = tested ? 1 : 0; runs < 10; runs++) {
        await agent.act(TEST, { params: { label: unique(label) } });
        expect(await agent.extract(RAN_SHOWN, { schema: RAN }), `test ${runs + 1} of 10 runs, and fails`).toEqual({ ran: true, passed: false });
      }
      await agent.act(TEST, { params: { label: unique(label) } });
      expect((await agent.extract(RAN_SHOWN, { schema: RAN })).ran, 'an eleventh test within the hour is not run').toBe(false);
      await agent.assert('the screen says the test was refused because of a limit on how many tests can be run in an hour');

      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      const { connections } = await agent.extract('every SSO connection listed in the Authentication section: its label, exactly as written, and whether it is live (serves sign-ins)', { schema: z.object({ connections: z.array(z.object({ label: z.string(), live: z.boolean() })) }) });
      expect(connections.filter((c) => c.label === label), 'the connection, not live').toEqual([{ label, live: false }]);
      await app.clearState(); // a person who is not signed in, in a browser of their own
      await app.open('/login');
      await agent.waitFor('the sign-in screen is shown');
      const { buttons } = await agent.extract('every button on the sign-in screen that starts a sign-in, from the top of the screen to the bottom, exactly as written', { schema: BUTTONS });
      expect(buttons, 'the sign-in screen was read').toContain('Email me a sign-in code');
      expect(buttons.filter((b) => b.includes(label)), 'no button for the failing connection').toEqual([]);

      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      await agent.act(`add an SSO connection for Microsoft Entra ID (OIDC) labelled {label}, with the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}, leaving every other setting as the form sets it. ${SAVE_UNTESTED}`, {
        params: { label: unique(secondLabel), issuer: unique(`https://${name('direct-failing-2')}.example.com`), clientId: unique(secondId), secret: unique(`${name('secret')}-${randomUUID()}`) },
      });
      expect(await clientIdsListed(agent), UNTESTED_SAVED).toContain(secondId);
      await agent.act(TEST, { params: { label: unique(secondLabel) } });
      expect((await agent.extract(RAN_SHOWN, { schema: RAN })).ran, 'the organization\'s other connection is not tested either: the ten are the organization\'s').toBe(false);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      for (const made of [clientId, secondId]) await agent.act(REMOVE_CONNECTION, { params: { clientId: unique(made) } });
    });
  });

  // BEH-IEI-04 on the direct organization: "An organization has up to three break-glass accounts, chosen from its own
  // active members" and "A break-glass member who is switched off … their place counts as empty and can be refilled".
  // Test inboxes are made its members (invited and signed in once); the admin fills the list up to three, a further
  // member is refused, one of the test's members is disabled, and the spare fills the place. "They sign in with an
  // email code through the break-glass link (IAM). A break-glass member who is switched off cannot sign in": the link
  // the Authentication section shows (as IAM's emergency tests read it, with Require SSO off) is opened signed out; the
  // disabled member is refused there, and the spare, listed and active, signs in. Accounts the list held before are
  // left as they are; the test's own are removed after. Require SSO stays off (coverage.ts). "Chosen from its own
  // active members": one more member, disabled first, is tried while the list has a place, and the list is read
  // unchanged.
  test('on a direct customer, the break-glass list holds up to three active members, and the place of one switched off is refilled', { tags: [ALONE, 'BEH-IEI-04', 'P1'], timeout: 45 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const ACCOUNTS = z.object({ accounts: z.array(z.object({ name: z.string(), email: z.string() })) });
    const listed = async () => {
      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      const { accounts } = await agent.extract('every break-glass account the Authentication section lists: the person\'s name and email, each exactly as written (empty when one is not shown); an empty list when none is listed', { schema: ACCOUNTS });
      return accounts.map((a) => a.email.trim().toLowerCase() || a.name.trim()).sort();
    };
    const add = (email: string) => agent.act('in the Authentication section, add the member whose email is {email} as a break-glass account of this organization, choosing them among its members; confirm once if asked, and stop when the break-glass accounts are listed', { params: { email: unique(email) } });
    await openPage(fx, '/');
    const before = await listed();
    const room = 3 - before.length;
    expect(room, `the list has room for a test account: ${before.join(' | ')}`).toBeGreaterThan(0);
    const members = Array.from({ length: room + 1 }, (_, i) => address(`direct-bg-${i}`));
    const switchedOff = address('direct-bg-off');
    const DISABLE = 'open "Users" from the left navigation, search the list for {email}, disable this person, {email}, confirm the disable, and stop when the confirmation has closed';
    await thenRemove(async () => {
      for (const [i, email] of members.entries()) await directMember(fx, agent, email, `bg-${i}`);
      await directMember(fx, agent, switchedOff, 'bg-off');
      await agent.act(DISABLE, { params: { email: unique(switchedOff) } });
      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      await agent.act('in the Authentication section, try to add the person whose email is {email} as a break-glass account, if the section lets you; confirm once if asked, and stop at whatever the screen shows next', { params: { email: unique(switchedOff) } });
      expect(await listed(), 'a member switched off is not taken as a break-glass account').toEqual(before);
      const [first, ...rest] = members.slice(0, room);
      const spare = members[room];
      for (const email of [first, ...rest]) await add(email);
      const full = [...before, first, ...rest].sort();
      expect(await listed(), 'three accounts').toEqual(full);

      await agent.act('in the Authentication section, try to add the member whose email is {email} as a break-glass account, if the section lets you; confirm once if asked, and stop at whatever the screen shows next', { params: { email: unique(spare) } });
      expect(await listed(), 'no fourth account').toEqual(full);

      await agent.act(DISABLE, { params: { email: unique(first) } });
      await add(spare);
      expect((await listed()).filter((e) => e !== first), 'the place of the member switched off counts as empty, and is refilled').toEqual([...before, ...rest, spare].sort());

      const link = await breakGlassLink(agent);
      await app.clearState();
      await app.open(link);
      await tryToSignIn(agent, first);
      await expectNotSignedIn({ app, agent });
      await app.clearState();
      await app.open(link);
      await signInWithCode(agent, spare);
      expect((await agent.extract(CONSOLE_OPEN, { schema: OPEN })).open, 'an active break-glass member signs in through the link with an email code').toBe(true);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      await agent.act('in the Authentication section, remove the break-glass account of every person whose email is one of {emails}, and no other account, confirming once each if asked; stop when the break-glass accounts are listed', { params: { emails: unique([...members, switchedOff].join(', ')) } });
      expect(await listed(), 'the list is as it was').toEqual(before);
    });
  });

  // BEH-IEI-05 on the direct organization: "Each organization has one SCIM connection. Its credential is issued on
  // Finish and shown in full once, and SCIM is Active at once, with no test. Rotation …, at most 5 times an hour.
  // Revoking … the admin is told how many are no longer removed automatically." The organization must have no SCIM of
  // its own (one would be replaced); the test sets SCIM up from Okta, rotates it five times and a sixth, and revokes it,
  // nobody provisioned (a count of 0). Pushes need a SCIM client (coverage.ts). BEH-IEI-05 gives the status, "Active";
  // SIT-IEI-03's "No push yet" is a client's story, read on the MSP. "One SCIM connection": the section's connections
  // counted, and whether it offers another, read in code. BEH-OM-25: the setup, a provisioning setup change, writes one
  // audit entry by the admin. retries 0: a second attempt within the hour would find the first attempt's five rotations
  // used up, and fail for that.
  test('on a direct customer, SCIM set up from Okta is Active at once and shows its credential once, is rotated at most five times an hour, and its revoke says how many people are no longer removed automatically', { tags: [ALONE, 'BEH-IEI-05', 'BEH-OM-25', 'P1'], retries: 0, timeout: 40 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const STATE = z.object({ status: z.string() });
    const STATE_SHOWN = 'in the SCIM provisioning section: SCIM\'s status, exactly as written';
    const CREDENTIAL = 'the SCIM credential (token or secret) the section shows now, in full and exactly as written, and whether the press just made issued a new one';
    const COUNT_SAID = 'the number of people the screen says are no longer removed automatically, as a number; null when the screen states no such number';
    const section = () => agent.act(OPEN_AUTHENTICATION, { params: { section: 'SCIM provisioning' } });
    await openPage(fx, '/');
    await section();
    expect((await agent.extract(STATE_SHOWN, { schema: STATE })).status, 'the organization has no SCIM of its own to keep').not.toBe('Active');
    await thenRemove(async () => {
      let issued = { baseUrl: '', credential: '' };
      const added = await entriesOf(agent, async () => {
        await section();
        await agent.act('in the SCIM provisioning section, start setting SCIM up, pick Okta as the identity provider, and stop when the Base URL and the credential to copy are shown; do not press "Finish" yet');
        issued = await agent.extract('the Base URL and the credential (token or secret) this step shows to copy, each in full, exactly as written', { schema: z.object({ baseUrl: z.string(), credential: z.string() }) });
        expect(issued.baseUrl, 'a Base URL to copy').not.toBe('');
        expect(issued.credential, 'a credential to copy').not.toBe('');
        await agent.act('press "Finish" once, close whatever dialog or confirmation is left open, and stop when the SCIM provisioning section shows SCIM\'s state');
        expect((await agent.extract(STATE_SHOWN, { schema: STATE })).status, 'Active at once, with no test').toBe('Active');
        expect(await agent.extract('the number of SCIM connections the SCIM provisioning section lists, as a number; and whether it offers a control to add or set up another SCIM connection beside the one there', { schema: z.object({ count: z.number(), addOffered: z.boolean() }) }), 'one SCIM connection, and no way to add another').toEqual({ count: 1, addOffered: false });
      });
      expect(added, `the SCIM setup writes one audit entry: ${whatOf(added)}`).toHaveLength(1);
      expect(whatOf(added), 'what: SCIM').toMatch(/scim|provisioning/i);

      await section();
      await agent.act('if the SCIM provisioning section offers to show or reveal the credential, choose that once; change nothing, and stop');
      const { items } = await agent.extract('every value the SCIM provisioning section shows: each URL, token, secret, key or credential, in full and exactly as written, masked ones as they are shown', { schema: ITEMS });
      expect(items.filter((t) => t.includes(issued.credential)), 'the credential is not shown again').toEqual([]);

      const credentials = [issued.credential];
      const rotate = async (i: number) => {
        await section();
        await agent.act('rotate the SCIM credential once, confirming once if asked, and stop when the section answers; copy nothing');
        const read = await agent.extract(CREDENTIAL, { schema: z.object({ credential: z.string(), issued: z.boolean() }) });
        expect(read.issued, `rotation ${i} of 5 issues a new credential`).toBe(true);
        expect(credentials, `rotation ${i} gives a credential not seen before`).not.toContain(read.credential);
        credentials.push(read.credential);
      };
      // BEH-OM-25 "every … provisioning setup change writes one … audit entry": the first rotation, counted.
      const rotated = await entriesOf(agent, () => rotate(1));
      expect(rotated, `the rotation writes one audit entry: ${whatOf(rotated)}`).toHaveLength(1);
      expect(whatOf(rotated), 'what: the SCIM credential').toMatch(/scim|provisioning|credential|token|rotat/i);
      for (let i = 2; i <= 5; i++) await rotate(i);
      await agent.act('try to rotate the SCIM credential once more, if the section lets you, confirming once if asked; stop at whatever the section shows next, and copy nothing');
      expect((await agent.extract(CREDENTIAL, { schema: z.object({ credential: z.string(), issued: z.boolean() }) })).issued, 'a sixth rotation within the hour issues none').toBe(false);

      const said: { asked: number | null; done: number | null } = { asked: null, done: null };
      const revoked = await entriesOf(agent, async () => {
        await section();
        await agent.act('start revoking SCIM provisioning for this organization, and stop at the first screen that asks to confirm the revoke or says that it is done; do not confirm yet');
        said.asked = (await agent.extract(COUNT_SAID, { schema: z.object({ count: z.number().nullable() }) })).count;
        await agent.act('confirm the revoke once if it is still asked for, and stop when the screen says that it is done');
        said.done = (await agent.extract(COUNT_SAID, { schema: z.object({ count: z.number().nullable() }) })).count;
      });
      expect(revoked, `the revoke writes one audit entry: ${whatOf(revoked)}`).toHaveLength(1);
      expect(whatOf(revoked), 'what: SCIM revoked').toMatch(/scim|provisioning|revok/i);
      const stated = [said.asked, said.done].filter((c): c is number => c !== null);
      expect(stated.length, 'the screen says how many people are no longer removed automatically').toBeGreaterThan(0);
      expect([...new Set(stated)], 'nobody was provisioned').toEqual([0]);
    }, async () => {
      await section();
      if ((await agent.extract(STATE_SHOWN, { schema: STATE })).status === 'Active') {
        await agent.act('revoke SCIM provisioning for this organization, confirming once if asked, and stop when the screen says that it is done');
      }
    });
  });

  // BEH-OM-20 "At most one site is the headquarters" on the direct organization: two sites of the test's own are made
  // the headquarters in turn, each time the only one; then the headquarters the organization had before (if any) is
  // made the headquarters again, and the test's sites are deleted.
  test('on a direct customer, at most one site is the headquarters: a new headquarters takes the mark from the old one', { tags: [ALONE, 'BEH-OM-20', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const [first, second] = [name('direct-hq-a'), name('direct-hq-b')];
    const headquarters = async () => (await agent.extract(HEADQUARTERS, { schema: SITES })).sites.filter((x) => x.headquarters).map((x) => x.name);
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_MY_ORGANIZATION);
    await agent.act('open the "Sites & Departments" tab and stop when its sites have loaded; change nothing');
    await pageLoaded(screen);
    const before = await headquarters();
    expect(before.length, 'at most one headquarters before').toBeLessThanOrEqual(1);
    await thenRemove(async () => {
      await agent.act('add a site named {a}, save it once, then a site named {b}, save it once, and stop when the sites list both', { params: { a: unique(first), b: unique(second) } });
      await agent.act(MAKE_HQ, { params: { site: unique(first) } });
      expect(await headquarters(), 'the first test site alone holds it').toEqual([first]);
      await agent.act(MAKE_HQ, { params: { site: unique(second) } });
      expect(await headquarters(), 'the new headquarters alone holds it, at once').toEqual([second]);
    }, async () => {
      await agent.act(OPEN_MY_ORGANIZATION);
      await agent.act('open the "Sites & Departments" tab and stop when its sites have loaded; change nothing');
      if (before.length) await agent.act(MAKE_HQ, { params: { site: unique(before[0]) } });
      for (const site of [first, second]) await agent.act(REMOVE_SITE, { params: { site: unique(site) } });
      expect(await headquarters(), 'the headquarters is as it was').toEqual(before);
    });
  });

  // BEH-OM-22 "Each organization has one primary portal, which cannot be deleted", on the direct organization: a
  // portal of the test's own is added and made primary, and its delete is tried: it must stay. The portal that was
  // primary before is then made primary again, and the test's portal deleted. Only the test's portal is ever offered
  // for deletion, so a wrong delete cannot take the organization's own portal.
  test('on a direct customer, a primary portal cannot be deleted', { tags: [ALONE, 'BEH-OM-22', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const portal = name('direct-portal');
    const portals = async () => (await agent.extract('every portal of this organization: its name, and whether it is the primary portal, each exactly as written', { schema: PORTALS })).portals;
    await openPage({ app, browser, screen }, '/');
    await agent.act(PORTAL_LIST);
    const [old] = (await portals()).filter((p) => p.primary);
    expect(old, 'a primary portal before').toBeDefined();
    await thenRemove(async () => {
      await agent.act('add a portal named {portal}, save it once, make it the primary portal, confirming once if asked, and stop when the portals are listed', { params: { portal: unique(portal) } });
      expect((await portals()).filter((p) => p.primary).map((p) => p.name), 'the test\'s portal is primary').toEqual([portal]);
      await agent.act('try to delete the portal {portal}, confirming once if asked, and stop at whatever the screen shows next', { params: { portal: unique(portal) } });
      await agent.act(PORTAL_LIST);
      expect((await portals()).filter((p) => p.primary).map((p) => p.name), 'the primary portal is not deleted').toEqual([portal]);
    }, async () => {
      await agent.act(PORTAL_LIST);
      await agent.act('if the portal {old} is not the primary portal, make it the primary portal, confirming once if asked; then, if the portal {portal} is listed, delete that portal and no other, confirming once if asked; stop when the portals are listed', { params: { old: unique(old.name), portal: unique(portal) } });
      expect((await portals()).filter((p) => p.primary).map((p) => p.name), 'the primary portal is as it was').toEqual([old.name]);
    });
  });

  // BEH-OM-25 on the direct organization: "Every create … writes one lasting audit entry" for a site's add, and
  // "viewing is not" recorded: the log is read twice more (entriesOf with no change between), and the reads write no
  // new entry. Both counts are of the admin's new entries, read before and after. `alone`,
  // as this module's sites import and IAM's tests add sites here as the same admin, and an audit row names no record
  // (1 Dec 2026, MSP: "Role-created · Role").
  test('on a direct customer, adding a site writes one audit entry, and opening the audit log writes none', { tags: [ALONE, 'BEH-OM-25', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const site = name('direct-audit-site');
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      const added = await entriesOf(agent, async () => {
        await agent.act(OPEN_MY_ORGANIZATION);
        await agent.act('open the "Sites & Departments" tab, add a site named {site}, save it once, and stop when the sites list it', { params: { site: unique(site) } });
      });
      expect(added, `the site's add writes one audit entry: ${whatOf(added)}`).toHaveLength(1);
      expect(whatOf(added), 'what: the site').toMatch(/site/i);
      const viewed = await entriesOf(agent, async () => {});
      expect(viewed, `opening and closing the audit log writes no entry: ${whatOf(viewed)}`).toEqual([]);
    }, () => agent.act(REMOVE_SITE, { params: { site: unique(site) } }));
  });

  // BEH-OM-22 "a portal's own domain is proved by a CNAME record only … One portal's failed domain never affects
  // another", on the direct organization: a portal of the test's own (never primary) is given an own domain under
  // example.com, whose DNS nobody sets. The kinds of record the screen asks for are read; its verification is pressed
  // and read as failed; then every other portal is read as it was, the test's portal keeps its default address, and
  // each other portal opened at its address is working. The test's portal is deleted after.
  test('on a direct customer, a portal\'s own domain is proved by a CNAME record only, and its failed verification leaves every other portal as it was', { tags: [ALONE, 'BEH-OM-22', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const portal = name('direct-portal-domain');
    const host = `${name('direct-pd')}.example.com`;
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(PORTAL_LIST);
      await agent.act(ADD_PORTAL, { params: { portal: unique(portal) } });
      const before = await portalsShown(agent);
      expect(before.map((p) => p.name), 'the test\'s portal and another').toContain(portal);
      expect(before.length, 'and at least one other portal').toBeGreaterThan(1);

      await agent.act('set {host} as the own domain of the portal {portal}, save it once, and stop when the screen gives the DNS record to create for it; verify nothing yet', { params: { host: unique(host), portal: unique(portal) } });
      expect((await agent.extract(RECORD_KINDS('this portal\'s own domain'), { schema: ITEMS })).items, 'a CNAME record, and no other kind').toEqual(['CNAME']);
      await agent.act('press "Verify" once for the own domain {host}, and stop when the screen shows the result of that verification', { params: { host: unique(host) } });
      const { domains } = await agent.extract('every portal domain whose verification status the screen shows: the domain, its status exactly as written, and whether that status says the verification failed', { schema: DOMAIN_STATUS });
      const status = domains.find((d) => d.domain.replace(/^https?:\/\//, '') === host);
      expect(status, `a verification status is shown for ${host}: ${JSON.stringify(domains)}`).toBeDefined();
      expect(status!.failed, `the verification of ${host} failed: ${status!.status}`).toBe(true);

      await agent.act(PORTAL_LIST);
      const after = await portalsShown(agent);
      expect(after.filter((p) => p.name !== portal), 'every other portal keeps its address and primary mark').toEqual(before.filter((p) => p.name !== portal));
      expect(after.find((p) => p.name === portal)?.address, 'the test\'s portal keeps its default address').toBe(before.find((p) => p.name === portal)?.address);
      for (const other of after.filter((p) => p.name !== portal)) {
        await app.open(webAddress(other.address));
        await agent.assert('this page is a portal working as normal: not an error page and not a page saying the portal is paused or unavailable', { vision: true });
      }
      await openPage({ app, browser, screen }, '/');
    }, () => agent.act(REMOVE_PORTAL, { params: { portal: unique(portal) } }));
  });

  // BEH-OM-22 "A Custom URL … is proved by a CNAME record only. Until it is verified with a valid certificate, the
  // portal keeps its default address over HTTPS", on the direct organization, which must have no Custom URL of its own
  // (the test never replaces one): a host under example.com, whose DNS nobody sets, is saved as its Custom URL; the
  // kinds of record asked for are read, Verify is pressed, and it is read not verified, the default address unchanged
  // and served over HTTPS. The Custom URL is removed after.
  test('on a direct customer, a Custom URL is proved by a CNAME record only, and until verified the portal keeps its default address over HTTPS', { tags: [ALONE, 'BEH-OM-22', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const host = `${name('direct-cu')}.example.com`;
    await openPage({ app, browser, screen }, '/');
    await agent.act(OPEN_BRANDING);
    await pageLoaded(screen);
    const before = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });
    expect(before.customUrl, 'the organization has no Custom URL of its own, which this test would replace').toBe('');
    await thenRemove(async () => {
      await agent.act('press "Use your own domain", enter {host} as the Custom URL and save it once, and stop when the screen gives the DNS record to create for it', { params: { host: unique(host) } });
      expect((await agent.extract(RECORD_KINDS('this Custom URL'), { schema: ITEMS })).items, 'a CNAME record, and no other kind').toEqual(['CNAME']);
      await agent.act('press "Verify" once for the Custom URL, and stop at whatever the screen shows next');
      await agent.act(OPEN_BRANDING);
      await pageLoaded(screen);
      const after = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });
      expect(after.customUrl.replace(/^https?:\/\//, ''), 'the Custom URL is kept').toBe(host);
      expect(after.defaultAddress, 'the default address is unchanged').toBe(before.defaultAddress);
      expect((await agent.extract('whether the screen says the Custom URL is verified', { schema: z.object({ verified: z.boolean() }) })).verified, 'with no CNAME record, the Custom URL is not verified').toBe(false);
      await app.open(webAddress(after.defaultAddress));
      await pageLoaded(screen);
      expect(await browser.url(), 'the default address is served over HTTPS').toMatch(/^https:\/\//);
      await agent.assert('this page is a portal working as normal: not an error page and not a warning about the connection or its certificate', { vision: true });
      await openPage({ app, browser, screen }, '/');
    }, () => agent.act(REMOVE_CUSTOM_URL, { params: { host: unique(host) } }));
  });

  // BEH-OM-23 "… and so is a Motadata host. … nobody uploads one", a portal's own domain on the direct organization:
  // on a portal of the test's own, a random host under motadata.com is entered as its own domain; the form is read for
  // a certificate upload while open, the host is tried once and must be refused, and the portals are read as they
  // were. The test's portal is deleted after.
  test('on a direct customer, a Motadata host is refused as a portal\'s own domain, and no certificate is uploaded', { tags: [ALONE, 'BEH-OM-23', 'P0'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const portal = name('direct-motadata-portal');
    const host = `pd${Math.random().toString(36).slice(2, 10)}.motadata.com`;
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(PORTAL_LIST);
      await agent.act(ADD_PORTAL, { params: { portal: unique(portal) } });
      const before = await portalsShown(agent);
      expect(before.map((p) => p.name), 'the test\'s portal is listed').toContain(portal);
      await agent.act('start setting {host} as the own domain of the portal {portal}: enter it in the form for the portal\'s own domain, and stop; save and verify nothing yet', { params: { host: unique(host), portal: unique(portal) } });
      expect(await noCertificateUpload(agent, 'the form for the portal\'s own domain now open'), 'nobody uploads a certificate').toEqual([]);
      await agent.act('press save or verify once in the form for the portal\'s own domain, and stop at whatever the screen shows next');
      await agent.assert('the hostname {host} is refused as the portal\'s domain', { params: { host: unique(host) } });
      await agent.act(PORTAL_LIST);
      expect(await portalsShown(agent), 'the portals keep their addresses').toEqual(before);
    }, () => agent.act(REMOVE_PORTAL, { params: { portal: unique(portal) } }));
  });

  // BEH-IEI-02 "A connection's protocol and the values the admin copies into the identity provider never change once
  // set. Imported values are shown for review", on the direct organization, as on the MSP's client (sign-in-setup):
  // an Okta SAML connection is started and its values to copy read; a metadata file the test writes is uploaded and
  // what the form fills in compared with the file; it is labelled and saved untested; reopened, the values to copy are
  // the same. Then a later file and a new label are saved, and a change of protocol to OIDC is tried: reopened, the
  // later file's values are shown, the values to copy are the same and the protocol is still SAML. Deleted after.
  test('on a direct customer, a SAML connection\'s imported values are shown for review, and its protocol and the values to copy never change', { tags: [ALONE, 'BEH-IEI-02', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const [first, later] = [metadataFile(name('direct-idp-1'), CERT_1), metadataFile(name('direct-idp-2'), CERT_2)];
    const [label, renamed] = [`${name('direct-saml')} SSO`, `${name('direct-saml')} SSO 2`];
    const OPEN_SAML = 'close whatever is open without saving, open "My Organization" from the left navigation, its "Settings" tab and its "Authentication" section, open the SSO connection {label} to see its details, and stop when they are shown; change nothing';
    const PROTOCOL = 'this connection\'s protocol, exactly as written';
    const REVIEWED = 'in this connection\'s details: the identity provider\'s entity ID (its issuer), its single sign-on URL, and its signing certificate as the connection shows it (its fingerprint, its subject, or the certificate itself), each exactly as written';
    await openPage({ app, browser, screen }, '/');
    await thenRemove(async () => {
      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      await agent.act(START_SAML);
      const { values: toCopy } = await agent.extract(TO_COPY_SHOWN, { schema: TO_COPY });
      expect(toCopy.length, 'values to copy are given').toBeGreaterThan(0);
      expect(toCopy.filter((v) => v.value.trim() === ''), 'each value to copy is given').toEqual([]);
      await agent.act(UPLOAD, { params: { file: unique(first.file) } });
      const filled = await agent.extract(FILLED_SHOWN, { schema: FILLED });
      expect({ entityId: filled.entityId, ssoUrl: filled.ssoUrl }, 'the imported entity ID and URL, shown for review').toEqual({ entityId: first.entityId, ssoUrl: first.ssoUrl });
      expect(isCertificate(filled.certificate, CERT_1), `the imported certificate, shown for review: ${filled.certificate}`).toBe(true);
      await agent.act(`label the connection {label}, leave every other setting as the form sets it. ${SAVE_UNTESTED}`, { params: { label: unique(label) } });

      await agent.act(OPEN_SAML, { params: { label: unique(label) } });
      expect((await agent.extract(PROTOCOL, { schema: z.object({ protocol: z.string() }) })).protocol, 'SAML').toBe('SAML');
      expect((await agent.extract(TO_COPY_SHOWN, { schema: TO_COPY })).values, 'the values to copy, once saved').toEqual(toCopy);

      await agent.act(`edit this SSO connection: upload into it the metadata file whose path, exactly as given, is {file}, change its label to {renamed}, leave everything else as it is. ${SAVE_UNTESTED}`, { params: { file: unique(later.file), renamed: unique(renamed) } });
      await agent.act(OPEN_SAML, { params: { label: unique(renamed) } });
      const refilled = await agent.extract(REVIEWED, { schema: FILLED });
      expect({ entityId: refilled.entityId, ssoUrl: refilled.ssoUrl }, 'the later file was taken').toEqual({ entityId: later.entityId, ssoUrl: later.ssoUrl });
      expect(isCertificate(refilled.certificate, CERT_2), `the later file's certificate: ${refilled.certificate}`).toBe(true);
      expect((await agent.extract(TO_COPY_SHOWN, { schema: TO_COPY })).values, 'the values to copy are unchanged after a later file and label').toEqual(toCopy);

      await agent.act(`try to change this connection's protocol to OIDC. If the form then lets the connection be saved: ${SAVE_UNTESTED}. Otherwise close it without saving, and stop when the Authentication section is shown`);
      await agent.act(OPEN_SAML, { params: { label: unique(renamed) } });
      expect((await agent.extract(PROTOCOL, { schema: z.object({ protocol: z.string() }) })).protocol, 'the protocol never changes').toBe('SAML');
      expect((await agent.extract(TO_COPY_SHOWN, { schema: TO_COPY })).values, 'nor the values to copy').toEqual(toCopy);
    }, async () => {
      for (const named of [label, renamed]) await agent.act(REMOVE_LABELLED, { params: { label: unique(named) } });
    });
  });
});

/** DIRECT_OWN_CONTEXT, and a role of the test's own given to a person of the test's own: BEH-OM-08's reader. */
const DIRECT_READER_CONTEXT = `${DIRECT_OWN_CONTEXT} You may also create a role whose name starts with "${ORGANISATION_PREFIX}-" and give it to a person whose email starts with "${ORGANISATION_PREFIX}-".`;
/** A control that would change an SSO connection, Require SSO or the break-glass list. */
const SIGN_IN_CHANGE = /\badd\b|edit|delete|remove|test|activate|require|enable|disable|turn on|turn off/i;
/** A control that would set SCIM up or change it. */
const SCIM_CHANGE = /set ?up|configure|connect|finish|generate|rotate|revoke|enable|turn on|edit|delete|remove/i;

describe('A direct customer\'s reader of sign-in and provisioning', { session: ADMIN_SESSION, agentContext: DIRECT_READER_CONTEXT }, () => {
  // BEH-OM-08 "Only an admin allowed to manage an organization's sign-in or provisioning changes its SSO, Require SSO,
  // break-glass list or SCIM; anyone else at most reads", on a direct customer (brief "Points to note": a direct
  // organization's sign-in and provisioning use the same permissions). A person of the test's own holds only a role
  // made to read organizations and their settings, checked in code before it is saved and on their Roles tab after.
  // So that there is something to change, the admin adds an SSO connection with made-up values (saved untested, never
  // live), that person as a break-glass account, and SCIM from Okta if the organization has none. The person signs in
  // and reads the Authentication and SCIM provisioning sections: what is there is shown, and no button, switch or row
  // menu that can be used would change it (disabled ones only inform). `alone`: the organization's own sign-in setup
  // is changed for a while (the user's rule, 2 Dec 2026), and put back after.
  test('on a direct customer, a person not allowed to manage sign-in or provisioning reads the Authentication and SCIM provisioning sections with nothing to change', { tags: [ALONE, 'BEH-OM-08', 'P0'], timeout: 35 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const reader = address('direct-reader');
    const role = name('direct-reader-role');
    const clientId = randomUUID();
    const breakGlass = () => namesShown(agent, 'the email of every break-glass account the Authentication section lists');
    const SCIM_STATE = 'in the SCIM provisioning section: SCIM\'s status, exactly as written';
    let scimMine = false;
    await openPage(fx, '/');
    await thenRemove(async () => {
      await directMember(fx, agent, reader, `direct-reader-${id}`);
      await agent.act(LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step, ' + READER_PERMISSIONS + '. Stop on the permissions step with them ticked; do not save yet', {
        params: { role: unique(role), description: ROLE_DESCRIPTION },
      });
      const { items: ticked } = await agent.extract('every permission ticked on this permissions step, exactly as written', { schema: ITEMS });
      expectReader(ticked);
      await agent.act('press "Save role" once and stop when the role has been saved');
      await agent.act(GIVE_ROLE, { params: { email: unique(reader), role: unique(role) } });
      expect(await namesShown(agent, 'the name of every role listed on the person\'s "Roles" tab now shown'), 'the reader holds this role and no other').toEqual([role]);

      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      await agent.act(`add an SSO connection for Microsoft Entra ID (OIDC) with the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}, leaving every other setting as the form sets it. ${SAVE_UNTESTED}`, {
        params: { issuer: unique(`https://login.microsoftonline.com/${randomUUID()}/v2.0`), clientId: unique(clientId), secret: unique(`${name('secret')}-${randomUUID()}`) },
      });
      expect(await clientIdsListed(agent), UNTESTED_SAVED).toContain(clientId);
      expect((await breakGlass()).length, 'the break-glass list has room for the reader').toBeLessThan(3);
      await agent.act('in the Authentication section, add the member whose email is {email} as a break-glass account of this organization, choosing them among its members; confirm once if asked, and stop when the break-glass accounts are listed', { params: { email: unique(reader) } });
      expect((await breakGlass()).map((e) => e.toLowerCase()), 'the reader is a break-glass account').toContain(reader.toLowerCase());
      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'SCIM provisioning' } });
      if ((await agent.extract(SCIM_STATE, { schema: STATUS })).status !== 'Active') {
        scimMine = true;
        await agent.act('in the SCIM provisioning section, start setting SCIM up, pick Okta as the identity provider, press "Finish" once, close whatever dialog or confirmation is left open, and stop when the section shows SCIM\'s state');
      }
      const scimSet = (await agent.extract(SCIM_STATE, { schema: STATUS })).status;
      expect(scimSet, 'SCIM is Active').toBe('Active');

      await app.clearState();
      await signIn(fx, reader);
      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      await pageLoaded(screen);
      expect(await clientIdsListed(agent), 'the reader reads the connection').toContain(clientId);
      expect((await breakGlass()).map((e) => e.toLowerCase()), 'the reader reads the break-glass list').toContain(reader.toLowerCase());
      const controls = await agent.extract('in the Authentication section, only the controls that can be used now, not disabled ones: every button, exactly as written, those on a connection\'s or a break-glass account\'s row included; every on/off switch, by the label or the connection it belongs to; and every menu button on a connection\'s or a break-glass account\'s row, by the connection or the account it belongs to; an empty list for each kind there is none of', {
        schema: z.object({ buttons: z.array(z.string()), switches: z.array(z.string()), menus: z.array(z.string()) }),
      });
      expect(controls.buttons.filter((b) => SIGN_IN_CHANGE.test(b)), `no button that changes SSO, Require SSO or the break-glass list: ${controls.buttons.join(' | ')}`).toEqual([]);
      expect(controls.switches, 'no switch that can be turned').toEqual([]);
      expect(controls.menus, 'no row menu').toEqual([]);

      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'SCIM provisioning' } });
      await pageLoaded(screen);
      const scim = await agent.extract('in the SCIM provisioning section: SCIM\'s status, exactly as written; and, only those that can be used now and not disabled ones, every button, exactly as written, and every on/off switch, by its label; an empty list for each kind there is none of', {
        schema: z.object({ status: z.string(), buttons: z.array(z.string()), switches: z.array(z.string()) }),
      });
      expect(scim.status, 'the reader reads SCIM\'s status').toBe(scimSet);
      expect(scim.buttons.filter((b) => SCIM_CHANGE.test(b)), `no SCIM setup, rotate, revoke or other change: ${scim.buttons.join(' | ')}`).toEqual([]);
      expect(scim.switches, 'no SCIM switch that can be turned').toEqual([]);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(REMOVE_CONNECTION, { params: { clientId: unique(clientId) } });
      await agent.act(OPEN_AUTHENTICATION, { params: { section: 'Authentication' } });
      await agent.act('in the Authentication section, if {email} is listed as a break-glass account, remove that account and no other, confirming once if asked; stop when the break-glass accounts are listed', { params: { email: unique(reader) } });
      if (scimMine) {
        await agent.act(OPEN_AUTHENTICATION, { params: { section: 'SCIM provisioning' } });
        await agent.act('revoke SCIM provisioning for this organization, confirming once if asked, and stop when the screen says that it is done');
      }
    });
  });
});
