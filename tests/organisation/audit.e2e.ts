import { expect, unique, type TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ADMIN_NAME } from '../app/auth.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { ORGANISATION_CONTEXT, ORGANISATION_SESSION, contactsShown, createFromEssentials, openClient, organisationNames, suspendNow } from './organisation.ts';
import { onlyOn } from '../../lib/suites.ts';

/**
 * Brief area "Audit": BEH-OM-25. Each test makes its own client, does one kind of change on it and reads that
 * client's audit log, opened from its "View audit log" link. The admin is `ADMIN_NAME` (APP_ADMIN_NAME).
 *
 * Not run on the app yet (27 Nov 2026): the audit log's columns come from no trace. The agent reads every entry as
 * who / when / what (and from, to, reason where shown); code counts and compares.
 */
const { name, address } = organisationNames();
type Agent = TestFixtures['agent'];
const ENTRIES = z.object({
  entries: z.array(z.object({ who: z.string(), when: z.string(), what: z.string(), from: z.string(), to: z.string(), reason: z.string() })),
});

/** Open `client`'s audit log and read every entry; from, to and reason are empty where an entry shows none. */
async function auditEntries(agent: Agent, client: string) {
  await openClient(agent, client, 'Overview');
  await agent.act('open "View audit log" and stop when the audit log has loaded');
  return (await agent.extract('every entry of this audit log, from the oldest to the newest: who did it, when, what was done, and the from, to and reason it shows (empty when it shows none), each exactly as written', { schema: ENTRIES })).entries;
}

type Entry = Awaited<ReturnType<typeof auditEntries>>[number];
/** Entries whose "what" matches `action`. */
const about = (entries: readonly Entry[], action: RegExp) => entries.filter((e) => action.test(e.what));
/** Every entry after the earliest one, the client's create (the tests make the client themselves, so it comes first). */
function afterCreate(entries: readonly Entry[]): Entry[] {
  expect(entries[0]?.what, 'the earliest entry is the client\'s create').toMatch(/creat/i);
  return entries.slice(1);
}

describe('Audit log', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('creating a client writes one audit entry saying who, when and what', { tags: ['sanity', 'BEH-OM-25', 'P0'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('audit-create');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('audit-create'));
    // This test does nothing after the create, so "one lasting audit entry" is exactly one create entry.
    const created = about(await auditEntries(agent, client), /creat/i);
    expect(created).toHaveLength(1);
    expect(created[0].who).toContain(ADMIN_NAME);
    expect(created[0].when).not.toBe('');
  });

  test('a lifecycle change writes one entry with who, when, from, to and reason', { tags: ['BEH-OM-25', 'P0'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('audit-suspend');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('audit-suspend'));
    await suspendNow(agent, client); // reason "e2e test"
    const suspended = about(await auditEntries(agent, client), /suspend/i);
    expect(suspended).toHaveLength(1);
    expect(suspended[0]).toMatchObject({ from: 'Active', to: 'Suspended', reason: 'e2e test' });
    expect(suspended[0].who).toContain(ADMIN_NAME);
    expect(suspended[0].when).not.toBe('');
  });

  test('an edit, a setting change, an MSP note and a tag change each write one entry', { tags: ['BEH-OM-25', 'P0'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('audit-changes');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('audit-changes'));
    await openClient(agent, client, 'Overview');
    await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the organization\'s page is shown again', { params: { website: unique(`https://${client}.example.com`) } });
    await agent.act('write the MSP note {note} on this organization and save it once; stop when the note is shown saved', { params: { note: unique(`${client} note`) } });
    await agent.act('add the tag {tag} to this organization, creating it if it does not exist, and stop when the tag is shown on the organization', { params: { tag: unique(`${client}-tag`) } });
    await agent.act('open the "Settings" tab, lower the session timeout in the security policy by one step, save once, confirming if asked, and stop when the security policy shows as saved');

    // The entries after the create: the create's own entry can never match an edit's pattern.
    const entries = afterCreate(await auditEntries(agent, client));
    for (const action of [/edit|detail|website/i, /note/i, /tag/i, /security|session|policy/i]) {
      const found = about(entries, action);
      expect(found, `one entry for ${action}: ${entries.map((e) => e.what).join(' | ')}`).toHaveLength(1);
      expect(found[0].who, `who, for ${action}`).toContain(ADMIN_NAME);
      expect(found[0].when, `when, for ${action}`).not.toBe('');
    }
  });

  test('a refused action is recorded, and viewing is not', { tags: ['BEH-OM-25', 'P0'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('audit-refused');
    const contact = address('audit-refused');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, contact);
    const before = await auditEntries(agent, client);

    // Viewing: open every tab of the page, change nothing.
    await openClient(agent, client, 'Overview');
    for (const tab of ['Details', 'Settings', 'Branding', 'Sites & Departments', 'Contacts']) {
      await agent.act(`open the "${tab}" tab, change nothing, and stop when it has loaded`);
      await pageLoaded(screen);
    }
    expect(await auditEntries(agent, client), 'viewing writes no entry').toEqual(before);

    // Refused: the primary contact cannot be removed (27 Nov 2026: "The primary contact can't be removed").
    await openClient(agent, client, 'Contacts');
    await agent.act('remove the contact {email} with "Remove contact" from its menu, confirming once if asked, close whatever the screen answers, and stop when the Contacts tab is shown', { params: { email: unique(contact) } });
    await pageLoaded(screen);
    expect((await contactsShown(agent)).filter((c) => c.role === 'Primary contact').map((c) => c.email), 'the removal was refused').toEqual([contact]);

    const after = await auditEntries(agent, client);
    const added = after.filter((e) => !before.some((b) => JSON.stringify(b) === JSON.stringify(e)));
    expect(added, `one new entry: ${after.map((e) => e.what).join(' | ')}`).toHaveLength(1);
    expect(added[0].what, 'the new entry is the refused removal of the contact').toMatch(/remov|delet/i);
    expect(added[0].what).toMatch(/contact/i);
    expect(added[0].who).toContain(ADMIN_NAME);
  });

  test('a page\'s audit log shows only that organization\'s events', { tags: ['BEH-OM-25', 'P0'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const mine = name('audit-own');
    const other = name('audit-other');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, mine, address('audit-own'));
    await createFromEssentials(agent, other, address('audit-other'));
    await openClient(agent, other, 'Overview');
    await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the organization\'s page is shown again', { params: { website: unique(`https://${other}.example.com`) } });

    const entries = await auditEntries(agent, mine);
    expect(entries.filter((e) => Object.values(e).some((v) => v.includes(other))), 'no entry of another organization').toEqual([]);
    expect(about(afterCreate(entries), /edit|detail|website/i), 'the other organization\'s edit is not here').toEqual([]);
  });
});
