import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ADMIN_NAME } from '../app/auth.ts';
import { openPage } from '../app/ui.ts';
import { IAM_CONTEXT, IAM_SESSION, ownersProfileGrantedOn, ownersProfileName, poolUser } from './iam.ts';
import { onlyOn } from '../../lib/suites.ts';

/**
 * What an auditor reads in the console about who gave access.
 * Brief: SIT-IAM-15 ("Watch for: an assignment lacks who gave it and when").
 *
 * Read-only. The assignment read is the setup's: the admin (ADMIN_NAME) gave the owners' access profile directly
 * to 'shared' on the day in the pool file. A person's "Access profiles" tab lists each assignment as
 * "<profile> at user level • Granted on 27 Nov 2026 • Permanent Active" (27 Nov 2026): the day is shown; who gave
 * it was not seen in any trace, so this test reads whether the screen says it.
 */
const ROWS = z.object({
  rows: z.array(z.object({ profile: z.string(), givenBy: z.string(), givenOn: z.string() })),
});

describe('IAM audit', onlyOn('msp', { session: IAM_SESSION, agentContext: IAM_CONTEXT }), () => {
  test('an assignment shows who gave it and when', { tags: ['SIT-IAM-15', 'P1'] }, async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // read only
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email and its "Access profiles" tab, and stop when that tab is shown', { params: { email: unique(holder.email) } });

    // The agent reads every row; code picks the setup's and compares (the profile's name changes every run)
    const { rows } = await agent.extract(
      'every access profile listed on this tab, each with: its name exactly as written; who gave it to this person, only the name, exactly as written (empty if the row and its details do not say who); and the date it was given, only the date, exactly as written (empty if none is shown)',
      { schema: ROWS },
    );
    const row = rows.find((r) => r.profile === ownersProfileName());
    expect(row, 'the setup\'s assignment is listed').toBeDefined();
    expect(row, 'who gave it and when').toEqual({ profile: ownersProfileName(), givenBy: ADMIN_NAME, givenOn: ownersProfileGrantedOn() });
  });
});
