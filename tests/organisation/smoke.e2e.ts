import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { namesShown } from '../app/agent.ts';
import { ADMIN_SESSION } from '../app/auth.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { ORGANISATION_CONTEXT } from './organisation.ts';

/**
 * Organisation smoke (docs/testing.md → "Smoke"): each organisation page opens from the navigation and shows real
 * data. On the light `admin` session and read-only: nothing is created, changed or removed. No organization is
 * named: whatever the tenant holds is read.
 *
 * The console's first page is the client list, so that test first goes to another page (`from`) and then taps
 * "Client Organizations": otherwise a broken navigation entry would pass. "Nothing is loading" is the kit's
 * `pageLoaded` (no "Loading …" status left); the agent waits for a state the screen settles in, not for "nothing
 * loading": on 27 Nov 2026 it could not tell whether a "-" on My Organization was an empty value or a pending one.
 */
const PAGES = [
  {
    page: 'Client Organizations', from: 'Organization attributes', lists: 'client organizations',
    shown: 'the "Client organizations" heading is shown above a table of organizations',
    names: 'every organization name in the Client organizations table',
  },
  {
    page: 'My Organization', lists: 'the MSP\'s own organization',
    // Not the whole tab list: My Organization's "Contacts" tab is a known bug (clients.e2e.ts), and smoke must not depend on it.
    shown: 'the page shows an organization name as its heading, above its tabs, the first of them "Overview"',
    names: 'the organization name in the page heading',
  },
  {
    page: 'Organization attributes', lists: 'organization attributes',
    shown: 'the Organization attributes page shows a table of attributes',
    names: 'the name of every organization attribute listed on the page',
  },
] as const;

describe('Organisation smoke', { session: ADMIN_SESSION, tags: ['smoke', 'P0'], agentContext: ORGANISATION_CONTEXT }, () => {
  for (const { page, lists, shown, names, ...rest } of PAGES) {
    test(`${page} opens from the navigation and shows ${lists}`, async ({ app, browser, screen, agent }) => {
      await openPage({ app, browser, screen }, '/'); // the kit: a clear failure here if the saved login was not accepted
      if ('from' in rest) {
        await agent.act(`open "${rest.from}" from the left navigation and stop when that page is shown; do not click anything else`);
        await pageLoaded(screen);
      }

      await agent.act(`open "${page}" from the left navigation and stop when that page is shown; do not click anything else`);
      await pageLoaded(screen);
      await agent.waitFor(shown);

      // Real data, exactly: the agent reads, code decides that it is not empty.
      expect(await namesShown(agent, names)).not.toHaveLength(0);
      await agent.assert(`the ${page} page shows ${lists} and no error message`);
    });
  }
});
