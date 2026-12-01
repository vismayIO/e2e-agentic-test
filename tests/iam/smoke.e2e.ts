import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { namesShown } from '../app/agent.ts';
import { ADMIN_SESSION } from '../app/auth.ts';
import { openPage } from '../app/ui.ts';
import { IAM_CONTEXT } from './iam.ts';
import { onlyOn } from '../../lib/suites.ts';

/**
 * IAM's smoke (docs/testing.md → "Smoke"): is the build alive? Every IAM page opens from the left navigation
 * and shows real data. On the light `admin` session — the IAM setup (user pool) does not run here — and
 * read-only: no test creates, changes or removes anything.
 *
 * Each test starts on the console's first page, the agent opens the page from the navigation and waits for
 * its data, then the agent reads what is listed and code checks that something is. People, roles and the
 * admin's own session always exist. Service accounts, teams and access profiles are whatever the tenant holds:
 * nothing here creates one, so if the tenant's last one is removed, that test fails on an empty list
 * (26 Nov 2026: Teams listed exactly one team).
 */
const PAGES = [
  { page: 'Users', lists: 'people', names: 'the name of every person in the Users table' },
  { page: 'Service accounts', lists: 'service accounts', names: 'every service account name in the Service accounts table' },
  { page: 'Teams', lists: 'teams', names: 'every team name in the Teams table' },
  { page: 'Roles', lists: 'roles', names: 'every role name in the Roles table' },
  // Access profiles are the MSP's way of giving roles over client organizations: a direct customer has none.
  { page: 'Access profiles', lists: 'access profiles', names: 'every access profile name in the Access profiles table', tenant: 'msp' },
  { page: 'My sessions', lists: 'sessions', names: 'the device and browser of every session under "Active sessions" on the My sessions page' },
] as const;

describe('IAM smoke', { session: ADMIN_SESSION, tags: ['smoke', 'P0'], agentContext: IAM_CONTEXT }, () => {
  for (const { page, lists, names, ...rest } of PAGES) {
    test(`${page} opens from the navigation and lists ${lists}`, 'tenant' in rest ? onlyOn(rest.tenant) : {}, async ({ app, browser, screen, agent }) => {
      await openPage({ app, browser, screen }, '/'); // the kit: a clear failure here if the saved login was not accepted

      await agent.act(`open "${page}" from the left navigation and stop when that page is shown; do not click anything else`);
      await agent.waitFor(`the ${page} page is shown and nothing on it is still loading`);

      // Real data, exactly: the agent reads what is listed, code decides that it is not empty.
      expect(await namesShown(agent, names)).not.toHaveLength(0);
      await agent.assert(`the ${page} page lists ${lists} and shows no error message`);
    });
  }
});
