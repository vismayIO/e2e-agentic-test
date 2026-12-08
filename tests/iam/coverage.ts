import type { ClauseCover, ClauseMap } from '../../lib/brief.ts';
import { CLAUSES as ACCESS } from './clauses-access.ts';
import { CLAUSES as CLIENTS } from './clauses-clients.ts';
import { CLAUSES as FIELDS } from './clauses-fields.ts';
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
  // Directory / IdP driven: needs an IdP or AD that the test can drive (SCIM push, LDAP run, JIT on SSO). SIT-IAM-03,
  // SIT-IAM-06 and BEH-IAM-02 are tested in part on a client of the test's own: their reasons are per clause
  // (clauses-clients.ts).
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

  // SSO-only: Require SSO needs a live SSO connection (organisation brief BEH-IEI-04), so an IdP.
  'BEH-IAM-03': 'needs Require SSO on, which never goes on without a live SSO connection (organisation brief BEH-IEI-04), so an identity provider whose connection test passes; the emergency sign-in itself, with SSO not required, is tried by SIT-IAM-06\'s tests (emergency.msp.e2e.ts)',

  // MSP reach: the tests make their own client organisations (clients.ts); a pool user given a custom role over the
  // MSP owner organisation and one such client, with a grant that ends tomorrow, stands in for an admin with partial
  // reach (access.msp.e2e.ts, 'reach-admin').
  'BEH-IAM-16': 'partly: "invisible, not refused" is automated (access.msp.e2e.ts, client.msp.e2e.ts); "every assignment carries its organisation" needs an API or export that shows an assignment\'s organisation: no screen seen shows it (clauses-access.ts)',
  'EX-IAM-05.1': 'the When is the Engineering profile expiring while the engineer is working: an access-profile row\'s end date passing during a session, and the earliest end date the form takes is tomorrow ("Ends … 23:59"), so a day must pass inside the run; a client leaving the view of a person whose only way in is revoked, inside the session they are signed in to, is checked by BEH-IAM-05\'s "a person whose last way into a client an admin revokes no longer sees it, inside the session they already have" (sessions.msp.e2e.ts), which keep no second client ("Acme stays")',

  // Custom fields: "Create attribute" is disabled for the suite's admin (user_attribute.manage); custom-fields*.e2e.ts
  // give that permission to a test person until tomorrow, and on the MSP work with clients of their own, or (`alone`)
  // with fields for all clients that are deleted again within minutes.
  'SIT-IAM-13': 'partly: fields for clients of the test\'s own and for all clients are automated (custom-fields.msp.e2e.ts); not checked: the directory path (an LDAP run, an IdP\'s SCIM mapping), which needs an LDAP connection and an identity provider the test can drive',

  // Audit and signals.
  'BEH-IAM-24': 'partly: a role given, a role changed, a person\'s details and an allowed domain changed (both tenants), a bulk assignment, an import, two admins\' saves in turn and two overlapping saves by one admin are read in the audit log (audit*.e2e.ts, client.msp.e2e.ts); two different admins whose saves overlap need two people signed in at once; "if the event cannot be written, the change does not happen" needs the audit service made unavailable (EX-IAM-24.1)',
  'EX-IAM-24.1': 'needs the audit service to be made unavailable',
  'BEH-IAM-25': 'partly: an emergency sign-in reaching a person (the organisation\'s other listed admin, by email) is automated on both tenants (emergency.msp.e2e.ts, emergency.direct.e2e.ts); the rest needs other modules, a directory or answers from the brief\'s author (coverage.ts, OWN)',

  // Partly automated situations: the rest of the story needs time, directories or other modules.
  'SIT-IAM-08': 'partly: expiry indicators; access ending on the date needs time to pass',
  'SIT-IAM-09': 'partly: owner guard (console, import row, offboarding of the owner\'s client), reassignment (also in a client organisation of the test\'s own, where ownership does not move to another organisation), disabling after reassignment, and rotation; keys working needs a call to the platform API with a generated key; directory-blocked disables need SCIM or LDAP',
  'SIT-IAM-10': 'partly: every step is automated (provisioning*.e2e.ts, tenant-owner.e2e.ts); the disabled person\'s import is a known bug on the MSP tenant (clauses-provisioning.ts)',
  'SIT-IAM-11': 'partly: every step is automated (access*.e2e.ts, client.msp.e2e.ts); not checked: a scope over tickets (the Tickets module\'s permissions), two saves at the same moment (two browsers), and which session the "Beta sessions ended" of step 3 ends (an open question for the brief\'s author; the client leaving the view inside the session is checked); a role\'s holders and replacing a held role on delete are known bugs on the MSP tenant (clauses-access.ts)',
  'SIT-IAM-14': 'partly: sessions ended by the person, by an admin and by a disable (each tried again in the browser that held it, the one that worked in a client included), the notice to the person, a new sign-in after the sessions ended, the enable, and the fresh code of a Tier 3 action are automated (sessions*.e2e.ts, lifecycle.msp.e2e.ts); not checked: that no session of his exists in a client organisation (no screen shows a session\'s organisation: an API would), and the IdP sign-in and password reset (an identity provider the test can drive)',
  'EX-IAM-15.1': 'needs an assignment whose end date has already passed',
  'EX-IAM-07.2': 'needs months to pass (an admin-disabled person stays disabled) and 30 days after an account end date',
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
/** audit.msp.e2e.ts: SIT-IAM-15 in a client of the test's own. */
const AUDITOR = 'an auditor is invited into a client with a role that only views people and access, and an account end date 30 days out';
const HOLDERS = 'a role\'s holders, given it directly and through a team, are all listed on the role, and each person\'s Roles tab says how they hold it';
const HISTORY = 'a role given and then revoked in a client are each in its audit log once, with who, whom and when';
const SERVING = 'the MSP people who can act in a client are on its serving operators view, none missing, and not in its user list';

