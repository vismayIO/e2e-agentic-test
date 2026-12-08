import type { ClauseMap } from '../../lib/brief.ts';

/**
 * CLAUSES of provisioning (provisioning.e2e.ts): every clause quoted from `node lib/brief.ts iam` → the title of the
 * test that checks it, or why no test can. Merged into CLAUSES by coverage.ts.
 * Not here: BEH-IAM-15 (its one clause is in clauses-sessions.ts) and the SIT-IAM-01 clauses about signing in and the
 * Tenant Owner (clauses-sessions.ts). SIT-IAM-01 step 6 and its "Success looks like" are tested in provisioning.direct.e2e.ts.
 */
const KEPT = 'an import adds the profile in the file to the ones the person holds and removes none';
/** The direct tenant's versions (provisioning.direct.e2e.ts), with a role column. */
const DIRECT_KEPT = 'an import adds the role in the file to the role the person already holds and removes none';
const DIRECT_DISABLED = 'an import updates an existing person with a role in the file, who stays disabled';
const DISABLED = 'an import updates an existing person, who stays disabled and gains the profile in the file';
/** SIT-IAM-01 step 6, on the direct tenant (CFG-IAM-A): provisioning.direct.e2e.ts. */
const DEPUTY = 'a person given a role that lets them invite and manage people invites the rest of the team';
/** SIT-IAM-10, provisioning.e2e.ts (both tenants) unless said otherwise. */
const OUTSIDE = 'an import with the outside-domain choice off leaves out the outside addresses, and the same file again with the choice on brings them in and updates the rest';
const SAMPLE = 'the sample CSV has the columns of an HR file and, filled in, imports its people';
const PLACED = 'an imported row with a department and a site gives the person that department and site';
const NO_DEPT = 'an imported row with an unknown department is imported with its department left blank and a note';
const BULK = 'an import of 350 people handles every row in one pass and explains each in the results file';
const COUNTS = 'an import invites the new people, counts every row, and one bad row stops none of the others';
const RESULTS = 'the results file is the uploaded file with one outcome per row and no cell that runs as a formula';
const REUPLOAD = 'uploading the same file again with its bad address fixed updates the created people and invites only the fixed row';
const SIGNS_IN = 'an imported person signs in without being asked for a name';
/** tenant-owner.e2e.ts: skipped when IAM_TENANT_OWNER_EMAIL_<TENANT> is not set. */
const OWNER = "an import row for the Tenant Owner is skipped, and the owner's record does not change";
/** provisioning.direct / provisioning.msp: the same title in both. */
const OWED = 'a person an import creates with their names is asked at first sign-in only for the fields they owe';
const LIMITED_DIRECT = 'an admin who may invite and manage people but not assign roles or manage teams is offered no role column and no team on an invitation, the people the import creates hold no role, and a disabled person it updates stays disabled';
const LIMITED_MSP = 'an admin who may invite and manage people but not assign access profiles or manage teams is offered no access-profile column and no team on an invitation, and the people the import creates hold none';
/** BEH-IAM-06, provisioning.e2e.ts: the two on a directory-managed person are skipped while IAM_SCIM_USER_EMAIL_<TENANT> is not set. */
const TO_MANUAL = 'moving a directory-managed person to Manual warns that offboarding them is now the admins\' job';
const DIRECTORY_DETAILS = 'a directory-managed person\'s names, email and the fields the directory fills cannot be changed by an admin';
const ONE_SOURCE = 'each test person shows exactly one source of truth';
/** BEH-IAM-09 and 11, provisioning.e2e.ts */
const MATCH = 'an email is matched however it is typed';
/** sign-in.e2e.ts, both tenants. */
const CASE_SIGN_IN = 'an address typed in capitals and with spaces around it signs the person in as themselves';
const NO_NAME_JOIN = 'an import never joins people on a name: one name with two emails is two people';
const WARN = 'an address outside the allowed domains gets a warning, and the admin removes it from the invite';
const ALLOW = 'people outside the allowed domains are invited by email only once the admin allows it';
/** provisioning.direct.e2e.ts and provisioning.msp.e2e.ts: the team chosen on an invitation, and the team's access with it. */
const TEAM_INVITE_DIRECT = 'an email invitation by an admin who may manage teams places the person in the team chosen, and the person holds the team\'s role through it';
const TEAM_INVITE_MSP = 'an email invitation by an admin who may manage teams places the person in the team chosen, and the person holds the team\'s access profile through it';
const NO_DOMAINS = 'with no allowed domains, an address of any domain is invited with no warning and no choice, and imported without the choice';
const DIRECT_COLUMNS = 'the import on a direct customer offers a role column and no access-profile column';
const MSP_COLUMNS = 'the import in the MSP organisation offers an access-profile column instead of a role column';
const ELSEWHERE = 'an import in the MSP organisation writes its people there and into no client organisation';

