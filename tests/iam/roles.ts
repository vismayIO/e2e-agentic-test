import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { LEAVE } from '../app/access.ts';

/**
 * Instructions about roles that more than one IAM file uses (the setup, access*.e2e.ts, lifecycle*.e2e.ts). The words
 * are the console's, as the traces showed them on both tenants.
 */
type Agent = TestFixtures['agent'];

export const DESCRIPTION = 'Made by the IAM end-to-end tests';

export const SEARCH_ROLES = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds and stop when the list shows the result of that search';

export const OPEN_ROLE_DELETE = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, choose "Delete role" in that role\'s row actions, and stop as soon as the delete dialog is shown, whatever choices it offers or disables: later steps judge those. Choose nothing, type nothing and delete nothing';

/**
 * A service account with one role, owned by a pool user the owner picker offers (one of the OWNERS). A service
 * account's roles are set on the account itself (Points to note). The form's words are those of service-accounts.e2e.ts.
 */
export const CREATE_ACCOUNT_WITH_ROLE = LEAVE + 'open "Service accounts" from the left navigation and press "Create service account". In the form: type {account} as the service account name. Open the owner list ("Select an owner"), type {owner} in "Search members" and tap {owner} exactly once: tapping it a second time takes the choice away again; then close the owner list with Escape. Open the roles list ("You can select more than one…"), tap {role} exactly once and close that list with Escape. Leave the organization as it is. Press "Create service account" once and only once, and stop as soon as the form has closed';

export const rolesListed = (agent: Agent) => namesShown(agent, 'the name of every role in the Roles list');

/**
 * How many roles one person holds, read on their "Roles" tab, with the email of the profile that is open checked in
 * code. Counted, not named: on 1 Dec 2026 the tab's rows read "at user level • Granted on 1 Dec 2026 • Permanent
 * Active" with no role name. A test person holds only what its tests give it, so the count says what it holds.
 */
export async function roleCount(agent: Agent, email: string): Promise<number> {
  await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its "Roles" tab, and stop when that tab is shown', { params: { email: unique(email) } });
  await agent.waitFor('the "Roles" tab has finished loading');
  const shown = await agent.extract('the email of the person whose profile is open, exactly as written; and the number of roles listed on its "Roles" tab (0 when it lists none)', { schema: z.object({ email: z.string(), rows: z.number() }) });
  expect(shown.email.trim().toLowerCase(), 'the profile of that person').toBe(email);
  return shown.rows;
}

/** The name of the role of the one row on the "Roles" tab now open, read from that row's details (see roleCount). */
export async function onlyRoleName(agent: Agent): Promise<string> {
  await agent.act('open the one role listed on this "Roles" tab by clicking its row itself, not its actions menu, and stop when the details of that role assignment are shown; change nothing');
  return (await agent.extract('the name of the role of the assignment whose details are shown, exactly as written', { schema: z.object({ role: z.string() }) })).role;
}

/** A role given directly to one person with an end date: the "Add role" form's "Expiry" step (1 Dec 2026). */
export const GIVE_ROLE_UNTIL = LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its "Roles" tab, and press "Add role". Search the roles for {role}, tick {role} and no other role, and press "Next". Turn on "Set an expiry", choose "Custom" and set "Ends" to {date}. Press "Assign 1 role" once, and stop when the app says the role was assigned and the person\'s "Roles" tab is shown again';

/**
 * A role that lets its holder invite people and manage people (users), and nothing about roles, access profiles or
 * teams: the brief's admin who "may invite and manage people but has no permission to assign roles" (EX-IAM-10.1), and
 * SIT-IAM-01's deputy. The permissions are not named in the brief, and their labels have not been seen for these: the
 * step picks them by what they do. Only "Read User" has been seen (CREATE_ROLE).
 */
export const CREATE_PEOPLE_ROLE = LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step, read the permissions it offers and tick, once each, those that let the holder invite people and manage people (users); tick nothing about roles, access profiles, teams or anything else. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved';

