import { readFileSync } from 'node:fs';
import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, bringBackLogin, keepLogin } from '../app/auth.ts';
import { expectNotSignedIn, signInThroughLink } from '../app/sign-in.ts';
import { openPage, pageLoaded, type Ctx } from '../app/ui.ts';
import { parseCsv } from '../../lib/csv.ts';
import { knownBug } from '../../lib/suites.ts';
import { tenantEnv } from '../../lib/tenant.ts';
import {
  IMPORT, NOT_IMPORTED, OPEN_OWN_TAB, OPEN_PORTALS, ORGANISATION_CONTEXT, ORGANISATION_SESSION, REMOVE_ATTRIBUTE, SAVE_STALE,
  SKIPPED, csvFile, domainsShown, orangeSquare, marksShown, noCertificateUpload, organisationNames, peopleShown, placeOf, portalsShown, sessionsOf,
  memberOf, sharedClient, signInAsClientAdmin, signInAtClient, staleSaveAnswer, tryAtClient, webAddress,
} from './organisation.ts';
import {
  INVITE, SET_POLICY, createFromEssentials, currentOrganization, inOrganization, minutes, openClient, policyShown, searchClients,
} from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';

/**
 * Brief area "Settings, structure and portals", on the MSP tenant: BEH-OM-18, 19, 20, 22, 23, 24 and their situations
 * and examples. Every change is made on a client the test creates, or on an organization attribute the test creates,
 * applies to its own client only and deletes by its name. So every test here holds a client organization, which only
 * an MSP has; what a direct customer does on its own organization is in my-organization.direct.e2e.ts. A test that
 * needs a client's members invites a test inbox (`organisation-e2e-…@<server>.mailosaur.net`) into it through the
 * organization switcher, and switches back to the MSP's own organization after.
 *
 * The screens, as the MSP traces of 1 Dec 2026 showed them: the Settings tab opens on its "Security policy" section,
 * whose two values are sliders (15 to 240 minutes for the session timeout); "Allowed domains" is a section of its
 * own. "Add site" holds no headquarters choice; a site's row menu has "Edit site", "Make HQ" and "Delete site". An
 * import is "Import CSV" → "Upload CSV" → "Map fields" → "Import <n> sites". The Branding tab holds "Custom URL" ("Use
 * your own domain"), "Styling" and a "Live preview" with the "Default address", and no list of portals. Import files
 * are written under tmp/organisation-import/ (gitignored): the runner refuses to upload a file under a hidden
 * directory (see tests/iam/provisioning.e2e.ts).
 */
const { name, address } = organisationNames();
const RANGE = z.object({ min: z.number(), max: z.number(), unit: z.string() });
const RANGES = z.object({ timeout: RANGE, limit: RANGE });
const COUNT = z.object({ count: z.number() });
const WARNED = z.object({ count: z.number().nullable() });
const WARNED_COUNT = 'the number of departments the warning before the deletion says will be deleted, as a number; null when it states no number';
const TREE = z.object({ departments: z.array(z.object({ name: z.string(), parent: z.string() })) });
const SITES = z.object({ sites: z.array(z.object({ name: z.string(), headquarters: z.boolean() })) });
const ITEMS = z.object({ items: z.array(z.string()) });
const CUSTOM_URL = z.object({ customUrl: z.string(), defaultAddress: z.string() });
const COLOR = z.object({ color: z.string() });
const COLORS = z.object({ colors: z.array(z.string()) });
const TEXTS = z.object({ texts: z.array(z.string()) });
type Agent = Parameters<typeof policyShown>[0];
/** Test attributes apply to the test's own client only, never to every client (acme would show them). */
const ONLY_ON = 'apply it only to the client organization {client}, not to all client organizations';
const OPEN_ATTRIBUTE = 'open "Organization attributes" from the left navigation, open the attribute {attribute} to edit it, and stop when its form is shown; change nothing';
const TYPE = z.object({ type: z.string() });
/**
 * A Text attribute with no default on the test's own clients only (`{clients}`: their names, "and" between them).
 * `{settings}`: required or optional, and who it is kept or shared for, in the brief's words ("kept for the MSP",
 * "shared to view", "shared to edit").
 */
const CREATE_SCOPED = 'open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, {settings}, give it no default, apply it only to the client organizations {clients}, not to all client organizations, save it once, and stop when the Organization attributes list is shown';
const KEPT_REQUIRED = 'make it required, and keep it for the MSP: clients do not see it';
const SHARED_TO_EDIT = 'keep it optional, and share it with clients to edit';
const SHARED_TO_VIEW = 'keep it optional, and share it with clients to view only';
const SETTINGS = z.object({
  required: z.boolean(),
  default: z.string(),
  sharing: z.enum(['kept for the MSP', 'shared to view', 'shared to edit', 'other']),
  appliesTo: z.array(z.string()),
});
/** In the open attribute form: Required, Default, who it is shared with (as one of the brief's three choices) and the organizations it applies to. */
const READ_SETTINGS = 'in the attribute form now open: whether the attribute is required; its default value exactly as written (empty when it has none); who it is shared with, as the one of the three choices the brief names that the form has picked: "kept for the MSP" (clients do not see it), "shared to view" (clients see it and cannot change it) or "shared to edit" (clients can change it), or "other" when the form shows none of these; and the name of every organization it applies to, exactly as written';
const ATTRIBUTES = z.object({ attributes: z.array(z.object({ name: z.string(), value: z.string() })) });
const DETAILS = z.object({ website: z.string(), industry: z.string(), attributes: ATTRIBUTES.shape.attributes });
const FIELDS = z.object({ fields: z.array(z.object({ name: z.string(), value: z.string(), editable: z.boolean() })) });
/** Every system field of a client (website, address, industry, employee range) filled through Edit details, so that only attributes can still mark it. */
const FILL_SYSTEM = 'press "Edit details", fill the website with {website} and the address with {street}, pick any industry and any employee range, leave every other field as it is, save once, and stop when the organization\'s page is shown again';
const SET_ATTRIBUTE = 'press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again';

/** Every field the Client organizations list can be filtered by; opens the filters and closes them, choosing nothing. */
async function filtersShown(agent: Agent): Promise<string[]> {
  await agent.act('open "Client Organizations" from the left navigation, open the list\'s filters, and stop with the list of things it can filter by shown; choose nothing');
  const { items } = await agent.extract('every field the Client organizations list can be filtered by, exactly as written', { schema: ITEMS });
  await agent.act('close the filters without choosing anything and stop when the Client organizations list is shown');
  return items;
}

/** Leave the Settings tab without saving and come back: what the policy then shows is what is saved. */
const RELOAD_SETTINGS = 'leave without saving: open the "Overview" tab, discarding the changes if asked, then open the "Settings" tab again and stop when it has loaded';

/** The brief's "He is not shown a count first", one look at the screen: no count or warning of whom the new limit affects. */
const NO_COUNT = 'the screen shows no count of the sessions or people that the new session limit would affect, and no warning about them';

/** A client's own admin, signed in: their organization's Branding tab (the navigation's name for it is not seen yet). */
const OPEN_OWN_BRANDING = 'open the page of the organization you work in from the left navigation, then its "Branding" tab, and stop when it has loaded';
const UPLOADED = z.object({ light: z.boolean(), dark: z.boolean() });
const LOGOS = 'for each logo of the "Logos" section, light mode and dark mode: whether a logo of its own is uploaded (false when none is, or when the light one only stands in for it)';
const SHOWN = z.object({ shown: z.boolean() });
const POWERED_BY = 'whether the Live preview on the Branding tab shows a "Powered by" footer';
/** The MSP tenant's plan, named by a person (no screen showed it, 1 Dec 2026): the plan a client the test makes is on. */
const PLAN = tenantEnv('ORGANISATION_PLAN', 'msp');

