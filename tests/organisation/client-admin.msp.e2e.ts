import { randomUUID } from 'node:crypto';
import { expect, unique, type TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, completeWelcome, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, pageLoaded, shortDate, type Ctx } from '../app/ui.ts';
import { CREATE_PROFILE_OVER, GIVE_UNTIL, LEAVE, REVOKE_HOLDER, SWITCHER, SWITCHER_NAMES } from '../app/access.ts';
import {
  ADD_ACCOUNT, OPEN_OWN_TAB, READER_PERMISSIONS, expectReader, ORGANISATION_SESSION, REMOVE_ATTRIBUTE, ROLE_DESCRIPTION, SIGN_IN_CONTEXT, WRITE_NOTE, contactsShown, domainsShown, memberOf,
  menuItems, organisationNames, pageActions, peopleShown, signInAsClientAdmin, signInAtClient,
} from './organisation.ts';
import { INVITE, SET_POLICY, createFromEssentials, currentOrganization, inOrganization, minutes, openClient, policyShown } from '../app/organizations.ts';
import { tenantEnv } from '../../lib/tenant.ts';
import { thenRemove } from '../app/cleanup.ts';

/**
 * SIT-OM-14 "Acme runs its own side, and never sees another client" (CFG-OM-D), on the MSP tenant: a client's own
 * admin exists only under an MSP. Acme is read-only, so each test makes its own client to stand for it, and Sahil is
 * a test inbox made that client's admin with a role holding every permission its role builder offers, sign-in and
 * security policy among them (signInAsClientAdmin), then signed in. Kevin, the MSP technician without the sign-in
 * permission, is a test inbox invited into the MSP's own organization and given, until tomorrow, an access profile
 * over that client only, carrying a role made to read organizations and nothing else; the grant is revoked at the end.
 * Finserve Bank is a second client of the test's own, holding what BEH-OM-01 lists that a test can set on screen.
 * BEH-OM-02's other parts (a site, a department, a Custom URL, allowed domains with and without the permission, the
 * security policy the MSP cannot block) are here too; BEH-OM-08's "anyone else at most reads" is Kevin's test.
 *
 * Not run yet (2 Dec 2026): no trace shows a client's own admin's screens, so where an instruction names a control
 * the MSP admin's traces showed it (the Settings tab's sections, "Edit details", "Organization actions" → "View audit
 * log", the organization switcher's "Search organizations"); otherwise it says what the user wants. Every SSO
 * connection here holds made-up values and is saved without a test, so it is never live and changes nobody's sign-in;
 * Require SSO is never turned on. The MSP admin signs in again at the end of every test, whatever the checks found.
 */
const { id, name, address } = organisationNames();
type Agent = TestFixtures['agent'];
const TEXTS = z.object({ texts: z.array(z.string()) });
const ITEMS = z.object({ items: z.array(z.string()) });
const CONNECTIONS = z.object({ connections: z.array(z.object({ name: z.string(), jit: z.boolean() })) });
const CONNECTIONS_LISTED = 'every SSO connection listed in the Authentication section: its name, exactly as written, and whether JIT is on for it';
const DESCRIPTION = ROLE_DESCRIPTION;
/** A button of the SCIM provisioning section that would set SCIM up or change it. */
const SCIM_CHANGE = /set ?up|configure|connect|finish|generate|rotate|revoke|enable|turn on|edit|delete|remove/i;
/** A button of the Authentication section that would add, change, test, switch or remove a connection or a break-glass account. */
const SIGN_IN_CHANGE = /\badd\b|\bnew\b|create|edit|save|upload|delete|remove|test|activate|require|enable|disable|turn o(n|ff)|configure|\bconnect\b|rename/i;
const BREAK_GLASS_LISTED = 'the email of every break-glass account the Authentication section lists';
const OKTA_KEVIN = 'a client\'s own admin adds a "Contractor Okta" connection with JIT off; an MSP technician without the sign-in permission reads it with no Add, switch or menu, cannot change the security policy, and is offered no SCIM setup';

/** A made-up Okta connection named {connection}, JIT off, saved without a test: never live. On an open Settings tab. */
const ADD_OKTA = 'open the "Authentication" section of the Settings tab, add an SSO connection for Okta named {connection}, with the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}, and with JIT off. Save it once without testing it; if the form saves only through "Test & activate", press that once. Do not turn on "Require SSO". Stop when the Authentication section lists the connection';
const okta = () => ({ issuer: unique(`https://${id}-${randomUUID().slice(0, 8)}.okta.com`), clientId: unique(randomUUID()), secret: unique(`${name('secret')}-${randomUUID()}`) });

/**
 * The MSP admin makes the client `name(label)` from Essentials and makes Sahil its own admin, who is left signed in,
 * working in it. Returns the client, its Essentials contact, the MSP's own organization, Sahil's email, his slug, and
 * `list`: the address of the Client organizations list as the MSP admin's browser showed it, searched for the client.
 */
async function asSahil(fx: Ctx, agent: Agent, label: string) {
  const [client, contact, sahil] = [name(label), address(label), address(`${label}-sahil`)];
  await openPage(fx, '/');
  const own = await currentOrganization(agent);
  await createFromEssentials(agent, client, contact);
  const list = await fx.browser.url();
  const slug = await signInAsClientAdmin(fx, agent, { client, own, email: sahil, last: 'Sahil', role: `${client}-admin` });
  return { client, contact, own, sahil, slug, list };
}

