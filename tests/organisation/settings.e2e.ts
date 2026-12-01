import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { ORGANISATION_CONTEXT, ORGANISATION_SESSION, createFromEssentials, openClient, organisationNames, policyShown, portalAddress } from './organisation.ts';
import { onlyOn } from '../../lib/suites.ts';

/**
 * Brief area "Settings, structure and portals": BEH-OM-18, 19, 20, 22, 23, 24 and their situations and examples.
 * Every change is made on a client the test creates, or on an organization attribute the test creates, applies to its
 * own client only (never to all clients: acme would show it) and deletes by its name. Required attributes are not
 * created: one with no default puts every client, acme included, into Missing details (coverage.ts).
 *
 * Not run on the app yet (27 Nov 2026): the words of the Settings, Branding and Sites & Departments tabs and of the
 * attribute form come from no trace, so the instructions describe what the user wants and let the agent find the
 * controls. Import files are written under tmp/organisation-import/ (gitignored): the runner refuses to upload a file
 * under a hidden directory (see tests/iam/provisioning.e2e.ts).
 */
const { name, address } = organisationNames();
const RANGE = z.object({ min: z.number(), max: z.number(), unit: z.string() });
const RANGES = z.object({ timeout: RANGE, limit: RANGE });
const COUNT = z.object({ count: z.number() });
const STATUS = z.object({ status: z.string() });
const TREE = z.object({ departments: z.array(z.object({ name: z.string(), parent: z.string() })) });
const SKIPPED = z.object({ imported: z.number(), skipped: z.array(z.object({ row: z.string(), reason: z.string() })) });
const SITES = z.object({ sites: z.array(z.object({ name: z.string(), headquarters: z.boolean() })) });
const PORTALS = z.object({ portals: z.array(z.object({ name: z.string(), primary: z.boolean() })) });
const ITEMS = z.object({ items: z.array(z.string()) });
const ADDRESSES = z.object({ customUrl: z.string(), portals: z.array(z.object({ name: z.string(), address: z.string() })) });
/** Test attributes apply to the test's own client only, never to every client (acme would show them). */
const ONLY_ON = 'apply it only to the client organization {client}, not to all client organizations';

/** Every field the Client organizations list can be filtered by; opens the filters and closes them, choosing nothing. */
async function filtersShown(agent: Parameters<typeof portalAddress>[0]): Promise<string[]> {
  await agent.act('open "Client Organizations" from the left navigation, open the list\'s filters, and stop with the list of things it can filter by shown; choose nothing');
  const { items } = await agent.extract('every field the Client organizations list can be filtered by, exactly as written', { schema: ITEMS });
  await agent.act('close the filters without choosing anything and stop when the Client organizations list is shown');
  return items;
}

/** On the Branding tab: the Custom URL (empty when none) and every portal's name and address. */
const addressesShown = async (agent: Parameters<typeof portalAddress>[0]) =>
  agent.extract('on this tab: the organization\'s Custom URL (empty when none is set), and every portal with its name and its address, each exactly as written', { schema: ADDRESSES });
const TEXTS = z.object({ texts: z.array(z.string()) });

const IMPORT_DIR = 'tmp/organisation-import';
/** A CSV file for an import, written by the test; returns its absolute path. */
function csvFile(fileName: string, rows: readonly (readonly string[])[]): string {
  mkdirSync(IMPORT_DIR, { recursive: true });
  const file = resolve(IMPORT_DIR, fileName);
  writeFileSync(file, `${rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\n')}\n`);
  return file;
}

/** Leave the Settings tab without saving and come back: what the policy then shows is what is saved. */
const RELOAD_SETTINGS = 'leave without saving: open the "Overview" tab, discarding the changes if asked, then open the "Settings" tab again and stop when it has loaded';