/** The Branding tab's Custom URL and its "Default address", as written (Motadata host test, 1 Dec 2026). */
const READ_CUSTOM_URL = 'on the Branding tab: the organization\'s Custom URL (empty when none is set) and its "Default address", each exactly as written';
const CNAME = z.object({ name: z.string(), target: z.string() });
const VERIFIED = z.object({ verified: z.boolean() });
/** On an open list of portals: the own domain of every portal that has one, without its scheme. */
const ownDomains = async (agent: Agent) =>
  (await agent.extract('the own domain set on each portal of this organization that has one, as the list of portals shows it, exactly as written; an empty list when no portal shows one', { schema: ITEMS })).items.map((d) => d.replace(/^https?:\/\//, '').replace(/\/$/, ''));
const DOMAIN_STATUS = z.object({ domains: z.array(z.object({ domain: z.string(), status: z.string(), failed: z.boolean() })) });

/** "Make HQ" from a site's row menu, as the Sites & Departments tab offered it on 1 Dec 2026. */
const MAKE_HQ = 'make the site {site} the headquarters with "Make HQ" from its row\'s menu, saving or confirming once if asked, and stop when the sites are listed';

/** Every site listed as the headquarters, by name. */
const headquarters = async (agent: Agent) =>
  (await agent.extract('every site listed: its name, and whether it is marked as the headquarters', { schema: SITES })).sites.filter((s) => s.headquarters).map((s) => s.name);

/**
 * SIT-OM-12 is Ajay's, Finserve's own client admin (CFG-OM-D). The MSP admin makes the client `name(label)`, of the
 * test's own; a test inbox is made its admin and signs in (signInAsClientAdmin), and the test goes on as him, on his
 * organization's Sites & Departments tab. Returns Ajay's email.
 */
async function asAjay(fx: Ctx, agent: Agent, label: string): Promise<string> {
  const [client, ajay] = [name(label), address(`${label}-ajay`)];
  await openPage(fx, '/');
  const own = await currentOrganization(agent);
  await createFromEssentials(agent, client, address(label));
  await signInAsClientAdmin(fx, agent, { client, own, email: ajay, last: 'Ajay', role: `${client}-admin` });
  await agent.act(OPEN_OWN_TAB, { params: { tab: 'Sites & Departments' } });
  return ajay;
}
type Fx = Ctx & { agent: Agent };
/** The title of a test's version run as Ajay, the client's own admin (coverage.ts reads the same words). */
const AJAY = ', as the client\'s own admin';
/**
 * The client `name(label)`, of the test's own, on its Sites & Departments tab: as Ajay (asAjay), or as the MSP admin
 * who made it. The three structure tests whose known bugs were seen as the MSP admin (1 Dec 2026) run both ways: the
 * MSP admin's version keeps the mark, Ajay's is not marked until a run shows what it does.
 */
async function onSitesTab(fx: Ctx, agent: Agent, label: string, ajay: boolean): Promise<void> {
  if (ajay) {
    await asAjay(fx, agent, label);
    return;
  }
  await openPage(fx, '/');
  await createFromEssentials(agent, name(label), address(label));
  await openClient(agent, name(label), 'Sites & Departments');
}

/**
 * Whether the rows Import history lists as not imported are exactly the planted bad ones: by the name each held in the
 * file, or by its row number, counted from the first row of data or from the file's first line (the header).
 */
function planted(skipped: readonly { row: number | null; name: string }[], names: readonly string[], dataRows: readonly number[]): boolean {
  const same = <T>(a: readonly T[], b: readonly T[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  const rows = skipped.map((s) => s.row);
  return same(skipped.map((s) => s.name), names) || same(rows, dataRows) || same(rows, dataRows.map((r) => r + 1));
}

const departmentOf = async (agent: Agent, email: string) => (await placeOf(agent, email)).department;

/** Time that must pass: wait until more than `ms` have gone by since `since` (Date.now()), by the clock. */
const waitPast = (since: number, ms: number) =>
  expect.poll(() => Date.now() - since, { timeout: ms + 2 * 60_000, interval: 5_000, message: `more than ${ms / 1000} s have passed` }).toBeGreaterThan(ms);

describe('Security policy', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  test('security policy edits are a draft until saved', { tags: ['BEH-OM-18', 'SIT-OM-04', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('policy-draft');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('policy-draft'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const before = await policyShown(agent);

    // SIT-OM-04 step 2: lower both, one step each (a new client's policy was 60 minutes and 3 on 1 Dec 2026).
    const lowered = { timeout: before.timeout - 15, limit: before.limit - 1 };
    await agent.act(SET_POLICY, { params: { timeout: unique(String(lowered.timeout)), limit: unique(String(lowered.limit)) } });
    expect(await policyShown(agent), 'both values are lowered on screen').toEqual(lowered);
    expect((await agent.extract('how many unsaved changes the security policy section says it has, as a number', { schema: COUNT })).count).toBe(2);
    await agent.act(RELOAD_SETTINGS);
    await pageLoaded(screen);
    expect(await policyShown(agent)).toEqual(before);
  });

  // Brief, "Points to note": "Lowering the session limit shows no count or warning before it is saved." So no count or
  // warning while the values are lowered, nor once Save is pressed; a plain confirmation, if one comes, is confirmed
  // once (the brief rules out only a count or a warning). The lowered values are what is kept. SIT-OM-04 "No other
  // client changes": the setup's client, never changed by any test, keeps its policy.
  test('a lowered session timeout and session limit are kept once saved, with no count shown first', { tags: ['sanity', 'BEH-OM-18', 'SIT-OM-04', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('policy-saved');
    const other = sharedClient().name;
    await openPage({ app, browser, screen }, '/');
    await openClient(agent, other, 'Settings');
    await pageLoaded(screen);
    const otherBefore = await policyShown(agent);
    await createFromEssentials(agent, client, address('policy-saved'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const before = await policyShown(agent);

    const lowered = { timeout: before.timeout - 15, limit: before.limit - 1 };
    await agent.act(SET_POLICY, { params: { timeout: unique(String(lowered.timeout)), limit: unique(String(lowered.limit)) } });
    expect(await policyShown(agent), 'both values are lowered on screen').toEqual(lowered);
    await agent.assert(NO_COUNT);
    await agent.act('press "Save" in the security policy once and stop at whatever the screen shows next; confirm nothing yet');
    await agent.assert(NO_COUNT);
    await agent.act('if a confirmation is open, confirm it once; stop when the security policy is shown');
    await agent.act('open the "Overview" tab, then open the "Settings" tab again and stop when it has loaded');
    await pageLoaded(screen);
    expect(await policyShown(agent), 'the lowered values are saved, with nothing confirmed').toEqual(lowered);

    await openClient(agent, other, 'Settings');
    await pageLoaded(screen);
    expect(await policyShown(agent), 'no other client changes').toEqual(otherBefore);
  });

  // A slider holds no value outside its track (1 Dec 2026: "Min 15 min", "Max 240 min"; typing "241 min" did nothing):
  // the test pushes each slider past both ends, saves, and reads what is kept. "The platform's range" is one range for
  // every organization: the client's is compared with My Organization's, read only. A request sent with a value
  // outside the range, past the screen, is in coverage.ts.
  test('a session timeout or session limit outside the platform\'s range is refused', { tags: ['BEH-OM-18', 'SIT-OM-04', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('policy-range');
    // Each bound with the unit the screen states it in (empty for the limit, a count), in minutes for the timeout.
    const rangeShown = async () => {
      const ranges = await agent.extract('the smallest and the largest session timeout, and the smallest and the largest concurrent session limit, that the security policy allows, as the screen states them: each range as two numbers and the unit they are in, exactly as written (empty when there is none)', { schema: RANGES });
      return {
        timeout: { min: minutes(ranges.timeout.min, ranges.timeout.unit), max: minutes(ranges.timeout.max, ranges.timeout.unit) },
        limit: { min: ranges.limit.min, max: ranges.limit.max },
      };
    };
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation, open its "Settings" tab, and stop when its security policy has loaded; change nothing');
    await pageLoaded(screen);
    const platform = await rangeShown();
    await createFromEssentials(agent, client, address('policy-range'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const range = await rangeShown();
    expect(range, 'a client\'s range is the platform\'s, the same as My Organization\'s').toEqual(platform);

    for (const [field, slider] of [['timeout', 'Session timeout'], ['limit', 'Concurrent session limit']] as const) {
      for (const [end, key] of [['largest', 'Right'], ['smallest', 'Left']] as const) {
        await agent.act(`move the "${slider}" slider past its ${end} value: press the ${key} arrow key on it until its value stops changing, then twice more; then press "Save" in the security policy once, confirming if asked, and stop at whatever the screen shows next`);
        await agent.act(RELOAD_SETTINGS);
        await pageLoaded(screen);
        const kept = (await policyShown(agent))[field];
        expect(kept, `the ${slider} kept after pushing past its ${end} value is within ${range[field].min} to ${range[field].max}`).toBeGreaterThanOrEqual(range[field].min);
        expect(kept).toBeLessThanOrEqual(range[field].max);
      }
    }
  });

  // SIT-OM-04 step 3 "People above the new limit lose their oldest sessions (IAM). He is not shown a count first." and
  // "Finserve signs in under the stricter policy the same day. No other client changes.", on a client of the test's own
  // with one member: a test inbox invited into it through the organization switcher, signed in as many times as the
  // limit allows, more than a minute apart so that each session's start tells it from the others (each sign-in in a
  // cleared browser leaves its session open, as tests/iam/sessions.e2e.ts does). A second client of the test's own has
  // a member at its own limit too. The MSP admin lowers the first client's limit by one while its member is at the old
  // limit: no count or warning is shown before or at the save. The oldest session ends; a sign-in after the save still
  // leaves no more sessions than the new limit; the other client's member keeps every session. Members sign in through
  // their client's own link (BEH-IAM-02). The shorter timeout is the next test's.
  test('lowering a client\'s session limit ends its members\' oldest sessions, with no count shown first, and their next sign-in keeps to it; no other client\'s sessions change', { tags: ['BEH-OM-18', 'SIT-OM-04', 'P1'], timeout: 50 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const [client, other] = [name('policy-members'), name('policy-other')];
    const [member, otherMember] = [address('policy-member'), address('policy-other-member')];
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, address('policy-members'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const before = await policyShown(agent);
    expect(before.limit, 'a session limit that can be lowered by one').toBeGreaterThan(1);
    await inOrganization(agent, client, own, () => agent.act(INVITE, { params: { email: unique(member) } }));

    // The other client's member, at that client's own limit.
    await createFromEssentials(agent, other, address('policy-other'));
    await openClient(agent, other, 'Settings');
    await pageLoaded(screen);
    const otherLimit = (await policyShown(agent)).limit;
    const otherSlug = await memberOf(fx, agent, other, own, otherMember, 'Other');
    for (let i = 1; i < otherLimit; i++) await signInAtClient(fx, agent, otherSlug, otherMember);

    let last = 0;
    for (let i = 0; i < before.limit; i++) {
      if (i === 0) await signInThroughLink(fx, agent, { name: client, slug }, member, 'Member');
      else {
        await waitPast(last, 61_000);
        await signInAtClient(fx, agent, slug, member);
      }
      last = Date.now();
    }
    await adminSignIn(fx);
    await openPage(fx, '/');
    const full = await inOrganization(agent, client, own, () => sessionsOf(agent, member));
    expect(full, `one session per sign-in, up to the limit of ${before.limit}`).toHaveLength(before.limit);
    expect(new Set(full.map((s) => s.started)).size, `each session's start is its own: ${full.map((s) => s.started).join(' | ')}`).toBe(full.length);
    const otherBefore = await inOrganization(agent, other, own, () => sessionsOf(agent, otherMember));
    expect(otherBefore, `the other client's member is at its limit of ${otherLimit}`).toHaveLength(otherLimit);

    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    await agent.act(SET_POLICY, { params: { timeout: unique(String(before.timeout)), limit: unique(String(before.limit - 1)) } });
    await agent.assert(NO_COUNT);
    await agent.act('press "Save" in the security policy once and stop at whatever the screen shows next; confirm nothing yet');
    await agent.assert(NO_COUNT);
    await agent.act('if a confirmation is open, confirm it once; stop when the security policy is shown saved');
    const after = await inOrganization(agent, client, own, () => sessionsOf(agent, member));
    const newestFirst = full.map((s) => s.started).sort().reverse();
    expect(after.map((s) => s.started).sort().reverse(), 'the oldest session ended and the newer ones stay').toEqual(newestFirst.slice(0, before.limit - 1));
    expect(await inOrganization(agent, other, own, () => sessionsOf(agent, otherMember)), 'no other client\'s sessions change').toEqual(otherBefore);

    await signInAtClient(fx, agent, slug, member);
    await adminSignIn(fx);
    await openPage(fx, '/');
    expect(await inOrganization(agent, client, own, () => sessionsOf(agent, member)), 'a sign-in under the new limit').toHaveLength(before.limit - 1);
  });

  // SIT-OM-04 "Finserve signs in under the stricter policy the same day" and BEH-OM-18 "A shorter timeout applies from
  // each session's next check", on a client of the test's own. The session exists before the timeout is shortened: a
  // member signs in through the client's link under the client's first timeout, and that login is kept aside
  // (keepLogin); brought back at once, it works. Then the MSP admin lowers the client's session timeout to the shortest
  // the slider allows and saves it. The browser holds no member login meanwhile, so nothing touches the session while
  // it sits idle past the new timeout (time that must pass, counted from the save: the timeout itself, read from the
  // screen, 15 minutes on 1 Dec 2026, and a minute more), far less than the timeout it was started under; brought back
  // after, its next check ends it. The member then signs in again, under that policy, and that new session, kept aside
  // and left idle the shorter timeout and a minute more, is ended too.
  test('a shorter session timeout ends a member\'s session once it has sat idle that long, and they sign in again under it', { tags: ['BEH-OM-18', 'SIT-OM-04', 'P1'], timeout: 90 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('policy-idle');
    const member = address('policy-idle-member');
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, address('policy-idle'));
    await inOrganization(agent, client, own, () => agent.act(INVITE, { params: { email: unique(member) } }));
    await signInThroughLink(fx, agent, { name: client, slug }, member, 'Idle');
    const kept = await keepLogin(fx);
    await bringBackLogin(fx, kept);
    expect((await currentOrganization(agent)).toLowerCase(), 'the kept login works when brought back at once').toBe(client.toLowerCase());
    const lastUse = Date.now();
    await app.clearState();

    await adminSignIn(fx);
    await openPage(fx, '/');
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const lowest = await agent.extract('the smallest session timeout the security policy allows, as the screen states it: a number and its unit exactly as written', { schema: z.object({ value: z.number(), unit: z.string() }) });
    const shortest = minutes(lowest.value, lowest.unit);
    expect(shortest, 'a timeout shorter than the one the member\'s session started under').toBeLessThan(before.timeout);
    await agent.act(SET_POLICY, { params: { timeout: unique(String(shortest)), limit: unique(String(before.limit)) } });
    await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when the security policy is shown saved');
    const savedAt = Date.now();
    await agent.act(RELOAD_SETTINGS);
    await pageLoaded(screen);
    expect(await policyShown(agent), 'the shorter timeout is saved').toEqual({ timeout: shortest, limit: before.limit });
    expect(savedAt - lastUse + (shortest + 1) * 60_000, 'the session is brought back before the timeout it started under would end it').toBeLessThan(before.timeout * 60_000);
    await app.clearState();
    await expect.poll(() => Date.now() - savedAt, { timeout: (shortest + 5) * 60_000, interval: 30_000, message: 'the session sits idle for the shorter timeout and a minute more, counted from the save' })
      .toBeGreaterThan((shortest + 1) * 60_000);

    await bringBackLogin(fx, kept);
    await expectNotSignedIn({ app, agent });
    await signInAtClient(fx, agent, slug, member);
    expect((await currentOrganization(agent)).toLowerCase(), 'the member signs in again under the stricter policy').toBe(client.toLowerCase());
    // A session started after the save is under the shorter timeout too.
    const again = await keepLogin(fx);
    const signedInAt = Date.now();
    await app.clearState();
    await waitPast(signedInAt, (shortest + 1) * 60_000);
    await bringBackLogin(fx, again);
    await expectNotSignedIn({ app, agent });
    await adminSignIn(fx);
  });

  // BEH-OM-18 "of two saves at once the second is refused", on a client of the test's own, with no members: two tabs of
  // the admin's browser open its security policy before either saves, each sets values of its own, and they save in
  // turn. The second save, from a screen loaded before the first, must be refused, and the first's values are the
  // ones kept. Two admins on two logins at once are in coverage.ts.
  test('of two saves of a client\'s security policy at once, the second is refused', { tags: ['BEH-OM-18', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('policy-race');
    await openPage(fx, '/');
    await createFromEssentials(agent, client, address('policy-race'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const before = await policyShown(agent);
    const first = { timeout: before.timeout - 15, limit: before.limit };
    const second = { timeout: before.timeout, limit: before.limit - 1 };
    await agent.act(SET_POLICY, { params: { timeout: unique(String(first.timeout)), limit: unique(String(first.limit)) } });
    const firstTab = browser.tabs().find((t) => t.isActive())!;
    await browser.newTab();
    await openPage(fx, '/');
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    await agent.act(SET_POLICY, { params: { timeout: unique(String(second.timeout)), limit: unique(String(second.limit)) } });
    const secondTab = browser.tabs().find((t) => t.isActive())!;

    await firstTab.activate();
    await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when the security policy is shown saved');
    await secondTab.activate();
    await agent.act(SAVE_STALE);
    const answer = await staleSaveAnswer(agent);
    expect(answer.saved, `the second save is not applied: ${answer.message}`).toBe(false);
    expect(answer.refused, `the second save, from a screen loaded before the first, is refused: ${answer.message}`).toBe(true);
    await agent.act(RELOAD_SETTINGS);
    await pageLoaded(screen);
    expect(await policyShown(agent), 'the first save is the one kept').toEqual(first);
  });
});

describe('Allowed domains', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  // 1 Dec 2026: the domain was added (the section's count went 0 → 1), but the test read the domains with the tab on
  // its Security policy section and found none; `domainsShown` opens the Allowed domains section first.
  test('one allowed domain may sit on two organizations, and both stand', { tags: ['sanity', 'BEH-OM-19', 'SIT-OM-04', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const first = name('domain-a');
    const second = name('domain-b');
    const domain = `${name('shared-domain')}.example.com`;
    await openPage({ app, browser, screen }, '/');
    for (const client of [first, second]) {
      await createFromEssentials(agent, client, address(client.slice(-8)));
      await openClient(agent, client, 'Settings');
      await agent.act('open the "Allowed domains" section, add the allowed domain {domain}, save it once, and stop when the allowed domains list it', { params: { domain: unique(domain) } });
    }
    for (const client of [first, second]) {
      await openClient(agent, client, 'Overview');
      await pageLoaded(screen);
      expect(await domainsShown(agent), `${client} lists the domain`).toContain(domain);
    }
  });

  // SIT-OM-04 step 4: "He adds partners.finserve.com. Pinecrest Insurance already lists finserve.com, and both stand."
  // BEH-OM-19 "Allowed domains belong to one organization": each client lists its own domain and not the other's.
  test('a subdomain may be added while another client lists its parent domain, and both stand', { tags: ['BEH-OM-19', 'SIT-OM-04', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const parent = `${name('parent-domain')}.example.com`;
    const listed = [[name('domain-parent'), parent], [name('domain-sub'), `partners.${parent}`]] as const;
    await openPage({ app, browser, screen }, '/');
    for (const [client, domain] of listed) {
      await createFromEssentials(agent, client, address(client.slice(-13)));
      await openClient(agent, client, 'Settings');
      await agent.act('open the "Allowed domains" section, add the allowed domain {domain}, save it once, and stop when the allowed domains list it', { params: { domain: unique(domain) } });
    }
    // Read after both saves: the parent's client keeps its domain once the subdomain is added.
    for (const [client, domain] of listed) {
      await openClient(agent, client, 'Overview');
      await pageLoaded(screen);
      const domains = await domainsShown(agent);
      expect(domains, `${client} lists ${domain}`).toContain(domain);
      const others = listed.filter(([c]) => c !== client).map(([, d]) => d);
      expect(domains.filter((d) => others.includes(d)), `${client} does not list the other client's domain`).toEqual([]);
    }
  });

  // SIT-OM-04 step 5 "A new Pinecrest hire with a finserve.com address is invited by hand, not placed by domain (IAM)",
  // its watch-for "a person placed by their email domain", and BEH-OM-19 "No organization claims a person by domain, so
  // a shared domain never puts anyone in either organization". Two clients of the test's own list the test inboxes'
  // domain. A new hire of that domain, in no organization yet, tries each client's own sign-in link (BEH-IAM-02) and
  // is let into neither, and neither client lists them. Invited by hand into one, they sign in there; the other still
  // does not list them. Each client's people are read through the organization switcher.
  test('nobody is placed in a client by their email domain: a person of a domain two clients list joins one only when invited by hand', { tags: ['BEH-OM-19', 'SIT-OM-04', 'P1'], timeout: 25 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const clients = [name('placing-a'), name('placing-b')];
    const person = address('placing-hire');
    const domain = person.split('@')[1];
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slugs: string[] = [];
    for (const client of clients) {
      slugs.push(await createFromEssentials(agent, client, address(client.slice(-9))));
      await openClient(agent, client, 'Settings');
      await agent.act('open the "Allowed domains" section, add the allowed domain {domain}, save it once, and stop when the allowed domains list it', { params: { domain: unique(domain) } });
      expect(await domainsShown(agent), `${client} lists the person's domain`).toContain(domain);
    }

    // Uninvited, at each client's own link: not let in.
    for (const slug of slugs) {
      await tryAtClient(fx, agent, slug, person);
      await expectNotSignedIn({ app, agent });
    }
    await adminSignIn(fx);
    await openPage(fx, '/');
    for (const client of clients) {
      expect(await inOrganization(agent, client, own, () => peopleShown(agent, person)), `nobody is placed in ${client} by domain`).not.toContain(person);
    }

    // Invited by hand into the first: in it, and still not in the second.
    const invited = await inOrganization(agent, clients[0], own, async () => {
      await agent.act(INVITE, { params: { email: unique(person) } });
      return peopleShown(agent, person);
    });
    expect(invited, 'invited by hand, the person is in the client').toContain(person);
    await signInThroughLink(fx, agent, { name: clients[0], slug: slugs[0] }, person, 'Hire');
    await adminSignIn(fx);
    await openPage(fx, '/');
    expect(await inOrganization(agent, clients[1], own, () => peopleShown(agent, person)), 'the shared domain does not put them in the other client').not.toContain(person);
  });

  // BEH-OM-19 "Zero domains is valid and means invite-only": a client of the test's own with no allowed domain; a
  // test inbox nobody invited tries its own sign-in link (BEH-IAM-02), is not let in, and the client does not list them.
  test('an organization with no allowed domains is valid', { tags: ['BEH-OM-19', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('no-domains');
    const uninvited = address('no-domains-uninvited');
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, address('no-domains'));
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    expect(await domainsShown(agent)).toEqual([]);
    await agent.assert('the allowed domains section shows no error and does not ask for a domain before the organization can be used');

    await tryAtClient(fx, agent, slug, uninvited);
    await expectNotSignedIn({ app, agent });
    await adminSignIn(fx);
    await openPage(fx, '/');
    expect(await inOrganization(agent, client, own, () => peopleShown(agent, uninvited)), 'invite-only: nobody uninvited is in it').not.toContain(uninvited);
  });
});

describe('Sites and departments', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  // 1 Dec 2026: with a name already used, the "Add site" button stayed disabled (the department form also says
  // "Unique within this organization."): the agent is no longer asked to press it, only to read whether it can.
  test('site names are unique within an organization', { tags: ['BEH-OM-20', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('site-unique');
    const site = `${client} Branch`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('site-unique'));
    await openClient(agent, client, 'Sites & Departments');
    await agent.act('add a site named {site}, save it once, and stop when the sites list it', { params: { site: unique(site) } });
    await agent.act('press "Add site", type {site} as the site name, and stop; do not save', { params: { site: unique(site) } });
    await agent.assert('the form does not let a second site named {site} be added: its "Add site" button cannot be used, or the form says the name is already used', { params: { site: unique(site) } });
    await agent.act('close the form without saving and stop when the sites are listed');
    await pageLoaded(screen);
    expect((await namesShown(agent, 'the name of every site listed')).filter((n) => n === site)).toHaveLength(1);
  });

  // SIT-OM-12 step 4, and BEH-OM-20: a site added on this tab is not the headquarters (brief, "Points to note"), so
  // both are added, then marked in turn. The first mark is read before the second is made, so that the old HQ is seen
  // to hold the mark it then loses; the second is read with no reload in between ("at once"). The known bug was seen
  // with the MSP admin on 1 Dec 2026, so that version keeps the mark; Ajay's (the story's) has not run yet, and is not
  // marked until a run shows what it does.
  const oneHq = (label: string, ajay: boolean) => async ({ app, browser, screen, agent }: Fx) => {
    const client = name(label);
    const [oldHq, newHq] = [`${client} Old HQ`, `${client} London HQ`];
    await onSitesTab({ app, browser, screen }, agent, label, ajay);
    for (const site of [oldHq, newHq]) {
      await agent.act('add a site named {site}, save it once, and stop when the sites list it', { params: { site: unique(site) } });
    }
    await agent.act(MAKE_HQ, { params: { site: unique(oldHq) } });
    await pageLoaded(screen);
    expect(await headquarters(agent), 'the old HQ holds the mark').toEqual([oldHq]);
    await agent.act(MAKE_HQ, { params: { site: unique(newHq) } });
    await pageLoaded(screen);
    expect(await headquarters(agent), 'the new HQ alone holds it, at once').toEqual([newHq]);
  };
  test('at most one site is the headquarters: a new headquarters takes the mark from the old one', {
    ...knownBug('1 Dec 2026: "Make HQ" from a site\'s row menu opened "Edit site" with "Headquarters" already ticked and "Save changes" disabled, on either site; the list showed no headquarters (results/settings-sites-and-departments-at-most-28167eead5cb7f36)', 'BEH-OM-20', 'P1'),
    timeout: 8 * 60_000,
  }, oneHq('one-hq-msp', false));
  test('at most one site is the headquarters: a new headquarters takes the mark from the old one, as the client\'s own admin', {
    tags: ['BEH-OM-20', 'SIT-OM-12', 'P1'],
    timeout: 12 * 60_000,
  }, oneHq('one-hq', true));

  test('department names are unique within an organization', { tags: ['BEH-OM-20', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('dept-unique');
    const department = `${client} Finance`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('dept-unique'));
    await openClient(agent, client, 'Sites & Departments');
    await agent.act('add a department named {department} at the top level, save it once, and stop when the departments list it', { params: { department: unique(department) } });
    await agent.act('press "Add department", keep it at the top level, type {department} as the department name, and stop; do not save', { params: { department: unique(department) } });
    await agent.assert('the form does not let a second department named {department} be added: its "Add department" button cannot be used, or the form says the name is already used', { params: { department: unique(department) } });
    await agent.act('close the form without saving and stop when the departments are listed');
    await pageLoaded(screen);
    expect((await namesShown(agent, 'the name of every department listed, at every level')).filter((n) => n === department)).toHaveLength(1);
  });

  // SIT-OM-12 step 5, Ajay's: a parent with two sub-departments, and a people record in one of them. The person is
  // Ajay himself, a person of the client: his own record's department is set, then read after the deletion. The
  // brief's words, "Deleted department", are compared exactly.
  test('deleting a department deletes its branch, after a warning with the count, and a person\'s record then reads "Deleted department"', { tags: ['BEH-OM-20', 'SIT-OM-12', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('dept-branch');
    const [parent, childA, childB] = [`${client} Ops`, `${client} Ops North`, `${client} Ops South`];
    const ajay = await asAjay({ app, browser, screen }, agent, 'dept-branch');
    await agent.act('add a department named {parent} at the top level, then two departments under it named {a} and {b}, saving each once, and stop when the departments list all three', { params: { parent: unique(parent), a: unique(childA), b: unique(childB) } });
    await agent.act('open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email, set their department to {department}, save once, and stop when the profile shows it', { params: { email: unique(ajay), department: unique(childA) } });
    expect(await departmentOf(agent, ajay), 'the person is in the sub-department').toBe(childA);

    await agent.act(OPEN_OWN_TAB, { params: { tab: 'Sites & Departments' } });
    await agent.act('delete the department {parent} and stop when the warning before the deletion is shown; confirm nothing yet', { params: { parent: unique(parent) } });
    // "after a warning with the count": the branch is the parent and its two sub-departments. The brief does not say
    // whether the parent is counted (an open question in coverage.ts), so 2 and 3 are both the branch's count.
    expect([2, 3], 'the warning states the branch\'s count').toContain((await agent.extract(WARNED_COUNT, { schema: WARNED })).count);
    await agent.act('confirm the deletion once and stop when the departments are listed');
    await pageLoaded(screen);
    expect((await namesShown(agent, 'the name of every department listed, at every level')).filter((n) => [parent, childA, childB].includes(n))).toEqual([]);
    expect(await departmentOf(agent, ajay), 'the people record').toBe('Deleted department');
  });

  // BEH-OM-20 "A deleted site or department reads "Deleted site" or "Deleted department" elsewhere, and a renamed one
  // shows its new name", "elsewhere" being a person's record (SIT-OM-12 step 5), as Ajay on a client of the test's own:
  // his own record is given a site and a department of the test's, both are renamed, then the site is deleted; his
  // record is read after each step. "Deleted department" is the test above's. The brief's "Deleted site" is compared exactly.
  test('a renamed site or department shows its new name on a person\'s record, and a deleted site reads "Deleted site"', { tags: ['BEH-OM-20', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('renamed');
    const [site, department] = [`${client} Leeds`, `${client} Risk`];
    const [newSite, newDepartment] = [`${client} Leeds North`, `${client} Risk Audit`];
    const ajay = await asAjay({ app, browser, screen }, agent, 'renamed');
    await agent.act('add a site named {site} and save it once, then add a department named {department} at the top level and save it once, and stop when both are listed', { params: { site: unique(site), department: unique(department) } });
    await agent.act('open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email, set their site to {site} and their department to {department}, save once, and stop when the profile shows them', { params: { email: unique(ajay), site: unique(site), department: unique(department) } });
    expect(await placeOf(agent, ajay), 'the person is in the site and the department').toEqual({ site, department });

    await agent.act(OPEN_OWN_TAB, { params: { tab: 'Sites & Departments' } });
    await agent.act('rename the site {site} to {newSite} and the department {department} to {newDepartment}, saving each once, and stop when both are listed under their new names', { params: { site: unique(site), newSite: unique(newSite), department: unique(department), newDepartment: unique(newDepartment) } });
    expect(await placeOf(agent, ajay), 'the people record shows the new names').toEqual({ site: newSite, department: newDepartment });

    await agent.act(OPEN_OWN_TAB, { params: { tab: 'Sites & Departments' } });
    await agent.act('delete the site {site} with "Delete site" from its row\'s menu, confirming once if asked, and stop when the sites are listed', { params: { site: unique(newSite) } });
    await pageLoaded(screen);
    expect(await namesShown(agent, 'the name of every site listed'), 'the site is deleted').not.toContain(newSite);
    expect((await placeOf(agent, ajay)).site, 'the people record').toBe('Deleted site');
  });

  // SIT-OM-12 steps 1-2, Ajay's, as the story has them: 300 branches, four bad rows (two with no name, two repeating a
  // name already in the file); the import runs while he works elsewhere; the notice says 296; Import history gives a
  // reason beside each bad row, and the rows it lists are the four planted ones; the four, put right, are loaded again
  // and every row is accounted for. The known bug was seen with the MSP admin on 1 Dec 2026: that version keeps the
  // mark; Ajay's (the story's) has not run yet, and is not marked until a run shows what it does.
  const sitesImport = (label: string, ajay: boolean) => async ({ app, browser, screen, agent }: Fx) => {
    const client = name(label);
    const good = Array.from({ length: 296 }, (_, i) => `${client} Branch ${i + 1}`);
    const fixed = Array.from({ length: 4 }, (_, i) => `${client} Fixed ${i + 1}`);
    // Data rows 101 and 299 have no name; 102 and 300 repeat rows 1 and 2.
    const file = csvFile(`${client}-sites.csv`, [['name'], ...good.slice(0, 100).map((g) => [g]), [''], [good[0]], ...good.slice(100).map((g) => [g]), [''], [good[1]]]);
    const fixFile = csvFile(`${client}-sites-fixed.csv`, [['name'], ...fixed.map((f) => [f])]);
    const fileName = file.split('/').at(-1)!;
    await onSitesTab({ app, browser, screen }, agent, label, ajay);
    await agent.act(`${IMPORT('sites', 'map its "name" column to Name')}, and stop as soon as it has started; do not wait for it to finish`, { params: { file: unique(file) } });

    // Working meanwhile: the import has started and is not finished when the admin leaves the tab, and the rest of the
    // page answers. A meaning, judged on the screen: the brief names no status word.
    await agent.assert('the import of this file has started and has not finished yet');
    await agent.act('open the "Details" tab, then the "Settings" tab, and stop when it has loaded');
    await pageLoaded(screen);
    await agent.assert('the Settings tab shows the security policy, with no error message');
    // He worked while it ran: back on the tab at once, the import is still not complete.
    await agent.act('open the "Sites & Departments" tab and stop as soon as it has loaded; do not wait for the import');
    expect((await agent.extract('whether the sites import started a moment ago is still in progress on this tab: started and not yet complete', { schema: z.object({ running: z.boolean() }) })).running, 'the import was still running while he worked on the other tabs').toBe(true);
    await agent.act('open the "Sites & Departments" tab and stop when it says the import of {file} is complete', { params: { file: unique(fileName) } });
    expect((await agent.extract('the number of rows the notice about the import of this file says were imported, as a number', { schema: COUNT })).count).toBe(296);

    await agent.act('open "Import history" and stop when the import of {file} is shown with its results', { params: { file: unique(fileName) } });
    const results = await agent.extract(NOT_IMPORTED, { schema: SKIPPED });
    expect(results.imported).toBe(296);
    expect(results.skipped).toHaveLength(4);
    expect(results.skipped.filter((s) => !s.reason.trim()), 'a reason beside each bad row').toEqual([]);
    expect(planted(results.skipped, ['', '', good[0], good[1]], [101, 102, 299, 300]), `the rows not imported are the four bad ones: ${JSON.stringify(results.skipped)}`).toBe(true);

    await agent.act(`close Import history, ${IMPORT('sites', 'map its "name" column to Name')}, and stop when the screen says the import is complete`, { params: { file: unique(fixFile) } });
    await pageLoaded(screen);
    expect((await agent.extract('the number of sites this organization has, as the Sites & Departments tab states it, as a number', { schema: COUNT })).count).toBe(300);
  };
  test('a sites import of 300 rows takes the 296 good ones while the admin keeps working, and gives a reason beside each bad row', {
    ...knownBug('1 Dec 2026: with the 300-row file uploaded and only "name" mapped to Name, "Import 300 sites" answered with the banner "crud: validation failed: the request body carries a field that is not declared"; the dialog stayed on "Map fields" and the Sites table read "No sites yet" (results/settings-sites-and-departments-a-sites-7a83266c7933c349)', 'BEH-OM-20', 'P1'),
    timeout: 16 * 60_000,
  }, sitesImport('sites-import-msp', false));
  test('a sites import of 300 rows takes the 296 good ones while the admin keeps working, and gives a reason beside each bad row, as the client\'s own admin', {
    tags: ['BEH-OM-20', 'SIT-OM-12', 'P1'],
    timeout: 20 * 60_000,
  }, sitesImport('sites-import', true));

  // SIT-OM-12 step 3 and EX-OM-20.1. The known bug was seen with the MSP admin on 1 Dec 2026: that version keeps the
  // mark; Ajay's (the story's) has not run yet, and is not marked until a run shows what it does. The results file is downloaded from Import
  // history and read in code, as IAM's tests read theirs (tests/iam/imports.ts): no organisation trace has shown its
  // columns yet, so each row's reason is read from the columns whose name speaks of a reason, an error or a message
  // (IAM's file, 27 Nov 2026: "Result: Errors"); a file with none of them fails here with its columns.
  const departmentsImport = (label: string, ajay: boolean) => async ({ app, browser, screen, agent }: Fx) => {
    const client = name(label);
    const [ops, support, orphan, under1, under2] = ['Ops', 'Support', 'Retail Lending', 'Mortgages', 'Cards'].map((d) => `${client} ${d}`);
    const missing = `${client} Retail Banking`;
    // Data rows 3 to 5: the row whose parent does not exist, and the two under it.
    const file = csvFile(`${client}-departments.csv`, [['name', 'parent'], [ops, ''], [support, ops], [orphan, missing], [under1, orphan], [under2, orphan]]);
    await onSitesTab({ app, browser, screen }, agent, label, ajay);
    await agent.act(`${IMPORT('departments', 'map its "name" column to Name and its "parent" column to Parent Name')}, and stop when the screen says the import is complete`, { params: { file: unique(file) } });
    await pageLoaded(screen);
    const listed = await namesShown(agent, 'the name of every department listed, at every level');
    expect(listed).toEqual(expect.arrayContaining([ops, support]));
    expect(listed.filter((n) => [orphan, under1, under2].includes(n))).toEqual([]);
    await agent.act('open "Import history" and stop when the import of {file} is shown with its results', { params: { file: unique(file.split('/').at(-1)!) } });
    const results = await agent.extract(NOT_IMPORTED, { schema: SKIPPED });
    expect(results.imported).toBe(2);
    expect(results.skipped).toHaveLength(3);
    expect(results.skipped.filter((s) => !s.reason.trim()), 'a reason beside each skipped row').toEqual([]);
    expect(planted(results.skipped, [orphan, under1, under2], [3, 4, 5]), `the rows skipped are the orphan and the two below it: ${JSON.stringify(results.skipped)}`).toBe(true);

    const download = await browser.waitForDownload(async () => {
      await agent.act('in Import history, download the results file of the import of {file}; stop once the download has started', { params: { file: unique(file.split('/').at(-1)!) } });
    });
    const rows = parseCsv(readFileSync(download.absolutePath, 'utf8'));
    const reasonOf = (department: string) => {
      const row = rows.find((r) => Object.values(r).some((v) => v.trim() === department));
      return row && Object.entries(row).filter(([column]) => /reason|error|message/i.test(column)).map(([, v]) => v.trim()).join(' ');
    };
    const read = `the results file: ${JSON.stringify(rows)}`;
    for (const skipped of [orphan, under1, under2]) expect(reasonOf(skipped), `${read}: a reason for the skipped row ${skipped}`).toBeTruthy();
    // BEH-OM-20 "its results file gives every row's reason": the imported rows too, each with a reason.
    for (const imported of [ops, support]) expect(reasonOf(imported), `${read}: the imported row ${imported} is in the results file, with a reason`).toBeTruthy();
  };
  test('a departments import skips a row whose parent does not exist, and the rows below it', {
    ...knownBug('1 Dec 2026: with the departments file uploaded and "name" mapped to Name and "parent" to Parent Name, "Import 5 departments" answered with the banner "crud: validation failed: the request body carries a field that is not declared"; the dialog stayed on "Map fields"', 'BEH-OM-20', 'EX-OM-20.1', 'P1'),
    timeout: 12 * 60_000,
  }, departmentsImport('dept-import-msp', false));
  test('a departments import skips a row whose parent does not exist, and the rows below it, as the client\'s own admin', {
    tags: ['BEH-OM-20', 'EX-OM-20.1', 'SIT-OM-12', 'P1'],
    timeout: 15 * 60_000,
  }, departmentsImport('dept-import', true));

  // SIT-OM-12 "Finserve's real structure is in place", Ajay's: sites and a department tree imported into his client, a
  // headquarters marked, and all of it read back, within the test's time limit (far less than the brief's afternoon).
  // On 1 Dec 2026 the agent stopped after "Upload", judging it disabled, while the "Map fields" step was coming. The
  // same day both imports failed in the two tests above, and "Make HQ" too; this test is not marked until a run shows
  // it failing for one of those reasons.
  test('a client\'s structure, imported as sites and a department tree with a headquarters, is in place', { tags: ['BEH-OM-20', 'SIT-OM-12', 'P1'], timeout: 18 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('structure');
    const sites = ['London HQ', 'Leeds', 'York'].map((s) => `${client} ${s}`);
    const [ops, north, south] = ['Ops', 'Ops North', 'Ops South'].map((d) => `${client} ${d}`);
    const sitesFile = csvFile(`${client}-sites.csv`, [['name'], ...sites.map((s) => [s])]);
    const departmentsFile = csvFile(`${client}-departments.csv`, [['name', 'parent'], [ops, ''], [north, ops], [south, ops]]);
    await asAjay({ app, browser, screen }, agent, 'structure');
    await agent.act(`${IMPORT('sites', 'map its "name" column to Name')}, and stop when the screen says the import is complete`, { params: { file: unique(sitesFile) } });
    await agent.act(`${IMPORT('departments', 'map its "name" column to Name and its "parent" column to Parent Name')}, and stop when the screen says the import is complete`, { params: { file: unique(departmentsFile) } });
    await agent.act(MAKE_HQ, { params: { site: unique(sites[0]) } });
    await pageLoaded(screen);

    const { sites: listed } = await agent.extract('every site listed: its name, and whether it is marked as the headquarters', { schema: SITES });
    expect(listed).toEqual(expect.arrayContaining(sites.map((s, i) => ({ name: s, headquarters: i === 0 }))));
    expect(listed.filter((s) => s.headquarters).map((s) => s.name)).toEqual([sites[0]]);
    const { departments } = await agent.extract('every department listed, at every level: its name and the name of its parent department (empty at the top level), each exactly as written', { schema: TREE });
    expect(departments).toEqual(expect.arrayContaining([{ name: ops, parent: '' }, { name: north, parent: ops }, { name: south, parent: ops }]));
  });

  // The file is uploaded and, if the import takes it to "Map fields", imported: the brief's limit holds when no row of
  // the file ends up as a site or a department. "Refused" is for the file's size or rows: another error does not count.
  // 900 rows of 2,500 characters: over 2 MB, under 1,000 rows.
  // SIT-OM-12's watch-for is Ajay's (CFG-OM-D): each file is tried by him too, unmarked until a run shows what it does.
  for (const { what, limit, columns, rows, options, ajay } of [
    { what: 'sites', limit: '1,000 rows', columns: ['name'], rows: (client: string) => Array.from({ length: 1001 }, (_, i) => [`${client} Site ${i + 1}`]), options: { tags: ['BEH-OM-20', 'P1'] } },
    { what: 'sites', limit: '2 MB', columns: ['name', 'description'], rows: (client: string) => Array.from({ length: 900 }, (_, i) => [`${client} Big ${i + 1}`, 'x'.repeat(2500)]), options: knownBug('1 Dec 2026: the sites import\'s "Before you upload" reads "Up to 1,000 rows and 10 MB per file", and a 2.2 MB file was attached with no refusal (results/settings-sites-and-departments-a-sites-5601272f86f23a5d)', 'BEH-OM-20', 'P1') },
    { what: 'departments', limit: '1,000 rows', columns: ['name', 'parent'], rows: (client: string) => Array.from({ length: 1001 }, (_, i) => [`${client} Dept ${i + 1}`, '']), options: { tags: ['BEH-OM-20', 'P1'] } },
    { what: 'departments', limit: '2 MB', columns: ['name', 'parent', 'description'], rows: (client: string) => Array.from({ length: 900 }, (_, i) => [`${client} Big ${i + 1}`, '', 'x'.repeat(2500)]), options: { tags: ['BEH-OM-20', 'P1'] } },
  ].flatMap((file) => [{ ...file, ajay: false }, { ...file, options: { tags: ['BEH-OM-20', 'SIT-OM-12', 'P1'] }, ajay: true }])) {
    test(`a ${what} file over ${limit} is refused${ajay ? AJAY : ''}`, { ...options, timeout: (ajay ? 15 : 8) * 60_000 }, async ({ app, browser, screen, agent }) => {
      const label = `${what}-over-${limit.split(' ')[1].toLowerCase()}${ajay ? '-ajay' : ''}`;
      const client = name(label);
      const file = csvFile(`${client}.csv`, [columns, ...rows(client)]);
      await onSitesTab({ app, browser, screen }, agent, label, ajay);
      await agent.act(`press "Import CSV" in the ${what} section, attach the file whose path, exactly as given, is {file}, and press "Upload" once. If the "Map fields" step is shown, map the "name" column to Name and press the button that imports the ${what} once. Stop at whatever the import shows next`, { params: { file: unique(file) } });
      await agent.assert(`the import refuses the file because it is over ${limit}, and nothing was imported`);
      await agent.act('close the import and stop when the Sites & Departments tab is shown');
      await pageLoaded(screen);
      const listed = await namesShown(agent, what === 'sites' ? 'the name of every site listed' : 'the name of every department listed, at every level');
      expect(listed.filter((n) => n.startsWith(client)), `no row of the file is one of the ${what}`).toEqual([]);
    });
  }

  // The other side of "up to 1,000 rows and 2 MB": a file of exactly 1,000 good rows, far under 2 MB, is imported
  // whole. On 1 Dec 2026 both imports failed for another reason (the known bugs of the tests above); these are not
  // marked until a run shows them failing for that reason.
  for (const { what, columns, mapping } of [
    { what: 'sites', columns: ['name'], mapping: 'map its "name" column to Name' },
    { what: 'departments', columns: ['name', 'parent'], mapping: 'map its "name" column to Name and its "parent" column to Parent Name' },
  ]) {
    test(`a ${what} file of 1,000 rows under 2 MB is imported whole`, { tags: ['BEH-OM-20', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const client = name(`${what}-at-limit`);
      const file = csvFile(`${client}.csv`, [columns, ...Array.from({ length: 1000 }, (_, i) => [`${client} ${i + 1}`, ...columns.slice(1).map(() => '')])]);
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, client, address(`${what}-at-limit`));
      await openClient(agent, client, 'Sites & Departments');
      await agent.act(`${IMPORT(what, mapping)}, and stop when the screen says the import is complete`, { params: { file: unique(file) } });
      await pageLoaded(screen);
      expect((await agent.extract(`the number of ${what} this organization has, as the Sites & Departments tab states it, as a number`, { schema: COUNT })).count, `every row is one of the ${what}`).toBe(1000);
    });
  }
});

describe('Portals and hostnames', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  test('an organization has one primary portal, which cannot be deleted', { tags: ['BEH-OM-22', 'SIT-OM-05', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('primary-portal');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('primary-portal'));
    await openClient(agent, client, 'Overview');
    await agent.act(OPEN_PORTALS);
    const portals = await portalsShown(agent);
    const primary = portals.filter((p) => p.primary);
    expect(primary).toHaveLength(1);

    await agent.act('try to delete the portal {portal}, confirming once if asked, and stop at whatever the screen shows next', { params: { portal: unique(primary[0].name) } });
    await agent.assert('the portal {portal} is not deleted: deleting it is refused or not offered', { params: { portal: unique(primary[0].name) } });
    await agent.act(`close whatever is open, ${OPEN_PORTALS}`);
    expect(await portalsShown(agent)).toEqual(portals);
  });

  test('a new primary portal cannot be deleted, and the old one then can', { tags: ['BEH-OM-22', 'SIT-OM-05', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('portal-switch');
    const portal = `${client} Support`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('portal-switch'));
    await openClient(agent, client, 'Overview');
    await agent.act(OPEN_PORTALS);
    const [old] = (await portalsShown(agent)).filter((p) => p.primary);
    await agent.act('add a portal named {portal}, save it once, make it the primary portal, confirming once if asked, and stop when the portals are listed', { params: { portal: unique(portal) } });
    expect((await portalsShown(agent)).filter((p) => p.primary).map((p) => p.name)).toEqual([portal]);

    await agent.act('try to delete the portal {portal}, confirming once if asked, and stop at whatever the screen shows next', { params: { portal: unique(portal) } });
    await agent.assert('the portal {portal} is not deleted: deleting it is refused or not offered', { params: { portal: unique(portal) } });
    await agent.act('close whatever is open, delete the portal {portal}, confirming once if asked, and stop when the portals are listed', { params: { portal: unique(old.name) } });
    // "The old primary can now be deleted": it is gone, and the new primary stays. The brief gives no portal count.
    const left = (await portalsShown(agent)).map((p) => p.name);
    expect(left, 'the old primary is deleted').not.toContain(old.name);
    expect(left, 'the new primary stays').toContain(portal);
  });

  // SIT-OM-05 steps 2 and 3 on a client of the test's own: a host under example.com, whose DNS nobody sets, so the
  // CNAME record is never created and no certificate is issued. A verification that succeeds is in coverage.ts.
  test('a Custom URL of the organization\'s own shows its CNAME record and can be verified, and the portals keep their default addresses', {
    tags: ['SIT-OM-05', 'BEH-OM-22', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('custom-url');
    const host = `${client}.example.com`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('custom-url'));
    await openClient(agent, client, 'Overview');
    await agent.act(OPEN_PORTALS);
    const portals = await portalsShown(agent);
    await agent.act('open the "Branding" tab and stop when it has loaded');
    await pageLoaded(screen);
    const before = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });

    await agent.act('press "Use your own domain", enter {host} as the Custom URL and save it once, and stop when the screen gives the CNAME record to create for it', { params: { host: unique(host) } });
    // BEH-OM-22 "proved by a CNAME record only": every kind of record the screen asks for, read whole.
    const { items: kinds } = await agent.extract('the type of every DNS record the screen asks to be created to prove this Custom URL (such as CNAME, TXT or A), each exactly as written', { schema: ITEMS });
    expect(kinds, 'a CNAME record, and no other kind').toEqual(['CNAME']);
    const record = await agent.extract('the CNAME record the screen gives for the Custom URL: its name (host) and its target (value), each exactly as written', { schema: CNAME });
    expect(record.target, 'the CNAME record has a target').not.toBe('');
    expect([host, `${host}.`, host.split('.')[0]], `the CNAME record is for ${host}: ${record.name}`).toContain(record.name);
    await agent.act('copy the CNAME record with the copy control the screen offers for it, then press "Verify" once, and stop at whatever the screen shows next');

    // "copies the CNAME record": what the copy control put on the clipboard, pasted into the list's search box and read
    // back, holds the record's target.
    await agent.act('close whatever is open without changing anything, open "Client Organizations" from the left navigation, clear the search box, paste into it what was just copied with the keyboard (Ctrl+V), type nothing else, and stop');
    const { pasted } = await agent.extract('the text in the search box of the Client organizations list, exactly as written; empty when it is empty', { schema: z.object({ pasted: z.string() }) });
    expect(pasted, 'the copy control copied the CNAME record').toContain(record.target.replace(/\.$/, ''));

    await openClient(agent, client, 'Branding');
    await pageLoaded(screen);
    const after = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });
    expect(after.customUrl.replace(/^https?:\/\//, ''), 'the Custom URL is kept').toBe(host);
    expect(after.defaultAddress, 'the default address is unchanged').toBe(before.defaultAddress);
    expect((await agent.extract('whether the screen says the Custom URL is verified', { schema: VERIFIED })).verified, 'with no CNAME record, the Custom URL is not verified').toBe(false);
    await agent.act(`open the "Overview" tab, then ${OPEN_PORTALS}`);
    expect(await portalsShown(agent), 'every portal keeps its default address').toEqual(portals);
    // BEH-OM-22 "the portal keeps its default address over HTTPS": opened there, it is served over HTTPS.
    await app.open(webAddress(after.defaultAddress));
    await pageLoaded(screen);
    expect(await browser.url(), 'the default address is served over HTTPS').toMatch(/^https:\/\//);
    await agent.assert('this page is a portal of the organization {client}, working: not an error page and not a warning about the connection or its certificate', { params: { client: unique(client) }, vision: true });
    await openPage({ app, browser, screen }, '/');
  });

  // SIT-OM-05 step 4 and its watch-for "one portal's failure taking another down": the partner portal's own domain is
  // a host under example.com with no CNAME record, so its verification fails; the client's other portal is read before
  // and after.
  test('a portal whose own domain fails verification leaves every other portal as it was', {
    tags: ['SIT-OM-05', 'BEH-OM-22', 'P1'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('portal-fail');
    const partner = `${client} Partner`;
    const host = `${name('partner')}.example.com`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('portal-fail'));
    await openClient(agent, client, 'Overview');
    await agent.act(OPEN_PORTALS);
    await agent.act('add a portal named {portal}, save it once without making it the primary portal, and stop when the portals are listed', { params: { portal: unique(partner) } });
    const before = await portalsShown(agent);
    expect(before.map((p) => p.name), 'the client has its partner portal and another').toContain(partner);
    expect(before.length, 'and at least one other portal').toBeGreaterThan(1);

    await agent.act('set {host} as the own domain of the portal {portal}, save it once, and stop when the screen gives the DNS record to create for it; verify nothing yet', { params: { host: unique(host), portal: unique(partner) } });
    // BEH-OM-22 "a portal's own domain is proved by a CNAME record only": every kind of record the screen asks for.
    const { items: kinds } = await agent.extract('the type of every DNS record the screen asks to be created to prove this portal\'s own domain (such as CNAME, TXT or A), each exactly as written', { schema: ITEMS });
    expect(kinds, 'a CNAME record, and no other kind').toEqual(['CNAME']);
    await agent.act('press "Verify" once for the own domain {host}, and stop when the screen shows the result of that verification', { params: { host: unique(host) } });
    const { domains } = await agent.extract('every portal domain whose verification status the screen shows: the domain, its status exactly as written, and whether that status says the verification failed', { schema: DOMAIN_STATUS });
    const status = domains.find((d) => d.domain.replace(/^https?:\/\//, '') === host);
    expect(status, `a verification status is shown for ${host}: ${JSON.stringify(domains)}`).toBeDefined();
    expect(status!.failed, `the verification of ${host} failed: ${status!.status}`).toBe(true);

    await agent.act(`close whatever is open without changing anything, open the "Overview" tab, then ${OPEN_PORTALS}`);
    const after = await portalsShown(agent);
    expect(after.filter((p) => p.name !== partner), 'every other portal keeps its address and primary mark').toEqual(before.filter((p) => p.name !== partner));
    expect(after.find((p) => p.name === partner)?.address, 'the partner portal keeps its default address').toBe(before.find((p) => p.name === partner)?.address);
    // "Customer Support keeps working": each other portal, opened at its address, is the client's portal at work.
    for (const portal of after.filter((p) => p.name !== partner)) {
      await app.open(webAddress(portal.address));
      await agent.assert('this page is a portal of the organization {client}, working: not an error page and not a page saying the portal is paused or unavailable', { params: { client: unique(client) }, vision: true });
    }
    await openPage({ app, browser, screen }, '/');
  });

  // Random hosts: the client's own slug can never produce them, and no earlier run can have taken them.
  const randomHost = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 10)}.motadata.com`;
  test('a Motadata host is refused as a Custom URL', { tags: ['BEH-OM-23', 'EX-OM-23.1', 'P0'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('motadata-url');
    const host = randomHost('cu');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('motadata-url'));
    await openClient(agent, client, 'Branding');
    await pageLoaded(screen);
    const before = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });

    await agent.act('press "Use your own domain", enter {host} as the Custom URL, and stop; save and verify nothing yet', { params: { host: unique(host) } });
    expect(await noCertificateUpload(agent, 'the Custom URL form now open'), 'nobody uploads a certificate').toEqual([]);
    await agent.act('press save or verify once in the Custom URL form, and stop at whatever the screen shows next');
    await agent.assert('the hostname {host} is refused as the Custom URL', { params: { host: unique(host) } });
    await agent.act('close whatever is open without saving, open the "Overview" tab, then the "Branding" tab again, and stop when it has loaded');
    await pageLoaded(screen);
    // Nothing was kept, and the organization keeps its default address.
    expect(await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL })).toEqual(before);
  });

  test('a Motadata host is refused as a portal\'s own domain', { tags: ['BEH-OM-23', 'EX-OM-23.1', 'P0'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('motadata-portal');
    const host = randomHost('pd');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('motadata-portal'));
    await openClient(agent, client, 'Overview');
    await agent.act(OPEN_PORTALS);
    const before = await portalsShown(agent);

    await agent.act('start setting {host} as the primary portal\'s own domain: enter it in the form for the portal\'s own domain, and stop; save and verify nothing yet', { params: { host: unique(host) } });
    expect(await noCertificateUpload(agent, 'the form for the portal\'s own domain now open'), 'nobody uploads a certificate').toEqual([]);
    await agent.act('press save or verify once in the form for the portal\'s own domain, and stop at whatever the screen shows next');
    await agent.assert('the hostname {host} is refused as the portal\'s domain', { params: { host: unique(host) } });
    await agent.act(`close whatever is open without saving, open the "Overview" tab, then ${OPEN_PORTALS}`);
    // The portals keep their default addresses.
    expect(await portalsShown(agent)).toEqual(before);
  });

  // SIT-OM-05 watch-for "a hostname another customer uses being accepted" and BEH-OM-23 "A hostname already used by
  // any organization's Custom URL or portal on the platform is refused", read as the brief words it: a hostname saved
  // as one organization's Custom URL is "used" by it, verified or not (whether only a verified one counts is an open
  // question in coverage.ts). Client A, of the test's own, saves it; client B, of the test's own, enters it as its
  // Custom URL, then as its primary portal's own domain: both refused, B keeps what it had, and A keeps the hostname.
  test('a hostname another organization\'s Custom URL holds is refused as a Custom URL and as a portal\'s own domain', { tags: ['SIT-OM-05', 'BEH-OM-23', 'P0'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const [holder, taker] = [name('host-holder'), name('host-taker')];
    const host = `${name('held')}.example.com`;
    const BRANDING_AGAIN = 'close whatever is open without saving, open the "Overview" tab, then the "Branding" tab again, and stop when it has loaded';
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, holder, address('host-holder'));
    await createFromEssentials(agent, taker, address('host-taker'));
    await openClient(agent, holder, 'Branding');
    await pageLoaded(screen);
    await agent.act('press "Use your own domain", enter {host} as the Custom URL and save it once, and stop when the screen shows what follows the save', { params: { host: unique(host) } });
    await agent.act(BRANDING_AGAIN);
    await pageLoaded(screen);
    expect((await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL })).customUrl.replace(/^https?:\/\//, ''), 'the first client holds the hostname').toBe(host);

    await openClient(agent, taker, 'Branding');
    await pageLoaded(screen);
    const before = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });
    await agent.act('press "Use your own domain", enter {host} as the Custom URL, press save or verify once, and stop at whatever the screen shows next', { params: { host: unique(host) } });
    await agent.assert('the hostname {host} is refused as the Custom URL', { params: { host: unique(host) } });
    await agent.act(BRANDING_AGAIN);
    await pageLoaded(screen);
    expect(await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL }), 'the second client keeps what it had').toEqual(before);

    await agent.act(`open the "Overview" tab, then ${OPEN_PORTALS}`);
    const portals = await portalsShown(agent);
    await agent.act('start setting {host} as the primary portal\'s own domain: enter it in the form for the portal\'s own domain, press save or verify once, and stop at whatever the screen shows next', { params: { host: unique(host) } });
    await agent.assert('the hostname {host} is refused as the portal\'s domain', { params: { host: unique(host) } });
    await agent.act(`close whatever is open without saving, open the "Overview" tab, then ${OPEN_PORTALS}`);
    expect(await portalsShown(agent), 'the portals keep their addresses').toEqual(portals);
    expect(await ownDomains(agent), 'no portal of the second client holds the hostname').not.toContain(host);

    await openClient(agent, holder, 'Branding');
    await pageLoaded(screen);
    expect((await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL })).customUrl.replace(/^https?:\/\//, ''), 'the first client keeps the hostname').toBe(host);
  });

  // The same watch-for, BEH-OM-23's "or portal": the hostname is saved as the own domain of client A's primary portal
  // (saved, not verified: the same reading as above), and client B enters it as its Custom URL, then as its primary
  // portal's own domain. Both refused; B keeps what it had and A keeps the hostname, each read in code.
  test('a hostname another organization\'s portal holds as its own domain is refused as a Custom URL and as a portal\'s own domain', { tags: ['SIT-OM-05', 'BEH-OM-23', 'P0'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const [holder, taker] = [name('portal-holder'), name('portal-taker')];
    const host = `${name('portal-held')}.example.com`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, holder, address('portal-holder'));
    await createFromEssentials(agent, taker, address('portal-taker'));
    await openClient(agent, holder, 'Overview');
    await agent.act(OPEN_PORTALS);
    await agent.act('set {host} as the primary portal\'s own domain, save it once, and stop when the screen gives the DNS record to create for it; verify nothing', { params: { host: unique(host) } });
    await agent.act(`close whatever is open without changing anything, open the "Overview" tab, then ${OPEN_PORTALS}`);
    expect(await ownDomains(agent), 'the first client\'s portal holds the hostname').toContain(host);

    await openClient(agent, taker, 'Branding');
    await pageLoaded(screen);
    const before = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });
    await agent.act('press "Use your own domain", enter {host} as the Custom URL, press save or verify once, and stop at whatever the screen shows next', { params: { host: unique(host) } });
    await agent.assert('the hostname {host} is refused as the Custom URL', { params: { host: unique(host) } });
    await agent.act('close whatever is open without saving, open the "Overview" tab, then the "Branding" tab again, and stop when it has loaded');
    await pageLoaded(screen);
    expect(await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL }), 'the second client keeps what it had').toEqual(before);

    await agent.act(`open the "Overview" tab, then ${OPEN_PORTALS}`);
    const portals = await portalsShown(agent);
    await agent.act('start setting {host} as the primary portal\'s own domain: enter it in the form for the portal\'s own domain, press save or verify once, and stop at whatever the screen shows next', { params: { host: unique(host) } });
    await agent.assert('the hostname {host} is refused as the portal\'s domain', { params: { host: unique(host) } });
    await agent.act(`close whatever is open without saving, open the "Overview" tab, then ${OPEN_PORTALS}`);
    expect(await portalsShown(agent), 'the portals keep their addresses').toEqual(portals);
    expect(await ownDomains(agent), 'no portal of the second client holds the hostname').not.toContain(host);

    await openClient(agent, holder, 'Overview');
    await agent.act(OPEN_PORTALS);
    expect(await ownDomains(agent), 'the first client\'s portal keeps the hostname').toContain(host);
  });
});

describe('Branding', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  // SIT-OM-05 and its "with no help from the MSP", done by Sahil, the client's own admin: a test inbox invited into a
  // client of the test's own and given there a role holding every permission its role builder offers (IAM's
  // CREATE_FULL_ROLE, as its client tests make one), who then signs in and works alone. The MSP admin only makes the
  // client and Sahil. Sahil applies a theme color and logos (step 1); sets a Custom URL, reads its CNAME record, copies
  // it and presses Verify (step 2), and the portals keep their default addresses (step 3); makes another portal primary
  // (step 5); gives the old primary its own domain, whose verification fails (step 4); then cannot delete the new
  // primary, and deletes the old one (step 5). The hosts are under example.com, whose DNS nobody sets, so no CNAME
  // record exists and no certificate is issued (a verification that succeeds is in coverage.ts). On 1 Dec 2026 the
  // Branding tab's "Styling" held "Theme color" (Blue, Green, Magenta, Purple, Navy; Blue picked), "Logos" ("Upload the
  // light mode logo", "Upload the dark mode logo", "Dark mode · light stands in"), "Favicon" and "Portal footer"; the
  // "Live preview" showed "Powered by Motadata". No "Apply" button was seen before anything changed: the brief's
  // "presses Apply" is asked for by name. The logos are plain orange squares the test writes (orangeSquare: orange is
  // none of the theme colors), so the portal's screenshot can be judged for them. The Powered by footer is the next test's.
  test('a client\'s own admin applies its theme color and logos, sets and verifies a Custom URL, gives a portal its own domain, makes another portal primary and deletes the old one, with no MSP admin', {
    tags: ['SIT-OM-05', 'BEH-OM-02', 'BEH-OM-22', 'P1'],
    timeout: 40 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('own-brand');
    const role = name('client-admin');
    const sahil = address('client-admin');
    const portal = `${client} Support`;
    const [host, partnerHost] = [`${client}.example.com`, `${name('own-partner')}.example.com`];
    const [light, dark] = [orangeSquare(`${client}-light.png`), orangeSquare(`${client}-dark.png`)];
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, address('own-brand'));
    await signInAsClientAdmin(fx, agent, { client, own, email: sahil, last: 'Client admin', role });

    // Step 1: theme color and logos, applied.
    await agent.act(OPEN_OWN_BRANDING);
    await pageLoaded(screen);
    const { color: before } = await agent.extract('the theme color picked on the Branding tab, exactly as written', { schema: COLOR });
    const { colors } = await agent.extract('every theme color the Branding tab offers, exactly as written', { schema: COLORS });
    const color = colors.find((c) => c !== before);
    expect(color, `another theme color than ${before} is offered: ${colors.join(' | ')}`).toBeDefined();
    expect(await agent.extract(LOGOS, { schema: UPLOADED }), 'no logo of its own before the upload').toEqual({ light: false, dark: false });
    await agent.act('pick the theme color {color}, upload the light mode logo from the file whose path, exactly as given, is {light} and the dark mode logo from the file whose path is {dark}, leave "Portal footer" as it is, then press "Apply" once, and stop when the branding shows as applied', {
      params: { color: unique(color!), light: unique(light), dark: unique(dark) },
    });
    await agent.act(`open the "Overview" tab, then ${OPEN_OWN_BRANDING}`);
    await pageLoaded(screen);
    expect((await agent.extract('the theme color picked on the Branding tab, exactly as written', { schema: COLOR })).color, 'the theme color is kept').toBe(color!);
    expect(await agent.extract(LOGOS, { schema: UPLOADED }), 'both logos are kept').toEqual({ light: true, dark: true });

    // Steps 2 and 3: the Custom URL, its CNAME record copied and Verify pressed; kept, not verified, and every portal
    // keeps its default address.
    const urlBefore = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });
    await agent.act(`open the "Overview" tab, then ${OPEN_PORTALS}`);
    const portalsBefore = await portalsShown(agent);
    await agent.act(`open the "Overview" tab, then ${OPEN_OWN_BRANDING}`);
    await agent.act('press "Use your own domain", enter {host} as the Custom URL and save it once, and stop when the screen gives the CNAME record to create for it', { params: { host: unique(host) } });
    const { items: kinds } = await agent.extract('the type of every DNS record the screen asks to be created to prove this Custom URL (such as CNAME, TXT or A), each exactly as written', { schema: ITEMS });
    expect(kinds, 'a CNAME record, and no other kind').toEqual(['CNAME']);
    const record = await agent.extract('the CNAME record the screen gives for the Custom URL: its name (host) and its target (value), each exactly as written', { schema: CNAME });
    expect(record.target, 'the CNAME record has a target').not.toBe('');
    await agent.act('copy the CNAME record with the copy control the screen offers for it, then press "Verify" once, and stop at whatever the screen shows next');
    // "copies the CNAME record": what the copy control put on the clipboard, pasted into a search box that saves
    // nothing (Sahil has no Client organizations list) and read back, holds the record's target.
    await agent.act('close whatever is open without changing anything, open "Organization switcher and account" in the navigation, clear its "Search organizations" box, paste into it what was just copied with the keyboard (Ctrl+V), type nothing else, choose nothing, and stop');
    const { pasted } = await agent.extract('the text in the search box just pasted into, exactly as written; empty when it is empty', { schema: z.object({ pasted: z.string() }) });
    expect(pasted, 'the copy control copied the CNAME record').toContain(record.target.replace(/\.$/, ''));
    await agent.act(`close whatever is open without changing anything, open the "Overview" tab, then ${OPEN_OWN_BRANDING}`);
    await pageLoaded(screen);
    const urlAfter = await agent.extract(READ_CUSTOM_URL, { schema: CUSTOM_URL });
    expect(urlAfter.customUrl.replace(/^https?:\/\//, ''), 'the Custom URL is kept').toBe(host);
    expect(urlAfter.defaultAddress, 'the default address is unchanged').toBe(urlBefore.defaultAddress);
    expect((await agent.extract('whether the screen says the Custom URL is verified', { schema: VERIFIED })).verified, 'with no CNAME record, the Custom URL is not verified').toBe(false);
    await agent.act(`open the "Overview" tab, then ${OPEN_PORTALS}`);
    expect(await portalsShown(agent), 'every portal keeps its default address').toEqual(portalsBefore);

    // Step 5: another portal made primary.
    const [old] = portalsBefore.filter((p) => p.primary);
    await agent.act('add a portal named {portal}, save it once, make it the primary portal, confirming once if asked, and stop when the portals are listed', { params: { portal: unique(portal) } });
    const portals = await portalsShown(agent);
    expect(portals.filter((p) => p.primary).map((p) => p.name), 'the new portal is the primary one').toEqual([portal]);

    // Step 4: the old primary's own domain fails verification; the new primary keeps working.
    await agent.act('set {host} as the own domain of the portal {portal}, save it once, press "Verify" once, and stop when the screen shows the result of that verification', { params: { host: unique(partnerHost), portal: unique(old.name) } });
    const { domains } = await agent.extract('every portal domain whose verification status the screen shows: the domain, its status exactly as written, and whether that status says the verification failed', { schema: DOMAIN_STATUS });
    const status = domains.find((d) => d.domain.replace(/^https?:\/\//, '') === partnerHost);
    expect(status, `a verification status is shown for ${partnerHost}: ${JSON.stringify(domains)}`).toBeDefined();
    expect(status!.failed, `the verification of ${partnerHost} failed: ${status!.status}`).toBe(true);
    await agent.act(`close whatever is open without changing anything, open the "Overview" tab, then ${OPEN_PORTALS}`);
    const primary = (await portalsShown(agent)).find((p) => p.name === portal);
    expect(primary, 'the new primary keeps its address and its mark').toEqual(portals.find((p) => p.name === portal));

    // Step 5: the new primary cannot be deleted; the old one now can.
    await agent.act('try to delete the portal {portal}, confirming once if asked, and stop at whatever the screen shows next', { params: { portal: unique(portal) } });
    await agent.act(`close whatever is open without changing anything, open the "Overview" tab, then ${OPEN_PORTALS}`);
    expect((await portalsShown(agent)).map((p) => p.name), 'the new primary is not deleted').toContain(portal);
    await agent.act('delete the portal {portal}, confirming once if asked, and stop when the portals are listed', { params: { portal: unique(old.name) } });
    const left = (await portalsShown(agent)).map((p) => p.name);
    expect(left, 'the old primary is deleted').not.toContain(old.name);
    expect(left, 'the new primary stays').toContain(portal);

    // "Acme's customers see Acme": the primary portal, opened signed out at the address the console gives it.
    await app.clearState();
    await app.open(webAddress(primary!.address));
    await pageLoaded(screen);
    const { shown } = await agent.extract('the name of the organization this portal shows, exactly as written; empty when it shows none', { schema: z.object({ shown: z.string() }) });
    expect(shown, 'the portal shows the client\'s name').toBe(client);
    await agent.assert('this page is a portal, not an error page: it is drawn in the theme color {color}, and shows the organization\'s logo, a plain orange square', { params: { color: unique(color!) }, vision: true });
    await adminSignIn(fx);
  });

  // SIT-OM-05 step 1 "Acme is on Enterprise, so he hides the Powered by footer" (brief, "Points to note": "Hiding the
  // Powered by footer follows the organization's plan, or else the tenant's"). A client the test makes has no plan of
  // its own that any screen showed (1 Dec 2026), so it is on the tenant's: ORGANISATION_PLAN_MSP names it. The brief
  // states the hiding for Enterprise only, so the test runs only when the tenant is on Enterprise.
  test('on Enterprise, a client\'s own admin hides the Powered by footer, and the portal shows none', {
    tags: ['SIT-OM-05', 'BEH-OM-02', 'P1'],
    timeout: 25 * 60_000,
    skip: PLAN?.toLowerCase() !== 'enterprise' && `ORGANISATION_PLAN_MSP is ${PLAN ? `"${PLAN}"` : 'not set'}: the brief states the hiding of the footer for Enterprise`,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('own-footer');
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, address('own-footer'));
    await signInAsClientAdmin(fx, agent, { client, own, email: address('footer-admin'), last: 'Client admin', role: name('footer-admin') });
    await agent.act(OPEN_OWN_BRANDING);
    await pageLoaded(screen);
    const { offered } = await agent.extract('whether "Portal footer" on the Branding tab offers a control that hides the "Powered by" footer and can be used now (false when there is none, or it is disabled, or the screen says the plan does not allow it)', { schema: z.object({ offered: z.boolean() }) });
    expect(offered, 'on Enterprise, hiding the Powered by footer is offered').toBe(true);
    await agent.act('hide the "Powered by" footer under "Portal footer", change nothing else, press "Apply" once, and stop when the branding shows as applied');
    await agent.act(`open the "Overview" tab, then ${OPEN_OWN_BRANDING}`);
    await pageLoaded(screen);
    expect((await agent.extract(POWERED_BY, { schema: SHOWN })).shown, 'the Powered by footer is hidden').toBe(false);
    await agent.act(`open the "Overview" tab, then ${OPEN_PORTALS}`);
    const primary = (await portalsShown(agent)).find((p) => p.primary);
    expect(primary, 'the client has a primary portal').toBeDefined();
    await app.clearState();
    await app.open(webAddress(primary!.address));
    await agent.assert('this page is a portal of the organization {client} and shows no "Powered by" text', { params: { client: unique(client) }, vision: true });
    await adminSignIn(fx);
  });
});

describe('Organization attributes', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  test('an attribute\'s type is picked first from twelve, Required and Default are separate, and the type never changes', { tags: ['sanity', 'BEH-OM-24', 'SIT-OM-13', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const attribute = name('attr-type');
    const client = name('attr-type-holder');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('attr-type-holder')); // the attribute applies to this client only
    await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", and stop when the first thing the form asks for is shown');
    const { label: first } = await agent.extract('the label of the first field or choice this form asks for, exactly as written', { schema: z.object({ label: z.string() }) });
    expect(first, 'the type is picked first').toMatch(/type/i);
    const { items: types } = await agent.extract('every attribute type the form offers to pick from, exactly as written', { schema: ITEMS });
    expect(types).toHaveLength(12);
    await agent.act('pick the type "Text", go on to the attribute\'s details, and stop there; save nothing yet');
    await agent.assert('the form has a Required setting and a Default value as two separate settings');
    await thenRemove(async () => {
      await agent.act(`name the attribute {attribute}, keep it optional with no default, keep it for the MSP, ${ONLY_ON}, save it once, and stop when the Organization attributes list is shown`, { params: { attribute: unique(attribute), client: unique(client) } });
      await pageLoaded(screen);
      expect(await namesShown(agent, 'the name of every organization attribute listed')).toContain(attribute);

      // SIT-OM-13 step 4 "Om tries to change an attribute's type. It is locked." and "a type change getting through":
      // the change is tried, and saved once if the form lets it; what the attribute then holds is read back.
      const other = types.find((t) => t !== 'Text');
      expect(other, 'another type than Text is offered').toBeDefined();
      await agent.act('open the attribute {attribute} to edit it, and stop when its form is shown; change nothing', { params: { attribute: unique(attribute) } });
      await agent.assert('the type of the attribute is shown as Text and cannot be changed');
      await agent.act('try to change the type of this attribute to {type}. If the form then lets the attribute be saved, save it once; otherwise close the form without saving. Stop when the Organization attributes list is shown', { params: { type: unique(other!) } });
      await agent.act(OPEN_ATTRIBUTE, { params: { attribute: unique(attribute) } });
      expect((await agent.extract('the type of the attribute in the form now open, exactly as written', { schema: TYPE })).type, 'the type never changes').toBe('Text');
      // "Required and Default are separate": kept as set apart, optional with no default (a required one with no
      // default is read back by the REQUIRED_MARK test below).
      const kept = await agent.extract(READ_SETTINGS, { schema: SETTINGS });
      expect({ required: kept.required, default: kept.default }, 'Required and Default kept as each was set').toEqual({ required: false, default: '' });
      await agent.act('close the form without saving and stop when the Organization attributes list is shown');
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  /** Create a Text attribute on `client` only, and set it to `value` there with Edit details; ends on the client's Details tab. */
  async function attributeOnClient(agent: Agent, attribute: string, client: string, value: string): Promise<void> {
    await agent.act(`open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, keep it optional with no default, keep it for the MSP, ${ONLY_ON}, save it once, and stop when the Organization attributes list is shown`, { params: { attribute: unique(attribute), client: unique(client) } });
    await openClient(agent, client, 'Details');
    await agent.act('press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { attribute: unique(attribute), value: unique(value) } });
  }
  const DELETE_ATTRIBUTE = 'open "Organization attributes" from the left navigation, delete the attribute {attribute}, confirming once if asked, and stop when the Organization attributes list is shown';

  // The delete is the action under test; the removal afterwards deletes the attribute only if a check failed before it.
  // SIT-OM-13 step 5 "Its values leave every page": every page that shows a client's values to the MSP admin, read
  // after the delete: the Details tab, the Edit details form, the Overview tab and the client's row in the list. The
  // filters are the next test's.
  test('deleting an attribute hides its values on the client\'s pages and in the client list', { tags: ['BEH-OM-24', 'SIT-OM-13', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const attribute = name('attr-deleted');
    const client = name('attr-holder');
    const value = `${client} value`;
    const left = (texts: string[]) => texts.filter((t) => t.includes(attribute) || t.includes(value));
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('attr-holder'));
    await thenRemove(async () => {
      await attributeOnClient(agent, attribute, client, value);
      await pageLoaded(screen);
      expect((await agent.extract('every attribute value shown on the Details tab, exactly as written', { schema: TEXTS })).texts).toContain(value);

      await agent.act(DELETE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
      await openClient(agent, client, 'Details');
      await pageLoaded(screen);
      expect(left((await agent.extract('every attribute value and attribute name shown on the Details tab, exactly as written', { schema: TEXTS })).texts), 'not on the Details tab').toEqual([]);
      await agent.act('press "Edit details" and stop when its form is shown; change nothing');
      const { fields } = await agent.extract('every field of the Edit details form now open: its name and its value, each exactly as written', { schema: FIELDS });
      expect(fields.length, 'the Edit details form was read').toBeGreaterThan(0);
      expect(left(fields.flatMap((f) => [f.name, f.value])), 'not in the Edit details form').toEqual([]);
      await agent.act('close the Edit details form without saving, and stop when the Details tab is shown');
      await agent.act('open the "Overview" tab and stop when it has loaded');
      await pageLoaded(screen);
      expect(left((await agent.extract('every text shown on the Overview tab, exactly as written', { schema: TEXTS })).texts), 'not on the Overview tab').toEqual([]);
      await searchClients(agent, client);
      await pageLoaded(screen);
      // The search leaves the client's row alone in the table (its name is unique to this run).
      const { texts: row } = await agent.extract('every text in every row of the Client organizations table now shown, exactly as written', { schema: TEXTS });
      expect(row, 'the client\'s row was read').toContain(client);
      expect(left(row), 'not in the client\'s row of the list').toEqual([]);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // SIT-OM-13 "a deleted attribute still usable as a filter": it must be a filter before, and none after. Set on the
  // client as on 1 Dec 2026, when the bug was seen. The mark records BEH-OM-07's defect, which stops this test at its
  // precondition; the after-delete check is BEH-OM-24's, and runs once that defect is fixed.
  test('a deleted attribute is no longer a filter of the client list', {
    ...knownBug('1 Dec 2026: blocked by a BEH-OM-07 defect (no attribute is offered as a filter of the client list), seen by "deleting an attribute hides its values on every page and filter" (since split in two), with these same steps: with a Text attribute applied to the test\'s client and set on it, the client list\'s filters offered only Status, Industry, Location, Tag, Domain and Primary contact, no attribute (results/settings-organization-attributes-deleting-740cb33c1e4ce757). The test fails at its precondition, "the attribute is a filter before the delete"; whether a deleted attribute leaves the filters (BEH-OM-24) is not reached', 'BEH-OM-24', 'SIT-OM-13', 'P1'),
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const attribute = name('attr-filter-gone');
    const client = name('attr-filter-holder');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('attr-filter-holder'));
    await thenRemove(async () => {
      await attributeOnClient(agent, attribute, client, `${client} value`);
      expect((await filtersShown(agent)).filter((i) => i === attribute), 'the attribute is a filter before the delete').toHaveLength(1);

      await agent.act(DELETE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
      expect((await filtersShown(agent)).filter((i) => i.includes(attribute)), 'the attribute is no longer a filter').toEqual([]);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // SIT-OM-13 step 5 "Its values leave every page", on the pages of the client's own admin (CFG-OM-D): two attributes
  // of the test's own apply to its client only, one shared to view and one shared to edit, each given a value by the
  // MSP. The client's admin (signInAsClientAdmin) reads both names and values on his Details tab first; the MSP admin
  // then deletes both, and he, signed in again, reads his Overview and Details tabs and his Edit details form: neither
  // name nor value is on any of them.
  test('deleting an attribute shared with a client hides its values on the client admin\'s pages', { tags: ['BEH-OM-24', 'SIT-OM-13', 'BEH-OM-02', 'P1'], timeout: 30 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('del-shared-holder');
    const admin = address('del-shared-admin');
    const [viewed, edited] = [name('del-shared-view'), name('del-shared-edit')];
    const [viewedValue, editedValue] = [`${client} viewed`, `${client} edited`];
    const gone = (texts: string[]) => texts.filter((t) => [viewed, edited, viewedValue, editedValue].some((x) => t.includes(x)));
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, address('del-shared-holder'));
    await thenRemove(async () => {
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(viewed), settings: SHARED_TO_VIEW, clients: unique(client) } });
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(edited), settings: SHARED_TO_EDIT, clients: unique(client) } });
      await openClient(agent, client, 'Details');
      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(viewed), value: unique(viewedValue) } });
      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(edited), value: unique(editedValue) } });

      const slug = await signInAsClientAdmin(fx, agent, { client, own, email: admin, last: 'Client admin', role: `${client}-admin` });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Details' } });
      await pageLoaded(screen);
      const before = (await agent.extract('every attribute shown on the Details tab: its name and its value, each exactly as written (empty when it shows no value)', { schema: ATTRIBUTES })).attributes;
      expect(before.filter((x) => [viewed, edited].includes(x.name)).map((x) => [x.name, x.value]).sort(), 'before the delete he sees both, with their values').toEqual([[viewed, viewedValue], [edited, editedValue]].sort());

      await adminSignIn(fx);
      await openPage(fx, '/');
      for (const attribute of [viewed, edited]) await agent.act(DELETE_ATTRIBUTE, { params: { attribute: unique(attribute) } });

      await signInAtClient(fx, agent, slug, admin);
      for (const tab of ['Overview', 'Details']) {
        await agent.act(OPEN_OWN_TAB, { params: { tab } });
        await pageLoaded(screen);
        const { texts } = await agent.extract(`every button and fact of this organization's page header, and every label and value shown on its ${tab} tab, each exactly as written`, { schema: TEXTS });
        expect(texts.length, `the ${tab} tab was read`).toBeGreaterThan(0);
        expect(gone(texts), `nothing of the deleted attributes on his ${tab} tab`).toEqual([]);
      }
      await agent.act('press "Edit details" and stop when its form is shown; change nothing');
      const { fields } = await agent.extract('every field of the Edit details form now open: its name, its value, and whether it can be changed (false when it is disabled or read-only), each exactly as written', { schema: FIELDS });
      expect(fields.length, 'his Edit details form was read').toBeGreaterThan(0);
      expect(gone(fields.flatMap((f) => [f.name, f.value])), 'nothing of the deleted attributes in his Edit details form').toEqual([]);
      await agent.act('close the Edit details form without saving, and stop when the Details tab is shown');
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      for (const attribute of [viewed, edited]) await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });

  // BEH-OM-07 "every attribute and tag can be a filter": one attribute of each of the twelve types the create form
  // offers, each on the test's own client only, then deleted by its name; each must be offered as a filter, and the
  // Text one is used: with the client's value, the result holds the client and not the setup's client, which holds no
  // value. On 1 Dec 2026 another test found no attribute among the filters; this one is not marked until a run shows
  // it failing for that reason.
  test('an attribute of every type can be a filter of the client list', { tags: ['BEH-OM-07', 'P1'], timeout: 20 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('attr-filters');
    const value = `${client} value`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('attr-filters'));
    await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", and stop when the first thing the form asks for is shown');
    const { items: types } = await agent.extract('every attribute type the form offers to pick from, exactly as written', { schema: ITEMS });
    await agent.act('close the form without saving and stop when the Organization attributes list is shown');
    expect(types, 'the twelve types').toHaveLength(12);
    expect(types, 'Text among them').toContain('Text');

    const made = types.map((type, i) => ({ type, attribute: name(`attr-filter-${i + 1}`) }));
    const text = made.find((m) => m.type === 'Text')!.attribute;
    await thenRemove(async () => {
      for (const { type, attribute } of made) {
        await agent.act(`press "Create attribute", pick the type {type}, name it {attribute}, keep it optional with no default, keep it for the MSP, ${ONLY_ON}; if the type needs choices, give two: "one" and "two". Save it once, and stop when the Organization attributes list is shown`, { params: { type: unique(type), attribute: unique(attribute), client: unique(client) } });
      }
      const filters = await filtersShown(agent);
      for (const { type, attribute } of made) {
        // Exact: name('attr-filter-1') is a prefix of -10, -11 and -12.
        expect(filters.filter((f) => f === attribute), `the ${type} attribute is a filter`).toHaveLength(1);
      }

      await openClient(agent, client, 'Details');
      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(text), value: unique(value) } });
      await agent.act('open "Client Organizations" from the left navigation, clear the search, filter the list by the attribute {attribute} with the value {value}, and stop when the list shows the result of that filter', { params: { attribute: unique(text), value: unique(value) } });
      await pageLoaded(screen);
      const listed = await namesShown(agent, 'every organization name in the Client organizations table');
      expect(listed, 'the client holding the value').toContain(client);
      expect(listed, 'not a client without it').not.toContain(sharedClient().name);
    }, async () => {
      for (const { attribute } of made) await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });

  // SIT-OM-13 "an existing value overwritten", by the MSP admin: an attribute value, the website and the industry,
  // each changed alone in its own Edit details save, and every other one read back after each save. The client's own
  // admin's save is in "a client's own admin edits the attribute shared to edit …" below.
  test('Edit details changes only the fields that were changed', { tags: ['BEH-OM-24', 'SIT-OM-13', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('edit-only');
    const attribute = name('edit-only-attr');
    const [value, changed] = [`${client} value`, `${client} changed`];
    const website = `https://${client}.example.com`;
    const shown = async () => {
      await pageLoaded(screen);
      const read = await agent.extract('on the Details tab: the website and the industry, and every attribute with its value, each exactly as written (empty when a field shows no value)', { schema: DETAILS });
      return { website: read.website, industry: read.industry, attribute: read.attributes.find((a) => a.name === attribute)?.value };
    };
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('edit-only'));
    await thenRemove(async () => {
      await attributeOnClient(agent, attribute, client, value);
      await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { website: unique(website) } });
      const afterWebsite = await shown();
      expect(afterWebsite.website, 'the website is saved').toContain(`${client}.example.com`);
      expect(afterWebsite.attribute, 'the attribute keeps its value when only the website changes').toBe(value);

      await agent.act('press "Edit details" again, pick any industry, and stop with the form still open; save nothing yet');
      const { industry } = await agent.extract('the industry picked in the Edit details form now open, exactly as written', { schema: z.object({ industry: z.string() }) });
      await agent.act('leave every other field as it is, save the Edit details form once, and stop when the Details tab is shown again');
      const afterIndustry = await shown();
      expect(afterIndustry.industry, 'the industry is saved').toBe(industry);
      expect(afterIndustry.website, 'the website is kept when only the industry changes').toContain(`${client}.example.com`);
      expect(afterIndustry.attribute, 'the attribute is kept when only the industry changes').toBe(value);

      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(attribute), value: unique(changed) } });
      const afterAttribute = await shown();
      expect(afterAttribute.attribute, 'the attribute is saved').toBe(changed);
      expect(afterAttribute.website, 'the website is kept when only the attribute changes').toContain(`${client}.example.com`);
      expect(afterAttribute.industry, 'the industry is kept when only the attribute changes').toBe(industry);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // BEH-OM-24 "Edit details saves only once every required attribute that person may edit has a value", for the MSP
  // admin, who may edit an attribute kept for the MSP: a required one with no default, on the test's own client only.
  // A website changed with it left empty is not kept; with both filled, both are. Read from the tab opened again.
  test('Edit details saves only once every required attribute the admin may edit has a value', { tags: ['BEH-OM-24', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('required-save');
    const attribute = name('required-save-attr');
    const [website, value] = [`https://${client}.example.com`, `${client} manager`];
    const shown = async () => {
      await agent.act('close whatever is open without saving, discarding changes if asked, open the "Overview" tab, then the "Details" tab, and stop when it has loaded');
      await pageLoaded(screen);
      const read = await agent.extract('on the Details tab: the website and the industry, and every attribute with its value, each exactly as written (empty when a field shows no value)', { schema: DETAILS });
      return { website: read.website, attribute: read.attributes.find((a) => a.name === attribute)?.value ?? '' };
    };
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('required-save'));
    await thenRemove(async () => {
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(attribute), settings: KEPT_REQUIRED, clients: unique(client) } });
      await openClient(agent, client, 'Details');
      const before = await shown();
      expect(before.attribute, 'the required attribute is empty').toBe('');
      await agent.act('press "Edit details", fill the website with {website}, leave the attribute {attribute} empty and every other field as it is, and press save once; stop at whatever the screen shows next', { params: { website: unique(website), attribute: unique(attribute) } });
      expect(await shown(), 'nothing is saved while the required attribute is empty').toEqual(before);

      await agent.act('press "Edit details", fill the website with {website} and set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { website: unique(website), attribute: unique(attribute), value: unique(value) } });
      const after = await shown();
      expect(after.website, 'the website is saved').toContain(`${client}.example.com`);
      expect(after.attribute, 'with the required attribute').toBe(value);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // BEH-OM-24 "Narrowing an attribute's scope … hides its values everywhere": a Text attribute applied to two clients
  // of the test's own, set on both, then narrowed to the first. The second client's Details tab, Edit details form,
  // Overview tab and row in the list show neither its name nor its value; the first keeps its value. The client list's
  // filter by it is the next test's, so that the filter's own defect (BEH-OM-07) cannot stop these checks.
  test('narrowing an attribute\'s scope hides its values on the clients it no longer applies to', { tags: ['BEH-OM-24', 'P1'], timeout: 20 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const [kept, dropped] = [name('scope-kept'), name('scope-dropped')];
    const attribute = name('scope-attr');
    const values = { [kept]: `${kept} value`, [dropped]: `${dropped} value` };
    const left = (texts: string[]) => texts.filter((t) => t.includes(attribute) || t.includes(values[dropped]));
    await openPage({ app, browser, screen }, '/');
    for (const client of [kept, dropped]) await createFromEssentials(agent, client, address(client.slice(-13)));
    await thenRemove(async () => {
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(attribute), settings: 'keep it optional, and keep it for the MSP: clients do not see it', clients: unique(`${kept} and ${dropped}`) } });
      for (const client of [kept, dropped]) {
        await openClient(agent, client, 'Details');
        await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(attribute), value: unique(values[client]) } });
        await pageLoaded(screen);
        expect((await agent.extract('every attribute value shown on the Details tab, exactly as written', { schema: TEXTS })).texts, `${client} holds its value`).toContain(values[client]);
      }
      await narrow(agent, attribute, kept, dropped);

      await openClient(agent, dropped, 'Details');
      await pageLoaded(screen);
      expect(left((await agent.extract('every attribute value and attribute name shown on the Details tab, exactly as written', { schema: TEXTS })).texts), 'not on the Details tab').toEqual([]);
      await agent.act('press "Edit details" and stop when its form is shown; change nothing');
      const { fields } = await agent.extract('every field of the Edit details form now open: its name and its value, each exactly as written', { schema: FIELDS });
      expect(fields.length, 'the Edit details form was read').toBeGreaterThan(0);
      expect(left(fields.flatMap((f) => [f.name, f.value])), 'not in the Edit details form').toEqual([]);
      await agent.act('close the Edit details form without saving, and stop when the Details tab is shown');
      await agent.act('open the "Overview" tab and stop when it has loaded');
      await pageLoaded(screen);
      expect(left((await agent.extract('every text shown on the Overview tab, exactly as written', { schema: TEXTS })).texts), 'not on the Overview tab').toEqual([]);
      await searchClients(agent, dropped);
      await pageLoaded(screen);
      const { texts: row } = await agent.extract('every text in every row of the Client organizations table now shown, exactly as written', { schema: TEXTS });
      expect(row, 'the client\'s row was read').toContain(dropped);
      expect(left(row), 'not in the client\'s row of the list').toEqual([]);

      await openClient(agent, kept, 'Details');
      await pageLoaded(screen);
      expect((await agent.extract('every attribute value shown on the Details tab, exactly as written', { schema: TEXTS })).texts, 'the client still in scope keeps its value').toContain(values[kept]);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  /** `attribute` narrowed to apply to `kept` only, no longer to `dropped`; its scope then read back from its form. */
  async function narrow(agent: Agent, attribute: string, kept: string, dropped: string): Promise<void> {
    await agent.act('open "Organization attributes" from the left navigation, open the attribute {attribute} to edit it, change the organizations it applies to so that it applies only to {client}, not to {other}, save it once, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute), client: unique(kept), other: unique(dropped) } });
    await agent.act(OPEN_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    const settings = await agent.extract(READ_SETTINGS, { schema: SETTINGS });
    await agent.act('close the form without saving and stop when the Organization attributes list is shown');
    expect(settings.appliesTo.map((n) => n.toLowerCase()), 'the scope is narrowed').toEqual([kept.toLowerCase()]);
  }

  // BEH-OM-24 "Narrowing an attribute's scope … hides its values everywhere", the client list's filter: a Text
  // attribute applied to two clients of the test's own and set on both; the list filtered by it with the second
  // client's value finds that client before the attribute is narrowed to the first, and not after.
  test('a narrowed attribute\'s filter no longer finds the clients it no longer applies to', { tags: ['BEH-OM-24', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const labels = ['filter-kept', 'filter-dropped'];
    const [kept, dropped] = labels.map(name);
    const attribute = name('filter-scope-attr');
    const value = `${dropped} value`;
    await openPage({ app, browser, screen }, '/');
    for (const label of labels) await createFromEssentials(agent, name(label), address(label));
    await thenRemove(async () => {
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(attribute), settings: 'keep it optional, and keep it for the MSP: clients do not see it', clients: unique(`${kept} and ${dropped}`) } });
      await openClient(agent, dropped, 'Details');
      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(attribute), value: unique(value) } });
      const filtered = async () => {
        await agent.act('open "Client Organizations" from the left navigation, clear the search, filter the list by the attribute {attribute} with the value {value}, and stop when the list shows the result of that filter', { params: { attribute: unique(attribute), value: unique(value) } });
        await pageLoaded(screen);
        return namesShown(agent, 'every organization name in the Client organizations table');
      };
      expect(await filtered(), 'before the narrowing, the filter by its value finds the client').toContain(dropped);
      await narrow(agent, attribute, kept, dropped);
      expect(await filtered(), 'the filter by its old value no longer finds the client').not.toContain(dropped);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  // BEH-OM-24 "Narrowing an attribute's scope … hides its values everywhere", on the pages of the dropped client's own
  // admin (CFG-OM-D), where a value shared with clients is shown: an attribute shared to view, applied to two clients of
  // the test's own and set by the MSP on both. The second client's own admin (signInAsClientAdmin) reads its name and
  // value on his Details tab first; the MSP admin then narrows it to the first client, and he, signed in again, reads
  // his page header, Overview and Details tabs and Edit details form: neither the name nor the value is on any of them.
  test('narrowing an attribute shared with clients hides its values on the pages of the client it no longer applies to, as its own admin sees them', { tags: ['BEH-OM-24', 'BEH-OM-02', 'P1'], timeout: 30 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const labels = ['shared-kept', 'shared-dropped'];
    const [kept, dropped] = labels.map(name);
    const admin = address('shared-dropped-admin');
    const attribute = name('shared-scope-attr');
    const value = `${dropped} viewed`;
    const left = (texts: string[]) => texts.filter((t) => t.includes(attribute) || t.includes(value));
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    for (const label of labels) await createFromEssentials(agent, name(label), address(label));
    await thenRemove(async () => {
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(attribute), settings: SHARED_TO_VIEW, clients: unique(`${kept} and ${dropped}`) } });
      for (const client of [kept, dropped]) {
        await openClient(agent, client, 'Details');
        await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(attribute), value: unique(`${client} viewed`) } });
      }

      const slug = await signInAsClientAdmin(fx, agent, { client: dropped, own, email: admin, last: 'Client admin', role: `${dropped}-admin` });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Details' } });
      await pageLoaded(screen);
      const before = (await agent.extract('every attribute shown on the Details tab: its name and its value, each exactly as written (empty when it shows no value)', { schema: ATTRIBUTES })).attributes;
      expect(before.filter((x) => x.name === attribute).map((x) => x.value), 'before the narrowing he sees it, with its value').toEqual([value]);

      await adminSignIn(fx);
      await openPage(fx, '/');
      await narrow(agent, attribute, kept, dropped);

      await signInAtClient(fx, agent, slug, admin);
      for (const tab of ['Overview', 'Details']) {
        await agent.act(OPEN_OWN_TAB, { params: { tab } });
        await pageLoaded(screen);
        const { texts } = await agent.extract(`every button and fact of this organization's page header, and every label and value shown on its ${tab} tab, each exactly as written`, { schema: TEXTS });
        expect(texts.length, `the ${tab} tab was read`).toBeGreaterThan(0);
        expect(left(texts), `nothing of the narrowed attribute on his ${tab} tab`).toEqual([]);
      }
      await agent.act('press "Edit details" and stop when its form is shown; change nothing');
      const { fields } = await agent.extract('every field of the Edit details form now open: its name, its value, and whether it can be changed (false when it is disabled or read-only), each exactly as written', { schema: FIELDS });
      expect(fields.length, 'his Edit details form was read').toBeGreaterThan(0);
      expect(left(fields.flatMap((f) => [f.name, f.value])), 'nothing of the narrowed attribute in his Edit details form').toEqual([]);
      await agent.act('close the Edit details form without saving, and stop when the Details tab is shown');
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });

  // SIT-OM-13 steps 1 and 2 on two clients of the test's own, A and B, which stand for "each of the 50 clients": their
  // system fields are filled first, so that only the attributes can mark them. Account Manager (required, no default,
  // kept for the MSP) and Compliance frameworks (optional, shared to edit) apply to A and B only, and their settings
  // are read back from their forms. Both clients are marked; A is unmarked once Account Manager alone is filled.
  test('a required attribute kept for the MSP marks each client it applies to Missing details until it is filled, and an optional one shared to edit never does', {
    tags: ['SIT-OM-13', 'BEH-OM-03', 'BEH-OM-24', 'P1'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const labels = ['manager-a', 'manager-b'];
    const [a, b] = labels.map(name);
    const manager = name('account-manager');
    const frameworks = name('compliance-frameworks');
    const managerValue = `${a} manager`;
    const sorted = (names: string[]) => names.map((n) => n.toLowerCase()).sort();
    await openPage({ app, browser, screen }, '/');
    for (const label of labels) {
      const client = name(label);
      await createFromEssentials(agent, client, address(label));
      await openClient(agent, client, 'Details');
      await agent.act(FILL_SYSTEM, { params: { website: unique(`https://${client}.example.com`), street: unique(`1 ${client} Street`) } });
      await pageLoaded(screen);
      expect(await marksShown(agent), `${client}: every system field filled, no attribute yet`).not.toContain('Missing details');
    }
    await thenRemove(async () => {
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(manager), settings: KEPT_REQUIRED, clients: unique(`${a} and ${b}`) } });
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(frameworks), settings: SHARED_TO_EDIT, clients: unique(`${a} and ${b}`) } });
      for (const [attribute, wanted] of [[manager, { required: true, sharing: 'kept for the MSP' }], [frameworks, { required: false, sharing: 'shared to edit' }]] as const) {
        await agent.act(OPEN_ATTRIBUTE, { params: { attribute: unique(attribute) } });
        const read = await agent.extract(READ_SETTINGS, { schema: SETTINGS });
        await agent.act('close the form without saving and stop when the Organization attributes list is shown');
        expect({ ...read, appliesTo: sorted(read.appliesTo) }, `${attribute} is kept as it was made`).toEqual({ ...wanted, default: '', appliesTo: sorted([a, b]) });
      }

      for (const client of [a, b]) {
        await openClient(agent, client, 'Overview');
        await pageLoaded(screen);
        expect(await marksShown(agent), `${client}: Account Manager has no default`).toContain('Missing details');
      }
      await openClient(agent, a, 'Details');
      await agent.act('press "Edit details", set the attribute {attribute} to {value}, leave the attribute {optional} empty and every other field as it is, save once, and stop when the Details tab is shown again', {
        params: { attribute: unique(manager), value: unique(managerValue), optional: unique(frameworks) },
      });
      await pageLoaded(screen);
      const { attributes } = await agent.extract('every attribute shown on the Details tab: its name and its value, each exactly as written (empty when it shows no value)', { schema: ATTRIBUTES });
      expect(attributes.find((x) => x.name === manager)?.value, 'Account Manager is filled on A').toBe(managerValue);
      expect(attributes.find((x) => x.name === frameworks)?.value ?? '', 'Compliance frameworks stays empty on A').toBe('');
      expect(await marksShown(agent), 'A: Account Manager filled, the optional Compliance frameworks empty').not.toContain('Missing details');
      await openClient(agent, b, 'Overview');
      await pageLoaded(screen);
      expect(await marksShown(agent), 'B: Account Manager still empty').toContain('Missing details');
    }, async () => {
      for (const attribute of [manager, frameworks]) await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });

  // SIT-OM-13 step 3, its watch-for "an MSP-only attribute visible to a client", "clients see only what was shared",
  // and EX-OM-24.1, on a client of the test's own standing for Acme, with its system fields filled so that only
  // Account Manager can mark it. Three attributes apply to it only: Account Manager (required, no default, kept for
  // the MSP, empty as in EX-OM-24.1), Compliance frameworks (shared to edit) and a third shared to view, set by the MSP.
  // Sahil is the client's own admin (signInAsClientAdmin). He edits Compliance frameworks; then the MSP admin fills
  // Account Manager, and Sahil, signed in again, still sees neither its name nor its value; he then saves Compliance
  // frameworks again, and the MSP admin reads Account Manager and every other field kept as they were.
  test('a client\'s own admin edits the attribute shared to edit and only it, sees the one shared to view, and never sees the one kept for the MSP', {
    tags: ['SIT-OM-13', 'EX-OM-24.1', 'BEH-OM-24', 'BEH-OM-02', 'P1'],
    timeout: 45 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('shared-attrs');
    const sahil = address('shared-attrs-admin');
    const manager = name('kept-manager');
    const frameworks = name('edit-frameworks');
    const viewed = name('view-region');
    const [viewedValue, frameworksValue, managerValue, secondValue] = [`${client} region`, `${client} SOC 2`, `${client} manager`, `${client} ISO 27001`];
    const kept = (texts: string[]) => texts.filter((t) => t.includes(manager) || t.includes(managerValue));
    const attributesShown = async () => {
      await pageLoaded(screen);
      return (await agent.extract('every attribute shown on the Details tab: its name and its value, each exactly as written (empty when it shows no value)', { schema: ATTRIBUTES })).attributes;
    };
    const valueOf = (attributes: { name: string; value: string }[], attribute: string) => attributes.find((x) => x.name === attribute)?.value;
    /** As the MSP admin on the Details tab: every field, system fields and attributes, with its value. */
    const everyValue = async () => (await agent.extract('every field shown on the Details tab, the business details and every attribute: its name and its value, each exactly as written (empty when it shows no value)', { schema: ATTRIBUTES })).attributes;
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, address('shared-attrs'));
    await openClient(agent, client, 'Details');
    await agent.act(FILL_SYSTEM, { params: { website: unique(`https://${client}.example.com`), street: unique(`1 ${client} Street`) } });
    await thenRemove(async () => {
      // The value shared to view is saved before Account Manager exists: once it does, the MSP admin's Edit details
      // save waits on it (BEH-OM-24, REQUIRED_SAVE).
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(frameworks), settings: SHARED_TO_EDIT, clients: unique(client) } });
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(viewed), settings: SHARED_TO_VIEW, clients: unique(client) } });
      await openClient(agent, client, 'Details');
      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(viewed), value: unique(viewedValue) } });
      expect(valueOf(await attributesShown(), viewed), 'the MSP set the attribute shared to view').toBe(viewedValue);
      await agent.act(CREATE_SCOPED, { params: { attribute: unique(manager), settings: KEPT_REQUIRED, clients: unique(client) } });
      await openClient(agent, client, 'Details');
      await pageLoaded(screen);
      expect(await marksShown(agent), 'the system fields filled, Account Manager empty').toContain('Missing details');
      const beforeSahil = await everyValue();

      // Sahil opens his organization's details: the shared attributes, and nothing of the one kept for the MSP.
      const slug = await signInAsClientAdmin(fx, agent, { client, own, email: sahil, last: 'Sahil', role: `${client}-admin` });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Details' } });
      const seen = await attributesShown();
      expect(seen.map((x) => x.name), 'Sahil sees both shared attributes').toEqual(expect.arrayContaining([frameworks, viewed]));
      expect(valueOf(seen, viewed), 'with the value the MSP set').toBe(viewedValue);
      expect(kept(seen.map((x) => x.name)), 'Sahil does not see Account Manager').toEqual([]);
      await agent.act('press "Edit details" and stop when its form is shown; change nothing');
      const { fields } = await agent.extract('every field of the Edit details form now open: its name, its value, and whether it can be changed (false when it is disabled or read-only), each exactly as written', { schema: FIELDS });
      expect(fields.find((f) => f.name === frameworks)?.editable, 'Compliance frameworks can be edited').toBe(true);
      expect(fields.filter((f) => f.name === viewed && f.editable), 'the attribute shared to view cannot be edited').toEqual([]);
      expect(kept(fields.flatMap((f) => [f.name, f.value])), 'Account Manager is not in his form').toEqual([]);

      // EX-OM-24.1: his save goes through with Account Manager, required, empty, and changes only Compliance frameworks.
      await agent.act('set the attribute {attribute} to {value}, leave every other field as it is, save the form once, and stop when the Details tab is shown again', { params: { attribute: unique(frameworks), value: unique(frameworksValue) } });
      const saved = await attributesShown();
      expect(valueOf(saved, frameworks), 'his save went through').toBe(frameworksValue);
      expect(valueOf(saved, viewed), 'the attribute shared to view is unchanged').toBe(viewedValue);

      // Back as the MSP admin: only Compliance frameworks changed, and the mark stays until Account Manager is filled.
      await adminSignIn(fx);
      await openPage(fx, '/');
      await openClient(agent, client, 'Details');
      const msp = await attributesShown();
      const others = (fields: { name: string; value: string }[]) => fields.filter((f) => f.name !== frameworks);
      expect(others(await everyValue()), 'his save changed nothing but Compliance frameworks').toEqual(others(beforeSahil));
      expect(valueOf(msp, frameworks), 'the client\'s value is kept').toBe(frameworksValue);
      expect(valueOf(msp, viewed), 'the MSP\'s value is untouched').toBe(viewedValue);
      expect(valueOf(msp, manager) ?? '', 'Account Manager is still empty').toBe('');
      expect(await marksShown(agent), 'Missing details until an MSP admin fills Account Manager').toContain('Missing details');
      await agent.act(SET_ATTRIBUTE, { params: { attribute: unique(manager), value: unique(managerValue) } });
      const filled = await attributesShown();
      expect(valueOf(filled, manager), 'Account Manager is filled').toBe(managerValue);
      expect(valueOf(filled, frameworks), 'the MSP\'s save keeps the client\'s value').toBe(frameworksValue);
      expect(await marksShown(agent), 'every system field and Account Manager filled').not.toContain('Missing details');
      const beforeSecond = await everyValue();

      // Account Manager now holds a value: Sahil, signed in again, sees neither it nor its name anywhere on his page.
      await signInAtClient(fx, agent, slug, sahil);
      for (const tab of ['Overview', 'Details']) {
        await agent.act(OPEN_OWN_TAB, { params: { tab } });
        await pageLoaded(screen);
        const { texts } = await agent.extract(`every button and fact of this organization's page header, and every text shown on its ${tab} tab, each exactly as written`, { schema: TEXTS });
        expect(texts.length, `the ${tab} tab was read`).toBeGreaterThan(0);
        expect(kept(texts), `nothing of Account Manager on the ${tab} tab`).toEqual([]);
      }
      await agent.act('press "Edit details" and stop when its form is shown; change nothing');
      const again = (await agent.extract('every field of the Edit details form now open: its name, its value, and whether it can be changed (false when it is disabled or read-only), each exactly as written', { schema: FIELDS })).fields;
      expect(again.length, 'the Edit details form was read').toBeGreaterThan(0);
      expect(kept(again.flatMap((f) => [f.name, f.value])), 'nothing of Account Manager in his form').toEqual([]);

      // "an existing value overwritten": his second save, made while Account Manager (not in his form) holds a value,
      // changes Compliance frameworks only; the MSP admin reads every field back.
      await agent.act('set the attribute {attribute} to {value}, leave every other field as it is, save the form once, and stop when the Details tab is shown again', { params: { attribute: unique(frameworks), value: unique(secondValue) } });
      expect(valueOf(await attributesShown(), frameworks), 'his second save went through').toBe(secondValue);
      await adminSignIn(fx);
      await openPage(fx, '/');
      await openClient(agent, client, 'Details');
      const afterSecond = await attributesShown();
      expect(valueOf(afterSecond, manager), 'Account Manager keeps the MSP\'s value').toBe(managerValue);
      expect(valueOf(afterSecond, viewed), 'the attribute shared to view keeps the MSP\'s value').toBe(viewedValue);
      expect(valueOf(afterSecond, frameworks), 'Compliance frameworks holds his second value').toBe(secondValue);
      expect(others(await everyValue()), 'his second save changed nothing but Compliance frameworks').toEqual(others(beforeSecond));
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      for (const attribute of [manager, frameworks, viewed]) await agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } });
    });
  });
});
