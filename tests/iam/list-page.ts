import { expect } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { type Ctx, openPage } from '../app/ui.ts';

/**
 * The smoke check of one IAM list page (smoke*.e2e.ts): it opens from the left navigation and shows its list or its
 * empty state. A new tenant holds no service accounts or teams (both tenants' Teams read "No teams yet" on 1 Dec 2026),
 * so an empty list is the page working, not a failure. The agent reads what is listed and whether the page says it has
 * none; code checks that it shows one of the two.
 */
const SHOWN = z.object({ names: z.array(z.string()), empty: z.boolean() });

export async function listOrEmpty(fx: Ctx & Pick<TestFixtures, 'agent'>, page: string, names: string, lists: string) {
  const { agent } = fx;
  await openPage(fx, '/'); // the kit: a clear failure here if the saved login was not accepted

  await agent.act(`open "${page}" from the left navigation and stop when that page is shown; do not click anything else`);
  await agent.waitFor(`the ${page} page is shown and nothing on it is still loading`);

  const { names: listed, empty } = await agent.extract(`${names}, each exactly as written (an empty list when none is shown); and whether the page says that there are no ${lists} yet`, { schema: SHOWN });
  expect(listed.length > 0 || empty, `the ${page} page shows its ${lists} or says there are none`).toBe(true);
  await agent.assert(`the ${page} page shows its ${lists}, or a message that there are none yet, and shows no error message`);
}
