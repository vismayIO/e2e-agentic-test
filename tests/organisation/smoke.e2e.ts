import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { namesShown } from '../app/agent.ts';
import { ADMIN_SESSION } from '../app/auth.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { ORGANISATION_CONTEXT, listedOrEmpty } from './organisation.ts';

/**
 * Organisation smoke on every tenant (docs/testing.md → "Smoke"): the pages both an MSP and a direct customer have
 * open from the navigation. On the light `admin` session and read-only: nothing is created, changed or removed. No
 * record is named: whatever the tenant holds is read. The client list, which only an MSP has, is in smoke.msp.e2e.ts.
 *
 * "Nothing is loading" is the kit's `pageLoaded` (no "Loading …" status left); the agent waits for a state the
 * screen settles in, not for "nothing loading": on 27 Nov 2026 it could not tell whether a "-" on My Organization was
 * an empty value or a pending one.
 */
describe('Organisation smoke', { session: ADMIN_SESSION, tags: ['smoke', 'P0'], agentContext: ORGANISATION_CONTEXT }, () => {
  // Every tenant has its own organization: the MSP's, or a direct customer's (brief SIT-OM-03, step 1).
  test('My Organization opens from the navigation and shows the tenant\'s own organization', async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/'); // the kit: a clear failure here if the saved login was not accepted
    await agent.act('open "My Organization" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    await agent.waitFor('the page shows an organization name as its heading');

    expect(await namesShown(agent, 'the organization name in the page heading')).not.toHaveLength(0);
    await agent.assert('the My Organization page shows the organization\'s name and no error message');
  });

  // A new tenant may hold no attributes: the list or its empty state.
  test('Organization attributes opens from the navigation and shows its attributes or says there are none', async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "Organization attributes" from the left navigation and stop when that page is shown; do not click anything else');
    await pageLoaded(screen);
    await agent.waitFor('the Organization attributes page shows its attributes, or a message that there are none yet');

    await listedOrEmpty(agent, 'the name of every organization attribute listed on the page', 'organization attributes');
    await agent.assert('the Organization attributes page shows its attributes, or a message that there are none yet, and no error message');
  });
});
