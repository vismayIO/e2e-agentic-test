import { describe, test } from '@e2e-dev/web';
import { ADMIN_SESSION } from '../app/auth.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { ORGANISATION_CONTEXT, listedOrEmpty } from './organisation.ts';

/**
 * Organisation smoke on the MSP tenant: the client list, which a direct customer does not have (brief SIT-OM-03,
 * step 2). Read-only, on the light `admin` session; the pages of every tenant are in smoke.e2e.ts.
 *
 * The MSP console's first page is the client list, so the test first goes to another page and then taps "Client
 * Organizations": otherwise a broken navigation entry would pass. A new MSP may hold no clients yet: the list or
 * its empty state.
 */
describe('Organisation smoke', { session: ADMIN_SESSION, tags: ['smoke', 'P0'], agentContext: ORGANISATION_CONTEXT }, () => {
  test('Client Organizations opens from the navigation and shows client organizations or says there are none', async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/'); // the kit: a clear failure here if the saved login was not accepted
    await agent.act('open "Organization attributes" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);

    await agent.act('open "Client Organizations" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    await agent.waitFor('the "Client organizations" heading is shown above a table of organizations or a message that there are none yet');

    await listedOrEmpty(agent, 'every organization name in the Client organizations table', 'client organizations');
    await agent.assert('the Client Organizations page shows client organizations, or a message that there are none yet, and no error message');
  });
});
