import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { LEAVE } from '../app/access.ts';

/**
 * Teams of the tests' own (`iam-e2e-…`), for the MSP files that give one an access profile (access.msp.e2e.ts,
 * lifecycle.msp.e2e.ts). Teams are not swept by the shared cleanup (tests/app/cleanup-iam.ts removes service accounts,
 * access profiles, roles and users): every test removes its own teams by name (`removeTeams`), whatever its checks
 * found (`thenRemove`), and only a run stopped in the middle leaves one. The Teams page read "No teams yet" and "Create
 * team" on 1 Dec 2026; the steps of the form have not been seen in a trace, so the instructions say what is to be done.
 */
type Agent = TestFixtures['agent'];

/** A team whose only member is {person} (email {email}). */
export const CREATE_TEAM_OF = LEAVE + 'open "Teams" from the left navigation and create a team named {team} whose only member is {person} (email {email}). Add nobody else, and stop when the team has been created and lists {person} as its member';

/** An access profile given to one team, ending on {date} (MSP). */
export const GIVE_TEAM_UNTIL = 'give the access profile {profile} to the team {team} with the end date {date}. Give it to no other team and to no person, and stop when the team {team} is listed among the holders of the profile';

/** A team with no members. */
export const CREATE_EMPTY_TEAM = LEAVE + 'open "Teams" from the left navigation and create a team named {team} with no members: add nobody to it. Stop when the team has been created';

/** From anywhere in the console to one team's members. */
export const OPEN_TEAM = LEAVE + 'open "Teams" from the left navigation, search the list for {team} if it has a search box, open the team {team}, and stop when its members are shown; change nothing';

/**
 * The suite's admin, who may manage teams, invites {email} by email into the team {team}: the invite form's team choice
 * is "Choose teams for access" (23 Nov 2026).
 */
export const INVITE_INTO_TEAM = 'open "Users" from the left navigation and invite {email} by email address, not by a file, choosing the team {team} in "Choose teams for access" and no other team. It is a test inbox made for this run, not a real person. If the form warns that the address is outside the allowed domains, allow it for this invite. Send the invitation once, close the invite form, and stop when the Users list is shown';

/**
 * Whether the team {team} lists `email` among its members. An invited person is listed under the first part of their
 * address until they give a name (23 Nov 2026), so the members are read by name and by email.
 */
export async function isMember(agent: Agent, team: string, email: string): Promise<boolean> {
  await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
  const members = (await namesShown(agent, 'the name and the email of every member the team now shown lists')).join(' ').toLowerCase();
  return members.includes(email) || members.includes(email.split('@')[0] ?? email);
}

/** The members of the team now shown, by name. */
export const teamMembers = (agent: Agent) => namesShown(agent, 'the name of every member the team now shown lists');

/** Deletes the test's own teams, each by its name, and reads that each is gone. */
export async function removeTeams(agent: Agent, teams: readonly string[]) {
  for (const team of teams) {
    await agent.act(LEAVE + 'open "Teams" from the left navigation; if the team {team} is listed, delete that team, which this test made, confirming it and typing the word the dialog asks for if it asks for one; delete no other team, and stop when the Teams list is shown again', { params: { team: unique(team) } });
    await agent.act(LEAVE + 'open "Teams" from the left navigation, search the list for {team} if it has a search box, and stop when the list shows the result', { params: { team: unique(team) } });
    expect(await namesShown(agent, 'every team name in the Teams table'), 'the test\'s team is removed').not.toContain(team);
  }
}

/**
 * A role given to the team {team}, with no end date: a single organisation gives access by role assignments, to people
 * or teams (brief, "Words used here"). The team's form for it has not been seen in a trace: the step says what to do.
 */
export const GIVE_ROLE_TO_TEAM = LEAVE + 'open "Teams" from the left navigation, open the team {team}, and give the team the role {role}, with no end date; give it no other role and give nothing to any person. Stop when the app says the role was assigned or the team lists it';

/**
 * BEH-IAM-12's "switching something off (a … team …)": the team {team} switched off, read as off by code, then switched
 * back on. No trace has shown how a team is switched off: the steps say what is to be done.
 */
export async function switchTeamOffAndOn(agent: Agent, team: string) {
  await agent.act(OPEN_TEAM, { params: { team: unique(team) } });
  await agent.act('switch the team now shown off (disable or deactivate it, whichever the team offers), confirming once if asked; change nothing else, and stop when the team shows that it is switched off');
  const { off } = await agent.extract('whether the team now shown is shown as switched off (disabled, deactivated or inactive)', { schema: z.object({ off: z.boolean() }) });
  expect(off, `the team ${team} is switched off`).toBe(true);
  await agent.act('switch the same team back on (enable or activate it), confirming once if asked; change nothing else, and stop when the team shows that it is switched on');
}
