import type { ClauseMap } from '../../lib/brief.ts';

/**
 * CLAUSES of sign-in and sessions (sign-in.e2e.ts, sessions.e2e.ts): every clause quoted from `node lib/brief.ts iam`
 * → the title of the test that checks it, or why no test can. Merged into CLAUSES by coverage.ts.
 */
const RATE_LIMIT = 'the same screen, sentences and ways to go on are checked by "a known and an unknown email see the same code screen"; the rate-limit reply is not: needs a rate limit the test may run into without locking sign-in for other people on the shared tenant (whether it counts per address or per network is not known)';

export const CLAUSES: ClauseMap = {
  'SIT-IAM-01': {
    'Motadata provisions the Lighthouse Analytics tenant and emails Pratik, who becomes its Tenant Owner (TM).': { gap: 'provisioning a tenant and naming its Tenant Owner is a Tenant Management flow; needs a tenant newly provisioned for the test, and its first email' },
    'Pratik opens the sign-in link in the email, which carries his organisation, and signs in with an email code (TM) (OM).': { gap: 'needs a newly provisioned tenant and its Tenant Owner\'s first email (Tenant Management); signing in with an email code is checked for an invitee' },
    "Ananya signs in through the organisation's sign-in link with a code, types her first and last name, skips the details pages, and lands as Active.": { test: 'an invited person signs in with a code, must give a name, and becomes Active' },
    'anyone gets in without a code': { test: 'nobody gets in without the code' },
    'an invitee reaches the workspace with no name': { test: 'an invited person signs in with a code, must give a name, and becomes Active' },
    'an expired invitation stays as Invited or blocks a new one': { gap: 'needs an invitation to expire (time must pass)' },
    'Pratik can be disabled or given an end date': { gap: 'Tenant Owner guards need a tenant whose Tenant Owner is a disposable test account (BEH-IAM-13)' },
  },
  'BEH-IAM-01': {
    "On an organisation's sign-in link, a known and an unknown email look exactly the same until the person proves their inbox; no message, sign-in method or rate-limit reply gives either away.": { gap: RATE_LIMIT },
  },
  'EX-IAM-01.1': {
    'both see the same screen, the same message and the same rate-limit reply; nothing tells them apart before the person proves their inbox.': { gap: RATE_LIMIT },
  },
  'BEH-IAM-15': {
    'Access with an end date, on one assignment or a whole account, shows that it is expiring, ends on that date with no admin present, and the responsible admin hears about it first; an expired assignment disappears; an end date is never skipped silently: if a guard blocks it, a person hears about it; a person becomes Active only on first sign-in, and an invitation nobody accepts expires and disappears, staying in the audit log.': { gap: '"shows that it is expiring" is checked for one assignment by "an assignment ending tomorrow shows that it is expiring" and for a whole account by "an account given an end date of tomorrow shows that it is expiring"; "a person becomes Active only on first sign-in" is checked for an invitee by "an invited person signs in with a code, must give a name, and becomes Active" and its Invited row also by "people outside the allowed domains are invited by email only once the admin allows it", and it fails for imported people: the known bug "a person an import creates starts as Invited" (27 Nov 2026: Active right after the import); ending on the date, the expired assignment disappearing and the invitation expiring need time to pass, the admin hearing first and a person hearing of a blocked end date need a reader for notice emails (lib/mailosaur.ts reads only sign-in codes), and the audit log is not shown in the console' },
  },
  'SIT-IAM-14': {
    'James reports his laptop stolen on a Friday night.': { gap: 'sets the scene: nothing to check' },
    'From his profile on his phone he ends all his sessions, which signs him out everywhere, the phone included.': { test: 'a person ends all their own sessions and is signed out everywhere' },
    'Natasha opens his Sessions tab and sees none left. Had he not acted, she could have ended them all, and he would have been told. His sessions are all in the MSP organisation, where he signs in.': { gap: '"sees none left" and "she could have ended them all" are checked by "an admin ends every session of a person"; "he would have been told": reading the notice email needs a helper in lib/mailosaur.ts, which only reads sign-in codes; "all in the MSP organisation" needs a screen that shows each session\'s organisation: the Sessions tab shows only the device and when ("Desktop · Chrome 159", "23 minutes ago", 27 Nov 2026)' },
    'James signs in through the MSP\'s IdP, so ending sessions does not stop a new sign-in. Natasha disables him until his IdP password is reset (customer IdP).': { gap: 'the disable is checked by "a disabled person keeps no session"; a new sign-in through the MSP\'s IdP needs an IdP the test can drive, and the password reset is outside the platform' },
    'When James then does something that needs a fresh code, he gets one for that action alone.': { gap: 'no Tier 3 (fresh email code) action found in the console to exercise' },
    'a session of his survives': { test: 'an admin ends every session of a person' },
    "the admin's own session ends": { test: 'an admin ends every session of a person' },
    'a disabled person keeps a session': { test: 'a disabled person keeps no session' },
    "the list shows another person's sessions": { test: 'an admin ends every session of a person' },
    'a Tier 3 action reuses an earlier code': { gap: 'no Tier 3 (fresh email code) action found in the console to exercise' },
  },
  'BEH-IAM-05': {
    "A session ends on time: at once when the person or an admin ends it, and never later than the strictest timeout that applies; when a person loses their last way into a client, that client's data leaves their view at once, inside the session they already have.": { gap: '"at once when the person ends it" is checked by "a person ends all their own sessions and is signed out everywhere", and "at once when an admin ends it" by "an admin ends every session of a person"; the strictest timeout needs a session timeout policy and time to pass; a client leaving the view needs a second admin who reaches a client only through an access profile (EX-IAM-05.1)' },
  },
  'BEH-IAM-26': {
    'Only the name ever blocks a new person; every other required field is asked a few at a time, can be skipped, and is asked only of people who may edit it and whose directory does not fill it.': { gap: 'the name blocking and the further pages being skipped are checked by "an invited person signs in with a code, must give a name, and becomes Active"; required fields asked a few at a time and only of some people need custom fields, and Create attribute is disabled for the test admin' },
  },
};
