import type { ClauseMap } from '../../lib/brief.ts';

/** CLAUSES of lifecycle and retention (lifecycle.e2e.ts, lifecycle.msp.e2e.ts, lifecycle.direct.e2e.ts), filled by its writer. Merged into CLAUSES by coverage.ts. */

const DISABLE = 'an admin-disabled person\'s row reads "Disabled by admin"';
const BACK = 'a person who is disabled and enabled again holds their access profile and their team as before';
/** On every tenant (lifecycle.e2e.ts): the disable confirmation's words and who disabled the person. */
const CONFIRM = 'the disable confirmation says sessions end and access is kept, and the person shows an admin disabled them';
const DISABLED_FIRST = 'deleting an active person disables them first, and delete stays locked until the word delete is typed';
const DELETED = 'typing delete removes the person, and nothing of them is left';
const FRESH = 'the email of a deleted person, invited again, is a new person';
const BULK = 'a bulk delete of five people, two of them still active, disables the active ones first, deletes all five, locked until delete is typed, and reports an outcome for each';
/** What BULK cannot establish. */
const BACKGROUND = 'open question for the brief\'s author: what must "deleted in the background" look like to the admin? A delete that holds the admin until it ends and one that runs on its own look the same once a short one has finished, so it is not checked; the confirmed delete of the five, two of them active, the order of disable and delete in the audit log, and each row\'s outcome are';
const GUARD_DISABLE = 'an owner of an active service account cannot be disabled, and is told which account';
const GUARD_DELETE = 'an owner of an active service account cannot be deleted, and is told which account';
const GUARD_BULK = 'an owner of an active service account is not disabled by a bulk disable, and their row says why';
const GUARD_BULK_DELETE = 'an owner of an active service account is not deleted by a bulk delete, and their row says why';
/** BEH-IAM-14's "by any path": the paths that remain after single and bulk disable and delete. */
/** The import and the offboarding paths of BEH-IAM-14's "by any path" (lifecycle.e2e.ts, service-accounts.msp.e2e.ts). */
const GUARD_CSV = 'an import row that would disable an owner of an active service account leaves them active';
const GUARD_OFFBOARD = 'offboarding a client does not leave a member switched off while the active service account they own stays active';
/** BEH-IAM-14's "by any path": the paths that remain after the console's, the import and the offboarding. */
const OTHER_PATHS = 'SCIM and LDAP need a directory the test can drive; the account end date (an owner whose end date passes is disabled as Expired, then deleted 30 days later) needs that date, and 30 more days, to pass. Offboarding is checked only for the breach (the member switched off while the bot stays active): open question for the brief\'s author whether an offboarding must be refused while a member owns an active service account, or switch the account off with them';
const EXPIRING = 'an assignment ending tomorrow, to a person or to a team, shows that it is expiring, and one ending far off or with no end date does not';
const SIX_NINETY = 'a team given an access profile for six days and a person given another for 90 days show those end dates';
/** sessions.e2e.ts: the disabled person has no session left, and their email does not get them back in. */
const OUT_SAME_DAY = 'a disabled person keeps no session and cannot sign in';
/** sessions.msp.e2e.ts */
const ADMIN_REACH = 'a person whose last way into a client an admin revokes no longer sees it, inside the session they already have';
/** client.msp.e2e.ts */
const CLIENT_GONE = 'a person whose only access profile over a client is revoked is no longer offered that client';
/** service-accounts.e2e.ts and service-accounts.msp.e2e.ts: the owner who leaves, disabled once the account is reassigned. */
const SA_STORY = 'the owner of a service account is disabled only after it is reassigned, and it keeps its keys and roles';
const SA_CLIENT_STORY = 'in a client organisation, its admin reassigns a leaver\'s service account only to another member of that client, it keeps its active key and roles, the new owner rotates its key, and the leaver is then disabled';
/** The direct tenant's versions of the brought-back group (lifecycle.direct.e2e.ts): a role given directly. */
const DIRECT_BACK = 'a person who is disabled and enabled again holds their role and their team as before';
const DIRECT_FIRST = 'deleting an active person with a role disables them first, and delete stays locked until the word delete is typed';
const DIRECT_DELETED = 'typing delete removes a person with a role, and nothing of them is left';
const DIRECT_FRESH = 'the email of a deleted person with a role, invited again, is a new person without that role';
/** The direct tenant's version of EXPIRING: a role given directly with an end date. */
const ROLE_EXPIRING = 'a role given until tomorrow shows that it is expiring';
const ACCOUNT_END = 'an account given an end date of tomorrow shows that it is expiring';
/** BEH-IAM-12's team and field switched off and on: one per tenant, and the MSP's field test (custom-fields.msp.e2e.ts). */
const TEAM_MSP = 'a team switched off and back on has its members and its access profile as before';
const TEAM_DIRECT = 'a team switched off and back on has its members and its role as before';
const FIELD_DIRECT = 'a user field switched off and back on has its settings and a person\'s value as before';
const FIELD_MSP = 'a client taken off a field gets its values back when added again, switching the field off and on keeps them, and deleting it needs delete and names the counts';
const SA_OFF_ON = 'switching a service account off and back on leaves it as it was';
const SA_DELETE = 'deleting a service account needs the typed word delete and is final';
/** BEH-IAM-14 (lifecycle.e2e.ts, service-accounts.e2e.ts) */
const OWNER_OFF = 'an owner whose service account is switched off can then be disabled and deleted';
const NEEDS_OWNER = 'a service account cannot be created without an owner';
const ACTIVE_OWNER = 'a new service account has an active person as its owner';
/** service-accounts.msp.e2e.ts and service-accounts.direct.e2e.ts: one version per tenant (the access an owner must hold). */
const ONLY_ACTIVE = 'a disabled person, an invited person who never signed in and a service account cannot become a service account\'s owner';

