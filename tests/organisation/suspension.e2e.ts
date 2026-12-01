import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { daysFromNow, openPage, pageLoaded, shortDate } from '../app/ui.ts';
import { onlyOn } from '../../lib/suites.ts';
import {
  ORGANISATION_CONTEXT, ORGANISATION_SESSION, contactsShown, createFromEssentials, openClient, organisationNames,
  searchClients, sharedClient, slugShown, statusShown, suspendNow,
} from './organisation.ts';

/**
 * Brief area "Suspension and offboarding": BEH-OM-11, BEH-OM-12, BEH-OM-13 and their situations and examples.
 * Every client suspended, scheduled or reactivated here is the test's own, made by the test. Offboarding
 * (BEH-OM-15, BEH-OM-17) is never run: it is in coverage.ts.
 *
 * Not run on the app yet (27 Nov 2026): the words of the suspend drawer ("Suspend workspace", "has been
 * suspended", "Notified") come from the traces of clients.e2e.ts; the words of scheduling, the MSP note, tags and
 * Reactivate do not come from any trace and are described by what the user wants.
 */
const { name, address } = organisationNames();
const ITEMS = z.object({ items: z.array(z.string()) });
const TEXTS = z.object({ texts: z.array(z.string()) });

/** Open `client`'s row menu in the Client organizations list and read its items; closes the menu, chooses nothing. */
async function rowMenu(agent: Parameters<typeof suspendNow>[0], client: string): Promise<string[]> {
  await searchClients(agent, client);
  await agent.act('open the row menu of the organization {name} and stop with it open; choose nothing', { params: { name: unique(client) } });
  const { items } = await agent.extract('every item of the open row menu, exactly as written', { schema: ITEMS });
  await agent.act('close the menu without choosing anything, and stop when the Client organizations list is shown');
  return items;
}

/** Schedule `client`'s suspension for `day` at 09:00 from its row's menu, with the reason "e2e test"; stops on the list. */
async function schedule(agent: Parameters<typeof suspendNow>[0], client: string, day: Date): Promise<void> {
  await searchClients(agent, client);
  await agent.act(
    'from the row menu of the organization {name}, start suspending it, choose to schedule the suspension instead of suspending now, for {day} at 09:00, give the reason "e2e test", tick no extra contact, and confirm once. Close whatever confirmation follows, and stop when the Client organizations list is shown',
    { params: { name: unique(client), day: unique(shortDate(day)) } },
  );
}

describe('A suspended client', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('a suspended client\'s configuration can be read but not changed', {
    tags: ['sanity', 'BEH-OM-11', 'EX-OM-11.1', 'SIT-OM-06', 'P0'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('read-only');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('read-only'));
    await suspendNow(agent, client);

    await openClient(agent, client, 'Details');
    await pageLoaded(screen);
    await agent.assert('the page offers no way to change this organization\'s details or its attribute values: "Edit details" is not offered or cannot be used');
    for (const [tab, what] of [
      ['Settings', 'the security policy and the allowed domains'],
      ['Branding', 'the branding and the portals'],
      ['Sites & Departments', 'the sites and the departments'],
    ] as const) {
      await agent.act(`open the "${tab}" tab and stop when it has loaded; change nothing`);
      await pageLoaded(screen);
      await agent.assert(`${what} can be read on this tab, and nothing on it can be changed: every control that would change them is absent or cannot be used`);
    }
  });

  test('on a suspended client the MSP can still change the MSP note, tags and contacts', {
    tags: ['BEH-OM-11', 'EX-OM-11.1', 'P0'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('annotate');
    const note = `${client} note`;
    const tag = `${client}-tag`;
    const billing = address('annotate-billing');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('annotate'));
    await suspendNow(agent, client);

    await openClient(agent, client, 'Overview');
    await agent.act('write the MSP note {note} on this organization and save it once; stop when the note is shown saved', { params: { note: unique(note) } });
    await agent.act('add the tag {tag} to this organization, creating it if it does not exist, and stop when the tag is shown on the organization', { params: { tag: unique(tag) } });
    await pageLoaded(screen);
    const { texts } = await agent.extract('the MSP note and every tag shown on this organization\'s page, each exactly as written', { schema: TEXTS });
    expect(texts).toEqual(expect.arrayContaining([note, tag]));

    await agent.act('open the "Contacts" tab, add a Billing contact with the email {email} and the name "E2E Billing", save it once, and stop when the Contacts tab lists it', { params: { email: unique(billing) } });
    await pageLoaded(screen);
    expect((await contactsShown(agent)).map((c) => c.email)).toContain(billing);
  });

  test('a suspended client can be reactivated or offboarded, its audit log opened and its data exported', {
    tags: ['EX-OM-11.1', 'BEH-OM-11', 'SIT-OM-06', 'P1'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('suspended-actions');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('suspended-actions'));
    await suspendNow(agent, client);

    // Offered, never chosen: this test reads the row menu and the page, and opens the audit log.
    expect(await rowMenu(agent, client)).toEqual(expect.arrayContaining(['Reactivate', 'Offboard']));
    await openClient(agent, client, 'Overview');
    await agent.assert('the page offers to export this organization\'s data');
    await agent.act('open "View audit log" and stop when the audit log has loaded');
    await pageLoaded(screen);
    await agent.assert('the audit log of this organization is shown and lists its events, with no error message');

    // Every other organization carries on.
    await searchClients(agent, sharedClient().name);
    await pageLoaded(screen);
    expect(await statusShown(agent, sharedClient().name)).toBe('Active');
  });

  // The drawer's "Notified" list is what the console says it told; the email itself is not read (coverage.ts).
  test('suspending a client tells its primary contact', { tags: ['BEH-OM-10', 'SIT-OM-06', 'P1'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('notified');
    const contact = address('notified');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, contact);
    await agent.act(
      'suspend the organization {name} now from its row\'s menu: give the reason "e2e test", tick no extra contact, and confirm once. Stop when the drawer says it has been suspended; do not close it',
      { params: { name: unique(client) } },
    );
    const { texts } = await agent.extract('every entry listed under "Notified" in the drawer, exactly as written', { schema: TEXTS });
    await agent.act('close the drawer and stop when the Client organizations list is shown');
    expect(texts.some((t) => t.startsWith(contact) && /primary contact/i.test(t)), `"Notified" names ${contact} as the primary contact: ${texts.join(' | ')}`).toBe(true);
  });
});

