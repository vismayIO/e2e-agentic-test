import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ADMIN_NAME } from '../app/auth.ts';
import { daysFromNow, openPage, pageLoaded } from '../app/ui.ts';
import {
  ORGANISATION_CONTEXT, ORGANISATION_SESSION, REMOVE_ATTRIBUTE, SAVE_STALE, WRITE_NOTE, auditEntries, newEntries, organisationNames, schedule,
  staleSaveAnswer, suspendNow, whats,
} from './organisation.ts';
import { ENTRY, SET_POLICY, createFromEssentials, openAuditLog, openClient, policyShown, searchClients } from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';

/**
 * Brief area "Audit": BEH-OM-25, on the MSP tenant: each test makes its own client, does one kind of change on it and
 * reads that client's audit log. The admin is `ADMIN_NAME` (APP_ADMIN_NAME_MSP).
 *
 * The log, as the traces of 1 Dec 2026 showed it: a drawer opened from "Organization actions" → "View audit log",
 * headed "<organization> · 11+ events", newest first, ten rows at a time with a "Load more" button. Each row reads
 * who, what ("Org-suspended · Organization", "Organization-updated · Organization", "Org-admin-notes-updated",
 * "Tag-created", "Tag-assigned", "Org-security-policy-updated") and when. A new client's log also holds about ten
 * "System Role-created · Role" rows, written when the client is made. On that day the agent read the first ten rows
 * only and could not say it had the whole log: the log is now loaded to its end before it is read.
 */
const { name, address } = organisationNames();