/** BEH-IAM-17: no-assignment.e2e.ts, access.msp.e2e.ts and access.direct.e2e.ts. */
const NO_ASSIGNMENT = 'a person with no assignment finds no way to invite people, or to create roles, service accounts or access profiles';
const ADDS_UP_MSP = 'a second access profile with a narrower role takes nothing away from what the first one gives';
const ADDS_UP_DIRECT = 'a second role that is narrower takes nothing away from what the first one gives';
const TWO_ROUTES = 'revoking a person\'s direct row of a role they also hold through a team tells the admin the role remains through the team, and the person keeps their access';
/** BEH-IAM-24: audit.direct.e2e.ts, audit.msp.e2e.ts (audit-log.ts) and client.msp.e2e.ts. */
const AUDIT_CHANGE_DIRECT = 'a role given and a role changed each write one audit entry naming who did it, with the before and the after';
const AUDIT_CHANGE_MSP = 'a role given and a role changed in a client each write one audit entry naming who did it, with the before and the after';
const AUDIT_BULK_DIRECT = 'a role given to two people together writes one audit entry with the count';
const AUDIT_BULK_MSP = 'a role given to two people of a client together writes one audit entry with the count';
const AUDIT_IMPORT_DIRECT = 'an import of three people writes one audit entry per row, all under the import\'s job';
const AUDIT_IMPORT_MSP = 'an import of three people into a client writes one audit entry per row, all under the import\'s job';
const AUDIT_OVERLAP_DIRECT = 'two saves of the same role that overlap: the last save wins whole, and both saves are audited';
const AUDIT_OVERLAP_MSP = 'two saves of the same role in a client that overlap: the last save wins whole, and both saves are audited';
const AUDIT_TWO_SAVES = 'two admins who save the same role in turn: the last save wins whole, and both saves are audited';
const CLIENT_ROLE_EDIT = 'an MSP admin and a client\'s own admin edit one client role in turn: the last save wins, and both edits are audited';
const AUDIT_DETAILS_DIRECT = 'a person\'s details changed twice and an allowed domain added and removed each write one audit entry naming who did it, with the before and the after';
const AUDIT_DETAILS_MSP = 'a person\'s details changed twice and an allowed domain added and removed in a client each write one audit entry naming who did it, with the before and the after';
/** BEH-IAM-25: emergency.msp.e2e.ts and emergency.direct.e2e.ts. */
const EMERGENCY_ALERT = 'each listed member signs in through the emergency sign-in with a code and enters the client, each use is audited, and the client\'s other admin is alerted';
const EMERGENCY_ALERT_DIRECT = 'a listed member signs in through the emergency sign-in with a code, the use is audited, and the organization\'s other listed admin is alerted';

