import type { ClauseMap } from '../../lib/brief.ts';

/**
 * CLAUSES of authorisation and reach (access.e2e.ts, access.msp.e2e.ts, access.direct.e2e.ts), filled by its writer. Merged into CLAUSES by coverage.ts.
 * Clauses are quoted from `node lib/brief.ts iam`. BEH-IAM-17's clause is mapped in coverage.ts (OWN), beside the
 * no-assignment test. SIT-IAM-08: only its two extension clauses are here; the rest belongs to the lifecycle file.
 */
const PERSON = 'an admin gives a person an access profile, and on the person only that row can be changed';
const NO_ROLES = 'an access profile is not saved with no roles or no organisations';
const TEAM = "a team's access profile shows read-only on a member's Access profiles tab";
const HELPDESK = 'a profile with two roles over two client organisations is given to two teams, and lists them both';
const TEAM_38 = '38 staff added to a team that holds an access profile each get it through the team, read-only on their own Access profiles tab';
const OWNER_GIVES = 'the Tenant Owner gives a person an access profile with every permission over all organisations';
const LATER_CLIENT = 'a client made later is reached at once through an all-organisations profile, and through a profile over named organisations only once it is edited to name it';
const ALL_ORGS = 'a profile over "All organisations" says it includes organisations onboarded later';
const EDIT = 'a change to a held profile shows how many people it affects before saving and reaches the holder at once';
const EXTEND = "extending or revoking one holder's row leaves the other holder alone";
const REPLACE_PROFILE = 'deleting a held profile shows who is affected, and a new replacement takes over only once it saves';
const EXISTING_OR_REMOVE = 'deleting a held profile can replace it with an existing one, and removing a profile takes it from its holder';
const ROLE_EXISTING = 'deleting a role carried by a held profile can replace it with an existing role';
const ROLE_COUNTS = 'deleting a role shows how many people, teams and service accounts it reaches';
const ROLE_REMOVE = 'deleting a role carried by a held profile and removing it leaves the profile with no roles';
const ROLE_NEW = 'deleting a role carried by a held profile can replace it with a new role';
const ROLE_READ_ONLY = "a role's holders are shown read-only on the role";
const ROLE_EDIT = 'editing a role carried by a held profile shows how many people it affects before saving';
const REACH = 'an admin who reaches two organisations sees, assigns and edits only the access profiles inside them';
/** The direct tenant's versions (access.direct.e2e.ts): a role given directly to a person. */
const DIRECT_COUNTS = 'deleting a role given directly shows how many people, teams and service accounts it reaches';
const DIRECT_WORDS = 'a role\'s delete dialog on a direct customer does not say "access profile"';
const DIRECT_IMPORT = 'the import on a direct customer offers a role column and no access-profile column';
const DIRECT_EDIT = 'editing a role given directly shows how many people it affects before saving';
const DIRECT_EXISTING = 'deleting a role given directly can replace it with an existing role';
const DIRECT_NEW = 'deleting a role given directly can replace it with a new role';
const DIRECT_REMOVE = 'deleting a role given directly and removing it takes it from its holder';
const DIRECT_TEAM = 'a person added to a team that holds a role gets it, a change on another team leaves that team alone, and leaving the team ends it';
const DIRECT_ROWS = 'on a person\'s Roles tab only their row changes: extending or revoking it leaves the other holder alone';
const RELEASE = 'a role given to a team and to two people, one until the end of the quarter, narrows for every holder at once';
const TWO_ROUTES = 'revoking a person\'s direct row of a role they also hold through a team tells the admin the role remains through the team, and the person keeps their access';
const DIRECT_SCREENS = 'no screen of a direct customer says "access profile"';
/** client.msp.e2e.ts: a client organisation of the test's own and its own admin. */
const CLIENT_SCREENS = 'no screen of a client organisation\'s own admin says "access profile"';
const CLIENT_ROLE_EDIT = 'an MSP admin and a client\'s own admin edit one client role in turn: the last save wins, and both edits are audited';
/** client.msp.e2e.ts: EX-IAM-02.1's two clients reached through one profile, and a third never offered. */
const TWO_CLIENTS = 'a person whose access profile names two clients works on the people of each with no new sign-in and no account there, and is never offered the third';


