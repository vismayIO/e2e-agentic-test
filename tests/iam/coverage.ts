import type { ClauseCover, ClauseMap } from '../../lib/brief.ts';
import { CLAUSES as ACCESS } from './clauses-access.ts';
import { CLAUSES as LIFECYCLE } from './clauses-lifecycle.ts';
import { CLAUSES as PROVISIONING } from './clauses-provisioning.ts';
import { CLAUSES as SERVICE_ACCOUNTS } from './clauses-service-accounts.ts';
import { CLAUSES as SESSIONS } from './clauses-sessions.ts';
import type { Tenant } from '../../lib/tenant.ts';

/**
 * The tenant each configuration of the brief (part 5, "org type") is on (lib/tenant.ts). A client of an MSP lives in
 * the MSP's tenant. `npm run verify` uses it to check that a situation's tests run only where that situation is.
 */
export const TENANT_OF: Readonly<Record<string, Tenant>> = {
  'CFG-IAM-A': 'direct', // direct customer, day one
  'CFG-IAM-B': 'direct', // direct customer with SCIM
  'CFG-IAM-C': 'msp', // MSP organisation
  'CFG-IAM-D': 'msp', // MSP client on SSO with JIT
  'CFG-IAM-E': 'msp', // MSP client on LDAP
  'CFG-IAM-F': 'msp', // MSP client, SSO-only
};

/**
 * Brief ids (docs/iam/acceptance-brief.md) the IAM suite does not automate, or only partly, and why.
 * `npm run verify` fails if a brief id has neither a tagged test nor an entry here.
 * Keep each reason concrete: what is missing (data, permission, infrastructure) — not "hard to test".
 */
