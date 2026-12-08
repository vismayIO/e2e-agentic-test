import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ADMIN_SESSION } from '../app/auth.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { ORGANISATION_CONTEXT } from './organisation.ts';

/**
 * Brief area "Boundaries and permissions" on every tenant: BEH-OM-08 "My Organization and a direct organization can
 * never be suspended or offboarded". Both an MSP and a direct customer have their own organization, so this runs on
 * both: on the MSP it is the MSP's own, on a direct customer its one organization. EX-OM-08.1 is the MSP's (CFG-OM-E):
 * its "stays Active" is read in clients.msp.e2e.ts, not here, so the direct run does not claim it. That it offers no
 * Suspend or Offboard is read differently on each (the MSP's page has an "Organization actions" menu, a direct
 * customer's has not been seen): one version in clients.msp.e2e.ts, one in my-organization.direct.e2e.ts. Everything
 * that needs a direct request to the server is in coverage.ts.
 *
 * Read-only, on the kit's `admin` session (the organisation setup's session is the MSP's only).
 */
const STATUS = z.object({ status: z.string() });

describe('My Organization', { session: ADMIN_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  test('My Organization stays Active', { tags: ['BEH-OM-08', 'P0'] }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    expect((await agent.extract('the status of this organization as its page header shows it, exactly as written', { schema: STATUS })).status).toBe('Active');
  });
});
