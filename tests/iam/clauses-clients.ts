import type { ClauseMap } from '../../lib/brief.ts';

/**
 * CLAUSES of a client organisation of the test's own (client.msp.e2e.ts, emergency.msp.e2e.ts; BEH-IAM-02 also sign-in.e2e.ts): every clause quoted from
 * `node lib/brief.ts iam` → the tests that check it, or why no test can. Merged into CLAUSES by coverage.ts.
 */
const CONTRACTOR = 'a person with no account cannot get in through a client\'s sign-in link until she is invited, and then gets in to that client only';
const NATASHA = 'an MSP admin working on a client through an access profile, with no account in it, gives its IT lead a role, and he gives his staff a role';
const NAMED = 'a client names two of its members for emergency access, and its normal sign-in page does not offer the emergency sign-in';
const ALIKE = 'at the emergency sign-in, a member not on the list and an unknown address see what a listed member sees, and fail alike';
const USE = 'each listed member signs in through the emergency sign-in with a code and enters the client, each use is audited, and the client\'s other admin is alerted';
/** emergency.msp.e2e.ts, `alone`: step 6 on a client of its own. */
const LOCKOUT = 'a run of wrong codes at the emergency sign-in hits the rate limit, the entry locks, and the lockout is audited';
/** custom-fields.msp.e2e.ts, `alone`: two fields for all clients. */
const ALL_CLIENTS = 'two fields the MSP organisation makes for all clients appear at once in a client made before them, then in every client of the tenant no test made, and in a client made after them';
/** sign-in.e2e.ts, on both tenants: an invitee's first sign-in ends in one organisation. */
const INVITEE = 'an invited person signs in with a code, must give a name, and becomes Active';

/** What every Entra / JIT clause needs. */
const IDP = 'needs an SSO connection on the client that passes its live test (organisation brief BEH-IEI-01), so an identity provider (Entra) the test can sign people in through and whose profiles it can change: none is available to the suite';
/** What every clause that needs SSO-only needs. */
const LIVE = 'Require SSO never goes on without a live SSO connection (organisation brief BEH-IEI-04), so an identity provider whose connection test passes: none is available to the suite';
const SSO_ONLY = `needs Require SSO on: ${LIVE}`;
const ALERT = 'open question for the brief\'s author: how are the admins alerted? The test reads it as an email, of any words, to the client\'s other admin';

/** client.msp.e2e.ts: EX-IAM-02.1, three clients of the test's own standing for Acme, Beta and Gamma. */
const TWO_CLIENTS = 'a person whose access profile names two clients works on the people of each with no new sign-in and no account there, and is never offered the third';