describe('Scheduled suspension', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('a scheduled suspension keeps the client Active with a clock, and offers Suspend now and Cancel suspension', {
    tags: ['sanity', 'BEH-OM-12', 'SIT-OM-06', 'P1'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('scheduled');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('scheduled'));
    await schedule(agent, client, daysFromNow(1));

    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Active');
    await agent.assert('the row of {name} shows a clock for its scheduled suspension', { params: { name: unique(client) } });
    expect(await rowMenu(agent, client)).toEqual(expect.arrayContaining(['Suspend now', 'Cancel suspension']));
  });

  test('a suspension is never scheduled in the past or more than 365 days ahead', { tags: ['BEH-OM-12', 'P1'], timeout: 6 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const client = name('schedule-range');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('schedule-range'));
    await agent.act(
      'from the row menu of the organization {name}, start suspending it, choose to schedule the suspension instead of suspending now, and stop when the date and time can be chosen; confirm nothing',
      { params: { name: unique(client) } },
    );
    for (const day of [daysFromNow(-1), daysFromNow(366)]) {
      await agent.act('choose {day} at 09:00 as the date and time of the suspension and stop; confirm nothing', { params: { day: unique(shortDate(day)) } });
      await agent.assert('the form refuses {day} as the date of the suspension', { params: { day: unique(shortDate(day)) } });
    }
    await agent.act('cancel the suspension form without confirming anything, and stop when the Client organizations list is shown');

    // 365 days ahead is scheduled: Active with a clock; then the schedule is cancelled.
    await schedule(agent, client, daysFromNow(365));
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Active');
    await agent.assert('the row of {name} shows a clock for its scheduled suspension', { params: { name: unique(client) } });
    await agent.act('choose "Cancel suspension" from the row menu of the organization {name}, confirm once if asked, close whatever confirmation follows, and stop when the Client organizations list is shown', { params: { name: unique(client) } });
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Active');
    await agent.assert('the row of {name} shows no clock: no suspension is scheduled', { params: { name: unique(client) } });
  });

  test('a lifecycle change cancels the schedule: Suspend now leaves no scheduled suspension', {
    tags: ['BEH-OM-12', 'EX-OM-12.1', 'P1'],
    timeout: 6 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('schedule-cancelled');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, client, address('schedule-cancelled'));
    await schedule(agent, client, daysFromNow(1));
    await agent.act(
      'choose "Suspend now" from the row menu of the organization {name}, give the reason "e2e test", tick no extra contact, and confirm once. Close whatever confirmation follows, and stop when the Client organizations list is shown',
      { params: { name: unique(client) } },
    );

    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Suspended');
    await agent.assert('the row of {name} shows no clock: no suspension is scheduled', { params: { name: unique(client) } });
    expect(await rowMenu(agent, client)).not.toContain('Cancel suspension');
  });
});

describe('Reactivation', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('reactivation brings back exactly what was there, with nothing to re-enter', {
    tags: ['sanity', 'BEH-OM-13', 'EX-OM-13.1', 'SIT-OM-06', 'P0'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const client = name('reactivated');
    const contact = address('reactivated');
    const tag = `${client}-tag`;
    const website = `https://${client}.example.com`;
    await openPage({ app, browser, screen }, '/');
    const slug = await createFromEssentials(agent, client, contact);
    await openClient(agent, client, 'Overview');
    await agent.act('press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the organization\'s page is shown again', { params: { website: unique(website) } });
    await agent.act('add the tag {tag} to this organization, creating it if it does not exist, and stop when the tag is shown on the organization', { params: { tag: unique(tag) } });
    await suspendNow(agent, client);

    // Any readiness lines are information only: the instruction goes through them.
    await agent.act(
      'reactivate the organization {name} from its row\'s menu: read any readiness lines the form shows, enter nothing, and confirm once. Close whatever confirmation follows, and stop when the Client organizations list is shown',
      { params: { name: unique(client) } },
    );
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client)).toBe('Active');

    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    const { texts } = await agent.extract('the website and every tag shown on this organization\'s page, each exactly as written', { schema: TEXTS });
    expect(texts).toEqual(expect.arrayContaining([tag]));
    expect(texts.some((t) => t.includes(`${client}.example.com`)), `the website is still ${website}: ${texts.join(' | ')}`).toBe(true);
    expect(await slugShown(agent)).toBe(slug);
    await agent.act('open the "Contacts" tab and stop when it has loaded');
    expect((await contactsShown(agent)).filter((c) => c.role === 'Primary contact').map((c) => c.email)).toEqual([contact]);
  });
});
