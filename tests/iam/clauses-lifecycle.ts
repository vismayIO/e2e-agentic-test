import type { ClauseMap } from '../../lib/brief.ts';

/** CLAUSES of lifecycle and retention (lifecycle.e2e.ts), filled by its writer. Merged into CLAUSES by coverage.ts. */

const DISABLE = 'an admin-disabled person\'s row reads "Disabled by admin"';
const BACK = 'a person who is disabled and enabled again holds their access profile as before';
const DISABLED_FIRST = 'deleting an active person disables them first, and delete stays locked until the word delete is typed';
const DELETED = 'typing delete removes the person, and nothing of them is left';
const FRESH = 'the email of a deleted person, invited again, is a new person';
const BULK = 'a bulk delete with an active person reports an outcome for each person and deletes both';
const GUARD_DISABLE = 'an owner of an active service account cannot be disabled, and is told which account';
const GUARD_DELETE = 'an owner of an active service account cannot be deleted, and is told which account';
const GUARD_BULK = 'an owner of an active service account is not disabled by a bulk disable, and their row says why';
const GUARD_BULK_DELETE = 'an owner of an active service account is not deleted by a bulk delete, and their row says why';
/** BEH-IAM-14's "by any path": the paths that remain after single and bulk disable and delete. */
const OTHER_PATHS = 'CSV is not a path: the brief\'s import (Points to note: "A CSV import is upload, map columns, then a job", "it never removes access") invites and updates people and has no way to disable or delete one; SCIM and LDAP need a directory the test can drive';
const EXPIRING = 'an assignment ending tomorrow shows that it is expiring';
const ACCOUNT_END = 'an account given an end date of tomorrow shows that it is expiring';

const TEAMS = 'needs a team the test may change; teams cannot be created on demand and IAM_TEAM is read-only';
const BULK_FIRST = `"disabled first" in a bulk delete is not checked: the confirmation says only "Each member is removed from the organization with their assignments and sessions. This can't be undone." (27 Nov 2026), and after the press the dialog stays over the Users list (the known bug), so the active person's status cannot be read while the delete runs`;
/** Sees a client's data: the suite has one admin who reaches everything, and pool users who are never signed in as admins. */
const CLIENT_VIEW = 'needs a second admin, signed in, who reaches a client organisation only through an access profile';
/** Tickets and Approvals are other modules, with no tests in this suite yet. */
const OTHER_MODULES = 'needs open tickets and approvals assigned to a pool user, which belong to the Tickets and Approvals modules; this suite has no tests or data of theirs';