export const CLAUSES: ClauseMap = {
  'BEH-IAM-16': {
    'Data in an organisation a person cannot reach is invisible to them, not just refused; every assignment carries its organisation, even where a single-organisation screen hides it.': {
      tests: [REACH, TWO_CLIENTS],
      gap: 'that every assignment carries its organisation is a rule of the stored data, which the brief lets a single-organisation screen hide: no screen seen shows an assignment\'s organisation (a person\'s Access profiles row reads "<profile> at user level • Granted on … • Permanent Active", and its details "Assigned on" and "Assigned by", 1 Dec 2026; a direct customer\'s Roles row the same with no role name), so it needs an API or an export that shows an assignment\'s organisation',
    },
  },
  'BEH-IAM-18': {
    'An admin acts only inside their own reach. In the MSP organisation they see, assign and edit only access profiles whose every organisation they reach; a profile that names even one organisation outside their reach is not offered, because it cannot be given in part.': { test: REACH },
  },
  'EX-IAM-18.1': {
    'a profile over Acme and Beta is offered; a profile over Acme, Beta and Gamma is neither listed nor assignable, and she cannot edit it either.': { test: REACH },
  },
  'EX-IAM-17.1': {
    "the engineer's access does not change, and the row tells her the role remains through the team.": { test: TWO_ROUTES },
  },
  'EX-IAM-19.1': {
    'Natasha reaches the new client at once; IT Support does not, until someone edits Helpdesk Access after seeing the impact count.': { test: LATER_CLIENT },
  },
  'BEH-IAM-19': {
    "A change on one person or team touches only that holder; a change that reaches many holders happens only on the role or profile page, after showing how many people it affects; \"All organisations\" includes every organisation onboarded later and says so; adding someone to a team gives the team's access and removing them ends it.": {
      tests: [PERSON, EXTEND, DIRECT_ROWS, HELPDESK, DIRECT_TEAM, TEAM, EDIT, ROLE_EDIT, DIRECT_EDIT, RELEASE, LATER_CLIENT, ALL_ORGS],
    },
  },
  'BEH-IAM-20': {
    'Deleting a role or access profile never takes access away by surprise: the admin sees who is affected and picks replace with an existing one, replace with a new one (the old goes only after the new saves), or remove.': {
      tests: [REPLACE_PROFILE, EXISTING_OR_REMOVE, ROLE_COUNTS, ROLE_EXISTING, ROLE_NEW, ROLE_REMOVE, DIRECT_COUNTS, DIRECT_EXISTING, DIRECT_NEW, DIRECT_REMOVE],
      gap: `for a role on the MSP tenant, "${ROLE_EXISTING}" and "${ROLE_NEW}" are known bugs (both replacements are disabled in the "Delete role" dialog, 27 Nov 2026) and do not establish them there; on the direct tenant "${DIRECT_EXISTING}" and "${DIRECT_NEW}" assert the same (a probe saw both disabled there on 1 Dec 2026; not marked until a run shows it)`,
    },
  },
  'SIT-IAM-02': {
    'The MSP tenant is provisioned with Sarah as Tenant Owner (TM).': { gap: 'provisioning a tenant and its Tenant Owner is a Tenant Management (TM) flow: needs Tenant Management, which the tests cannot reach, to provision a tenant during the run' },
    'The MSP connects its own IdP to the MSP organisation over SCIM (IEI), and 60 staff arrive with SCIM as their source of truth.': { gap: "needs an IdP that provisions the MSP organisation's staff over SCIM" },
    'Sarah gives Natasha an access profile with full admin permissions over all organisations.': {
      tests: [OWNER_GIVES, LATER_CLIENT],
      gap: 'Sarah, the Tenant Owner, giving it is tried only when IAM_TENANT_OWNER_EMAIL_MSP is a Mailosaur inbox the suite reads (she signs in with an email code); the same profile given by the suite\'s admin is checked without it',
    },
    'Natasha builds "Helpdesk Access": the roles her helpdesk needs, over Acme Technologies and Beta Innovations. She assigns it to the IT Support and Security teams.': { test: HELPDESK },
    'She adds 38 staff to IT Support. Each one gets the profile through the team, shown read-only on their own Access profiles tab.': {
      tests: [TEAM_38, TEAM],
    },
    "A month later the MSP signs a new client (OM). Natasha's all-organisations profile reaches it at once; Helpdesk Access does not.": { test: LATER_CLIENT },
    'one profile per job, assigned to teams; a new hire needs only a team; a new client is reached only where a profile says All organisations.': { tests: [HELPDESK, TEAM, LATER_CLIENT] },
    'Natasha must pick organisations again for each person': { tests: [PERSON, TEAM] },
    "a team's row can be edited on the person": { tests: [TEAM, TEAM_38] },
    'Helpdesk Access starts covering the new client by itself': { test: LATER_CLIENT },
    'a profile saves with no roles or no organisations': { test: NO_ROLES },
  },
  'SIT-IAM-08': {
    "She extends Olivia's row by a month and lets Engineering's lapse.": {
      gap: `partly: extending one row by a month is checked by "${EXTEND}"; a team's row lapsing needs time to pass (six days)`,
    },
    "extending one holder's row changes another's": { test: EXTEND },
  },
  'SIT-IAM-11': {
    'Natasha decides Helpdesk Access should also cover Gamma Solutions and include one more role.': { test: EDIT },
    // A direct holder, a holder through a team and a third holder: the count before saving, then, signed in, at once:
    // "Teams" in every holder's navigation (the added role's "Read Team") and the client in the first two's switcher.
    'Before saving she sees how many people gain access, and she confirms. Every holder, directly or through a team, has the new access at once.': { test: EDIT },
    'A month later she removes Beta Innovations. The dialog counts who loses Beta; those with no other way in have their Beta sessions ended.': {
      tests: [EDIT],
      gap: 'open question for the brief\'s author: whether "have their Beta sessions ended" means more than what BEH-IAM-05 and "Points to note" state ("it leaves their view at once; their session continues"). That reading is checked: the count of who loses the client (not the holder with another way in); for the two with no other way in, each working in the client in a session kept from before, brought back with no new sign-in: still signed in, no longer working in the client, and not offered it; and on a new sign-in, gone for those two and kept for the third',
    },
    'She later replaces Helpdesk Access with a new profile; the old one is deleted only after the new one saves.': { test: REPLACE_PROFILE },
    "On one person's Access profiles tab she can only change that person's expiry or revoke that person's row.": { test: PERSON },
    'Ananya creates a custom role "Release Engineer" that can edit only tickets owned by the person\'s teams, and assigns it to Platform Engineering and to two people, one until the end of the quarter.': {
      tests: [RELEASE],
      gap: 'a scope of "only tickets owned by the person\'s teams" needs the Tickets module\'s permissions in the role builder, which this console does not offer: the role carries "Read User" and "Read Team" instead',
    },
    'She narrows the role, and everyone who holds it, directly or through the team, gets the narrower scope at once.': {
      tests: [RELEASE, DIRECT_EDIT, ROLE_EDIT],
      gap: 'the role is narrowed by taking "Read Team" away, and every holder, in the session they already had and on a new sign-in, loses "Teams"; narrowing its scope over tickets ("only tickets owned by the person\'s teams") needs the Tickets module\'s permissions in the role builder, which this console does not offer (another module)',
    },
    'She revokes the direct row of someone who also holds the role through the team; the row tells her the access remains through the team.': { test: TWO_ROUTES },
    'She deletes an old custom role and replaces it with an existing one; the dialog counts the people, teams and service accounts it reaches.': {
      tests: [DIRECT_COUNTS, DIRECT_EXISTING, ROLE_COUNTS, ROLE_EXISTING],
      gap: `replacing it with an existing one is the known bug "${ROLE_EXISTING}" on the MSP tenant ("Replace with an existing role" is disabled), which does not establish it there`,
    },
    'At Acme Healthcare, an MSP engineer working on Acme from the MSP organisation and Marcus both edit the same client role. The last save wins, and both edits are audited.': {
      tests: [CLIENT_ROLE_EDIT],
      gap: 'two saves at the same moment, by two people signed in at once, need two browsers: a test drives one, so the two saves follow each other',
    },
    "one edit changes many people's access on purpose, with a count seen first, and a delete never strands anyone by accident.": {
      tests: [EDIT, ROLE_EDIT, RELEASE, REPLACE_PROFILE, DIRECT_EXISTING],
      gap: `for a role's delete on the MSP tenant, "${ROLE_EXISTING}" and "${ROLE_NEW}" are known bugs and do not establish "never strands anyone" (both replacements are disabled)`,
    },
    'a profile or role changes many holders without the impact dialog': { tests: [EDIT, ROLE_EDIT, RELEASE] },
    // the role page: ROLE_READ_ONLY (MSP, a known bug); the team page: TEAM. A direct customer has no access profiles.
    "a profile's contents change from a role page or a team": { tests: [ROLE_READ_ONLY, TEAM] },
    'revoking one holder touches another': { test: EXTEND },
    'Natasha can see, assign or edit a profile whose organisations she does not all reach': { test: REACH },
    'a single-organisation screen says "access profile"': { tests: [DIRECT_SCREENS, DIRECT_WORDS, DIRECT_IMPORT, CLIENT_SCREENS] },
  },
};