export const CLAUSES: ClauseMap = {
  'SIT-IAM-01': {
    'Lighthouse sets `lighthouse.io` as its allowed domain (OM). A Gmail address Pratik adds by mistake gets a warning, and he removes it.': { test: WARN },
    'Pratik invites Ananya and Divya by email address only.': { test: 'two people are invited by their email addresses alone, and both are Invited' },
    'Pratik gives Ananya a role that lets her invite and manage people, and she invites the rest of the team.': { test: DEPUTY },
    'Divya never accepts. When her invitation expires, her Invited row disappears, and Pratik invites her again.': { gap: 'needs time to pass: an invitation expires only after its validity period, which no test can wait for' },
    'Pratik and his deputy are working within the hour, with no IdP, and every invite and role change is in the audit log.': {
      tests: [DEPUTY, 'every invite and role change of the first day is in the audit log'],
      gap: '"within the hour" runs from step 1, when TM provisions the tenant and emails Pratik, which belongs to another module and the suite cannot start: only the invite, sign-in, role and second invite are bounded, by the deputy test\'s 24-minute time limit',
    },
  },
  'BEH-IAM-06': {
    "An account has one source of truth at a time, the organisation's admins (Manual) or one directory; only that source changes its details or switches it off and on, and an admin who moves someone to Manual is told that offboarding them is now the admins' job.": {
      tests: [ONE_SOURCE, TO_MANUAL, DIRECTORY_DETAILS],
      gap: `"one source of truth at a time" is read on three pool users, all Manual; "or one directory", the warning on the move to Manual, and "only that source changes its details" (the names, the email and every field the edit form marks as the directory's) are tried on the directory-managed person IAM_SCIM_USER_EMAIL_<TENANT>, and skipped while it is not set: such a person exists only once an IdP or an Active Directory has made one, and the suite can drive neither. "only that source … switches it off and on" is not checked: open question for the brief's author: SIT-IAM-04 step 3 has an admin enable a SCIM-owned person, with a warning, while this says only the directory switches it off and on. Not tried: an admin's other way to change a directory person's details, an import row updating them (BEH-IAM-10): if the app applied it, nothing the suite can drive could put the person's details back (the admin may not edit them, and only the IdP that made the person could), so it needs an IdP or SCIM directory the test can drive. The Manual side, a directory's later updates to a person moved to Manual not being applied (EX-IAM-06.1), needs an IdP or an Active Directory the suite can drive to push an update`,
    },
  },
  'BEH-IAM-09': {
    'Each email is one person\'s identity in an organisation: trimmed and lower-cased before any match, and never joined on a name; a directory record with the same email but a different directory ID is refused.': {
      tests: [MATCH, NO_NAME_JOIN, CASE_SIGN_IN],
      gap: '"trimmed and lower-cased before any match" is tried on an email invitation and an import row, each matched to a person already invited, and on a sign-in. The refusal of a directory record with the same email but a different directory ID needs a SCIM or LDAP directory the test can drive',
    },
  },
  'BEH-IAM-10': {
    "Inviting or importing someone gives them only what the admin is allowed to give: an email invitation can place the person in a team only with the permission to manage teams (which brings the team's access); an import's role column (access-profile column in the MSP organisation) is offered only with the permission to assign it. For a person who already exists, an import updates their details and adds the role or profile in the file; it never removes access, never changes their state and never sends a second invitation. Every row ends in one stated outcome, one bad row never stops the others, re-uploading is safe, and the results file can never run a formula.": {
      // the team on an email invitation, with the permission to manage teams, and the team's access it brings: TEAM_INVITE_DIRECT, TEAM_INVITE_MSP; without it, and the role or
      // access-profile column without the permission to assign: LIMITED_DIRECT, LIMITED_MSP; "updates their details and
      // adds the role or profile", "never changes their state" and "never sends a second invitation": DISABLED (MSP, a
      // known bug), DIRECT_DISABLED, LIMITED_DIRECT and REUPLOAD (their inboxes read for an email); "never removes
      // access": KEPT, DIRECT_KEPT; one stated outcome per row, one bad row, re-uploading and formulas: COUNTS, RESULTS,
      // REUPLOAD, OUTSIDE
      tests: [TEAM_INVITE_DIRECT, TEAM_INVITE_MSP, LIMITED_DIRECT, LIMITED_MSP, DISABLED, DIRECT_DISABLED, KEPT, DIRECT_KEPT, COUNTS, RESULTS, REUPLOAD, OUTSIDE],
    },
  },
  'BEH-IAM-11': {
    'When an organisation has allowed domains, an address outside them is invited or imported only when the admin allows it for that invite or import, and the audit log records it; with no allowed domains, no check applies.': {
      tests: [WARN, ALLOW, OUTSIDE, NO_DOMAINS],
    },
  },
  'SIT-IAM-10': {
    'Divya fills the sample file from the HR export, with names, email, role, department and site, and uploads 352 rows into Lighthouse.': {
      // the sample's columns and its filled-in import: SAMPLE; its role (access-profile) column: DIRECT_COLUMNS, MSP_COLUMNS;
      // a row's department and site: PLACED; a row's role (profile): DIRECT_KEPT, KEPT; about 352 rows: BULK (350)
      tests: [SAMPLE, PLACED, DIRECT_COLUMNS, MSP_COLUMNS, DIRECT_KEPT, KEPT, BULK],
    },
    // the mapping with the choice left off: OUTSIDE; the job still running after "Finish" while another page is used: BULK
    'She maps the columns, leaves "allow users outside the allowed domains" off, and finishes. The import runs as a job while she does other work.': { tests: [OUTSIDE, BULK] },
    'The Users page then says: 331 invited, 12 updated, 9 not imported.': { tests: [COUNTS, OUTSIDE] },
    'The results file is her own file plus a status and reason per row: two outside addresses excluded, a duplicate and the Tenant Owner\'s address skipped, an unknown department left blank with a note, a disabled person updated and still disabled. A colleague already in Lighthouse gets her new phone number, and the role in her row is added to the roles she already had.': {
      tests: [RESULTS, OUTSIDE, OWNER, NO_DEPT, DIRECT_DISABLED, DISABLED, DIRECT_KEPT, KEPT],
      // her own file, a status and a reason on every row, the duplicate skipped: RESULTS; the outside addresses excluded:
      // OUTSIDE; the Tenant Owner's address skipped: OWNER (when IAM_TENANT_OWNER_EMAIL_<TENANT> is set); the unknown
      // department: NO_DEPT; the disabled person updated and still disabled: DIRECT_DISABLED, DISABLED (MSP, a known bug);
      // the new phone number and the role added: DIRECT_KEPT, KEPT
    },
    'She fixes the cells, allows the two contractors\' outside addresses, and uploads the same file again. Created rows now come back as updated, and nobody gets a second email.': {
      tests: [OUTSIDE, REUPLOAD],
    },
    'The 331 invitees sign in, skip the name page because the file carried their names, and see only the fields they owe.': { tests: [SIGNS_IN, OWED] },
    'In the MSP organisation the same flow offers an access-profile column instead of a role column.': { test: MSP_COLUMNS },
    'about 350 people handled in one pass, every row explained in one file, and a second run is safe.': {
      tests: [BULK, RESULTS, REUPLOAD, OUTSIDE],
    },
    'the import writes into another organisation': { test: ELSEWHERE },
    'an update re-enables or re-invites anyone': {
      tests: [DIRECT_DISABLED, DISABLED, LIMITED_DIRECT, REUPLOAD, OUTSIDE],
    },
    'an outside address is invited without the one choice': { test: OUTSIDE },
    'the role column works for an admin without the permission to assign': { tests: [LIMITED_DIRECT, LIMITED_MSP] },
    'an update takes away access the person already had': { tests: [KEPT, DIRECT_KEPT] },
    'a cell runs as a formula when the results open': { test: RESULTS },
    "the Tenant Owner's record changes": { test: OWNER },
  },
  'EX-IAM-06.1': {
    "nothing happens to her account, and the IdP's later updates to her details are not applied.": { gap: 'needs an IdP that deactivates a person and updates their details on demand (SCIM); the move to Manual before it is checked by "moving a directory-managed person to Manual warns that offboarding them is now the admins\' job"' },
  },
  'EX-IAM-10.1': {
    'the role column is not offered for mapping, every new person arrives with no role, and a disabled person in the file is updated but stays disabled.': { test: LIMITED_DIRECT },
  },
};
