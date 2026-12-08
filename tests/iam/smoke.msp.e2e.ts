import { describe, test } from '@e2e-dev/web';
import { ADMIN_SESSION } from '../app/auth.ts';
import { IAM_CONTEXT } from './iam.ts';
import { listOrEmpty } from './list-page.ts';

/**
 * IAM's smoke on the MSP tenant: the Access profiles page, which only the MSP has (access profiles are the MSP's way of
 * giving roles, brief "Words used here"). Read-only, on the light `admin` session; the other pages are in smoke.e2e.ts.
 */
describe('IAM smoke', { session: ADMIN_SESSION, tags: ['smoke', 'P0'], agentContext: IAM_CONTEXT }, () => {
  test('Access profiles opens from the navigation and shows its access profiles', async ({ app, browser, screen, agent }) => {
    await listOrEmpty({ app, browser, screen, agent }, 'Access profiles', 'every access profile name in the Access profiles table', 'access profiles');
  });
});