export const CLAUSES: ClauseMap = {
  'SIT-IAM-07': {
    'Michael Smith, Manual source of truth in the MSP organisation, hands in his notice.': { test: BACK },
    'Natasha disables him. The confirm says his sessions end now and his teams and assignments are kept; his row then reads "Disabled by admin".': { gap: `the confirmation's words are checked by "${BACK}"; the row's "Disabled by admin" by "${DISABLE}", a known bug since 27 Nov 2026 (the row reads "Inactive" and nothing about who disabled them)` },
    'Tickets and Approvals move his open work under their own rules (Tickets, Approvals).': { gap: OTHER_MODULES },
    'Nothing deletes him automatically, because an admin disabled him. Six weeks later Natasha deletes him. She types `delete`, and his data is stripped: nothing of him is left in the console.': { gap: `the typed delete and nothing left (the Users list, the access profile he held) are checked by "${DELETED}"; "nothing deletes him automatically" needs an admin-disabled person to stay untouched for six weeks` },
    'If his email address is ever used again, that person starts fresh.': { test: FRESH },
    'Five more leavers, some still active, are selected on the Users list and deleted together. Active ones are disabled first and deleted in the background; each row has its own outcome.': { gap: `two people, one still active, selected and deleted together with an outcome per row: "${BULK}" (a known bug since 27 Nov 2026); ${BULK_FIRST}` },
    'a leaver is out the same day, can be brought back intact if HR was wrong, and is removed for good when the admin decides.': { gap: `out the same day: "${DISABLE}"; brought back intact (assignments): "${BACK}", teams ${TEAMS}; removed for good: "${DELETED}"` },
    'enabling him again does not restore his teams and assignments': { gap: `assignments are checked by "${BACK}"; teams ${TEAMS}` },
    'delete works without typing `delete`': { test: DISABLED_FIRST },
    'anything of his survives a delete': { gap: `"${DELETED}" checks the Users list and the holders of the access profile he held, and "${FRESH}" that the same email does not get that profile back; "Invitations & imports" is not checked: it lists every run's invitations, and reading it in part needs a search no trace has shown; his sessions are not checked: the suite reads a person's sessions on their profile's Sessions tab, and after the delete there is no profile to open` },
    'IAM itself reassigns his tickets': { gap: OTHER_MODULES },
  },
  'SIT-IAM-08': {
    'Natasha assigns the "Change Approval" profile to the Engineering team for six days, and "Client Onboarding Access" to Olivia for 90 days.': { gap: `an assignment to a person with an end date is made in "${EXPIRING}"; a team holder ${TEAMS}` },
    'While the end approaches, each row shows that it is expiring, and a day before, Natasha is told who loses what, and when.': { gap: `a person's row showing it is expiring is checked by "${EXPIRING}"; the notice a day before needs a day to pass and a reader of notice emails (lib/mailosaur.ts reads only sign-in codes)` },
    "At the end, Engineering's members lose the profile, and the row disappears. Where it was someone's only way into a client, that client's data drops out of what they can see at once, with no new sign-in.": { gap: `needs an assignment whose end date has passed, a team (${TEAMS}), and ${CLIENT_VIEW}` },
    'A week later a manager asks to extend it. It is gone, so Natasha assigns it again.': { gap: 'needs an assignment whose end date has passed a week ago' },
    'At Lighthouse, Pratik gives an external contractor an account end date of 15 December. At the end of that day the account is disabled and marked Expired, even if the scheduler runs late.': { gap: `giving an account an end date is checked by "${ACCOUNT_END}"; the disable and "Expired" at the end of that day need the date to pass` },
    'The work runs over, so Pratik clears the date the next morning, and the contractor is back with his access intact. Had nobody cleared it, the account would have been deleted automatically 30 days after it expired.': { gap: 'needs an account already marked Expired (an end date that has passed), and 30 days more for the automatic delete' },
    'temporary access ends on time with nobody watching the clock, and the admin had a day\'s warning.': { gap: 'needs an end date to pass with no admin present, and a reader of notice emails (lib/mailosaur.ts reads only sign-in codes)' },
    'access outlives its date': { gap: 'needs an end date that has passed' },
    'an expired assignment is still listed or can be extended': { gap: 'needs an assignment whose end date has passed' },
    'a person still sees a client they no longer reach': { gap: CLIENT_VIEW },
    'an expired account is deleted before its 30 days or never': { gap: 'needs an account past its end date, watched for 30 days' },
    'the Tenant Owner can be given an end date': { gap: 'needs a tenant whose Tenant Owner is a disposable test account: the Tenant Owner of the shared tenant is never changed, and no variable names them' },
  },
  'SIT-IAM-09': {
    "Had AD removed Liam first, the LDAP run's disable would have been blocked the same way, and Marcus told. The platform remembers the blocked disable and completes it on the next run after the bot is reassigned, as long as LDAP still owns Liam. A SCIM removal is remembered and completed the same way.": { gap: 'needs an Active Directory with a collector, or an IdP that pushes SCIM, that the test can drive (IAM_SCIM_USER_EMAIL is a directory-managed person whose directory the test cannot change)' },
    'Liam is disabled or deleted while he owns an active bot, by any path': { gap: `single disable, single delete, bulk disable and bulk delete are checked by "${GUARD_DISABLE}", "${GUARD_DELETE}", "${GUARD_BULK}" and "${GUARD_BULK_DELETE}"; ${OTHER_PATHS}` },
    'a blocked directory disable is lost, or completes after the directory no longer owns him': { gap: 'needs an IdP or an Active Directory the test can drive, to remove a person who owns a service account' },
  },
  'SIT-IAM-14': {
    'On Monday Natasha enables James, and his teams and assignments are as they were.': { gap: `the enable and the assignments as they were are checked by "${BACK}"; teams ${TEAMS}` },
    "within minutes no session of James's is alive, so nothing of his reaches any client, and he is back on Monday with nothing lost.": { gap: `no session alive: sessions.e2e.ts ("an admin ends every session of a person", "a person ends all their own sessions and is signed out everywhere"); back with nothing lost (assignments): "${BACK}", teams ${TEAMS}; reaching no client ${CLIENT_VIEW}` },
  },
  'SIT-IAM-15': {
    'For Grace, who left, the record shows LDAP disabled her and when; for Daniel it shows an admin did.': { gap: `"it shows an admin did" is checked by "${BACK}"; Grace's record needs a person an LDAP directory has disabled (IAM_SCIM_USER_EMAIL is directory-managed but active, and the test cannot drive its directory)` },
  },
  'BEH-IAM-12': {
    "Switching something off (a person, team, service account or field) is fully undone by switching it back on; deleting is final, needs the typed word `delete`, and strips the person's data so nothing is left, and a later person with the same email starts fresh once the old account is deleted; deleting an active person disables them first.": { gap: `for a person: switched back on with their assignments, "${BACK}"; the typed word and disabled first, "${DISABLED_FIRST}"; nothing left, "${DELETED}"; the same email fresh, "${FRESH}". a service account switched off and on: service-accounts.e2e.ts, "switching a service account off and back on leaves it as it was". Not checked: teams (${TEAMS}), switching a team off (same reason), and a field ("Create attribute" is disabled for the test admin, who lacks user_attribute.manage)` },
  },
  'BEH-IAM-14': {
    "Every service account always has an active human owner in its own organisation; nobody who still owns an active service account can be disabled or deleted, by any path, until the admin has reassigned or disabled those accounts, and the admin is told which ones; a directory's disable blocked this way is remembered and completes itself once the accounts are resolved, as long as that directory still owns the person.": { gap: `an owner is required and active: service-accounts.e2e.ts, "a service account cannot be created without an owner" and "a new service account has an active person as its owner"; the owner cannot be disabled or deleted and is told which accounts: single disable and single delete by "${GUARD_DISABLE}" and "${GUARD_DELETE}", bulk disable and bulk delete by "${GUARD_BULK}" and "${GUARD_BULK_DELETE}"; ${OTHER_PATHS}; the remembered directory disable needs a directory the test can drive` },
  },
  'EX-IAM-12.1': {
    'the two active people are disabled first, all five are deleted in the background, and each row reports its own outcome.': { gap: `deleting together, an outcome per row and both deleted: "${BULK}" (a known bug since 27 Nov 2026), with two people of whom one is active; ${BULK_FIRST}` },
  },
};
