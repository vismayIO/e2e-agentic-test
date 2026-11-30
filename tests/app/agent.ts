import type { TestFixtures } from 'e2e';
import { z } from 'zod';

/**
 * Helpers for agent-only modules (docs/testing.md → "Agent-only modules"): no locator anywhere. The agent
 * reads the screen; code compares what was read.
 */
type Agent = TestFixtures['agent'];

const NAMES = z.object({ names: z.array(z.string()) });

/**
 * The names the screen shows for `what` — "every role name in the Roles table". The agent reads them
 * (`agent.extract`), the caller compares them with a code `expect`: an exact check without a locator.
 */
export async function namesShown(agent: Agent, what: string): Promise<string[]> {
  return (await agent.extract(`${what}, each exactly as written; an empty list when none is shown`, { schema: NAMES })).names;
}