export const GAPS: Readonly<Record<string, string>> = {
  // Directory / IdP driven: needs an IdP or AD that the test can drive (SCIM push, LDAP run, JIT on SSO).
  'SIT-IAM-03': 'needs a client organization with its own SSO connection (JIT) and an IdP the test can drive',
  'SIT-IAM-04': 'needs an IdP that pushes SCIM deactivations on demand',
  'SIT-IAM-05': 'needs an Active Directory + collector the test can change',
  'BEH-IAM-07': 'directory-driven disable + 30-day auto-delete need an IdP push and time to pass',
  'BEH-IAM-08': 'needs SSO sign-ins / sync runs to prove a directory never sets access',
  'EX-IAM-06.1': 'only the move-to-Manual warning is automated; the IdP deactivation after it needs SCIM',
  'EX-IAM-07.1': 'needs an IdP to deactivate a SCIM-owned person and 30 days to pass',
  'EX-IAM-08.1': 'needs a JIT-created account and a changed IdP profile',
  'EX-IAM-09.1': 'needs an LDAP run carrying a recycled address with a new directory ID',
  'EX-IAM-14.1': 'only the single-disable guard is automated; the SCIM/LDAP-blocked disable needs a directory',
  'EX-IAM-14.2': 'needs a SCIM-owned owner and an IdP deactivation',

  // SSO-only: turning it on would lock every email-code user (and the next run's OTP login) out of the shared tenant.
  'SIT-IAM-06': 'needs an organisation of its own where Require SSO can be turned on without locking out other users',
  'BEH-IAM-03': 'needs an organisation of its own where Require SSO can be turned on without locking out other users',

  // MSP reach: client org "acme" exists. A pool user given a custom role over the MSP owner organisation only, with
  // a grant that ends tomorrow, stands in for an admin with partial reach (access.e2e.ts, 'reach-admin'). What is
  // left needs a member of a client organisation who signs in, or more admins limited to other organisations.
  'SIT-IAM-02': 'partly: profile → team/member is automated; per-client reach is checked in part by "an admin who reaches one organisation sees and is offered only the access profiles inside it" (one admin limited to the MSP owner organisation); other reach combinations need more such admins',
  'BEH-IAM-02': 'needs a member of client organisation acme who signs in through acme\'s sign-in link (not seen in any trace), to prove a sign-in never opens another organisation',
  'BEH-IAM-16': 'partly: "invisible, not refused" is checked by "an admin who reaches one organisation sees and is offered only the access profiles inside it"; "every assignment carries its organisation" needs a screen or export that shows an assignment\'s organisation',
  'BEH-IAM-18': 'partly: checked by "an admin who reaches one organisation sees and is offered only the access profiles inside it" for one admin limited to the MSP owner organisation and one profile naming acme; more reach combinations need more such admins',
  'EX-IAM-02.1': 'needs a second admin who reaches client org acme only through an access profile, signed in',
  'EX-IAM-05.1': 'needs a person signed in, reaching a client through an access profile, while an admin takes that reach away: two people signed in at once, and a test drives one browser',
  'EX-IAM-18.1': 'partly: checked by "an admin who reaches one organisation sees and is offered only the access profiles inside it" for one admin limited to the MSP owner organisation and one profile naming acme; more reach combinations need more such admins',

  // Custom fields: "Create attribute" is disabled for the test admin (user_attribute.manage), so no tests exist yet.
  'SIT-IAM-13': 'needs an admin allowed to create attributes (user_attribute.manage): Create attribute is disabled for the test admin; fields pushed to clients also need a member of client organisation acme to see them',
  'BEH-IAM-27': 'needs an admin allowed to create attributes (user_attribute.manage): Create attribute is disabled for the test admin',
  'BEH-IAM-28': 'needs an admin allowed to create attributes (Create attribute is disabled for the test admin) and a member of client organisation acme to see a pushed field',
  'EX-IAM-27.1': 'needs an admin allowed to create attributes (user_attribute.manage): Create attribute is disabled for the test admin',

  // Tenant Owner: the guards are not automated. The block messages were never observed (no owner account to
  // look at), and the only way to exercise them is on the tenant's real Tenant Owner — a broken guard would
  // disable or rename that person. Automate with a dedicated test tenant whose owner is disposable.
  'BEH-IAM-13': 'Tenant Owner guards (disable, delete, bulk, import) need a tenant whose Tenant Owner is a disposable test account',
  'EX-IAM-13.1': 'needs a tenant whose Tenant Owner is a disposable test account (bulk action including the owner)',

  // Not observable from the console UI.
  'BEH-IAM-04': 'needs a Tier 3 action (one that asks for a fresh email code): none was found on the IAM pages; deleting asks for the typed word, Tier 2',
  'EX-IAM-04.1': 'needs a Tier 3 action (one that asks for a fresh email code): none was found on the IAM pages',
  'BEH-IAM-24': 'needs the audit log: the console shows no audit events',
  'EX-IAM-24.1': 'needs the audit service to be made unavailable',
  'BEH-IAM-25': 'needs a view of the signals other modules receive, and a reader for notice emails (lib/mailosaur.ts reads only sign-in codes)',
  'SIT-IAM-15': 'partly: who-disabled and who gave an assignment and when are automated; role holders is a known bug; audit history by date is not in the UI',

  // Partly automated situations: the rest of the story needs time, directories or other modules.
  'SIT-IAM-01': 'partly: Tenant Owner guards need a disposable Tenant Owner, and invitation expiry needs time to pass',
  'SIT-IAM-07': 'partly: the disable\'s confirm, enable and delete are automated; the "Disabled by admin" row and the bulk delete are known bugs; reassignment of open work belongs to Tickets/Approvals',
  'SIT-IAM-08': 'partly: expiry indicators; access ending on the date needs time to pass',
  'SIT-IAM-09': 'partly: owner guard, reassignment, disabling after reassignment, and rotation; keys working needs a call to the platform API with a generated key; directory-blocked disables need SCIM or LDAP; ownership in another organisation needs a member of client organisation acme who could be offered as owner',
  'SIT-IAM-10': 'partly: counts, the results file, re-upload, name joining, the sample CSV and profiles added are automated; the role column and team gate need a second admin with limited permissions, and the rest needs time to pass and Organization Management',
  'EX-IAM-10.1': 'partly: no role column is automated; a disabled person updated and still disabled is a known bug; the role column for an admin without the permission needs a second, limited admin',
  'SIT-IAM-11': 'partly: access-profile edits (acme added and removed), a role\'s permission change, the counts before a role is deleted ("deleting a role shows how many people and service accounts it reaches") and one admin limited to the MSP owner organisation are automated; a role\'s holders and replacing a held role on delete are known bugs; other reach combinations need more admins limited to other organisations',
  'SIT-IAM-14': 'partly: ending sessions; IdP password reset is outside the platform',
  'SIT-IAM-16': 'partly: service-account reassignment; Tenant Owner guards need a disposable owner, and ownership transfer is a Tenant Management flow',
  'BEH-IAM-15': 'partly: expiring indicators and Invited rows; access ending on its date needs time to pass',
  'EX-IAM-15.1': 'needs an assignment whose end date has already passed',
  'BEH-IAM-17': 'partly: a person with no assignment finding no way to invite people is automated; "no assignment ever narrows another" needs a team the test may add a pool user to',
  'EX-IAM-17.1': 'needs a person holding one role both directly and through a team: a team the test may add a pool user to (the suite creates no teams, and IAM_TEAM names a real team)',
  'EX-IAM-07.2': 'needs months to pass (an admin-disabled person stays disabled) and 30 days after an account end date',
  'EX-IAM-19.1': 'needs a client organisation onboarded during the run (Organization Management); only BEH-IAM-19\'s "and says so" is checked, by "a profile over \"All organisations\" says it includes organisations onboarded later"',
};