export const CLAUSES: ClauseMap = {
  'EX-IAM-02.1': {
    'she works on both with the profile\'s permissions and is never asked to sign in again; Gamma Solutions does not appear anywhere; she has no account in Acme or Beta.': {
      test: TWO_CLIENTS,
    },
  },
  'SIT-IAM-03': {
    'Natasha creates the client organisation and its sign-in link (OM).': {
      tests: [CONTRACTOR],
      gap: 'creating the client is Organization Management\'s step: this test makes a client and signs a person in through its link at the brief\'s address (the MSP\'s address followed by the slug); that the client exists once created is checked in that module by "a client exists once Save & create organization is pressed after every step", and the address it shows by "a client\'s portal is at its MSP\'s address followed by its slug" (a known bug since 27 Nov 2026: "<slug>.motadata.com")',
    },
    'Every MSP user field set to apply to all clients appears in the new organisation at once.': { test: ALL_CLIENTS },
    "The client's Entra connection is added with JIT on (IEI).": { gap: IDP },
    'An engineer opens the client\'s link, signs in through Entra, and gets an account on the spot: Manual source of truth, only what every member can do. The allowed-domain list is not consulted: the client\'s IdP has already decided who may sign in.': { gap: IDP },
    'His name came from Entra, so he skips the name page and sees only the fields he owes.': { gap: IDP },
    'A contractor with no account who opens the link cannot get in until someone invites her. A stranger on a second connection with JIT off is turned away after proving their email.': {
      tests: [CONTRACTOR],
      gap: `the stranger on a second connection with JIT off needs a second SSO connection on the client: ${IDP}`,
    },
    'Natasha, working on the client from the MSP organisation through her access profile, gives the IT lead a role that lets him manage people, and he assigns roles to his own staff.': { test: NATASHA },
    "When the engineer's job title changes in Entra, his account does not change, because JIT never updates on later sign-ins.": { gap: IDP },
    "the client's staff get in on day one with the basics only; anything more is a deliberate admin act.": {
      gap: `the client's staff get in through JIT (step 4): ${IDP}`,
    },
    'JIT updates details on a later sign-in': { gap: IDP },
    'JIT gives more than the basics': { gap: IDP },
    'JIT runs on a connection whose JIT is off': { gap: IDP },
    'a sign-in to one organisation opens another': { test: CONTRACTOR },
    'Natasha needs an account or a sign-in in the client': { test: NATASHA },
  },
  'BEH-IAM-02': {
    "A person has an account only in their own organisation and signs in only through its link, under its sign-in policy; a sign-in never opens another organisation. MSP staff reach a client's data only from the MSP organisation, through their access profiles, with no account or sign-in in the client.": {
      tests: [CONTRACTOR, NATASHA, INVITEE],
      gap: `a client's member gets in through the client's link only, into that client only, and not through another client's link or the MSP's (MSP); an invitee of the tenant's own organisation is offered no other organisation after signing in (both tenants); "under its sign-in policy" is checked only for an email code: a policy of SSO only ${SSO_ONLY}`,
    },
  },
  'SIT-IAM-06': {
    'Acme Technologies enforces SSO-only and names two admins for emergency access (OM).': {
      tests: [NAMED],
      gap: `enforcing SSO-only ${SSO_ONLY}`,
    },
    'Its IdP goes down. Staff on the Acme link see only the SSO button and cannot get in.': { gap: SSO_ONLY },
    "One named admin uses the emergency sign-in, proves her email with a code, and enters Acme. The use is audited and Acme's admins are alerted.": {
      tests: [USE],
      gap: `tried with SSO not required (${SSO_ONLY}); "Acme's admins are alerted": ${ALERT}`,
    },
    'A technician not on the list tries the same and gets the same failure an unknown email gets.': { test: ALIKE },
    "The outage spreads to the MSP's own IdP. Sarah, the Tenant Owner and so the tenant's built-in break-glass, signs in with an email code.": {
      gap: `needs Require SSO on the MSP organisation, which the suite's admin signs in to (never allowed); and ${LIVE}; signing in as the Tenant Owner also needs their inbox`,
    },
    'A run of wrong codes hits the rate limit; the entry locks, and the lockout is audited.': { tests: [LOCKOUT], gap: 'open question for the brief\'s author: how many wrong codes the limit allows. The test types wrong codes until the screen says the tries are limited, up to 10, a bound of the run and not of the brief; when no limit is seen by then, the lock and its audit entry are not checked (the run prints that), so an entry with no limit at all is not told apart from one whose limit is higher than 10' },
    'the named people get in within minutes, everyone else waits for the IdP, and every emergency use is visible.': {
      tests: [USE, ALIKE],
      gap: `"everyone else waits for the IdP" under SSO-only ${SSO_ONLY}; open question for the brief's author: "within minutes" names no limit, so the time is not checked`,
    },
    'the emergency sign-in shows on the normal sign-in page': { tests: [NAMED], gap: `the normal sign-in page under SSO-only, where the brief places it (step 2): ${SSO_ONLY}` },
    'it skips the rate limit': { tests: [LOCKOUT], gap: 'open question for the brief\'s author: how many wrong codes the limit allows; with no number, a limit not seen within the run\'s 10 wrong codes is not a failure (the run prints that)' },
    'a use is not audited or not alerted': { tests: [USE], gap: `"not alerted": ${ALERT}` },
    'the entry reveals whether an email is on the list': { test: ALIKE },
    'the Tenant Owner is locked out': {
      gap: `needs Require SSO on the Tenant Owner's organisation, the MSP organisation the suite's admin signs in to (never allowed); and ${LIVE}`,
    },
  },
};