describe('Audit log', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  test('creating a client writes one audit entry saying who, when and what', { tags: ['sanity', 'BEH-OM-25', 'P0'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('audit-create');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('audit-create'));
    // A new client has no log before its create: the create is the admin's one entry, the roles the system makes
    // for the client ("System Role-created · Role", 1 Dec 2026) are not the admin's.
    const entries = await auditEntries(agent, client);
    const created = entries.filter((e) => e.who.includes(ADMIN_NAME));
    expect(created, `one entry by the admin for the create: ${whats(entries)}`).toHaveLength(1);
    expect(created[0].who).toContain(ADMIN_NAME);
    expect(created[0].when).not.toBe('');
    expect(created[0].what, 'what: the create').toMatch(/creat/i);
  });

  // BEH-OM-25 and SIT-OM-16's watch-for "a lifecycle change with no actor or reason": a suspension (reason "e2e
  // test"), then the reactivation of the same client, given the reason "e2e reactivate" where its form asks for one
  // (the brief: every lifecycle change records its reason). Each entry is read and compared in code. The offboarding's
  // entry is read by offboarding.msp.e2e.ts.
  test('a lifecycle change writes one entry with who, when, from, to and reason', { tags: ['BEH-OM-25', 'SIT-OM-16', 'P0'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('audit-suspend');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('audit-suspend'));
    const before = await auditEntries(agent, client);
    await suspendNow(agent, client); // reason "e2e test"
    const entries = await auditEntries(agent, client);
    const forSuspend = newEntries(before, entries);
    expect(forSuspend, `one new entry for the suspension: ${whats(forSuspend)}`).toHaveLength(1);

    // The row of 1 Dec 2026 showed who, what and when only: from, to and reason are read where the entry shows them.
    const lifecycleEntry = async (entry: string) => {
      await openAuditLog(agent, client);
      await agent.act('open the newest entry whose what reads {entry} to show its details, if the log lets an entry be opened; change nothing, and stop', { params: { entry } });
      const read = await agent.extract('for that entry of this audit log: who did it, when, what was done, and the from, to and reason it shows (empty when it shows none), each exactly as written', { schema: ENTRY });
      await agent.act('close whatever is open and stop when the organization\'s page is shown');
      return read;
    };
    const suspended = await lifecycleEntry(forSuspend[0].what);
    expect(suspended).toMatchObject({ from: 'Active', to: 'Suspended', reason: 'e2e test' });
    expect(suspended.who).toContain(ADMIN_NAME);
    expect(suspended.when).not.toBe('');

    // Code reads whether the reactivation form asks for a reason: if it does, the reason given must be the one kept;
    // if it does not, the entry must still keep a reason (the watch-for: no lifecycle change without one).
    await searchClients(agent, client);
    await agent.act('choose "Reactivate" from the row menu of the organization {name}, and stop when its form is shown; enter, tick and confirm nothing yet', { params: { name: unique(client) } });
    const { asked } = await agent.extract('whether this reactivation form has a field for the reason', { schema: z.object({ asked: z.boolean() }) });
    if (asked) await agent.act('type "e2e reactivate" as the reason in this reactivation form and stop; confirm nothing yet');
    await agent.act('enter nothing else, tick no extra contact, and confirm the reactivation once. Close whatever confirmation follows, and stop when the Client organizations list is shown');
    const forReactivate = newEntries(entries, await auditEntries(agent, client));
    expect(forReactivate, `one new entry for the reactivation: ${whats(forReactivate)}`).toHaveLength(1);
    const reactivated = await lifecycleEntry(forReactivate[0].what);
    expect(reactivated).toMatchObject({ from: 'Suspended', to: 'Active' });
    if (asked) expect(reactivated.reason, 'the reason given').toBe('e2e reactivate');
    else expect(reactivated.reason, 'a reason is kept, though the form asked for none').not.toBe('');
    expect(reactivated.who).toContain(ADMIN_NAME);
    expect(reactivated.when).not.toBe('');
  });

  // BEH-OM-25 "Every … lifecycle change … writes one lasting audit entry saying who, when and what": scheduling a
  // suspension and cancelling it, on a client of the test's own, each add exactly one entry by the admin (SIT-OM-16
  // "a lifecycle change with no actor or reason": the schedule's actor; its reason is read by 'a scheduled suspension
  // keeps the client Active …'). Whether Cancel suspension, which takes no reason, must record one is an open question
  // for the brief's author (coverage.ts, SIT-OM-16).
  test('scheduling a suspension and cancelling it each write one entry with who and when', { tags: ['BEH-OM-25', 'SIT-OM-16', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('audit-schedule');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('audit-schedule'));
    const before = await auditEntries(agent, client);
    await schedule(agent, client, daysFromNow(30));
    const scheduled = await auditEntries(agent, client);
    const forSchedule = newEntries(before, scheduled);
    await searchClients(agent, client);
    await agent.act('choose "Cancel suspension" from the row menu of the organization {name}, confirm once if asked, close whatever confirmation follows, and stop when the Client organizations list is shown', { params: { name: unique(client) } });
    const forCancel = newEntries(scheduled, await auditEntries(agent, client));
    for (const [change, added] of [['the schedule', forSchedule], ['its cancelling', forCancel]] as const) {
      expect(added, `one new entry for ${change}: ${whats(added)}`).toHaveLength(1);
      expect(added[0].who, `who, for ${change}`).toContain(ADMIN_NAME);
      expect(added[0].when, `when, for ${change}`).not.toBe('');
      expect(added[0].what, `what, for ${change}`).toMatch(/suspen|schedul/i);
    }
  });

  // BEH-OM-25 "Every … edit, … setting change, … MSP note and tag change … writes one lasting audit entry saying who,
  // when and what": on a client of the test's own, the log is read before and after each change, one at a time, and
  // each change adds exactly one entry by the admin, with a time and a what. The tag is made first on another client
  // of the test's own (1 Dec 2026: adding a tag that did not exist also wrote "Tag-created", the tag's own create), so
  // that the change read here is the tag put on this client.
  test('an edit, a setting change, an MSP note and a tag change each write one entry', { tags: ['BEH-OM-25', 'P0'], timeout: 25 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('audit-changes');
    const tagged = name('audit-tag-maker');
    const tag = `${client}-tag`;
    const TAG = 'add the tag {tag} to this organization, creating it if it does not exist, and stop when the tag is shown on the organization';
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, tagged, address('audit-tag-maker'));
    await openClient(agent, tagged, 'Overview');
    await agent.act(TAG, { params: { tag: unique(tag) } });
    await createFromEssentials(agent, client, address('audit-changes'));
    // Each change's what names it (1 Dec 2026: "Organization-updated", "Org-admin-notes-updated", "Tag-assigned",
    // "Org-security-policy-updated").
    const changes: [string, RegExp, () => Promise<unknown>][] = [
      ['the edit', /updat|edit|detail/i, () => agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the organization\'s page is shown again', { params: { website: unique(`https://${client}.example.com`) } })],
      ['the MSP note', /note/i, () => agent.act(WRITE_NOTE, { params: { note: unique(`${client} note`) } })],
      ['the tag', /tag/i, () => agent.act(TAG, { params: { tag: unique(tag) } })],
      ['the setting change', /polic|setting|session/i, () => agent.act('open the "Settings" tab, move the "Session timeout" slider in the security policy one step down with the arrow keys, save once, confirming if asked, and stop when the security policy shows as saved')],
    ];
    let before = await auditEntries(agent, client);
    for (const [change, what, make] of changes) {
      await openClient(agent, client, 'Overview');
      await make();
      const after = await auditEntries(agent, client);
      const added = newEntries(before, after);
      expect(added, `one new entry for ${change}: ${whats(added)}`).toHaveLength(1);
      expect(added[0].who, `who, for ${change}`).toContain(ADMIN_NAME);
      expect(added[0].when, `when, for ${change}`).not.toBe('');
      expect(added[0].what, `what, for ${change}`).toMatch(what);
      before = after;
    }
  });

  // BEH-OM-25 "A refused action is recorded; viewing is not". Viewing: every tab of a client of the test's own opened,
  // nothing changed, and the log holds no new entry. Refused: two tabs of the admin's browser open the client's
  // security policy before either saves (BEH-OM-18 "of two saves at once the second is refused", as in
  // settings.msp.e2e.ts); the first saves, the log is read, and the second, from the screen loaded before, is refused:
  // the log then holds exactly one new entry, by the admin.
  test('a refused action is recorded, and viewing is not', { tags: ['BEH-OM-25', 'P0'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('audit-refused');
    await openPage(fx, '/');
    await createFromEssentials(agent, client, address('audit-refused'));
    const before = await auditEntries(agent, client);

    // Viewing: open every tab of the page, change nothing.
    await openClient(agent, client, 'Overview');
    for (const tab of ['Details', 'Settings', 'Branding', 'Sites & Departments', 'Contacts']) {
      await agent.act(`open the "${tab}" tab, change nothing, and stop when it has loaded`);
      await pageLoaded(screen);
    }
    const viewed = await auditEntries(agent, client);
    expect(newEntries(before, viewed), 'viewing writes no entry').toEqual([]);
    expect(viewed).toHaveLength(before.length);

    // Refused: the second of two saves of the security policy.
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    const policy = await policyShown(agent);
    await agent.act(SET_POLICY, { params: { timeout: unique(String(policy.timeout - 15)), limit: unique(String(policy.limit)) } });
    const firstTab = browser.tabs().find((t) => t.isActive())!;
    await browser.newTab();
    await openPage(fx, '/');
    await openClient(agent, client, 'Settings');
    await pageLoaded(screen);
    await agent.act(SET_POLICY, { params: { timeout: unique(String(policy.timeout)), limit: unique(String(policy.limit - 1)) } });
    const secondTab = browser.tabs().find((t) => t.isActive())!;
    await firstTab.activate();
    await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when the security policy is shown saved');
    const saved = await auditEntries(agent, client);
    await secondTab.activate();
    await agent.act(SAVE_STALE);
    const answer = await staleSaveAnswer(agent);
    expect(answer.refused, `the second save is refused: ${answer.message}`).toBe(true);

    const added = newEntries(saved, await auditEntries(agent, client));
    expect(added, `the refused save is recorded in one new entry: ${whats(added)}`).toHaveLength(1);
    expect(added[0].who, 'by the admin').toContain(ADMIN_NAME);
    expect(added[0].when, 'with its time').not.toBe('');
    expect(added[0].what, 'what: the security policy save').toMatch(/polic|secur|session|refus|reject|conflict/i);
  });

  // BEH-OM-25 "Every … attribute change … writes one lasting audit entry saying who, when and what": an attribute's
  // value changed on a client, which is that client's own event (which log holds an attribute's definition, the
  // tenant's, is an open question in coverage.ts). An attribute of the test's own, applied to its client only, is set
  // there through Edit details; the client's log then holds exactly one new entry by the admin. The attribute is
  // deleted after.
  test('setting an attribute\'s value on a client writes one entry in its audit log', { tags: ['BEH-OM-25', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('audit-attr');
    const attribute = name('audit-attr-value');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('audit-attr'));
    await thenRemove(async () => {
      await agent.act('open "Organization attributes" from the left navigation, press "Create attribute", pick the type "Text", name it {attribute}, keep it optional with no default, keep it for the MSP, apply it only to the client organization {client}, not to all client organizations, save it once, and stop when the Organization attributes list is shown', { params: { attribute: unique(attribute), client: unique(client) } });
      const before = await auditEntries(agent, client);
      await openClient(agent, client, 'Details');
      await agent.act('press "Edit details", set the attribute {attribute} to {value}, leave every other field as it is, save once, and stop when the Details tab is shown again', { params: { attribute: unique(attribute), value: unique(`${client} value`) } });
      const added = newEntries(before, await auditEntries(agent, client));
      expect(added, `one new entry for the attribute's value: ${whats(added)}`).toHaveLength(1);
      expect(added[0].who, 'by the admin').toContain(ADMIN_NAME);
      expect(added[0].when, 'with its time').not.toBe('');
      expect(added[0].what, 'what: the attribute or the update').toMatch(/attribut|updat/i);
    }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
  });

  test('a page\'s audit log shows only that organization\'s events', { tags: ['BEH-OM-25', 'P0'], timeout: 8 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const mine = name('audit-own');
    const other = name('audit-other');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, mine, address('audit-own'));
    await createFromEssentials(agent, other, address('audit-other'));
    const before = await auditEntries(agent, mine);
    await openClient(agent, other, 'Overview');
    await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the organization\'s page is shown again', { params: { website: unique(`https://${other}.example.com`) } });

    const entries = await auditEntries(agent, mine);
    expect(entries.filter((e) => Object.values(e).some((v) => v.includes(other))), 'no entry of another organization').toEqual([]);
    // Nothing touched `mine` since its log was read: the other organization's edit adds nothing to it.
    const added = newEntries(before, entries);
    expect(added, `the other organization's edit is not here: ${whats(added)}`).toEqual([]);
  });
});