/**
 * Every clause of the brief (`node lib/brief.ts iam`), quoted word for word → the title of the test that checks
 * it, or why no test can. A clause that a test checks only in part has a reason: it names the test, what that
 * test establishes and what is missing for the rest.
 *
 * Each area keeps its own clauses in clauses-<area>.ts, so that the writers of different areas do not edit one
 * file. Entries that belong to no area go in `OWN`. A clause mapped in two places is an error, not a choice:
 * the merge throws, naming the item, the clause and both files, and `npm test` fails.
 */
const OWN: ClauseMap = {
  'BEH-IAM-17': {
    'Access only adds up: no assignment ever narrows another, and a person with no assignment can do only what everyone in the organisation can.': { gap: '"a person with no assignment can do only what everyone in the organisation can" is checked, for inviting people, by "a person with no assignment finds no way to invite people"; "no assignment ever narrows another" needs a person holding one role both directly and through a team: a team the test may add a pool user to (the suite creates no teams, and IAM_TEAM names a real team)' },
  },
  // SIT-IAM-15 has no file of its own: its story spans roles (access), the account end date (lifecycle) and the audit.
  'SIT-IAM-15': {
    "Acme Healthcare's annual HIPAA audit starts. Marcus invites the auditor with a role that can view people and access but change nothing, and an account end date 30 days out.": { gap: 'an account end date itself is checked by "an account given an end date of tomorrow shows that it is expiring"; inviting with a view-only role needs a role on this tenant that can view people and access and change nothing, and the end date 30 days out needs that time to pass' },
    "The auditor asks who can open patient records today. Marcus opens the role that carries that permission and its list of holders, and each person's Roles tab, which shows whether a role is held directly or through a team.": { gap: 'a role\'s list of holders is what "a role\'s holders are shown read-only on the role" checks, and that test is a known bug, so it does not establish this; each person\'s Roles tab is not used in the MSP organisation, where people hold access profiles: there, held directly or through a team is shown on a person\'s Access profiles tab, checked by "a team\'s access profile shows read-only on a member\'s Access profiles tab"' },
    'The auditor asks who had access on 1 July. That answer comes from the audit history of assignments (Audit).': { gap: 'the audit history of assignments is not shown in the console' },
    'The auditor asks which MSP people can act in Acme. Marcus finds them on the organisation\'s serving operators view, not in his user list (OM).': { gap: 'the serving operators view belongs to Organization Management, not to the IAM pages' },
    "On day 31 the auditor's account disables itself, and 30 days later it is deleted.": { gap: 'needs 31 days, then 30 more, to pass' },
    'every question has one place that answers it, and no person with access is missing from the answer.': { gap: 'needs the audit history in the console (for the 1 July question) and the serving operators view of Organization Management (for the MSP people), and a role\'s list of holders that passes "a role\'s holders are shown read-only on the role", now a known bug' },
    "a role's holder list misses someone": { gap: 'needs a role\'s list of holders that shows people holding it through a team as well as directly: "a role\'s holders are shown read-only on the role" is a known bug, and a holder through a team needs an existing team (IAM_TEAM) the test may give the role to' },
    'an assignment lacks who gave it and when': { test: 'an assignment shows who gave it and when' },
    'a past change cannot be found in the audit history': { gap: 'the audit history is not shown in the console' },
    "the auditor's account outlives its date": { gap: 'needs an account end date to pass' },
  },
};

/** Merges per item id; throws when two sources map the same clause of the same item. */
export function mergeClauses(sources: Readonly<Record<string, ClauseMap>>): ClauseMap {
  const merged: Record<string, Record<string, ClauseCover>> = {};
  const from = new Map<string, string>();
  for (const [file, map] of Object.entries(sources)) {
    for (const [id, clauses] of Object.entries(map)) {
      for (const [clause, cover] of Object.entries(clauses)) {
        const key = `${id}\n${clause}`;
        const earlier = from.get(key);
        if (earlier) throw new Error(`CLAUSES: ${id}, "${clause}" is mapped in both ${earlier} and ${file}`);
        from.set(key, file);
        (merged[id] ??= {})[clause] = cover;
      }
    }
  }
  return merged;
}

export const CLAUSES: ClauseMap = mergeClauses({
  'clauses-sessions.ts': SESSIONS,
  'clauses-provisioning.ts': PROVISIONING,
  'clauses-lifecycle.ts': LIFECYCLE,
  'clauses-access.ts': ACCESS,
  'clauses-service-accounts.ts': SERVICE_ACCOUNTS,
  'coverage.ts': OWN,
});
