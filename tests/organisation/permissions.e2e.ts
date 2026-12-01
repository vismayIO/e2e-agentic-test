import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { openPage, pageLoaded } from '../app/ui.ts';
import { ORGANISATION_CONTEXT, ORGANISATION_SESSION } from './organisation.ts';
import { onlyOn } from '../../lib/suites.ts';

/**
 * Brief area "Boundaries and permissions": BEH-OM-01, BEH-OM-02, BEH-OM-08 and their situations and examples.
 * What the suite's one admin can show: My Organization (the MSP's own, never a client) offers no lifecycle action
 * and stays Active. Everything that needs a client's own admin, a second permission set, a direct customer's tenant
 * or a direct request to the server is in coverage.ts.
 *
 * Read-only: My Organization's actions menu is opened and closed, nothing is chosen.
 */
const ITEMS = z.object({ items: z.array(z.string()) });
const STATUS = z.object({ status: z.string() });

describe('My Organization', onlyOn('msp', { session: ORGANISATION_SESSION, agentContext: ORGANISATION_CONTEXT }), () => {
  test('My Organization offers no Suspend and no Offboard', { tags: ['sanity', 'BEH-OM-08', 'EX-OM-08.1', 'SIT-OM-11', 'P0'] }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation, open its "Organization actions" menu, and stop with that menu open; choose nothing');
    const { items } = await agent.extract('every item of the open "Organization actions" menu, exactly as written', { schema: ITEMS });
    await agent.act('close the menu without choosing anything, and stop when the My Organization page is shown');
    expect(items.filter((item) => /suspend|offboard/i.test(item)), 'no lifecycle action on My Organization').toEqual([]);
  });

  test('My Organization stays Active', { tags: ['BEH-OM-08', 'EX-OM-08.1', 'P0'] }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    expect((await agent.extract('the status of this organization as its page header shows it, exactly as written', { schema: STATUS })).status).toBe('Active');
  });
});