/** The lead-time notice of an end date (SIT-IAM-08 step 2: "a day before"). */
const DAY_BEFORE = 'the notice is due a day before the end, and the earliest end date the form takes is tomorrow at 23:59 ("Ends … 23:59"), so it is due at 23:59 today, beyond a nightly run: time must pass; its lead time is the organisation\'s policy (OM), and whether it is an email or in the console is an open question for the brief\'s author (Depends on: "Notifications: delivers the lead-time notice")';
/** Tickets and Approvals are other modules, with no tests in this suite yet. */
const OTHER_MODULES = 'needs open tickets and approvals assigned to a pool user, which belong to the Tickets and Approvals modules; this suite has no tests or data of theirs';

export const CLAUSES: ClauseMap = {
  'SIT-IAM-07': {
    'Michael Smith, Manual source of truth in the MSP organisation, hands in his notice.': { test: BACK },
    // the confirmation's words: CONFIRM; the row's "Disabled by admin": DISABLE (a known bug since 27 Nov 2026)
    'Natasha disables him. The confirm says his sessions end now and his teams and assignments are kept; his row then reads "Disabled by admin".': { tests: [CONFIRM, DISABLE] },
    'Tickets and Approvals move his open work under their own rules (Tickets, Approvals).': { gap: OTHER_MODULES },
    'Nothing deletes him automatically, because an admin disabled him. Six weeks later Natasha deletes him. She types `delete`, and his data is stripped: nothing of him is left in the console.': { tests: [DELETED, DISABLED_FIRST], gap: '"nothing deletes him automatically" and "six weeks later" need an admin-disabled person to stay untouched for six weeks: time must pass. "nothing of him is left in the console" is read on the Users list, the profile\'s holders, the team, the invitations, a sign-in and his kept session; open question for the brief\'s author: do records of who did what (SIT-IAM-15, BEH-IAM-24) count as "anything of him in the console"? Audit entries that name him are not read' },
    'If his email address is ever used again, that person starts fresh.': { test: FRESH },
    'Five more leavers, some still active, are selected on the Users list and deleted together. Active ones are disabled first and deleted in the background; each row has its own outcome.': { tests: [BULK], gap: BACKGROUND },
    'a leaver is out the same day, can be brought back intact if HR was wrong, and is removed for good when the admin decides.': { tests: [OUT_SAME_DAY, BACK, DELETED] },
    'enabling him again does not restore his teams and assignments': { test: BACK },
    'delete works without typing `delete`': { tests: [DISABLED_FIRST, BULK] },
    'anything of his survives a delete': { tests: [DELETED, FRESH], gap: 'open question for the brief\'s author: do records of who did what (SIT-IAM-15, BEH-IAM-24) count as "anything of his"? Audit entries that name him are not read' },
    'IAM itself reassigns his tickets': { gap: OTHER_MODULES },
  },
  'SIT-IAM-08': {
    'Natasha assigns the "Change Approval" profile to the Engineering team for six days, and "Client Onboarding Access" to Olivia for 90 days.': { test: SIX_NINETY },
    'While the end approaches, each row shows that it is expiring, and a day before, Natasha is told who loses what, and when.': { tests: [EXPIRING, ROLE_EXPIRING], gap: DAY_BEFORE },
    "At the end, Engineering's members lose the profile, and the row disappears. Where it was someone's only way into a client, that client's data drops out of what they can see at once, with no new sign-in.": { gap: `needs an assignment whose end date has passed: time must pass. The client dropping out at once, with no new sign-in, when someone's only way into it is revoked rather than lapsing, is checked by "${ADMIN_REACH}"; "${CLIENT_GONE}" checks it after a new sign-in` },
    'A week later a manager asks to extend it. It is gone, so Natasha assigns it again.': { gap: 'needs an assignment whose end date has passed a week ago' },
    'At Lighthouse, Pratik gives an external contractor an account end date of 15 December. At the end of that day the account is disabled and marked Expired, even if the scheduler runs late.': { tests: [ACCOUNT_END], gap: 'the end date given and the account ending at the end of that day, as the profile states it, are checked; the disable, the "Expired" mark and a late scheduler need the date to pass' },
    'The work runs over, so Pratik clears the date the next morning, and the contractor is back with his access intact. Had nobody cleared it, the account would have been deleted automatically 30 days after it expired.': { gap: 'needs an account already marked Expired (an end date that has passed), and 30 days more for the automatic delete' },
    'temporary access ends on time with nobody watching the clock, and the admin had a day\'s warning.': { gap: `needs an end date to pass with no admin present: time must pass; the day's warning: ${DAY_BEFORE}` },
    'access outlives its date': { gap: 'needs an end date that has passed' },
    'an expired assignment is still listed or can be extended': { gap: 'needs an assignment whose end date has passed' },
    'a person still sees a client they no longer reach': { tests: [CLIENT_GONE, ADMIN_REACH] },
    'an expired account is deleted before its 30 days or never': { gap: 'needs an account past its end date, watched for 30 days' },
    'the Tenant Owner can be given an end date': { test: 'the Tenant Owner cannot be given an end date' },
  },
  'SIT-IAM-09': {
    "Had AD removed Liam first, the LDAP run's disable would have been blocked the same way, and Marcus told. The platform remembers the blocked disable and completes it on the next run after the bot is reassigned, as long as LDAP still owns Liam. A SCIM removal is remembered and completed the same way.": { gap: 'needs an Active Directory with a collector, or an IdP that pushes SCIM, that the test can drive (IAM_SCIM_USER_EMAIL is a directory-managed person whose directory the test cannot change)' },
    'Liam is disabled or deleted while he owns an active bot, by any path': { tests: [GUARD_DISABLE, GUARD_DELETE, GUARD_BULK, GUARD_BULK_DELETE, GUARD_CSV, GUARD_OFFBOARD, SA_STORY, SA_CLIENT_STORY], gap: OTHER_PATHS },
    'a blocked directory disable is lost, or completes after the directory no longer owns him': { gap: 'needs an IdP or an Active Directory the test can drive, to remove a person who owns a service account' },
  },
  'SIT-IAM-14': {
    'On Monday Natasha enables James, and his teams and assignments are as they were.': { test: BACK },
    "within minutes no session of James's is alive, so nothing of his reaches any client, and he is back on Monday with nothing lost.": { tests: ['an admin ends every session of a person', 'a person ends all their own sessions and is signed out everywhere', OUT_SAME_DAY, 'a person who works in a client and ends all their own sessions reaches nothing of that client any more', BACK] },
  },
  'SIT-IAM-15': {
    'For Grace, who left, the record shows LDAP disabled her and when; for Daniel it shows an admin did.': {
      tests: [CONFIRM, 'a person of a client disabled there by an admin shows that an admin disabled them'],
      gap: 'for Daniel, the profile\'s "Disabled by" is read and compared in code with the admin\'s name, for a person of a client of the test\'s own disabled inside it (audit.msp.e2e.ts) and for a person of the tenant\'s own organisation (lifecycle.e2e.ts); Grace\'s record needs a person an LDAP directory has disabled (an Active Directory and its collector the test can drive). Open question for the brief\'s author: does "and when" apply to Daniel too ("for Daniel it shows an admin did")? The test reads who, not when',
    },
  },
  'BEH-IAM-12': {
    "Switching something off (a person, team, service account or field) is fully undone by switching it back on; deleting is final, needs the typed word `delete`, and strips the person's data so nothing is left, and a later person with the same email starts fresh once the old account is deleted; deleting an active person disables them first.": {
      tests: [BACK, DIRECT_BACK, TEAM_MSP, TEAM_DIRECT, SA_OFF_ON, FIELD_MSP, FIELD_DIRECT, DISABLED_FIRST, DIRECT_FIRST, DELETED, DIRECT_DELETED, FRESH, DIRECT_FRESH, SA_DELETE],
      gap: `switched off and on: a person with their access and their team, a team with its members and its access, a service account, and a field with a person's value and, on the direct tenant, its settings; "deleting is final" is read as the person no longer listed and the same email starting fresh with nothing of the old account; "nothing is left" is read in the Users list, the team, the invitations (each also read before the delete, with the person in them), a sign-in with their email, and (MSP) the holders of their access profile; a role's holders are not read on the direct tenant, where a role showed no list of holders (1 Dec 2026); a session the person had open before the delete is tried itself, and opens nothing`,
    },
  },
  'BEH-IAM-14': {
    "Every service account always has an active human owner in its own organisation; nobody who still owns an active service account can be disabled or deleted, by any path, until the admin has reassigned or disabled those accounts, and the admin is told which ones; a directory's disable blocked this way is remembered and completes itself once the accounts are resolved, as long as that directory still owns the person.": {
      tests: [NEEDS_OWNER, ACTIVE_OWNER, ONLY_ACTIVE, SA_CLIENT_STORY, GUARD_DISABLE, GUARD_DELETE, GUARD_BULK, GUARD_BULK_DELETE, GUARD_CSV, GUARD_OFFBOARD, SA_STORY, OWNER_OFF],
      gap: `"an active human owner": a disabled person, an invited one and a service account are tried as owner, at creation and on a change of owner (both tenants); "in its own organisation" is checked in a client of the test's own (MSP); the owner is stopped on a single and a bulk disable and delete, and told which account; an import row and an offboarding are tried; reassigned, then disabled, and the account switched off, then disabled and deleted. ${OTHER_PATHS}; the remembered directory disable needs an IdP or an Active Directory the test can drive`,
    },
  },
  'EX-IAM-12.1': {
    'the two active people are disabled first, all five are deleted in the background, and each row reports its own outcome.': { tests: [BULK], gap: BACKGROUND },
  },
};
