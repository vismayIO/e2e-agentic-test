import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { signIn } from '../app/auth.ts';
import { IAM_CONTEXT, IAM_SESSION, poolUser } from './iam.ts';

/**
 * A person with no assignment.
 * Brief: BEH-IAM-17 ("a person with no assignment can do only what everyone in the organisation can").
 *
 * Inviting and managing people is not something everyone may do: SIT-IAM-01 has the Tenant Owner give Ananya
 * "a role that lets her invite and manage people" before she invites anyone. So a person with no assignment
 * must find no way to invite people. 'no-access' holds no access profile and is in no team: the
 * setup invites it and signs it in, and gives it nothing.
 *
 * On 27 Nov 2026 a pool user with no access profile ('own-sessions') saw "Account" / "My sessions" in the
 * navigation and "Organizations could not be listed" on the first page.
 * Changes nothing: the person only looks.
 */
const ACCOUNT = z.object({ email: z.string() });

describe('IAM no assignment', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // Time limit: a sign-in by email code (the kit tries up to 3 times) and a few readings.
  test('a person with no assignment finds no way to invite people', {
    tags: ['BEH-IAM-17', 'P1'],
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('no-access');
    await app.clearState();
    await signIn({ app, browser, screen }, person.email);
    await agent.waitFor('the console has finished loading: its navigation is shown, with the account menu that names the account signed in');
    // Whose console this is: the person's (otherwise the checks below would be about someone else)
    const { email } = await agent.extract('the email of the account this browser is signed in to, exactly as the screen shows it (for example in the account menu of the navigation)', { schema: ACCOUNT });
    expect(email).toBe(person.email);

    // Then: nothing in the console lets this person invite people
    await agent.assert('nothing in the navigation or on this page lets this person invite people');

    // Then, by the Users page's address too: nothing invites. Opening the address is the check of "can do only
    // what everyone can" (someone typing the address of the page where people are invited), not a way to move.
    await app.open('/users');
    await agent.waitFor('the page has finished loading');
    await agent.assert('nothing on this page lets this person invite people');
  });
});