const OWN: ClauseMap = {
  'BEH-IAM-17': {
    'Access only adds up: no assignment ever narrows another, and a person with no assignment can do only what everyone in the organisation can.': {
      tests: [NO_ASSIGNMENT, ADDS_UP_MSP, ADDS_UP_DIRECT, TWO_ROUTES],
      gap: 'what everyone in the organisation may do is not listed by the brief; "a person with no assignment can do only what everyone can" is checked for what the brief says needs a permission: inviting people (SIT-IAM-01) and building roles, service accounts and (MSP) access profiles ("An admin with the permission to …"), each page opened by its address whether or not the navigation offers it',
    },
  },
  'BEH-IAM-24': {
    'Every change to identity, access or sign-in writes an audit event naming who or what made it, with before and after; an import writes one event per row grouped by its job, a bulk assignment one event with a count; when two admins save the same record, the last save wins, nothing is left half-changed, and both saves are audited; if the event cannot be written, the change does not happen.': {
      tests: [AUDIT_CHANGE_DIRECT, AUDIT_CHANGE_MSP, AUDIT_DETAILS_DIRECT, AUDIT_DETAILS_MSP, AUDIT_BULK_DIRECT, AUDIT_BULK_MSP, AUDIT_IMPORT_DIRECT, AUDIT_IMPORT_MSP, AUDIT_TWO_SAVES, CLIENT_ROLE_EDIT, AUDIT_OVERLAP_DIRECT, AUDIT_OVERLAP_MSP],
      gap: '"every change to identity, access or sign-in" is read for access (a role given and changed), identity (a person\'s phone number set, then changed) and sign-in (an allowed domain added, then removed) on both tenants, each with its before and after, the bulk assignment\'s and each import row\'s included; "the last save wins, nothing is left half-changed, and both saves are audited" is read on saves that each change a role\'s name and description, by two admins in turn and, overlapping (an edit opened before another save and saved after it), by the admin in two tabs, on both tenants. Not checked: two different admins whose saves overlap need two people signed in at once, and this runner\'s tabs (browser.newTab) share one browser context, its cookies and storage, so one sign-in holds for every tab; "if the event cannot be written, the change does not happen" needs the audit service made unavailable (EX-IAM-24.1)',
    },
  },
  'BEH-IAM-25': {
    'Nothing automatic happens silently: every lifecycle change reaches the other modules as a signal that IAM never acts on for them, and a change nobody clicked (an ownership switch, a refused attempt on the Tenant Owner, a directory disable blocked by a service-account owner, an emergency sign-in) reaches a person, not only the log.': {
      tests: [EMERGENCY_ALERT, EMERGENCY_ALERT_DIRECT],
      gap: 'an emergency sign-in reaching a person is read, on both tenants, as an email to the organisation\'s other listed admin (open question for the brief\'s author: the brief says only "Acme\'s admins are alerted", not how, nor which admins). Not checked: the signals to the other modules need those modules (Tickets, Approvals …) to observe what they receive; a directory disable blocked by a service-account owner needs an IdP or an Active Directory the test can drive; a refused attempt on the Tenant Owner that nobody clicked is the IdP\'s removal of the owner (SIT-IAM-04 step 5: "It is refused, the refusal is audited, and an admin is told"), which needs an IdP that pushes a SCIM removal on demand (the console\'s own attempts are clicked by the admin, who is told on the spot: tenant-owner.e2e.ts); an ownership switch is the Tenant Owner\'s transfer in Tenant Management (another module), and which switch "nobody clicked" is, is an open question for the brief\'s author',
    },
  },
  // SIT-IAM-15 is told at a client of the MSP (CFG-IAM-E): audit.msp.e2e.ts, in clients of the test's own; Daniel's
  // record is in clauses-lifecycle.ts.
  'SIT-IAM-15': {
    "Acme Healthcare's annual HIPAA audit starts. Marcus invites the auditor with a role that can view people and access but change nothing, and an account end date 30 days out.": { test: AUDITOR },
    "The auditor asks who can open patient records today. Marcus opens the role that carries that permission and its list of holders, and each person's Roles tab, which shows whether a role is held directly or through a team.": { test: HOLDERS },
    'The auditor asks who had access on 1 July. That answer comes from the audit history of assignments (Audit).': {
      test: HISTORY,
      gap: '"on 1 July": the calendar day 1 July cannot be reproduced in a run (a change made on that day needs time to pass); the test\'s own day stands for it, and code reads from each entry\'s time that the grant and the revoke fall within the test, on that day, the grant first',
    },
    'The auditor asks which MSP people can act in Acme. Marcus finds them on the organisation\'s serving operators view, not in his user list (OM).': { test: SERVING },
    "On day 31 the auditor's account disables itself, and 30 days later it is deleted.": { gap: 'needs 31 days, then 30 more, to pass' },
    'every question has one place that answers it, and no person with access is missing from the answer.': {
      tests: [HOLDERS, HISTORY, SERVING],
      gap: 'the calendar day 1 July cannot be reproduced; the test\'s own day stands for it',
    },
    "a role's holder list misses someone": { test: HOLDERS },
    'an assignment lacks who gave it and when': { tests: ['an assignment shows who gave it and when', HISTORY] },
    'a past change cannot be found in the audit history': {
      test: HISTORY,
      gap: 'a change older than the run needs time beyond a night to pass; a change made minutes earlier in the same test, found in the client\'s whole audit log, stands for it',
    },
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
  'clauses-clients.ts': CLIENTS,
  'clauses-fields.ts': FIELDS,
  'clauses-service-accounts.ts': SERVICE_ACCOUNTS,
  'coverage.ts': OWN,
});
