import type { ClauseMap } from '../../lib/brief.ts';

/**
 * CLAUSES of sign-in and sessions (sign-in.e2e.ts, sessions.e2e.ts, sessions.msp.e2e.ts), of Tier 3 actions, and of the
 * Tenant Owner (tenant-owner.e2e.ts; "not a role" in access.direct.e2e.ts and access.msp.e2e.ts): every clause quoted from
 * `node lib/brief.ts iam` → the title of the test that checks it, or why no test can. Merged into CLAUSES by coverage.ts.
 */
const SAME_SCREEN = 'a known and an unknown email see the same code screen';
const SAME_WRONG = 'a known and an unknown email get the same reply to a wrong code';
/** sign-in.e2e.ts, `alone`: both tried until the rate limit, every reply compared. */
const RATE_LIMIT = 'a known and an unknown email tried until the rate limit get the same replies, the rate-limit reply included';
/** client.msp.e2e.ts: the same on a client's own sign-in link (EX-IAM-01.1 is told on "Acme's sign-in link"). */
const CLIENT_LINK = 'on a client\'s sign-in link, a person of the client, a person of another organisation and an unknown email see the same code screen and the same reply to a wrong code';
const RATE_QUESTIONS = 'open question for the brief\'s author: how many tries the rate limit allows, and whether it counts per address or per network. The test tries the two addresses in turn, one try each, and compares each address\'s n-th reply with the other\'s, so it reads them the same when the limit counts per address; it stops after 10 tries of each, a bound of the run, not of the brief, and when no limit is hit by then the rate-limit reply is not compared (the run prints that). A sign-in method that differs (a known member sent to SSO, an unknown one to a code) is compared only as the code screen\'s buttons: an organisation where SSO is offered needs an identity provider the suite can drive.';

const ADMIN_ENDS = 'an admin ends every session of a person';
const OWN_ALL = 'a person ends all their own sessions and is signed out everywhere';
const DISABLED = 'a disabled person keeps no session and cannot sign in';
/** sessions.msp.e2e.ts */
const CLIENT_OUT = 'a person who works in a client and ends all their own sessions reaches nothing of that client any more';
const TIER3 = 'a person enabled again gets a fresh code for an offboarding, and neither his sign-in code nor an earlier offboarding\'s code does it';
/** The same check for the Tenant Owner: skipped while their inbox is not one the suite reads (iam.ts, ownerInboxMissing). */
const OWNER_TIER3 = 'the Tenant Owner gets a fresh code for an offboarding, and neither the sign-in code nor an earlier offboarding\'s code does it';
/** sessions.msp.e2e.ts: the strictest timeout, on a client of the test's own. */
const ADMIN_REACH = 'a person whose last way into a client an admin revokes no longer sees it, inside the session they already have';
const TIMEOUT = 'a person of a client whose session timeout is at its lowest is signed out within that timeout';
/** sign-in.e2e.ts: an invitee's first sign-in, which ends in one organisation. */
const INVITEE = 'an invited person signs in with a code, must give a name, and becomes Active';
/** BEH-IAM-26's required fields: custom-fields.msp.e2e.ts, and provisioning.direct.e2e.ts / provisioning.msp.e2e.ts (one title). */
const OWED = 'a new person owes only the field they may edit, is not stopped by it, and is flagged incomplete for admins until the admin-owned field is filled';
const OWES_AFTER_IMPORT = 'a person an import creates with their names is asked at first sign-in only for the fields they owe';
/** provisioning.direct.e2e.ts and provisioning.msp.e2e.ts (one title). */
const A_FEW = 'a new person owing eight required fields is not asked for all of them at once';
/** The Tenant Owner (tenant-owner.e2e.ts, skipped when IAM_TENANT_OWNER_EMAIL_<TENANT> is not set). */
const OWNER_DISABLE = 'the Tenant Owner cannot be disabled, and the admin is told to transfer the Tenant Owner first';
const OWNER_DELETE = 'the Tenant Owner cannot be deleted';
const OWNER_END = 'the Tenant Owner cannot be given an end date';
const OWNER_BULK = 'a bulk disable of the Tenant Owner and three leavers warns that the owner\'s row will fail, disables the three, and fails the owner\'s row with a reason';
const OWNER_BULK_DELETE = 'a bulk delete with the Tenant Owner selected deletes the others, and not the owner';
const OWNER_BULK_END = 'an account end date given in bulk to a selection with the Tenant Owner leaves the owner with none';
const OWNER_CSV = 'an import row for the Tenant Owner is skipped, and the owner\'s record does not change';
const OWNER_DIRECTORY = 'the Tenant Owner cannot be moved to a directory';
/** tenant-owner.direct.e2e.ts: the Tenant Owner signs in (SIT-IAM-01 step 2), skipped while the owner's inbox is not one the suite reads. */
const OWNER_SIGNS_IN = 'the Tenant Owner signs in with a code sent to his email';
/** tenant-owner.direct.e2e.ts, `alone`: the Tenant Owner's own handover and back (skipped while the owner's inbox is not one the suite reads). */
const OWN_HANDOVER = 'the Tenant Owner hands the ownership over with a fresh code, the new owner holds every power without a role, and the former owner keeps only what his roles give and can then be disabled';
/** access.direct.e2e.ts and access.msp.e2e.ts, one per tenant. */
const NOT_A_ROLE = 'the Tenant Owner is not a role, and no list of roles to give offers it';
/** service-accounts.e2e.ts */
const SA_STORY = 'the owner of a service account is disabled only after it is reassigned, and it keeps its keys and roles';
/** No screen seen so far names the Tenant Owner (iam.ts). */
const NAMED_OWNER = 'a screen or an API that names the Tenant Owner: none seen so far does (iam.ts)';
const SCIM_PUSH = 'an IdP that pushes SCIM removals the test can drive (IEI)';

