import type { ClauseMap } from '../../lib/brief.ts';

/**
 * CLAUSES of authorisation and reach (access.e2e.ts), filled by its writer. Merged into CLAUSES by coverage.ts.
 * Clauses are quoted from `node lib/brief.ts iam`. EX-IAM-19.1 and EX-IAM-17.1 are whole-item gaps in GAPS and have no
 * entry here; BEH-IAM-17's clause is mapped by the file whose test carries that id. SIT-IAM-08: only its two extension clauses are here; the rest belongs to the lifecycle file.
 */
const PERSON = 'an admin gives a person an access profile, and on the person only that row can be changed';
const NO_ROLES = 'an access profile is not saved with no roles or no organisations';
const TEAM = "a team's access profile shows read-only on a member's Access profiles tab";
const ALL_ORGS = 'a profile over "All organisations" says it includes organisations onboarded later';
const EDIT = 'a change to a held profile shows how many people it affects before saving and reaches the holder at once';
const EXTEND = "extending or revoking one holder's row leaves the other holder alone";
const REPLACE_PROFILE = 'deleting a held profile shows who is affected, and a new replacement takes over only once it saves';
const EXISTING_OR_REMOVE = 'deleting a held profile can replace it with an existing one, and removing a profile takes it from its holder';
const ROLE_EXISTING = 'deleting a role carried by a held profile can replace it with an existing role';
const ROLE_COUNTS = 'deleting a role shows how many people and service accounts it reaches';
/** What the reach test does not check, for every clause that says "edit". */
const NO_EDIT = 'editing is not checked: needs the reach admin to hold the permission to manage access profiles; whether a test account may hold it on the shared tenant is the user\'s decision, pending';
const ROLE_NEW = 'deleting a role carried by a held profile can replace it with a new role';
const ROLE_READ_ONLY = "a role's holders are shown read-only on the role";
const ROLE_EDIT = 'editing a role carried by a held profile shows how many people it affects before saving';
const REACH = 'an admin who reaches one organisation sees and is offered only the access profiles inside it';

/** What is missing for every clause about a new client: the brief's own "(OM)". */
const ONBOARD = 'needs a client organisation onboarded during the run: that is Organization Management\'s (OM) data, outside IAM\'s data rules ("acme" may be picked but is never changed), and the IAM sweep would not remove an organisation';
/** What is missing for every clause that changes a team. */
const TEAM_CHANGE = 'needs a team the tests may change: IAM_TEAM is an existing team that is read-only, and a team the tests create would never be removed (the IAM sweep in tests/app/cleanup-iam.ts removes service accounts, access profiles, roles and users, not teams)';