/** A role that lets its holder define and manage user fields (the brief's `user_attribute.manage`), and read people. */
export const CREATE_FIELDS_ROLE = LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step, read the permissions it offers and tick, once each, "Read User" and those that let the holder define and manage user fields (user attributes, the custom fields of people); tick nothing else. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved';

/** A role with the two permissions "Read User" and "Read Team" (both seen in the builder, runs 4 and 7). */
export const CREATE_ROLE_WITH_TEAMS = LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step tick the checkboxes "Read User" and "Read Team", once each, and tick nothing else; a panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved';

/** Every role row of one test person revoked (a pool person who holds only what its test gave it). */
export const REVOKE_ALL_ROLES = LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its "Roles" tab, revoke each role row listed there, confirming each once, and stop when the tab lists no role';

/** The words of a role's "Edit permissions" (its actions menu, run 7): {change} is "Tick" or "Untick". Stops before saving. */
/** Leaves an edit of a role at its impact dialog (EDIT_PERMISSIONS) without saving anything; ends on the role's summary. */
export const CANCEL_EDIT = 'cancel this dialog so that the change is not saved, then close the role\'s edit without saving, discarding unsaved changes if asked, and stop when the role is shown with its summary';
export const EDIT_PERMISSIONS = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role, open its actions menu and choose "Edit permissions". {change} the checkbox "Read Team" once, leave every other checkbox and any scope panel as it is, press the button that saves the role once, and stop at what appears before the change is saved; confirm nothing';

/**
 * SIT-IAM-02 step 3's "full admin permissions" as one custom role: every permission the builder offers, each with the
 * widest scope it offers (custom roles come "with their per-permission scopes", brief "Points to note"). No trace has
 * shown the scope panel's choices: the step says what is wanted, and `permissionScopes` reads what was saved.
 */
export const CREATE_FULL_SCOPE_ROLE = LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step give the role every permission it offers: if the step has a choice that selects them all, use it once; otherwise tick each permission once. A panel with its scope opens when one is ticked: in the scope of every permission ticked, choose the widest scope it offers, the one that reaches every record with no limit to the person\'s own items or own teams; do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved';

const SCOPES = z.object({ permissions: z.array(z.object({ name: z.string(), ticked: z.boolean(), scope: z.string(), options: z.array(z.string()), widest: z.string() })) });
/**
 * Every permission of a role as its "Edit permissions" step shows it (the path of EDIT_PERMISSIONS), closed again without
 * saving: its name, whether it is ticked, the scope chosen for it, every scope it offers, and which of those reaches
 * the most (empty texts and lists where the permission shows no scope). Code compares them.
 */
export async function permissionScopes(agent: Agent, role: string) {
  await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role, open its actions menu and choose "Edit permissions", and stop when its permissions are shown. Tick, untick and save nothing', { params: { role: unique(role) } });
  const { permissions } = await agent.extract('every permission this permissions step offers, scrolling through the whole list: its name exactly as written; whether it is ticked; the scope now chosen for it, exactly as written; every scope its scope panel offers, each exactly as written; and the one of those that reaches the most records (no limit to the person\'s own items or own teams), exactly as written. Open a permission\'s scope panel to read it if it is closed, without changing it; use an empty text and an empty list for a permission that shows no scope', { schema: SCOPES });
  await agent.act('close this permissions step without saving anything, discarding any change if asked, and stop when it has closed');
  return permissions;
}

/** "full admin permissions": the role holds every permission offered, each with the widest scope it offers. */
export async function expectFullAdmin(agent: Agent, role: string) {
  const permissions = await permissionScopes(agent, role);
  expect(permissions.length, 'the role builder offers permissions').toBeGreaterThan(0);
  expect(permissions.filter((p) => !p.ticked).map((p) => p.name), 'the role holds every permission offered').toEqual([]);
  expect(permissions.filter((p) => p.scope !== p.widest || (p.options.length > 0 && !p.options.includes(p.widest))).map((p) => `${p.name}: ${p.scope} (widest: ${p.widest}; offered: ${p.options.join(', ')})`), 'each permission has the widest scope it offers').toEqual([]);
}