export const CLAUSES: ClauseMap = {
  'SIT-IAM-01': {
    'Motadata provisions the Lighthouse Analytics tenant and emails Pratik, who becomes its Tenant Owner (TM).': { gap: 'provisioning a tenant and naming its Tenant Owner is a Tenant Management flow; needs a tenant newly provisioned for the test, and its first email' },
    'Pratik opens the sign-in link in the email, which carries his organisation, and signs in with an email code (TM) (OM).': {
      tests: [OWNER_SIGNS_IN],
      gap: 'the link in Tenant Management\'s provisioning email, and the organisation it carries: that email is sent once, when a tenant is provisioned (another module), and no test can start it. The Tenant Owner\'s sign-in with an email code is checked on the tenant\'s own sign-in page, skipped while IAM_TENANT_OWNER_EMAIL_DIRECT is not a Mailosaur inbox the suite reads',
    },
    "Ananya signs in through the organisation's sign-in link with a code, types her first and last name, skips the details pages, and lands as Active.": { test: 'an invited person signs in with a code, must give a name, and becomes Active' },
    'anyone gets in without a code': { test: 'nobody gets in without the code' },
    'an invitee reaches the workspace with no name': { test: 'an invited person signs in with a code, must give a name, and becomes Active' },
    'an expired invitation stays as Invited or blocks a new one': { gap: 'needs an invitation to expire (time must pass)' },
    'Pratik can be disabled or given an end date': { tests: [OWNER_DISABLE, OWNER_END] },
  },
  'BEH-IAM-01': {
    "On an organisation's sign-in link, a known and an unknown email look exactly the same until the person proves their inbox; no message, sign-in method or rate-limit reply gives either away.": {
      tests: [SAME_SCREEN, SAME_WRONG, RATE_LIMIT, CLIENT_LINK],
      gap: RATE_QUESTIONS,
    },
  },
  'EX-IAM-01.1': {
    'both see the same screen, the same message and the same rate-limit reply; nothing tells them apart before the person proves their inbox.': {
      tests: [SAME_SCREEN, SAME_WRONG, RATE_LIMIT, CLIENT_LINK],
      gap: RATE_QUESTIONS,
    },
  },
  'BEH-IAM-04': {
    'Every Tier 3 action asks for its own fresh code, with no grace window, for everyone including the Tenant Owner.': {
      tests: [TIER3, OWNER_TIER3, OWN_HANDOVER],
      gap: 'open question for the brief\'s author: which IAM actions, besides the ownership transfer, are Tier 3? Checked for a client\'s offboarding (MSP tenant), done twice in a row, by a person who is not the Tenant Owner and by the Tenant Owner, and for the ownership transfer (direct tenant): the Tenant Owner transfers, the new owner hands it back, and the Tenant Owner then starts a second transfer: each asks for a code of its own, neither the sign-in code nor the same person\'s code already used does it. On the direct tenant the Tenant Owner\'s second transfer starts straight after the hand-back, a few minutes after his first code was used (the run prints how long): a minute later is not reachable there, as the ownership must come back between. The Tenant Owner\'s tests are skipped while the owner\'s inbox (IAM_TENANT_OWNER_EMAIL_<TENANT>) is not on the Mailosaur server the suite reads',
    },
  },
  'EX-IAM-04.1': {
    'a new code is asked for; the first code does not work again, and there is no grace window, for the Tenant Owner too.': {
      tests: [TIER3, OWNER_TIER3, OWN_HANDOVER],
      gap: 'the tests take a client\'s offboarding (MSP tenant), done twice in a row by the same person, the second as soon as the first is done, for a pool admin and for the Tenant Owner, and the ownership transfer (direct tenant), the Tenant Owner\'s second started straight after the new owner hands it back, a few minutes after his first code was used (the run prints how long). Not checked on the direct tenant: no grace window at exactly "a minute later", an open question for the brief\'s author: the brief says only "Tier 3 asks for a fresh one-time code sent to the admin\'s email" and names no Tier 3 action of a direct customer but the ownership transfer, which one owner cannot do twice within a minute (the ownership must come back between). "for the Tenant Owner too" is skipped while the owner\'s inbox (IAM_TENANT_OWNER_EMAIL_<TENANT>) is not on the Mailosaur server the suite reads',
    },
  },
  'BEH-IAM-13': {
    'The Tenant Owner cannot be disabled, deleted, given an end date or moved to a directory by any path (single, bulk, CSV, SCIM, LDAP), and when the check cannot tell, the answer is no; the Tenant Owner is not a role, cannot be assigned, and is the tenant\'s built-in break-glass; the Tenant Owner keeps every power even when the service that knows who the owner is cannot be reached, so no access change can leave the tenant with nobody able to administer it.': {
      tests: [OWNER_DISABLE, OWNER_DELETE, OWNER_END, OWNER_BULK, OWNER_BULK_DELETE, OWNER_BULK_END, OWNER_CSV, OWNER_DIRECTORY, NOT_A_ROLE],
      gap: `the console's paths (a single disable, a single delete, an end date, a bulk disable, a bulk delete, a bulk end date, an import row, a move of the source of truth) are tried on the real Tenant Owner, and skipped while IAM_TENANT_OWNER_EMAIL_<TENANT> is not set. Not checked: SCIM and LDAP (${SCIM_PUSH}, or an Active Directory and its collector); "when the check cannot tell, the answer is no" and "keeps every power even when the service that knows who the owner is cannot be reached" need that service made unavailable, an outage the suite cannot cause; "the tenant's built-in break-glass" needs SSO-only on the Tenant Owner's organisation, which never goes on without a live SSO connection (organisation brief BEH-IEI-04), so an identity provider`,
    },
  },
  'EX-IAM-13.1': {
    "the confirm warns that Pratik's row will fail, the three others are disabled, and Pratik's row fails with a reason; a SCIM removal for Pratik is refused the same way and audited.": {
      test: OWNER_BULK,
      gap: `"a SCIM removal for Pratik is refused the same way and audited" needs ${SCIM_PUSH}`,
    },
  },
  'SIT-IAM-16': {
    'Pratik resigns. Divya tries to disable him and is told to transfer the Tenant Owner first.': { test: OWNER_DISABLE },
    'She selects Pratik and three other leavers and disables them together. The confirm warns that his row will fail; the other three are disabled.': { test: OWNER_BULK },
    'HR removes Pratik in the IdP. The SCIM removal is refused, and the refusal is audited.': { gap: `needs ${SCIM_PUSH}` },
    'Pratik transfers ownership to Ananya with a fresh email code (TM).': { test: OWN_HANDOVER },
    'Ananya now has every power without any role. Pratik keeps only what his own roles give him.': {
      test: OWN_HANDOVER,
      gap: 'what a person holds is read as what the console offers them: every action that changes something on every page of the navigation, and the owner\'s own power to transfer the ownership. "every power" is read against the suite\'s admin, who holds one admin role: Ananya, with no role, must be offered all of it and the transfer; a power no role gives and the admin lacks, other than the transfer, cannot be told apart. Pratik must be offered exactly what a test person given his roles is, and no transfer, which is what makes his half fail if he kept an owner\'s power',
    },
    'Pratik owns the Nightly Backup service account, so Divya reassigns it to Ananya.': { tests: [SA_STORY, OWN_HANDOVER] },
    'Divya disables Pratik.': { test: OWN_HANDOVER },
    'the tenant always has exactly one owner, the handover is deliberate, and nothing removes the owner by accident.': {
      tests: [OWNER_DISABLE, OWNER_DELETE, OWNER_END, OWNER_BULK, OWNER_BULK_DELETE, OWNER_BULK_END, OWNER_CSV, OWN_HANDOVER],
      gap: `"nothing removes the owner by accident" is tried on every path the console has (skipped while IAM_TENANT_OWNER_EMAIL_<TENANT> is not set); "the handover is deliberate": the owner's handover is refused with an earlier or a wrong code and goes through with its fresh one; "exactly one owner" is read from the guard: after the handover only the new owner is refused a disable and the former one is disabled, and after the hand-back the guard is the former owner's again. That no third person is owner at the same time needs ${NAMED_OWNER}`,
    },
    'the Tenant Owner is disabled, deleted or given an end date by any path (single, bulk, CSV, SCIM, LDAP)': {
      tests: [OWNER_DISABLE, OWNER_DELETE, OWNER_END, OWNER_BULK, OWNER_BULK_DELETE, OWNER_BULK_END, OWNER_CSV],
      gap: `SCIM and LDAP need ${SCIM_PUSH}, or an Active Directory and its collector`,
    },
    'the tenant is ever without an owner': {
      tests: [OWNER_DISABLE, OWNER_DELETE, OWNER_BULK, OWNER_BULK_DELETE, OWN_HANDOVER],
      gap: `the owner is never disabled or deleted, and a disable is refused to the new owner right after the handover, and to the former owner again right after the hand-back (OWN_HANDOVER); that some person is the owner at every moment inside the transfer needs ${NAMED_OWNER}`,
    },
    'a service account or a second person becomes owner': {
      test: OWN_HANDOVER,
      gap: `the transfer offers no service account of the test's own as the new owner, and after the handover the former owner can be disabled; that no third person is owner needs ${NAMED_OWNER}`,
    },
    'the transfer works without a fresh code': { test: OWN_HANDOVER },
  },
  'BEH-IAM-15': {
    'Access with an end date, on one assignment or a whole account, shows that it is expiring, ends on that date with no admin present, and the responsible admin hears about it first; an expired assignment disappears; an end date is never skipped silently: if a guard blocks it, a person hears about it; a person becomes Active only on first sign-in, and an invitation nobody accepts expires and disappears, staying in the audit log.': {
      tests: [
        'an assignment ending tomorrow, to a person or to a team, shows that it is expiring, and one ending far off or with no end date does not',
        'a role given until tomorrow shows that it is expiring',
        'an account given an end date of tomorrow shows that it is expiring',
        INVITEE,
        'people outside the allowed domains are invited by email only once the admin allows it',
        'a person an import creates starts as Invited',
      ],
      gap: '"shows that it is expiring" is checked for an access profile (MSP), a role (direct) and a whole account; "a person becomes Active only on first sign-in" for an invitee, and for an imported person by the known bug "a person an import creates starts as Invited" (27 Nov 2026: Active right after the import). Not checked: "the responsible admin hears about it first": SIT-IAM-08 step 2 has the notice "a day before", and the earliest end date the form takes is tomorrow at 23:59, so the notice is due at 23:59 today, beyond a nightly run (time must pass); open question for the brief\'s author whether it is an email or in the console (Depends on: "Notifications: delivers the lead-time notice"). Ending on the date, the expired assignment disappearing, a guard blocking an end date as it arrives (and who hears of it), and an invitation expiring, disappearing and staying in the audit log, all need time to pass',
    },
  },
  'SIT-IAM-14': {
    'James reports his laptop stolen on a Friday night.': { gap: 'sets the scene: nothing to check' },
    'From his profile on his phone he ends all his sessions, which signs him out everywhere, the phone included.': { tests: [OWN_ALL, CLIENT_OUT] },
    'Natasha opens his Sessions tab and sees none left. Had he not acted, she could have ended them all, and he would have been told. His sessions are all in the MSP organisation, where he signs in.': { tests: [ADMIN_ENDS, OWN_ALL, CLIENT_OUT], gap: '"he would have been told" is read as an email to his inbox that says his sessions were ended: open question for the brief\'s author whether the notice is an email, something in the console, or both (Depends on: "Notifications: the \"your sessions were ended\" notice"). "all in the MSP organisation": the session he works in a client with stays listed on his Sessions tab in the MSP organisation, as many as after his sign-in (CLIENT_OUT); that no other session of his exists in a client organisation needs an API that lists sessions with their organisation: no screen shows a session\'s organisation (the Sessions tab shows the device and when, "Desktop · Chrome 159", "23 minutes ago", 27 Nov 2026)' },
    'James signs in through the MSP\'s IdP, so ending sessions does not stop a new sign-in. Natasha disables him until his IdP password is reset (customer IdP).': { tests: [OWN_ALL, DISABLED], gap: 'that ending sessions does not stop a new sign-in is checked with an emailed code (OWN_ALL); the disable, and that it stops a new sign-in, are checked (DISABLED); a sign-in through the MSP\'s IdP needs an IdP the test can drive, and the password reset is outside the platform' },
    'When James then does something that needs a fresh code, he gets one for that action alone.': { test: TIER3 },
    'a session of his survives': { tests: [ADMIN_ENDS, OWN_ALL, CLIENT_OUT, DISABLED] },
    "the admin's own session ends": { test: ADMIN_ENDS },
    'a disabled person keeps a session': { test: DISABLED },
    "the list shows another person's sessions": { test: ADMIN_ENDS },
    'a Tier 3 action reuses an earlier code': { test: TIER3 },
  },
  'BEH-IAM-05': {
    "A session ends on time: at once when the person or an admin ends it, and never later than the strictest timeout that applies; when a person loses their last way into a client, that client's data leaves their view at once, inside the session they already have.": {
      tests: [OWN_ALL, CLIENT_OUT, ADMIN_ENDS, TIMEOUT, ADMIN_REACH],
      gap: '"never later than the strictest timeout" is checked on the MSP tenant only, on a client the test makes (TIMEOUT). On the direct tenant the only organisation is the one the suite\'s admin signs in to: lowering its session timeout and waiting it out ends every idle session of that organisation, the admin\'s saved login included (one browser per test, which must stay idle for the wait), and the admin\'s login may not be kept or brought back (keepLogin is for test people only), so no alone test can do it without ending the admin\'s sessions. Also: open question for the brief\'s author: which session timeouts apply to MSP staff working in a client (the MSP organisation\'s, the client\'s, or the stricter of the two)? Each test lowers the one timeout that applies to its person (a person of a client, a person of the direct customer), so "the strictest" is never put to a choice between two',
    },
  },
  'BEH-IAM-26': {
    'Only the name ever blocks a new person; every other required field is asked a few at a time, can be skipped, and is asked only of people who may edit it and whose directory does not fill it.': {
      tests: [INVITEE, OWED, OWES_AFTER_IMPORT, A_FEW],
      gap: 'only the name blocking is checked by the invitee\'s sign-in (no required field of the test\'s own then); asked only of people who may edit it, by a person of a client who owes one of two required fields (MSP, custom-fields.msp.e2e.ts) and by a person an import creates (both tenants); every details page skipped with nothing filled in, and the console then open, by that person of a client (MSP) and by the person the import creates on the direct tenant (provisioning.direct.e2e.ts); "a few at a time" as no details page, nor the console\'s line about missing details (SIT-IAM-13 step 4: "on the details pages or in one dismissible line"), asking for all of eight owed fields, and at least one asked in one of them (both tenants). Not checked: the exact number per page or per sign-in, an open question for the brief\'s author: the brief does not say how many fields "a few" is; "whose directory does not fill it" needs a directory (SCIM or LDAP) that fills a field, which the test cannot drive',
    },
  },
};