export const CLAUSES: ClauseMap = {
  'BEH-IAM-16': {
    'Data in an organisation a person cannot reach is invisible to them, not just refused; every assignment carries its organisation, even where a single-organisation screen hides it.': {
      gap: `partly: "${REACH}" checks that, for an admin whose reach leaves out "acme", a profile naming acme is not listed and acme is not offered in the organization switcher (invisible, not refused). Not checked: that every assignment carries its organisation: a person's Access profiles row reads only "at user level" (run 4), so needs a screen or export that shows an assignment's organisation`,
    },
  },
  'BEH-IAM-18': {
    'An admin acts only inside their own reach. In the MSP organisation they see, assign and edit only access profiles whose every organisation they reach; a profile that names even one organisation outside their reach is not offered, because it cannot be given in part.': {
      gap: `partly: see and assign are checked by "${REACH}": for an admin who reaches only the MSP organisation, a profile that also names "acme" is not listed and not offered, and one inside the reach is both; ${NO_EDIT}`,
    },
  },
  'EX-IAM-18.1': {
    'a profile over Acme and Beta is offered; a profile over Acme, Beta and Gamma is neither listed nor assignable, and she cannot edit it either.': {
      gap: `partly: "offered" and "neither listed nor assignable" are checked by "${REACH}", with the MSP organisation standing in for Acme and Beta, and "acme" for Gamma; ${NO_EDIT}`,
    },
  },
  'BEH-IAM-19': {
    "A change on one person or team touches only that holder; a change that reaches many holders happens only on the role or profile page, after showing how many people it affects; \"All organisations\" includes every organisation onboarded later and says so; adding someone to a team gives the team's access and removing them ends it.": {
      gap: `partly: one holder only is checked by "${PERSON}" and "${EXTEND}"; a change on the profile or role page after a count by "${EDIT}" and "${ROLE_EDIT}" (one holder each, so the count is 1); "and says so" by "${ALL_ORGS}"; a team gives its access by "${TEAM}" (only when IAM_TEAM is set). Not checked: that All organisations includes a client onboarded later (${ONBOARD}), and that removing someone from a team ends it (${TEAM_CHANGE})`,
    },
  },
  'BEH-IAM-20': {
    'Deleting a role or access profile never takes access away by surprise: the admin sees who is affected and picks replace with an existing one, replace with a new one (the old goes only after the new saves), or remove.': {
      gap: `partly: for a profile, "${REPLACE_PROFILE}" checks who is affected, that the three choices are offered, and replace with a new one (the old stays until the new saves); "${EXISTING_OR_REMOVE}" checks replace with an existing one (the holder moves) and remove (the holder no longer holds it). For a role, who is affected is checked by "${ROLE_COUNTS}" (people and service accounts; not teams: a team holding the role ${TEAM_CHANGE}); "${ROLE_EXISTING}" and "${ROLE_NEW}" are known bugs: both replacements are disabled in the "Delete role" dialog; remove for a role is not checked on its own`,
    },
  },
  'SIT-IAM-02': {
    'The MSP tenant is provisioned with Sarah as Tenant Owner (TM).': { gap: 'provisioning a tenant and its Tenant Owner is a Tenant Management (TM) flow: needs Tenant Management, which the tests cannot reach, to provision a tenant during the run' },
    'The MSP connects its own IdP to the MSP organisation over SCIM (IEI), and 60 staff arrive with SCIM as their source of truth.': { gap: "needs an IdP that provisions the MSP organisation's staff over SCIM" },
    'Sarah gives Natasha an access profile with full admin permissions over all organisations.': {
      gap: `partly: giving a person an access profile is checked by "${PERSON}"; a profile with full admin permissions over all organisations is not given: on the shared tenant that would make a disposable test user admin of every client organisation and of the real people in them`,
    },
    'Natasha builds "Helpdesk Access": the roles her helpdesk needs, over Acme Technologies and Beta Innovations. She assigns it to the IT Support and Security teams.': {
      gap: `partly: a profile given to a team is checked by "${TEAM}" when IAM_TEAM is set; a profile over two client organisations given to two teams needs a second client organisation besides "acme" and a second team (${TEAM_CHANGE})`,
    },
    'She adds 38 staff to IT Support. Each one gets the profile through the team, shown read-only on their own Access profiles tab.': {
      gap: `partly: the read-only row through the team is checked by "${TEAM}" on one existing member; adding staff to a team ${TEAM_CHANGE}`,
    },
    "A month later the MSP signs a new client (OM). Natasha's all-organisations profile reaches it at once; Helpdesk Access does not.": { gap: ONBOARD },
    'one profile per job, assigned to teams; a new hire needs only a team; a new client is reached only where a profile says All organisations.': {
      gap: `a new hire through a team only ${TEAM_CHANGE}; a new client ${ONBOARD}`,
    },
    'Natasha must pick organisations again for each person': { test: PERSON },
    "a team's row can be edited on the person": { test: TEAM },
    'Helpdesk Access starts covering the new client by itself': { gap: ONBOARD },
    'a profile saves with no roles or no organisations': { test: NO_ROLES },
  },
  'SIT-IAM-08': {
    "She extends Olivia's row by a month and lets Engineering's lapse.": {
      gap: `partly: extending one row by a month is checked by "${EXTEND}"; a team's row lapsing needs time to pass (six days) and a team the tests may give a profile with an end date`,
    },
    "extending one holder's row changes another's": { test: EXTEND },
  },
  'SIT-IAM-11': {
    'Natasha decides Helpdesk Access should also cover Gamma Solutions and include one more role.': { test: EDIT },
    'Before saving she sees how many people gain access, and she confirms. Every holder, directly or through a team, has the new access at once.': {
      gap: `partly: "${EDIT}" checks the count before saving and the confirmation, and that a direct holder has the new access at once. The new reach is read from the profile (its Details tab carries the new organisation and its People tab still lists the holder), because the person's page does not show which organisations a profile gives (its row reads only "at user level"). A holder through a team is not checked: needs a team whose members a test may give a client organisation; IAM_TEAM's members are real people`,
    },
    'A month later she removes Beta Innovations. The dialog counts who loses Beta; those with no other way in have their Beta sessions ended.': {
      gap: `partly: "${EDIT}" checks the count of who loses the organisation and that it is removed; sessions on the client ending needs a holder signed in on a client organisation, and no pool user is a person of a client organisation`,
    },
    'She later replaces Helpdesk Access with a new profile; the old one is deleted only after the new one saves.': { test: REPLACE_PROFILE },
    "On one person's Access profiles tab she can only change that person's expiry or revoke that person's row.": { test: PERSON },
    'Ananya creates a custom role "Release Engineer" that can edit only tickets owned by the person\'s teams, and assigns it to Platform Engineering and to two people, one until the end of the quarter.': {
      gap: `needs a single organisation with direct role assignments (CFG-IAM-B): the test admin works in the MSP organisation, where a role is given only through an access profile, and a team to give it to (${TEAM_CHANGE})`,
    },
    'She narrows the role, and everyone who holds it, directly or through the team, gets the narrower scope at once.': {
      gap: `partly: "${ROLE_EDIT}" narrows a role carried by a held profile, with its count of people first, and reads the role's permissions after; what the holder can then do is not read: the person's page does not show a role's permissions, and through a team ${TEAM_CHANGE}`,
    },
    'She revokes the direct row of someone who also holds the role through the team; the row tells her the access remains through the team.': {
      gap: `needs a person holding one role both directly and through a team: a pool user in a team ${TEAM_CHANGE}`,
    },
    'She deletes an old custom role and replaces it with an existing one; the dialog counts the people, teams and service accounts it reaches.': {
      gap: `partly: the counts of people and of service accounts are checked by "${ROLE_COUNTS}"; the count of teams is not: a team holding the role ${TEAM_CHANGE}; replacing it with an existing one is the known bug "${ROLE_EXISTING}" ("Replace with an existing role" is disabled)`,
    },
    'At Acme Healthcare, an MSP engineer working on Acme from the MSP organisation and Marcus both edit the same client role. The last save wins, and both edits are audited.': {
      gap: 'needs a person of the client organisation who signs in and edits a client role at the same time as an MSP admin, and the audit log, which the console does not show',
    },
    "one edit changes many people's access on purpose, with a count seen first, and a delete never strands anyone by accident.": {
      gap: `partly: checked with one holder each by "${EDIT}", "${ROLE_EDIT}", "${REPLACE_PROFILE}" and "${EXISTING_OR_REMOVE}". For a role's delete, "${ROLE_EXISTING}" and "${ROLE_NEW}" are known bugs and do not establish "never strands anyone" (both replacements are disabled). Many holders need more pool users whose access a test may change`,
    },
    'a profile or role changes many holders without the impact dialog': {
      gap: `partly: a profile edit is checked by "${EDIT}" and a role edit by "${ROLE_EDIT}", each with one holder; many holders need more pool users whose access a test may change`,
    },
    "a profile's contents change from a role page or a team": {
      gap: `partly: the role page is checked by "${ROLE_READ_ONLY}" (a known bug); the team page is checked by "${TEAM}", which is not tagged SIT-IAM-11 and runs only when IAM_TEAM is set`,
    },
    'revoking one holder touches another': { test: EXTEND },
    'Natasha can see, assign or edit a profile whose organisations she does not all reach': {
      gap: `partly: see and assign are checked by "${REACH}"; ${NO_EDIT}`,
    },
    'a single-organisation screen says "access profile"': {
      gap: 'needs a single-organisation console the test admin can read (a direct customer, or a client organisation\'s own view); the admin works in the MSP organisation, whose form even says "Switch to a client frame to create a client access profile", so which screen counts as single-organisation is an open question for the brief\'s author',
    },
  },
};
