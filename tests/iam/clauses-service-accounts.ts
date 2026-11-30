import type { ClauseMap } from '../../lib/brief.ts';

/**
 * CLAUSES of service accounts (service-accounts.e2e.ts): every clause quoted from `node lib/brief.ts iam` → the
 * title of the test that checks it, or why no test can. Merged into CLAUSES by coverage.ts.
 * Not here, mapped in clauses-lifecycle.ts: SIT-IAM-09's "Liam is disabled or deleted while he owns an active bot, by
 * any path" (the owner-guard tests) and its two directory clauses ("Had AD removed Liam first, …", "a blocked
 * directory disable is lost, …"); BEH-IAM-12 and BEH-IAM-14.
 */
const STORY = 'the owner of a service account is disabled only after it is reassigned, and it keeps its keys and roles';
const ROTATION = 'a rotated key is active beside the old one, and the disabled old key stays on record';
const API = 'needs a call to the platform API with a generated key; the suite has no API client or address for that';
const TENANT_OWNER = 'needs a tenant whose Tenant Owner is a disposable test account; the ownership transfer is a Tenant Management flow';

export const CLAUSES: ClauseMap = {
  'SIT-IAM-09': {
    'Liam owns the HL7 Interface Bot that feeds patient messages, and he hands in his notice.': { gap: 'sets the scene: nothing to check' },
    'Marcus tries to disable Liam and is stopped. The message names the bot as the thing to resolve first.': { test: STORY },
    'Marcus opens the bot and reassigns it to Sofia, an eligible owner in Acme Healthcare.': { test: STORY },
    "The bot's keys and roles stay as they were, so the integration keeps running.": { gap: `"${STORY}" checks that the keys and roles stay as they were; that the integration keeps running ${API}` },
    'Sofia issues a new key beside the old one, the HL7 engine switches over, and she disables the old key, which stays on record.': { test: ROTATION },
    'Marcus goes back to Liam and disables him.': { test: STORY },
    'no integration stops because a person left, and every integration always has an accountable person in its own organisation.': { gap: `"${STORY}" checks that the account keeps an owner, its keys and its roles when its owner leaves; that the integration keeps working ${API}, and "in its own organisation" needs a member of client organisation acme who could be offered as owner` },
    'ownership moves to another organisation': { gap: 'needs a member of client organisation acme who could be offered as owner' },
    'a key change forces downtime': { gap: `"${ROTATION}" checks that the old and the new key are both active in the console at once; that both work ${API}` },
    'a disabled key still works or vanishes from the record': { gap: `"${ROTATION}" checks that the disabled key stays listed; that it no longer works ${API}` },
  },
  'SIT-IAM-16': {
    'Pratik resigns. Divya tries to disable him and is told to transfer the Tenant Owner first.': { gap: TENANT_OWNER },
    'She selects Pratik and three other leavers and disables them together. The confirm warns that his row will fail; the other three are disabled.': { gap: TENANT_OWNER },
    'HR removes Pratik in the IdP. The SCIM removal is refused, and the refusal is audited.': { gap: `${TENANT_OWNER}; also an IdP that pushes SCIM removals, and the audit log is not shown in the console` },
    'Pratik transfers ownership to Ananya with a fresh email code (TM).': { gap: TENANT_OWNER },
    'Ananya now has every power without any role. Pratik keeps only what his own roles give him.': { gap: TENANT_OWNER },
    'Pratik owns the Nightly Backup service account, so Divya reassigns it to Ananya.': { test: STORY },
    'Divya disables Pratik.': { gap: `"${STORY}" checks that a person is disabled once their service account is reassigned; disabling a person who was the Tenant Owner until the transfer ${TENANT_OWNER}` },
    'the tenant always has exactly one owner, the handover is deliberate, and nothing removes the owner by accident.': { gap: TENANT_OWNER },
    'the Tenant Owner is disabled, deleted or given an end date by any path (single, bulk, CSV, SCIM, LDAP)': { gap: TENANT_OWNER },
    'the tenant is ever without an owner': { gap: TENANT_OWNER },
    'a service account or a second person becomes owner': { gap: TENANT_OWNER },
    'the transfer works without a fresh code': { gap: TENANT_OWNER },
  },
  'BEH-IAM-23': {
    'A service-account secret is shown once and can never be read back; static keys always expire within 365 days; rotation lets old and new work side by side; disabling a credential keeps it and revoking is final.': {
      gap: `checked in the console by "a new API key's secret is shown once and can never be read back", "a new API key expires within 365 days", "${ROTATION}" and "revoking a credential is final"; that old and new keys work side by side, and that a disabled or revoked key is refused, ${API}`,
    },
  },
};
