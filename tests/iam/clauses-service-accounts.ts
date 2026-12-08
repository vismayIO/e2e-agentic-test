import type { ClauseMap } from '../../lib/brief.ts';

/**
 * CLAUSES of service accounts (service-accounts.e2e.ts, service-accounts.msp.e2e.ts): every clause quoted from `node lib/brief.ts iam` → the
 * title of the test that checks it, or why no test can. Merged into CLAUSES by coverage.ts.
 * Not here, mapped in clauses-lifecycle.ts: SIT-IAM-09's "Liam is disabled or deleted while he owns an active bot, by
 * any path" (the owner-guard tests) and its two directory clauses ("Had AD removed Liam first, …", "a blocked
 * directory disable is lost, …"); BEH-IAM-12 and BEH-IAM-14. SIT-IAM-16, the Tenant Owner's story, is in clauses-sessions.ts.
 */
const STORY = 'the owner of a service account is disabled only after it is reassigned, and it keeps its keys and roles';
const ROTATION = 'a rotated key is active beside the old one, and the disabled old key stays on record';
/** service-accounts.msp.e2e.ts: the story in a client organisation of the test's own (CFG-IAM-E, where the brief tells it), by its admins Marcus and Sofia. */
const CLIENT_STORY = 'in a client organisation, its admin reassigns a leaver\'s service account only to another member of that client, it keeps its active key and roles, the new owner rotates its key, and the leaver is then disabled';
const API = 'needs a call to the platform API with a generated key; the suite has no API client or address for that';

export const CLAUSES: ClauseMap = {
  'SIT-IAM-09': {
    'Liam owns the HL7 Interface Bot that feeds patient messages, and he hands in his notice.': { tests: [STORY, CLIENT_STORY] },
    'Marcus tries to disable Liam and is stopped. The message names the bot as the thing to resolve first.': { tests: [STORY, CLIENT_STORY] },
    'Marcus opens the bot and reassigns it to Sofia, an eligible owner in Acme Healthcare.': { test: CLIENT_STORY },
    "The bot's keys and roles stay as they were, so the integration keeps running.": { tests: [STORY, CLIENT_STORY], gap: `that the integration keeps running ${API}` },
    'Sofia issues a new key beside the old one, the HL7 engine switches over, and she disables the old key, which stays on record.': { tests: [CLIENT_STORY, ROTATION], gap: `the HL7 engine switching over to the new key ${API}` },
    'Marcus goes back to Liam and disables him.': { tests: [STORY, CLIENT_STORY] },
    'no integration stops because a person left, and every integration always has an accountable person in its own organisation.': { tests: [STORY, CLIENT_STORY], gap: `that the integration keeps working ${API}` },
    'ownership moves to another organisation': { test: CLIENT_STORY },
    'a key change forces downtime': { gap: `"${ROTATION}" checks that the old and the new key are both active in the console at once; that both work ${API}` },
    'a disabled key still works or vanishes from the record': { tests: [ROTATION], gap: `that the disabled key no longer works ${API}` },
  },
  'BEH-IAM-23': {
    'A service-account secret is shown once and can never be read back; static keys always expire within 365 days; rotation lets old and new work side by side; disabling a credential keeps it and revoking is final.': {
      tests: ['a new API key\'s secret is shown once and can never be read back', 'a new API key expires within 365 days', ROTATION, 'revoking a credential is final'],
      gap: `checked in the console: the secret shown once and nothing that reveals it afterwards, a key's expiry at most 365 days even when a later date is asked for, old and new keys both active at once, a disabled key kept on record, and a revoked key never active again; that old and new keys work side by side, and that a disabled or revoked key is refused, ${API}`,
    },
  },
};