describe('Security policy', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('security policy edits are a draft until saved', { tags: ['BEH-OM-18', 'SIT-OM-04', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('policy-draft');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('policy-draft'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const before = await policyShown(agent);

    await agent.act('lower the session timeout and lower the concurrent session limit in the security policy, each by one step, and stop; do not save');
    expect((await agent.extract('how many unsaved changes the security policy section says it has, as a number', { schema: COUNT })).count).toBe(2);
    await agent.act(RELOAD_SETTINGS);
    await pageLoaded(screen);
    expect(await policyShown(agent)).toEqual(before);
  });

  test('a lowered session timeout and session limit are kept once saved, with no count shown first', { tags: ['sanity', 'BEH-OM-18', 'SIT-OM-04', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('policy-saved');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('policy-saved'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const before = await policyShown(agent);

    await agent.act('lower the session timeout and lower the concurrent session limit in the security policy, each by one step, then press save once and stop at whatever the screen shows next; confirm nothing yet');
    await agent.assert('the screen shows no count of sessions or people that the new limit would affect');
    await agent.act('confirm the save if a confirmation is open, and stop when the security policy shows as saved');
    await agent.act('open the "Overview" tab, then open the "Settings" tab again and stop when it has loaded');
    await pageLoaded(screen);
    const saved = await policyShown(agent);
    expect(saved.timeout, 'the session timeout went down').toBeLessThan(before.timeout);
    expect(saved.limit, 'the session limit went down').toBeLessThan(before.limit);
  });

  test('a session timeout or session limit outside the platform\'s range is refused', { tags: ['BEH-OM-18', 'SIT-OM-04', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('policy-range');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('policy-range'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const before = await policyShown(agent);
    // Each bound with the unit the screen states it in (empty for the limit, a count): the value typed is one past it, in that unit.
    const ranges = await agent.extract('the smallest and the largest session timeout, and the smallest and the largest concurrent session limit, that the security policy allows, as the screen states them: each range as two numbers and the unit they are in, exactly as written (empty when there is none)', { schema: RANGES });

    for (const [field, { min, max, unit }] of [['session timeout', ranges.timeout], ['concurrent session limit', ranges.limit]] as const) {
      for (const value of [`${max + 1} ${unit}`.trim(), `${min - 1} ${unit}`.trim()]) {
        await agent.act(`set the ${field} to {value} and press save once; stop at whatever the screen shows next`, { params: { value: unique(value) } });
        await agent.assert(`the ${field} {value} is refused`, { params: { value: unique(value) } });
        await agent.act(RELOAD_SETTINGS);
        await pageLoaded(screen);
        expect(await policyShown(agent), `nothing was saved after the ${field} ${value}`).toEqual(before);
      }
    }
  });
});

describe('Allowed domains', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('one allowed domain may sit on two organizations, and both stand', { tags: ['sanity', 'BEH-OM-19', 'SIT-OM-04', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const first = name('domain-a');
    const second = name('domain-b');
    const domain = `${name('shared-domain')}.example.com`;
    await openPage({ app, browser, screen }, '/');
    for (const client of [first, second]) {
      await createFromEssentials(agent, client, address(client.slice(-8)));
      await openClient(agent, client, 'Settings');
      await agent.act('add the allowed domain {domain}, save it once, and stop when the allowed domains list it', { params: { domain: unique(domain) } });
    }
    for (const client of [first, second]) {
      await openClient(agent, client, 'Settings');
      await pageLoaded(screen);
      expect(await namesShown(agent, 'every allowed domain listed')).toContain(domain);
    }
  });

  test('an organization with no allowed domains is valid', { tags: ['BEH-OM-19', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const client = name('no-domains');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('no-domains'));
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    expect(await namesShown(agent, 'every allowed domain listed')).toEqual([]);
    await agent.assert('the allowed domains section shows no error and does not ask for a domain before the organization can be used');
  });
});

describe('Sites and departments', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('site names are unique within an organization', { tags: ['BEH-OM-20', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('site-unique');
    const site = `${client} Branch`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('site-unique'));
    await openClient(agent, client, 'Sites & Departments');
    await agent.act('add a site named {site}, not as the headquarters, save it once, and stop when the sites list it', { params: { site: unique(site) } });
    await agent.act('add another site with the same name {site}, press save once, and stop at whatever the form shows next', { params: { site: unique(site) } });
    await agent.assert('the second site named {site} is refused because the name is already used in this organization', { params: { site: unique(site) } });
    await agent.act('close the form without saving and stop when the sites are listed');
    await pageLoaded(screen);
    expect((await namesShown(agent, 'the name of every site listed')).filter((n) => n === site)).toHaveLength(1);
  });

  test('at most one site is the headquarters: a new headquarters takes the mark from the old one', { tags: ['sanity', 'BEH-OM-20', 'SIT-OM-12', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('one-hq');
    const [oldHq, newHq] = [`${client} Old HQ`, `${client} London HQ`];
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('one-hq'));
    await openClient(agent, client, 'Sites & Departments');
    await agent.act('add a site named {site} as the headquarters, save it once, and stop when the sites list it', { params: { site: unique(oldHq) } });
    await agent.act('add a site named {site}, not as the headquarters, save it once, and stop when the sites list it', { params: { site: unique(newHq) } });
    await agent.act('make the site {site} the headquarters, confirm once if asked, and stop when the sites are listed', { params: { site: unique(newHq) } });
    await pageLoaded(screen);
    const { sites } = await agent.extract('every site listed: its name, and whether it is marked as the headquarters', { schema: SITES });
    expect(sites.filter((s) => s.headquarters).map((s) => s.name)).toEqual([newHq]);
  });

  test('department names are unique within an organization', { tags: ['BEH-OM-20', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('dept-unique');
    const department = `${client} Finance`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('dept-unique'));
    await openClient(agent, client, 'Sites & Departments');
    await agent.act('add a department named {department} at the top level, save it once, and stop when the departments list it', { params: { department: unique(department) } });
    await agent.act('add another top-level department with the same name {department}, press save once, and stop at whatever the form shows next', { params: { department: unique(department) } });
    await agent.assert('the second department named {department} is refused because the name is already used in this organization', { params: { department: unique(department) } });
    await agent.act('close the form without saving and stop when the departments are listed');
    await pageLoaded(screen);
    expect((await namesShown(agent, 'the name of every department listed, at every level')).filter((n) => n === department)).toHaveLength(1);
  });

  test('deleting a department deletes its branch, after a warning with the count', { tags: ['BEH-OM-20', 'SIT-OM-12', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('dept-branch');
    const [parent, childA, childB] = [`${client} Ops`, `${client} Ops North`, `${client} Ops South`];
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('dept-branch'));
    await openClient(agent, client, 'Sites & Departments');
    await agent.act('add a department named {parent} at the top level, then two departments under it named {a} and {b}, saving each once, and stop when the departments list all three', { params: { parent: unique(parent), a: unique(childA), b: unique(childB) } });
    await agent.act('delete the department {parent} and stop when the warning before the deletion is shown; confirm nothing yet', { params: { parent: unique(parent) } });
    // The branch: the department and its two sub-departments.
    expect((await agent.extract('the number of departments the warning says will be deleted, as a number', { schema: COUNT })).count).toBe(3);
    await agent.act('confirm the deletion once and stop when the departments are listed');
    await pageLoaded(screen);
    expect((await namesShown(agent, 'the name of every department listed, at every level')).filter((n) => [parent, childA, childB].includes(n))).toEqual([]);
  });

  // SIT-OM-12 steps 1-2, as the story has them: 300 branches, four bad rows (two with no name, two repeating a name
  // already in the file); the import runs while the admin works elsewhere; the notice says 296; Import history gives
  // a reason beside each bad row; the four, put right, are loaded again and every row is accounted for.
  test('a sites import of 300 rows takes the 296 good ones while the admin keeps working, and gives a reason beside each bad row', { tags: ['sanity', 'BEH-OM-20', 'SIT-OM-12', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('sites-import');
    const good = Array.from({ length: 296 }, (_, i) => `${client} Branch ${i + 1}`);
    const fixed = Array.from({ length: 4 }, (_, i) => `${client} Fixed ${i + 1}`);
    const file = csvFile(`${client}-sites.csv`, [['name'], ...good.slice(0, 100).map((g) => [g]), [''], [good[0]], ...good.slice(100).map((g) => [g]), [''], [good[1]]]);
    const fixFile = csvFile(`${client}-sites-fixed.csv`, [['name'], ...fixed.map((f) => [f])]);
    const fileName = file.split('/').at(-1)!;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('sites-import'));
    await openClient(agent, client, 'Sites & Departments');
    await agent.act('import sites from a file: upload the file whose path, exactly as given, is {file}, map its "name" column to the site name, leave every other field unmapped, start the import once, and stop as soon as it has started; do not wait for it to finish', { params: { file: unique(file) } });

    // Working meanwhile: the import is still running when the admin leaves the tab, and the rest of the page answers.
    expect((await agent.extract('the status the screen shows for the import of this file, exactly as written', { schema: STATUS })).status, 'the import is still running').toMatch(/progress|running|importing/i);
    await agent.act('open the "Details" tab, then the "Settings" tab, and stop when it has loaded');
    await pageLoaded(screen);
    await agent.assert('the Settings tab shows the security policy, with no error message');
    await agent.act('open the "Sites & Departments" tab and stop when it says the import of {file} is complete', { params: { file: unique(fileName) } });
    expect((await agent.extract('the number of rows the notice about the import of this file says were imported, as a number', { schema: COUNT })).count).toBe(296);

    await agent.act('open "Import history" and stop when the import of {file} is shown with its results', { params: { file: unique(fileName) } });
    const results = await agent.extract('in the results of that import: the number of rows imported, as a number, and every row that was not imported, with the reason given beside it, each exactly as written', { schema: SKIPPED });
    expect(results.imported).toBe(296);
    expect(results.skipped).toHaveLength(4);
    expect(results.skipped.filter((s) => !s.reason.trim()), 'a reason beside each bad row').toEqual([]);

    await agent.act('close Import history, import sites from the file whose path, exactly as given, is {file}, mapping its "name" column to the site name, start the import once, and stop when the screen says the import is complete', { params: { file: unique(fixFile) } });
    await pageLoaded(screen);
    expect((await agent.extract('the number of sites this organization has, as the Sites & Departments tab states it, as a number', { schema: COUNT })).count).toBe(300);
  });

  test('a departments import skips a row whose parent does not exist, and the rows below it', { tags: ['BEH-OM-20', 'EX-OM-20.1', 'SIT-OM-12', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('dept-import');
    const [ops, support, orphan, under1, under2] = ['Ops', 'Support', 'Retail Lending', 'Mortgages', 'Cards'].map((d) => `${client} ${d}`);
    const missing = `${client} Retail Banking`;
    const file = csvFile(`${client}-departments.csv`, [['name', 'parent'], [ops, ''], [support, ops], [orphan, missing], [under1, orphan], [under2, orphan]]);
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('dept-import'));
    await openClient(agent, client, 'Sites & Departments');
    await agent.act('import departments from a file: upload the file whose path, exactly as given, is {file}, map its "name" column to the department name and its "parent" column to the parent department, start the import once, and stop when the screen says the import is complete', { params: { file: unique(file) } });
    await pageLoaded(screen);
    const listed = await namesShown(agent, 'the name of every department listed, at every level');
    expect(listed).toEqual(expect.arrayContaining([ops, support]));
    expect(listed.filter((n) => [orphan, under1, under2].includes(n))).toEqual([]);
    await agent.act('open "Import history" and stop when the import of {file} is shown with its results', { params: { file: unique(file.split('/').at(-1)!) } });
    const results = await agent.extract('in the results of that import: the number of rows imported, as a number, and every row that was not imported, with the reason given beside it, each exactly as written', { schema: SKIPPED });
    expect(results.imported).toBe(2);
    expect(results.skipped).toHaveLength(3);
    expect(results.skipped.filter((s) => !s.reason.trim()), 'a reason beside each skipped row').toEqual([]);
  });

  // SIT-OM-12 "Finserve's real structure is in place": sites and a department tree imported into one client, a
  // headquarters marked, and all of it read back.
  test('a client\'s structure, imported as sites and a department tree with a headquarters, is in place', { tags: ['BEH-OM-20', 'SIT-OM-12', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('structure');
    const sites = ['London HQ', 'Leeds', 'York'].map((s) => `${client} ${s}`);
    const [ops, north, south] = ['Ops', 'Ops North', 'Ops South'].map((d) => `${client} ${d}`);
    const sitesFile = csvFile(`${client}-sites.csv`, [['name'], ...sites.map((s) => [s])]);
    const departmentsFile = csvFile(`${client}-departments.csv`, [['name', 'parent'], [ops, ''], [north, ops], [south, ops]]);
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('structure'));
    await openClient(agent, client, 'Sites & Departments');
    await agent.act('import sites from a file: upload the file whose path, exactly as given, is {file}, map its "name" column to the site name, start the import once, and stop when the screen says the import is complete', { params: { file: unique(sitesFile) } });
    await agent.act('import departments from a file: upload the file whose path, exactly as given, is {file}, map its "name" column to the department name and its "parent" column to the parent department, start the import once, and stop when the screen says the import is complete', { params: { file: unique(departmentsFile) } });
    await agent.act('make the site {site} the headquarters, confirm once if asked, and stop when the sites are listed', { params: { site: unique(sites[0]) } });
    await pageLoaded(screen);

    const { sites: listed } = await agent.extract('every site listed: its name, and whether it is marked as the headquarters', { schema: SITES });
    expect(listed).toEqual(expect.arrayContaining(sites.map((s, i) => ({ name: s, headquarters: i === 0 }))));
    expect(listed.filter((s) => s.headquarters).map((s) => s.name)).toEqual([sites[0]]);
    const { departments } = await agent.extract('every department listed, at every level: its name and the name of its parent department (empty at the top level), each exactly as written', { schema: TREE });
    expect(departments).toEqual(expect.arrayContaining([{ name: ops, parent: '' }, { name: north, parent: ops }, { name: south, parent: ops }]));
  });

  test('a sites file over 1,000 rows or over 2 MB is refused', { tags: ['BEH-OM-20', 'SIT-OM-12', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('sites-limits');
    const tooManyRows = csvFile(`${client}-1001-rows.csv`, [['name'], ...Array.from({ length: 1001 }, (_, i) => [`${client} Site ${i + 1}`])]);
    const tooBig = csvFile(`${client}-over-2mb.csv`, [['name', 'note'], ...Array.from({ length: 900 }, (_, i) => [`${client} Big ${i + 1}`, 'x'.repeat(2500)])]);
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('sites-limits'));
    for (const file of [tooManyRows, tooBig]) {
      await openClient(agent, client, 'Sites & Departments');
      await agent.act('import sites from a file: upload the file whose path, exactly as given, is {file}, and stop at whatever the import shows next; start nothing else', { params: { file: unique(file) } });
      await agent.assert('the file {file} is refused: the import does not start', { params: { file: unique(file.split('/').at(-1)!) } });
      await agent.act('close the import without starting it and stop when the Sites & Departments tab is shown');
    }
    await pageLoaded(screen);
    expect((await namesShown(agent, 'the name of every site listed')).filter((n) => n.startsWith(client))).toEqual([]);
  });
});

describe('Portals and hostnames', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('an organization has one primary portal, which cannot be deleted', { tags: ['BEH-OM-22', 'SIT-OM-05', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('primary-portal');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('primary-portal'));
    await openClient(agent, client, 'Branding');
    await pageLoaded(screen);
    const { portals } = await agent.extract('every portal of this organization: its name, and whether it is the primary portal', { schema: PORTALS });
    const primary = portals.filter((p) => p.primary);
    expect(primary).toHaveLength(1);

    await agent.act('try to delete the portal {portal}, confirming once if asked, and stop at whatever the screen shows next', { params: { portal: unique(primary[0].name) } });
    await agent.assert('the portal {portal} is not deleted: deleting it is refused or not offered', { params: { portal: unique(primary[0].name) } });
    await agent.act('close whatever is open and stop when the portals are listed');
    expect((await agent.extract('every portal of this organization: its name, and whether it is the primary portal', { schema: PORTALS })).portals).toEqual(portals);
  });

  test('a new primary portal cannot be deleted, and the old one then can', { tags: ['BEH-OM-22', 'SIT-OM-05', 'P1'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('portal-switch');
    const portal = `${client} Support`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('portal-switch'));
    await openClient(agent, client, 'Branding');
    await pageLoaded(screen);
    const [old] = (await agent.extract('every portal of this organization: its name, and whether it is the primary portal', { schema: PORTALS })).portals.filter((p) => p.primary);
    await agent.act('add a portal named {portal}, save it once, make it the primary portal, confirming once if asked, and stop when the portals are listed', { params: { portal: unique(portal) } });
    const { portals } = await agent.extract('every portal of this organization: its name, and whether it is the primary portal', { schema: PORTALS });
    expect(portals.filter((p) => p.primary).map((p) => p.name)).toEqual([portal]);

    await agent.act('try to delete the portal {portal}, confirming once if asked, and stop at whatever the screen shows next', { params: { portal: unique(portal) } });
    await agent.assert('the portal {portal} is not deleted: deleting it is refused or not offered', { params: { portal: unique(portal) } });
    await agent.act('close whatever is open, delete the portal {portal}, confirming once if asked, and stop when the portals are listed', { params: { portal: unique(old.name) } });
    expect((await agent.extract('every portal of this organization: its name, and whether it is the primary portal', { schema: PORTALS })).portals.map((p) => p.name)).toEqual([portal]);
  });

  test('a Motadata host is refused as a Custom URL and as a portal\'s own domain', { tags: ['BEH-OM-23', 'EX-OM-23.1', 'P0'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('motadata-host');
    // Random hosts: the client's own slug can never produce them, and no earlier run can have taken them.
    const random = () => Math.random().toString(36).slice(2, 10);
    const [customUrl, portalDomain] = [`cu${random()}.motadata.com`, `pd${random()}.motadata.com`];
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('motadata-host'));
    await openClient(agent, client, 'Branding');
    await pageLoaded(screen);
    const before = await addressesShown(agent);

    await agent.act('set {host} as this organization\'s Custom URL, press save or verify once, and stop at whatever the screen shows next', { params: { host: unique(customUrl) } });
    await agent.assert('the hostname {host} is refused as the Custom URL', { params: { host: unique(customUrl) } });
    await agent.act('close whatever is open without saving, then set {host} as the primary portal\'s own domain, press save or verify once, and stop at whatever the screen shows next', { params: { host: unique(portalDomain) } });
    await agent.assert('the hostname {host} is refused as the portal\'s domain', { params: { host: unique(portalDomain) } });
    await agent.act('close whatever is open without saving, open the "Overview" tab, then the "Branding" tab again, and stop when it has loaded');
    await pageLoaded(screen);
    // The portals keep their default addresses.
    expect(await addressesShown(agent)).toEqual(before);
  });
});

describe('Organization attributes', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('an attribute\'s type is picked first from twelve, Required and Default are separate, and the type never changes', { tags: ['sanity', 'BEH-OM-24', 'SIT-OM-13', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const attribute = name('attr-type');
    const client = name('attr-type-holder');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('attr-type-holder')); // the attribute applies to this client only
    await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", and stop when the first thing the form asks for is shown');
    const { items: types } = await agent.extract('every attribute type the form offers to pick from, exactly as written', { schema: ITEMS });
    expect(types).toHaveLength(12);
    await agent.act('pick the type "Text", go on to the attribute\'s details, and stop there; save nothing yet');
    await agent.assert('the form has a Required setting and a Default value as two separate settings');
    await agent.act(`name the attribute {attribute}, keep it optional with no default, keep it for the MSP, ${ONLY_ON}, save it once, and stop when the Organization attributes list is shown`, { params: { attribute: unique(attribute), client: unique(client) } });
    await pageLoaded(screen);
    expect(await namesShown(agent, 'the name of every organization attribute listed')).toContain(attribute);

    await agent.act('open the attribute {attribute} to edit it, and stop when its form is shown; change nothing', { params: { attribute: unique(attribute) } });
    await agent.assert('the type of the attribute is shown as Text and cannot be changed');
    await agent.act('close the form without saving, delete the attribute {attribute}, confirming once if asked, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute) } });
  });

  test('deleting an attribute hides its values on every page and filter', { tags: ['BEH-OM-24', 'SIT-OM-13', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const attribute = name('attr-deleted');
    const client = name('attr-holder');
    const value = `${client} value`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('attr-holder'));
    await agent.act(`open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, keep it optional with no default, keep it for the MSP, ${ONLY_ON}, save it once, and stop when the Organization attributes list is shown`, { params: { attribute: unique(attribute), client: unique(client) } });
    await openClient(agent, client, 'Details');
    await agent.act('press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { attribute: unique(attribute), value: unique(value) } });
    await pageLoaded(screen);
    expect((await agent.extract('every attribute value shown on the Details tab, exactly as written', { schema: TEXTS })).texts).toContain(value);
    // Before the delete, the attribute is a filter of the client list ("every attribute and tag can be a filter").
    expect((await filtersShown(agent)).filter((i) => i.includes(attribute)), 'the attribute is a filter before the delete').toHaveLength(1);

    await agent.act('open "Organization attributes" from the left navigation, delete the attribute {attribute}, confirming once if asked, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute) } });
    await openClient(agent, client, 'Details');
    await pageLoaded(screen);
    expect((await agent.extract('every attribute value and attribute name shown on the Details tab, exactly as written', { schema: TEXTS })).texts.filter((t) => t.includes(attribute) || t.includes(value))).toEqual([]);
    expect((await filtersShown(agent)).filter((i) => i.includes(attribute)), 'the attribute is no longer a filter').toEqual([]);
  });

  // BEH-OM-07 "every attribute and tag can be a filter": one attribute of each type the create form offers, each on
  // the test's own client only, then deleted by its name.
  test('an attribute of every type can be a filter of the client list', { tags: ['BEH-OM-07', 'P1'], timeout: 20 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('attr-filters');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('attr-filters'));
    await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", and stop when the first thing the form asks for is shown');
    const { items: types } = await agent.extract('every attribute type the form offers to pick from, exactly as written', { schema: ITEMS });
    await agent.act('close the form without saving and stop when the Organization attributes list is shown');

    const made = types.map((type, i) => ({ type, attribute: name(`attr-filter-${i + 1}`) }));
    for (const { type, attribute } of made) {
      await agent.act(`press "Create attribute", pick the type {type}, name it {attribute}, keep it optional with no default, keep it for the MSP, ${ONLY_ON}; if the type needs choices, give two: "one" and "two". Save it once, and stop when the Organization attributes list is shown`, { params: { type: unique(type), attribute: unique(attribute), client: unique(client) } });
    }
    const filters = await filtersShown(agent);
    for (const { type, attribute } of made) {
      // Exact: name('attr-filter-1') is a prefix of -10, -11 and -12.
      expect(filters.filter((f) => f === attribute), `the ${type} attribute is a filter`).toHaveLength(1);
    }
    for (const { attribute } of made) {
      await agent.act('open "Organization attributes" from the left navigation, delete the attribute {attribute}, confirming once if asked, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute) } });
    }
  });

  test('Edit details changes only the fields that were changed', { tags: ['BEH-OM-24', 'SIT-OM-13', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('edit-only');
    const website = `https://${client}.example.com`;
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('edit-only'));
    await openClient(agent, client, 'Details');
    await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { website: unique(website) } });
    await agent.act('press "Edit details" again, pick any industry, leave every other field as it is, save once, and stop when the Details tab is shown again');
    await pageLoaded(screen);
    const { texts } = await agent.extract('the website and the industry shown on the Details tab, each exactly as written', { schema: TEXTS });
    expect(texts.some((t) => t.includes(`${client}.example.com`)), `the website is still ${website}: ${texts.join(' | ')}`).toBe(true);
  });
});