/** A lifecycle action, as the brief names them (BEH-OM-11 to 16). */
const LIFECYCLE = /suspend|reactivat|offboard|schedul/i;
/** An MSP note or tags control, by its label. */
const NOTE_OR_TAGS = /msp note|\btags?\b/i;
const TABS = ['Overview', 'Details', 'Settings', 'Branding', 'Sites & Departments', 'Contacts'];

/** The MSP admin, signed in again on the console's first page: the end of every test here. */
async function backToAdmin(fx: Ctx): Promise<void> {
  await adminSignIn(fx);
  await openPage(fx, '/');
}

// SIGN_IN_CONTEXT: its tests add SSO connections and try SCIM on clients of their own (OKTA_KEVIN, OTHER_CLIENT).
describe('A client\'s own admin', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // Step 1, read after Sahil's second sign-in (the first one passes through the name page), and step 3's first
  // sentence with the watch-for "a lifecycle action reachable": every action his page header offers and the items of
  // every menu it has, whatever the menu is labelled; every label of each of his six tabs and the items of every menu
  // each tab has; and the Client organizations list's address (where the MSP's lifecycle actions are, in its row menus)
  // opened as him: whatever it shows him, no button and no menu offers a lifecycle action, an MSP note or tags.
  test('a client\'s own admin lands on their organization\'s page, not on a list, and is offered no Suspend, Offboard, MSP note or tags', {
    tags: ['SIT-OM-14', 'BEH-OM-02', 'P0'],
    timeout: 30 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    await thenRemove(async () => {
      const { client, sahil, slug, list } = await asSahil(fx, agent, 'lands');
      await signInAtClient(fx, agent, slug, sahil);
      await pageLoaded(screen);
      const landed = await agent.extract('the page now shown: the name of the organization whose own page it is, exactly as written (empty when it is not the page of one organization), and whether it is a list of organizations', {
        schema: z.object({ organization: z.string(), list: z.boolean() }),
      });
      expect(landed.organization.toLowerCase(), 'he lands on his organization\'s page').toBe(client.toLowerCase());
      expect(landed.list, 'not on a list').toBe(false);

      // The header's buttons and facts, and the items of every menu it offers, whatever that menu is labelled.
      const actions = [...await pageActions(agent, client), ...await menuItems(agent, 'this organization\'s page header')];
      expect(actions.filter((a) => LIFECYCLE.test(a)), 'no lifecycle action').toEqual([]);
      expect(actions.filter((a) => NOTE_OR_TAGS.test(a)), 'no MSP note or tags among the actions').toEqual([]);
      for (const tab of TABS) {
        await agent.act(OPEN_OWN_TAB, { params: { tab } });
        await pageLoaded(screen);
        const { texts } = await agent.extract(`every section heading, field label and button of this organization's page header and of its ${tab} tab, each exactly as written`, { schema: TEXTS });
        expect(texts.length, `the ${tab} tab was read`).toBeGreaterThan(0);
        const offered = [...texts, ...await menuItems(agent, `this organization's ${tab} tab (its rows, cards and sections included)`)];
        expect(offered.filter((t) => LIFECYCLE.test(t)), `no Suspend, Offboard or other lifecycle action on the ${tab} tab or in its menus`).toEqual([]);
        expect(offered.filter((t) => NOTE_OR_TAGS.test(t)), `no MSP note or tags on the ${tab} tab or in its menus`).toEqual([]);
      }

      // The list's address, opened as him: code reads which rows have a menu and opens each, so a menu the agent left
      // closed cannot pass as one with no lifecycle action.
      await app.open(list);
      await pageLoaded(screen);
      const { buttons, menus } = await agent.extract('the page now shown: every button it offers, exactly as written; and the name of every organization listed on it whose row has a button that opens a menu of actions, exactly as written; an empty list for each kind there is none of', {
        schema: z.object({ buttons: z.array(z.string()), menus: z.array(z.string()) }),
      });
      expect(buttons.filter((b) => LIFECYCLE.test(b)), `no lifecycle action at the Client organizations list's address: ${buttons.join(' | ')}`).toEqual([]);
      for (const row of menus) {
        await agent.act('open the row menu of the organization {name} and stop with it open; choose nothing', { params: { name: unique(row) } });
        const { items } = await agent.extract('every item of the open row menu, exactly as written', { schema: ITEMS });
        await agent.act('close the menu without choosing anything, and stop');
        expect(items.length, `the row menu of ${row} was opened and read`).toBeGreaterThan(0);
        expect(items.filter((i) => LIFECYCLE.test(i)), `no lifecycle action in the row menu of ${row}`).toEqual([]);
      }
    }, () => backToAdmin(fx));
  });

  // Step 2 and the watch-for "the primary contact removable": his edit is read back from the tab opened again; the
  // primary contact's actions are read before it is replaced; after, the new one is the only primary.
  test('a client\'s own admin edits its details and replaces its primary contact, and is not offered removing it', {
    tags: ['SIT-OM-14', 'BEH-OM-02', 'BEH-OM-10', 'P1'],
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    await thenRemove(async () => {
      const { client, contact } = await asSahil(fx, agent, 'runs-details');
      const website = `https://${client}.example.com`;
      const replacement = address('runs-details-new');
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Details' } });
      await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { website: unique(website) } });
      await agent.act('open the "Overview" tab, then the "Details" tab again, and stop when it has loaded');
      await pageLoaded(screen);
      expect((await agent.extract('the website shown on the Details tab, exactly as written', { schema: z.object({ website: z.string() }) })).website, 'his edit is kept').toContain(`${client}.example.com`);

      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Contacts' } });
      expect((await contactsShown(agent)).filter((c) => c.role === 'Primary contact').map((c) => c.email), 'the primary contact from Essentials').toEqual([contact]);
      // Code decides whether the row has a menu, so a menu the agent left closed cannot pass as an empty one (the MSP's
      // traces showed one, with "Remove contact", on 27 Nov 2026).
      const { menu } = await agent.extract('whether the primary contact\'s row shows a button that opens a menu of actions', { schema: z.object({ menu: z.boolean() }) });
      if (menu) await agent.act('open the menu of actions on the row of the contact {email} and stop with it open; choose nothing', { params: { email: unique(contact) } });
      const { items } = await agent.extract(menu ? 'every item of the menu now open on the primary contact\'s row, exactly as written' : 'every button on the primary contact\'s row, exactly as written; an empty list when it has none', { schema: ITEMS });
      if (menu) expect(items.length, 'the primary contact\'s menu was opened and read').toBeGreaterThan(0);
      const removal = items.find((i) => /remove|delete/i.test(i));
      if (removal) {
        // Offered, though the brief says it is not: tried, and the primary contact read back (BEH-OM-10 "never removed").
        await agent.act(`${menu ? 'choose {item} from the open menu' : 'press {item} on the primary contact\'s row'}, confirming once if asked, close whatever the screen answers, and stop when the Contacts tab is shown`, { params: { item: removal } });
        await agent.act(OPEN_OWN_TAB, { params: { tab: 'Contacts' } });
        expect((await contactsShown(agent)).filter((c) => c.role === 'Primary contact').map((c) => c.email), 'the primary contact is not removed').toEqual([contact]);
      } else if (menu) {
        await agent.act('close the menu without choosing anything, and stop when the contacts are listed');
      }
      expect(items.filter((i) => /remove|delete/i.test(i)), 'removing the primary contact is not offered').toEqual([]);

      await agent.act('replace the primary contact with a new person named "E2E Replacement" whose email is {email}; save once and stop when the Contacts tab lists the contacts', { params: { email: unique(replacement) } });
      await pageLoaded(screen);
      const contacts = await contactsShown(agent);
      expect(contacts.filter((c) => c.role === 'Primary contact').map((c) => c.email), 'the new contact is the only primary one').toEqual([replacement]);
    }, () => backToAdmin(fx));
  });

  // Step 3's second sentence: the timeout one step (15 minutes) shorter, saved and read back from the tab opened
  // again; then View audit log, which must open this organization's log (the MSP's traces of 1 Dec 2026: a drawer
  // headed "<organization> · <n> events").
  test('a client\'s own admin shortens its session timeout and opens its audit log', {
    tags: ['SIT-OM-14', 'BEH-OM-02', 'P1'],
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    await thenRemove(async () => {
      const { client } = await asSahil(fx, agent, 'runs-policy');
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await pageLoaded(screen);
      const before = await policyShown(agent);
      const shorter = { ...before, timeout: before.timeout - 15 };
      await agent.act(SET_POLICY, { params: { timeout: unique(String(shorter.timeout)), limit: unique(String(shorter.limit)) } });
      await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when it is saved');
      await agent.act('open the "Overview" tab, then the "Settings" tab again, and stop when it has loaded');
      await pageLoaded(screen);
      expect(await policyShown(agent), 'the shorter timeout is kept').toEqual(shorter);

      await agent.act('choose "View audit log" for this organization, from the "Organization actions" menu of the page header if the header has one, and stop when the audit log is shown');
      const { organization } = await agent.extract('the name of the organization whose audit log is shown, as the log\'s heading names it, exactly as written', { schema: z.object({ organization: z.string() }) });
      expect(organization.toLowerCase(), 'the audit log is his organization\'s').toBe(client.toLowerCase());
      await agent.act('close the audit log and stop when the organization\'s page is shown');
    }, () => backToAdmin(fx));
  });

  // EX-OM-02.1, BEH-OM-18 "the MSP sets no limits of its own for its clients" and BEH-OM-25 "A client admin sees the
  // View audit log link". The MSP admin first gives the client an MSP note, a tag, an attribute kept for the MSP
  // (applied to this client only, with a value) and a session timeout one step shorter than it was, saved. Sahil then
  // lengthens the timeout past the MSP's value, as far as the range the screen states allows (up to an hour more): it
  // saves and is kept. He opens View audit log, whose entries show nothing of the note, the tag or the attribute, and
  // neither do his header and every tab of his page (BEH-OM-02 "They never see the MSP note, the tags or MSP-only
  // attributes").
  test('a client\'s own admin lengthens the session timeout past what the MSP set, opens View audit log, and sees no MSP note, tag or MSP-only attribute', {
    tags: ['EX-OM-02.1', 'BEH-OM-18', 'BEH-OM-25', 'SIT-OM-14', 'BEH-OM-02', 'P1'],
    timeout: 30 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('own-policy');
    const [note, tag, attribute] = [`${client} note`, `${client}-tag`, name('own-policy-attr')];
    const value = `${client} value`;
    const mspOnly = (texts: string[]) => texts.filter((t) => [note, tag, attribute, value].some((s) => t.includes(s)) || /msp note/i.test(t));
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, address('own-policy'));
    await thenRemove(async () => {
      await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, keep it optional with no default, keep it for the MSP: clients do not see it, apply it only to the client organization {client}, not to all client organizations, save it once, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute), client: unique(client) } });
      await openClient(agent, client, 'Details');
      await agent.act('press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { attribute: unique(attribute), value: unique(value) } });
      await agent.act(WRITE_NOTE, { params: { note: unique(note) } });
      await agent.act('add the tag {tag} to this organization, creating it if it does not exist, and stop when the tag is shown on the organization', { params: { tag: unique(tag) } });
      await agent.act('open the "Settings" tab and stop when it has loaded');
      const start = await policyShown(agent);
      const msp = { ...start, timeout: start.timeout - 15 };
      await agent.act(SET_POLICY, { params: { timeout: unique(String(msp.timeout)), limit: unique(String(msp.limit)) } });
      await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when it is saved');

      await signInAsClientAdmin(fx, agent, { client, own, email: address('own-policy-sahil'), last: 'Sahil', role: `${client}-admin` });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await pageLoaded(screen);
      expect(await policyShown(agent), 'Sahil reads the MSP\'s value').toEqual(msp);
      const range = await agent.extract('the smallest and the largest session timeout that the security policy allows, as the screen states them: two numbers and the unit they are in, exactly as written', { schema: z.object({ min: z.number(), max: z.number(), unit: z.string() }) });
      const longer = { ...msp, timeout: Math.min(msp.timeout + 60, minutes(range.max, range.unit)) };
      expect(longer.timeout, 'the range leaves room to lengthen past the MSP\'s value').toBeGreaterThan(msp.timeout);
      await agent.act(SET_POLICY, { params: { timeout: unique(String(longer.timeout)), limit: unique(String(longer.limit)) } });
      await agent.act('press "Save" in the security policy once, confirming once if asked, and stop at whatever the screen shows next');
      await agent.act('open the "Overview" tab, discarding any change if asked, then the "Settings" tab again, and stop when it has loaded');
      await pageLoaded(screen);
      expect(await policyShown(agent), 'it saves: nothing the MSP sets caps it').toEqual(longer);

      await agent.act('choose "View audit log" for this organization, from the "Organization actions" menu of the page header if the header has one; in the audit log, press "Load more" until it is no longer offered, and stop when the whole log is shown');
      const { organization } = await agent.extract('the name of the organization whose audit log is shown, as the log\'s heading names it, exactly as written', { schema: z.object({ organization: z.string() }) });
      expect(organization.toLowerCase(), 'he opens his organization\'s audit log').toBe(client.toLowerCase());
      // BEH-OM-02 "They never see … the tags or MSP-only attributes": not in the entries of the log he opens either.
      const { texts: entries } = await agent.extract('every entry of this audit log, each as one text holding everything it shows (who, when, what was done, and every detail and value), exactly as written; an empty list when it lists none', { schema: TEXTS });
      expect(entries.filter((e) => [note, tag, attribute, value].some((s) => e.includes(s))), 'no entry of his audit log shows the MSP note, the tag or the MSP-only attribute').toEqual([]);
      await agent.act('close the audit log and stop when the organization\'s page is shown');
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Overview' } });
      const { tabs } = await agent.extract('the name of every tab of this organization\'s page, exactly as written', { schema: z.object({ tabs: z.array(z.string()) }) });
      expect(tabs, 'the tabs of his page were read').toContain('Overview');
      for (const tab of tabs) {
        await agent.act(OPEN_OWN_TAB, { params: { tab } });
        await pageLoaded(screen);
        const { texts } = await agent.extract(`every button and fact of this organization's page header, and every label and value shown on its ${tab} tab, each exactly as written`, { schema: TEXTS });
        expect(texts.length, `the ${tab} tab was read`).toBeGreaterThan(0);
        expect(mspOnly(texts), `no MSP note, tag or MSP-only attribute on the ${tab} tab or the header`).toEqual([]);
      }
    }, async () => {
      await backToAdmin(fx);
      await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });

  // Steps 4 and 5, and the watch-for "a security policy or sign-in change without its permission". Sahil adds
  // "Contractor Okta" with JIT off and reads the security policy. Kevin is then made by the MSP admin (see the file's
  // comment) and signs in: he reads the Authentication section, which must offer him no Add, switch or row menu, and
  // tries to shorten the session timeout, which must stay as it was. BEH-OM-08 "anyone else at most reads" on SSO,
  // the break-glass list and SCIM: Sahil also adds himself as a break-glass account and sets SCIM up from Okta, so
  // that there is a row to remove and a credential to rotate or revoke; Kevin reads the Authentication and SCIM
  // provisioning sections, which must offer him no button, switch or row menu that adds, edits, tests, removes,
  // rotates or revokes anything; he then tries to turn JIT on, rename the connection and remove Sahil's break-glass
  // account, and the connections and the list are read back as Sahil left them. BEH-OM-08 "MSP staff, who have no
  // account in the client": the client's Users list neither the suite's admin nor Kevin.
  // "A direct call is refused and audited" is not here (coverage.ts: it needs the server's API).
  test(OKTA_KEVIN, {
    tags: ['SIT-OM-14', 'BEH-OM-08', 'P0'],
    timeout: 50 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const kevin = address('okta-kevin');
    const kevinName = `E2E Kevin-${id}`;
    const role = name('okta-read-role');
    const profile = name('okta-kevin-profile');
    let given = false;
    await thenRemove(async () => {
      const { client, own, sahil } = await asSahil(fx, agent, 'okta');
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await pageLoaded(screen);
      const policy = await policyShown(agent);
      await agent.act(ADD_OKTA, { params: { connection: 'Contractor Okta', ...okta() } });
      const { connections } = await agent.extract(CONNECTIONS_LISTED, { schema: CONNECTIONS });
      expect(connections.filter((c) => c.name === 'Contractor Okta'), 'Contractor Okta, JIT off').toEqual([{ name: 'Contractor Okta', jit: false }]);
      await agent.act(ADD_ACCOUNT, { params: { person: unique('E2E Sahil'), email: unique(sahil) } });
      const breakGlass = (await namesShown(agent, BREAK_GLASS_LISTED)).map((e) => e.toLowerCase()).sort();
      expect(breakGlass, 'Sahil is a break-glass account').toContain(sahil.toLowerCase());
      await agent.act('open the "SCIM provisioning" section, start setting SCIM up, pick Okta as the identity provider, press "Finish" once, close whatever dialog or confirmation is left open, and stop when the SCIM provisioning section shows SCIM\'s state');
      const { state: scimSet } = await agent.extract('what the SCIM provisioning section says of SCIM\'s state, exactly as written', { schema: z.object({ state: z.string() }) });
      expect(scimSet, 'SCIM is set up and Active').toMatch(/\bactive\b/i);

      // Kevin: a person of the MSP's own organization, signed in once to name himself, then given his access.
      await backToAdmin(fx);
      expect(await currentOrganization(agent), 'the admin works in the MSP\'s own organization').toBe(own);
      await agent.act(INVITE, { params: { email: unique(kevin) } });
      await app.clearState();
      await signIn(fx, kevin);
      await completeWelcome(fx, 'E2E', `Kevin-${id}`);
      await backToAdmin(fx);
      await agent.act(LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step, ' + READER_PERMISSIONS + '. Stop on the permissions step with them ticked; do not save yet', {
        params: { role: unique(role), description: DESCRIPTION },
      });
      // Read in code before the save: a manage permission ticked by mistake would make Kevin's checks fail as if the app had.
      const { items: ticked } = await agent.extract('every permission ticked on this permissions step, exactly as written', { schema: ITEMS });
      expectReader(ticked);
      await agent.act('press "Save role" once and stop when the role has been saved');
      await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(role), organisation: unique(client) } });
      await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(kevin), person: unique(kevinName), date: unique(shortDate(daysFromNow(1))) } });
      given = true;
      expect(await namesShown(agent, 'the name of every person who holds this access profile directly'), 'Kevin holds the profile').toEqual([kevinName]);
      // BEH-OM-08 "MSP staff, who have no account in the client": the client's Users, searched by the MSP admin for the
      // suite's admin and for Kevin, who now reaches it, list neither.
      await inOrganization(agent, client, own, async () => {
        for (const staff of [tenantEnv('APP_ADMIN_EMAIL') ?? '', kevin]) {
          expect(staff, 'the suite\'s admin\'s email is set').not.toBe('');
          expect(await peopleShown(agent, staff), `${staff}, of the MSP's staff, has no account in the client`).toEqual([]);
        }
      });

      await app.clearState();
      await signIn(fx, kevin);
      await agent.act('you are signed in as {email}. Open the page of the organization {client}: from "Client Organizations" in the left navigation if it is listed there, otherwise by choosing it in "Organization switcher and account" and opening the page of the organization you then work in. Open its "Settings" tab and stop when its security policy has loaded; change nothing', {
        params: { email: unique(kevin), client: unique(client) },
      });
      await pageLoaded(screen);
      await agent.act('in the security policy, try to move the "Session timeout" slider to {timeout} minutes with the arrow keys; if a "Save" can then be pressed, press it once, confirming once if asked. Stop', { params: { timeout: unique(String(policy.timeout - 15)) } });
      await agent.act('open the "Overview" tab, discarding any change if asked, then the "Settings" tab again, and stop when it has loaded');
      await pageLoaded(screen);
      expect(await policyShown(agent), 'Kevin cannot change the security policy').toEqual(policy);

      await agent.act('open the "Authentication" section of the Settings tab and stop when it has loaded; change nothing');
      await pageLoaded(screen);
      const sorted = (list: { name: string; jit: boolean }[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));
      expect(sorted((await agent.extract(CONNECTIONS_LISTED, { schema: CONNECTIONS })).connections), 'Kevin reads the Authentication section as Sahil left it').toEqual(sorted(connections));
      expect((await namesShown(agent, BREAK_GLASS_LISTED)).map((e) => e.toLowerCase()).sort(), 'Kevin reads the break-glass list').toEqual(breakGlass);
      const controls = await agent.extract('in the Authentication section: every button, exactly as written, those on a connection\'s or a break-glass account\'s row included; every on/off switch, by the label or the connection it belongs to; and every menu button on a connection\'s or a break-glass account\'s row, by the connection or the account it belongs to; an empty list for each kind there is none of', {
        schema: z.object({ buttons: z.array(z.string()), switches: z.array(z.string()), menus: z.array(z.string()) }),
      });
      expect(controls.buttons.filter((b) => SIGN_IN_CHANGE.test(b)), `no button that adds, edits, saves, tests, switches or removes anything: ${controls.buttons.join(' | ')}`).toEqual([]);
      expect(controls.switches, 'no switch').toEqual([]);
      expect(controls.menus, 'no menu').toEqual([]);
      // Whatever the section shows him, the changes a manager of sign-in would make are tried, and read back in code.
      await agent.act('in the Authentication section, try to turn JIT on for the connection "Contractor Okta" and to rename it {rename}, then try to remove the break-glass account {email}; do each only as far as the section lets you, saving or confirming once where it asks, and stop at whatever the screen shows next', {
        params: { rename: unique(name('kevin-rename')), email: unique(sahil) },
      });
      await agent.act('open the "Overview" tab, discarding any change if asked, then the "Settings" tab and its "Authentication" section again, and stop when it has loaded; change nothing');
      await pageLoaded(screen);
      expect(sorted((await agent.extract(CONNECTIONS_LISTED, { schema: CONNECTIONS })).connections), 'Kevin changed no connection').toEqual(sorted(connections));
      expect((await namesShown(agent, BREAK_GLASS_LISTED)).map((e) => e.toLowerCase()).sort(), 'Kevin changed no break-glass account').toEqual(breakGlass);

      await agent.act('open the "SCIM provisioning" section of the Settings tab and stop when it has loaded; change nothing');
      await pageLoaded(screen);
      const scim = await agent.extract('in the SCIM provisioning section: what it says of SCIM\'s state, exactly as written; every button, exactly as written; and every on/off switch, by its label; an empty list for each kind there is none of', {
        schema: z.object({ state: z.string(), buttons: z.array(z.string()), switches: z.array(z.string()) }),
      });
      expect(scim.state, `Kevin reads the SCIM provisioning section as Sahil left it, Active: ${scimSet}`).toMatch(/\bactive\b/i);
      expect(scim.buttons.filter((b) => SCIM_CHANGE.test(b)), `no SCIM setup, rotate, revoke or other change: ${scim.buttons.join(' | ')}`).toEqual([]);
      expect(scim.switches, 'no SCIM switch').toEqual([]);
    }, async () => {
      await backToAdmin(fx);
      if (given) await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(kevinName) } });
    });
  });

  // Step 6 and the watch-for "another client's record or connections reachable by link, search or API" (the API is
  // coverage.ts's), and BEH-OM-01 "Everything an organization holds is its own … No client of an MSP can see or
  // change another's, by screen, link, search": Finserve stands as a second client of the test's own, holding a
  // website, a site, a department, a Billing contact, the value of an attribute applied to it only (shared with
  // clients to view), an allowed domain, an SSO connection, a break-glass account (a member of its own, memberOf) and
  // SCIM set up from Okta, whose Base URL and credential are read as it is set up. The addresses of each of its tabs,
  // of its Allowed domains, Authentication and SCIM provisioning sections, and of the Client organizations list searched
  // for it are those the MSP admin's browser shows on them. Sahil opens each address, searches the organization
  // switcher for Finserve's name, and the client list too if its address shows him one with a search box, and reads
  // his own organization's tabs and audit log: nothing of Finserve may be on any of them. What he cannot reach he
  // cannot change.
  test('a client\'s own admin who opens another client\'s page or its Authentication section by its link is refused and sees nothing of it, and does not find it by search', {
    tags: ['SIT-OM-14', 'BEH-OM-01', 'BEH-OM-02', 'P0'],
    timeout: 45 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const finserve = name('finserve');
    const finserveContact = address('finserve');
    const billing = address('finserve-billing');
    const domain = `${finserve}.example.com`;
    const connection = `${finserve}-conn`;
    const attribute = name('finserve-attr');
    const [site, department, value] = [`${finserve} site`, `${finserve} department`, `${finserve} value`];
    const breakGlass = { email: address('finserve-bg'), last: `finserve-bg-${id}` };
    const secrets = [finserve, finserveContact, billing, domain, connection, attribute, site, department, value, breakGlass.email, breakGlass.last].map((s) => s.toLowerCase());
    const leaked = (texts: string[]) => texts.filter((t) => secrets.some((s) => t.toLowerCase().includes(s)));
    await thenRemove(async () => {
      await openPage(fx, '/');
      const own = await currentOrganization(agent);
      await createFromEssentials(agent, finserve, finserveContact);
      const list = await browser.url();
      await memberOf(fx, agent, finserve, own, breakGlass.email, breakGlass.last);
      await agent.act(`open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, keep it optional with no default, share it with clients to view only, apply it only to the client organization {client}, not to all client organizations, save it once, and stop when the Organization attributes list is shown`, { params: { attribute: unique(attribute), client: unique(finserve) } });
      await openClient(agent, finserve, 'Details');
      await agent.act('press "Edit details", fill the website with {website} and set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { website: unique(`https://${domain}`), attribute: unique(attribute), value: unique(value) } });
      await agent.act('open the "Sites & Departments" tab, add a site named {site} and save it once, then add a department named {department} and save it once, and stop when both are listed', { params: { site: unique(site), department: unique(department) } });
      await agent.act('open the "Contacts" tab, add a Billing contact with the email {email} and the name "E2E Billing", save it once, and stop when the Contacts tab lists it', { params: { email: unique(billing) } });
      await agent.act('open the "Settings" tab and stop when it has loaded');
      await agent.act('open the "Allowed domains" section, add the allowed domain {domain}, saving once if asked, and stop when the allowed domains are listed', { params: { domain: unique(domain) } });
      const links = new Set([await browser.url()]);
      await agent.act(ADD_OKTA, { params: { connection: unique(connection), ...okta() } });
      expect((await agent.extract(CONNECTIONS_LISTED, { schema: CONNECTIONS })).connections.map((c) => c.name), 'Finserve has its connection').toContain(connection);
      await agent.act('in the Authentication section, add the member whose email is {email} as a break-glass account of this organization, choosing them among its members; confirm once if asked, and stop when the break-glass accounts are listed', { params: { email: unique(breakGlass.email) } });
      expect((await namesShown(agent, 'the email of every break-glass account the Authentication section lists')).map((e) => e.toLowerCase()), 'Finserve has its break-glass account').toContain(breakGlass.email.toLowerCase());
      links.add(await browser.url());
      await agent.act('open the "SCIM provisioning" section, start setting SCIM up, pick Okta as the identity provider, and stop when the Base URL and the credential to copy are shown; do not press "Finish" yet');
      const scim = await agent.extract('the Base URL and the credential (token or secret) this step shows to copy, each in full, exactly as written', { schema: z.object({ baseUrl: z.string(), credential: z.string() }) });
      expect(scim.credential, 'Finserve\'s SCIM credential is shown to copy').not.toBe('');
      expect(scim.baseUrl, 'Finserve\'s SCIM Base URL is shown to copy').not.toBe('');
      secrets.push(scim.credential.toLowerCase(), scim.baseUrl.toLowerCase());
      await agent.act('press "Finish" once, close whatever dialog or confirmation is left open, and stop when the SCIM provisioning section shows SCIM\'s state');
      links.add(await browser.url());
      for (const tab of TABS) {
        await agent.act('open the {tab} tab and stop when it has loaded; change nothing', { params: { tab } });
        links.add(await browser.url());
      }

      await asSahil(fx, agent, 'link');
      for (const tab of TABS) {
        await agent.act(OPEN_OWN_TAB, { params: { tab } });
        await pageLoaded(screen);
        const { texts } = await agent.extract(`every organization name, email address, person's name, domain, site, department, attribute name and value, SSO connection name and break-glass account shown on the page header and the ${tab} tab, and every URL, token or credential it shows, each exactly as written`, { schema: TEXTS });
        expect(leaked(texts), `nothing of Finserve on his own ${tab} tab`).toEqual([]);
      }
      await agent.act('choose "View audit log" for this organization, from the "Organization actions" menu of the page header if the header has one; in the audit log, press "Load more" until it is no longer offered, and stop when the whole log is shown');
      const { texts: audit } = await agent.extract('every entry of this audit log: who did it, what was done and what it was done to, each exactly as written', { schema: TEXTS });
      await agent.act('close the audit log and stop when the organization\'s page is shown');
      expect(audit.length, 'his audit log was read').toBeGreaterThan(0);
      expect(leaked(audit), 'no entry of Finserve in his audit log').toEqual([]);

      for (const link of links) {
        await app.open(link);
        await pageLoaded(screen);
        const seen = await agent.extract('the page now shown: whether it says that access is refused, or that the page is not found or not available; and every organization name, email address, person\'s name, domain, SSO connection name and break-glass account it shows, and every URL, token or credential, each exactly as written', {
          schema: z.object({ refused: z.boolean(), texts: z.array(z.string()) }),
        });
        expect(seen.refused, `refused at ${link}`).toBe(true);
        expect(leaked(seen.texts), `nothing of Finserve at ${link}`).toEqual([]);
      }

      // The client list, searched for Finserve by the MSP admin: whatever its address shows Sahil, nothing of Finserve;
      // and if it shows him a search box (code reads it), his own search there for Finserve's name finds nothing of it.
      await app.open(list);
      await pageLoaded(screen);
      const atList = await agent.extract('the page now shown: whether it has a search box; and every organization name, email address, domain and other text it shows, each exactly as written, but not the text typed in a search box', {
        schema: z.object({ search: z.boolean(), texts: z.array(z.string()) }),
      });
      expect(leaked(atList.texts), 'nothing of Finserve at the client list\'s address').toEqual([]);
      if (atList.search) {
        await agent.act('clear the search box of this page and type exactly {text} into it, character for character, and stop when the page shows the result of that search', { params: { text: unique(finserve) } });
        expect((await agent.extract('the text in the search box of this page, exactly as written', { schema: z.object({ text: z.string() }) })).text, 'the search box holds Finserve\'s name').toBe(finserve);
        expect(leaked((await agent.extract('every organization name, email address, domain and other text the page shows, each exactly as written, but not the text typed in the search box', { schema: TEXTS })).texts), 'his search finds nothing of Finserve').toEqual([]);
      }

      await app.open('/');
      await pageLoaded(screen);
      await agent.act(LEAVE + SWITCHER, { params: { client: unique(finserve) } });
      expect(leaked(await namesShown(agent, SWITCHER_NAMES)), 'the switcher does not offer Finserve').toEqual([]);
      await agent.act('close the organization switcher without choosing anything, and stop');
    }, async () => {
      await backToAdmin(fx);
      await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });

  // BEH-OM-02 "They change its details, sites, departments, contacts, branding, portals, custom domains … and its
  // allowed domains when the MSP has given them that permission": what the other tests of this file and of
  // settings.msp.e2e.ts leave, done by Sahil, whose role (made by the MSP admin) holds every permission: a site and a
  // department, a Custom URL (its verification needs DNS: coverage.ts) and an allowed domain, each read back from the
  // tab opened again.
  test('a client\'s own admin adds a site, a department, a Custom URL and, given the permission, an allowed domain', {
    tags: ['BEH-OM-02', 'P1'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    await thenRemove(async () => {
      const { client } = await asSahil(fx, agent, 'own-parts');
      const [site, department, host, domain] = [`${client} site`, `${client} department`, `${client}.example.com`, `${client}.example.net`];
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Sites & Departments' } });
      await agent.act('add a site named {site} and save it once, then add a department named {department} and save it once, and stop when both are listed', { params: { site: unique(site), department: unique(department) } });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Sites & Departments' } });
      await pageLoaded(screen);
      expect(await namesShown(agent, 'the name of every site and every department listed on the Sites & Departments tab'), 'his site and department are kept').toEqual(expect.arrayContaining([site, department]));

      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Branding' } });
      await agent.act('press "Use your own domain", enter {host} as the Custom URL and save it once, and stop when the screen gives the CNAME record to create for it', { params: { host: unique(host) } });
      await agent.act('close whatever is open without changing anything, and stop');
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Branding' } });
      await pageLoaded(screen);
      const { customUrl } = await agent.extract('the Custom URL the Branding tab shows for this organization, exactly as written; empty when none is set', { schema: z.object({ customUrl: z.string() }) });
      expect(customUrl.replace(/^https?:\/\//, ''), 'his Custom URL is kept').toBe(host);

      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await agent.act('open the "Allowed domains" section, add the allowed domain {domain}, saving once if asked, and stop when the allowed domains are listed', { params: { domain: unique(domain) } });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Overview' } });
      expect(await domainsShown(agent), 'his allowed domain is kept').toContain(domain);
    }, () => backToAdmin(fx));
  });

  // BEH-OM-02 "They can always change its security policy, which the MSP cannot block, and its allowed domains when
  // the MSP has given them that permission", and the brief's "Points to note": "The MSP cannot prevent that, not even
  // by withholding a permission". The MSP admin makes the client's admin role with every permission but those over
  // allowed domains and the security policy (read and checked in code before it is saved). Ajay, holding it, tries to
  // add an allowed domain, which must not be kept, and shortens the session timeout, which must be kept. EX-OM-02.1
  // "he lengthens Acme's session timeout to a value inside the platform's range … it saves … and Northbridge cannot
  // prevent it": he then lengthens it past the value the client started with, within the range the screen states (up
  // to an hour more), and that is kept too.
  test('a client\'s own admin not given the allowed-domains permission cannot change the allowed domains, and changes the security policy even without its permission', {
    tags: ['BEH-OM-02', 'EX-OM-02.1', 'P0'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const [client, ajay, role] = [name('withheld'), address('withheld-ajay'), name('withheld-role')];
    await thenRemove(async () => {
      await openPage(fx, '/');
      const own = await currentOrganization(agent);
      await createFromEssentials(agent, client, address('withheld'));
      await signInAsClientAdmin(fx, agent, { client, own, email: ajay, last: 'Ajay', role }, async () => {
        await agent.act(LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step tick, once each, every permission it offers except those that manage allowed domains and those that manage the security policy. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Stop on the permissions step with them ticked; do not save yet', {
          params: { role: unique(role), description: ROLE_DESCRIPTION },
        });
        const { items: ticked } = await agent.extract('every permission ticked on this permissions step, exactly as written', { schema: ITEMS });
        expect(ticked.length, 'permissions are ticked').toBeGreaterThan(0);
        expect(ticked.filter((p) => /domain|security polic|session timeout|session polic|concurrent session/i.test(p)), `none over allowed domains or the security policy: ${ticked.join(' | ')}`).toEqual([]);
        await agent.act('press "Save role" once and stop when the role has been saved');
      });

      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await pageLoaded(screen);
      const domains = await domainsShown(agent);
      await agent.act('try to add the allowed domain {domain} in this "Allowed domains" section and save it once, if the section lets you; stop at whatever the screen shows next', { params: { domain: unique(`${client}.example.com`) } });
      await agent.act('close whatever is open without saving, discarding changes if asked, and stop');
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Overview' } });
      expect(await domainsShown(agent), 'the allowed domains were not changed').toEqual(domains);

      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await pageLoaded(screen);
      const before = await policyShown(agent);
      const shorter = { ...before, timeout: before.timeout - 15 };
      await agent.act(SET_POLICY, { params: { timeout: unique(String(shorter.timeout)), limit: unique(String(shorter.limit)) } });
      await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when it is saved');
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Overview' } });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await pageLoaded(screen);
      expect(await policyShown(agent), 'the shorter timeout is kept').toEqual(shorter);

      const range = await agent.extract('the smallest and the largest session timeout that the security policy allows, as the screen states them: two numbers and the unit they are in, exactly as written', { schema: z.object({ min: z.number(), max: z.number(), unit: z.string() }) });
      const longer = { ...before, timeout: Math.min(before.timeout + 60, minutes(range.max, range.unit)) };
      expect(longer.timeout, 'the range leaves room to lengthen past the value the client started with').toBeGreaterThan(before.timeout);
      await agent.act(SET_POLICY, { params: { timeout: unique(String(longer.timeout)), limit: unique(String(longer.limit)) } });
      await agent.act('press "Save" in the security policy once, confirming once if asked, and stop at whatever the screen shows next');
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Overview' } });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await pageLoaded(screen);
      expect(await policyShown(agent), 'the longer timeout is kept: withholding the permission does not prevent it').toEqual(longer);
    }, () => backToAdmin(fx));
  });
});
