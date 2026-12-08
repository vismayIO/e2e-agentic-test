import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { GIVE_ROLE } from '../app/access.ts';
import { IAM_SESSION, iamNames, setupRoles } from './iam.ts';
import { roleCount } from './roles.ts';
import { SA_CONTEXT, onlyActiveOwners } from './service-accounts.ts';

/**
 * Service accounts on a direct customer, where its owner list asks something of an owner that the MSP asks another way:
 * a role given directly (1 Dec 2026: "E2E shared-…" was listed once it held a role, and only then; iam.ts OWNERS).
 * Brief: BEH-IAM-14 ("an active human owner"). The MSP's version gives the owners' access profile
 * (service-accounts.msp.e2e.ts); the rest of the story is service-accounts.e2e.ts, on both tenants.
 */
const data = iamNames();

describe('IAM service accounts on a direct customer', { session: IAM_SESSION, agentContext: SA_CONTEXT }, () => {
  test('a disabled person, an invited person who never signed in and a service account cannot become a service account\'s owner', {
    tags: ['BEH-IAM-14', 'P1'],
    retries: 0,
    timeout: 25 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    await onlyActiveOwners({ app, browser, screen, agent }, data, async (email) => {
      await agent.act(GIVE_ROLE, { params: { email: unique(email), role: unique(setupRoles().main) } });
      expect(await roleCount(agent, email), `${email} holds the setup's main role`).toBe(1);
    });
  });
});
