import { unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { LEAVE } from '../app/access.ts';
import { OPEN_IMPORT, upload } from './imports.ts';
import { OPEN_ROLE_DELETE } from './roles.ts';

/**
 * SIT-IAM-11 Watch for: "a single-organisation screen says \"access profile\"" (Points to note: "\"Access profile\" does
 * not appear on single-organisation screens."). Every IAM screen a single organisation's admin works on is opened in
 * turn and all its words are read: a direct customer's (access.direct.e2e.ts), and a client organisation's own admin's
 * ("A client organisation's view works like a direct customer's", client.msp.e2e.ts). The pages are those of the
 * navigation (IAM_CONTEXT); the forms are opened and closed with nothing saved. Code finds the words.
 */
type Agent = TestFixtures['agent'];

const TEXTS = z.object({ texts: z.array(z.string()) });
const WORDS = 'every heading, tab, column header, label, option, menu item, notice and button the screen now shows, the left navigation included, each exactly as written';

/** What one screen says: opened by `open`, read, then left by `close` (if any). */
async function read(agent: Agent, open: string, params: Record<string, ReturnType<typeof unique>>, close?: string) {
  await agent.act(open, { params });
  const { texts } = await agent.extract(WORDS, { schema: TEXTS });
  if (close) await agent.act(close);
  return texts;
}

/** Every tab of the record now open (a person, a role, a team), each opened in turn and read. */
async function everyTab(agent: Agent, what: string): Promise<Record<string, string[]>> {
  const tabs = await namesShown(agent, `the name of every tab of the ${what} now open`);
  const read: Record<string, string[]> = {};
  for (const tab of tabs) {
    await agent.act(`open the tab {tab} of the ${what} now open, and stop when it has loaded; change nothing`, { params: { tab: unique(tab) } });
    read[`${what}: ${tab}`] = (await agent.extract(WORDS, { schema: TEXTS })).texts;
  }
  return read;
}

/**
 * Reads the IAM screens of the organisation the console works in. `person`: a person of it whose page is read;
 * `role`: a role of the test's own; `team`: a team of the test's own, or none (its page is then not opened);
 * `heldRole`: a role someone holds, whose delete dialog is opened and closed with nothing deleted; `importFile`: a file
 * (its name ending with MAPPING_ONLY) uploaded only as far as the import's mapping step, which is read and cancelled.
 * Returns every screen's words, by screen.
 */
export async function singleOrgScreens(agent: Agent, t: { person: string; role: string; team?: string; heldRole?: string; importFile?: string }): Promise<Record<string, string[]>> {
  const CLOSE = 'close the form or drawer now open without saving or sending anything, discarding unsaved changes if asked, and stop when it has closed';
  const shown: Record<string, string[]> = {};
  shown.Users = await read(agent, LEAVE + 'open "Users" from the left navigation and stop when the Users list has loaded; change nothing', {});
  shown['invite form'] = await read(agent, LEAVE + 'open "Users" from the left navigation, press "Invite users", choose to invite by email addresses, and stop with that form open; type nothing and send nothing', {}, CLOSE);
  await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, and stop when the profile is shown; change nothing', { params: { email: unique(t.person) } });
  Object.assign(shown, await everyTab(agent, 'person\'s profile'));
  shown['Add role form'] = await read(agent, 'on the person\'s profile now open, open its "Roles" tab and press "Add role"; stop when the form shows its first step; choose nothing and assign nothing', {}, CLOSE);
  shown.Roles = await read(agent, LEAVE + 'open "Roles" from the left navigation and stop when the Roles list has loaded; change nothing', {});
  await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role, and stop when it is shown; change nothing', { params: { role: unique(t.role) } });
  Object.assign(shown, await everyTab(agent, 'role'));
  shown.Teams = await read(agent, LEAVE + 'open "Teams" from the left navigation and stop when the Teams page has loaded; change nothing', {});
  if (t.team) {
    await agent.act(LEAVE + 'open "Teams" from the left navigation, search the list for {team} if it has a search box, open the team {team}, and stop when it is shown; change nothing', { params: { team: unique(t.team) } });
    Object.assign(shown, await everyTab(agent, 'team'));
  }
  shown['Service accounts'] = await read(agent, LEAVE + 'open "Service accounts" from the left navigation and stop when that page has loaded; change nothing', {});
  shown['service account form'] = await read(agent, LEAVE + 'open "Service accounts" from the left navigation, press "Create service account", and stop with the form open; fill in nothing and create nothing', {}, CLOSE);
  if (t.heldRole) {
    shown['role delete dialog'] = await read(agent, OPEN_ROLE_DELETE, { role: unique(t.heldRole) }, 'close this delete dialog without deleting anything, and stop when it has closed');
  }
  if (t.importFile) {
    await upload(agent, `${OPEN_IMPORT}, and go on to the step that maps the file's columns to fields. Stop there and import nothing`, t.importFile);
    shown['import mapping step'] = (await agent.extract(WORDS, { schema: TEXTS })).texts;
    await agent.act('cancel this import without importing anything and stop when the Users list is shown');
  }
  return shown;
}

/** The screens that say "access profile", each with the words that say it; `{}` when none does. */
export const sayingAccessProfile = (shown: Record<string, string[]>) =>
  Object.fromEntries(Object.entries(shown).map(([screen, texts]) => [screen, texts.filter((text) => /access.?profile/i.test(text))]).filter(([, texts]) => texts.length));
