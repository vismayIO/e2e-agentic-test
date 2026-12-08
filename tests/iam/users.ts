import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';

/** Reading the Users list, for the lifecycle files (lifecycle*.e2e.ts). */
type Agent = TestFixtures['agent'];

const PEOPLE = z.object({ people: z.array(z.object({ email: z.string(), name: z.string(), status: z.string(), source: z.string() })) });

/**
 * Every read of the Users list follows a search, so that only a few rows are read: earlier runs' test people stay
 * listed until the sweep. The box is emptied first: on 27 Nov 2026 (run 7) a search for the run's prefix left the
 * previous email in the box, did nothing, and one row was read for two.
 */
export const SEARCH_USERS = 'open "Users" from the left navigation, empty the "Search users" box of whatever it holds, type exactly {search} into it, and stop when the list shows the result of that search';

/** The Users row of one person, read by the agent and picked by code; `undefined` when the list does not show them. */
export async function userRow(agent: Agent, email: string) {
  await agent.act(SEARCH_USERS, { params: { search: unique(email) } });
  // A replayed search ends before the list has loaded: on 27 Nov 2026 the read that followed found "Loading users".
  await agent.waitFor('the Users list has finished loading the result of the search; it does not say it is loading');
  const { people } = await agent.extract('the email, the name, the status and the source of truth of every person in the Users table, each exactly as written; an empty list when none is shown', { schema: PEOPLE });
  return people.find((person) => person.email === email);
}

/**
 * A person switched off (disabled), whatever word the list uses for that state: still listed, and no longer Active.
 * The brief's word for it ("Disabled") is the known bug's to read (DISABLED_STATUS, iam.ts).
 */
export async function expectSwitchedOff(agent: Agent, email: string, message = `${email} is switched off`) {
  const row = await userRow(agent, email);
  expect(row, `${email} is still listed`).toBeDefined();
  expect(row?.status, message).not.toBe('Active');
}

/** Every person the Users list shows for one search (email, name, status, source), once the list has loaded. */
export async function usersListed(agent: Agent, search: string) {
  await agent.act(SEARCH_USERS, { params: { search: unique(search) } });
  await agent.waitFor('the Users list has finished loading the result of the search; it does not say it is loading');
  return (await agent.extract('the email, the name, the status and the source of truth of every person in the Users table, each exactly as written; an empty list when none is shown', { schema: PEOPLE })).people;
}

/** The email of every person the Users list shows for one search, once the list has loaded. */
export async function emailsListed(agent: Agent, search: string) {
  await agent.act(SEARCH_USERS, { params: { search: unique(search) } });
  await agent.waitFor('the Users list has finished loading the result of the search; it does not say it is loading');
  return namesShown(agent, 'the email of every person in the Users table');
}

const MESSAGE = z.object({ heading: z.string(), sentences: z.array(z.string()), buttons: z.array(z.string()) });
/** What the screen shows on top of the Users list (a confirmation, a refusal): its heading and every sentence, as one text. */
export async function readMessage(agent: Agent) {
  const seen = await agent.extract('from what the screen shows now on top of the Users list: its heading, every sentence and list item below it, and the label of every button and link, each exactly as written', { schema: MESSAGE });
  return [seen.heading, ...seen.sentences].join(' ');
}

/**
 * How a step picks one person in a list of people: by the whole value it was given. On 27 Nov 2026 a step that
 * searched for a part of the run's id was replayed in the next run with the old id, and the agent ticked the
 * earlier run's "E2E shared-…" person instead of this one: earlier runs' test people have names of the same shape.
 */
export const ONLY_THIS_PERSON = 'Find the person by typing the whole email {email} into the search of the list of people, and pick only the person with exactly that email: test people of earlier runs have names of the same shape.';
