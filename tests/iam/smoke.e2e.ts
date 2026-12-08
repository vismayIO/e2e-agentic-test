import { describe, test } from '@e2e-dev/web';
import { ADMIN_SESSION } from '../app/auth.ts';
import { IAM_CONTEXT } from './iam.ts';
import { listOrEmpty } from './list-page.ts';

/**
 * IAM's smoke (docs/testing.md → "Smoke"): is the build alive? Every IAM page every tenant has opens from the left
 * navigation and shows its list or its empty state (list-page.ts). On the light `admin` session — the IAM setup (user
 * pool) does not run here — and read-only: no test creates, changes or removes anything. Access profiles, which only
 * the MSP tenant has, are in smoke.msp.e2e.ts.
 */
const PAGES = [
  { page: 'Users', lists: 'people', names: 'the name of every person in the Users table' },
  { page: 'Service accounts', lists: 'service accounts', names: 'every service account name in the Service accounts table' },
  { page: 'Teams', lists: 'teams', names: 'every team name in the Teams table' },
  { page: 'Roles', lists: 'roles', names: 'every role name in the Roles table' },
  { page: 'My sessions', lists: 'sessions', names: 'the device and browser of every session under "Active sessions" on the My sessions page' },
] as const;

describe('IAM smoke', { session: ADMIN_SESSION, tags: ['smoke', 'P0'], agentContext: IAM_CONTEXT }, () => {
  for (const { page, lists, names } of PAGES) {
    test(`${page} opens from the navigation and shows its ${lists}`, async ({ app, browser, screen, agent }) => {
      await listOrEmpty({ app, browser, screen, agent }, page, names, lists);
    });
  }
});
