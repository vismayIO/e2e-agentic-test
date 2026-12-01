import { readFileSync } from 'node:fs';
import { env } from '../../lib/env.ts';
import { freshNames } from '../../lib/names.ts';
import { tenant } from '../../lib/tenant.ts';

/**
 * IAM module: brief docs/iam/acceptance-brief.md. Login, UI kit, naming and cleanup are shared with every
 * module (tests/app/); only IAM's own things are here.
 */

/** The IAM setup's session (admin + pool), made by `iam.setup.e2e.ts`. */
export const IAM_SESSION = 'iam';

/** The prefix of all IAM test data; the IAM setup removes finished runs' data that has this prefix. */
export const IAM_PREFIX = 'iam-e2e';
/** In the module scope of every test (or setup) file: `const { name, address } = iamNames();` */
export const iamNames = () => freshNames(IAM_PREFIX);

/**
 * A directory-managed (SCIM / LDAP) person of the tenant — for the "moving to Manual" warning; the suite cannot
 * create a directory user itself. The test only looks at the warning and cancels. If not set, that test is skipped.
 */
export const IAM_SCIM_USER_EMAIL = env('IAM_SCIM_USER_EMAIL') ?? '';

/**
 * An existing team of the tenant and one of its members — for "a team's profile shows read-only on a member"
 * (the suite does not create teams itself). If not set, that test is skipped.
 */
export const IAM_TEAM = env('IAM_TEAM') && env('IAM_TEAM_MEMBER_EMAIL')
  ? { name: env('IAM_TEAM')!, member: env('IAM_TEAM_MEMBER_EMAIL')! }
  : undefined;

/**
 * Disposable active users — the setup makes them in every run (invite → first sign-in by Mailosaur OTP → name),
 * so that the disable / delete / sessions tests never touch real people. Each label belongs to one test only.
 */
export const POOL = [
  // Used by many tests at once, so never changed as a person (status, details, sessions, sign-in). Allowed: read
  // it; give it access profiles of the test's own; make it the owner of service accounts of the test's own, and
  // the target of a reassignment; ask a sign-in code for its email, and type a wrong code. A test that changes
  // the person itself gets a label of its own.
  'shared',
  'disabled', // one after another: disable → "who did it" → enable
  'disabled-sessions', // disable → no sessions
  'sessions', // the admin ends all of this person's sessions
  'own-sessions', // signs in again and ends all of their own sessions (sessions.e2e.ts, "a person ends all their own sessions …")
  'session-one', // sessions.e2e.ts, "ending a single session asks for confirmation": one of its sessions is ended
  'no-access', // no-assignment.e2e.ts: holds no access profile and is in no team; signs in and tries to invite people
  'delete', // one after another: delete → the same email invited again
  'bulk-a', 'bulk-b', // bulk delete needs two people (one search prefix)
  'sa-owner', // lifecycle.e2e.ts only: the owner guard (owns a service account) + profile holder
  'sa-owner-bulk', // lifecycle.e2e.ts, kept for a bulk owner-guard test: an owner of a service account in a bulk disable or delete
  'sa-owner-bulk-delete', // lifecycle.e2e.ts: owns a service account; a bulk delete must not delete them
  'sa-leaver', // SIT-IAM-09 story in service-accounts.e2e.ts: owns a service account, is stopped from being disabled, hands it over, is disabled
  'import', // provisioning.e2e.ts 'one import file' group: disabled, then updated and renamed by an import; read by the next tests of that group
  'import-holder', // provisioning.e2e.ts: given a profile, then renamed and given a second profile by an import
  'end-date', // lifecycle.e2e.ts: an account end date is set on this person and shown as expiring
  'profile-edit', // access.e2e.ts: holds a profile that gains acme and a role, then loses acme
  'profile-extend', // access.e2e.ts: its profile row is extended, then revoked
  'reach-admin', // access.e2e.ts: given a custom role over the MSP owner organisation only; signs in to check it sees no profile naming acme
  'role-edit', // access.e2e.ts: holds a profile whose role gains, then loses, a permission
] as const;
export type PoolLabel = (typeof POOL)[number];
export interface PoolUser { email: string; name: string }
/**
 * What the setup leaves for the tests: one entry per pool label; and on the MSP tenant `ownersProfile`, the name of
 * the access profile the service-account owners hold directly (see OWNERS in the setup), and `ownersProfileGrantedOn`,
 * the day the admin gave it to them, as the console writes a date ("27 Nov 2026"). A direct customer has no access
 * profiles, so on the direct tenant neither is written; the tests that read them are `onlyOn('msp')`.
 */
export type PoolFile = Record<PoolLabel, PoolUser> & Partial<{ ownersProfile: string; ownersProfileGrantedOn: string }>;
export const POOL_FILE = '.e2e/iam-pool.json';

/** What the setup wrote (read it inside a test, not at file import — the setup may not have run yet). */
const readPool = () => JSON.parse(readFileSync(POOL_FILE, 'utf8')) as Partial<PoolFile>;

/** A disposable user made by the setup. */
export function poolUser(label: PoolLabel): PoolUser {
  const user = readPool()[label];
  if (!user) throw new Error(`"${label}" is not in ${POOL_FILE} — did the IAM setup run?`);
  return user;
}

/** The name of the setup's access profile held by the service-account owners ('sa-owner', 'shared', 'sa-leaver'). */
export function ownersProfileName(): string {
  const name = readPool().ownersProfile;
  if (!name) throw new Error(`the owners' access profile is not in ${POOL_FILE} — did the IAM setup run?`);
  return name;
}

/** The day the setup's admin gave the owners' access profile, as the console writes a date ("27 Nov 2026"). */
export function ownersProfileGrantedOn(): string {
  const day = readPool().ownersProfileGrantedOn;
  if (!day) throw new Error(`the day the owners' access profile was given is not in ${POOL_FILE} — did the IAM setup run?`);
  return day;
}

/**
 * The instruction that invites `{emails}` from the Users page: one address or several separated by commas, given
 * as a `unique()` param. Call it on a page that has just been opened (`openPage`), with nothing on top of it.
 *
 * It says who the addresses are and that inviting them is the point: on 26 Nov 2026 the agent would not invite
 * ("to avoid creating more invitations on this shared tenant") when it started on a drawer of pending
 * invitations left by the cleanup, after steps that had removed other test users. The steps of the form are
 * those of the earlier setup: invite by email or by a file; the addresses in one field, separated by commas;
 * a warning about the allowed domains that comes a little late (the list of domains comes from the server);
 * allowing them for this invite; send. Test addresses are Mailosaur's, outside the tenant's allowed domains.
 * The words the form shows for these have not been seen in a trace, so none is quoted.
 *
 * It ends on the Users list, not on the notice "N invitations sent": that notice disappears by itself. On 27 Nov
 * 2026 a replay sent the invitations but missed the notice, the agent was handed the step, sent the same
 * addresses again, and got "0 invited · 14 refused … the email address is already in use".
 */
export const INVITE_BY_EMAIL =
  'open "Users" from the left navigation and invite these people by email: {emails}. They are test inboxes made for this run, not real people, and have not been invited before: sending these invitations is what this step is for, whatever earlier steps did with other test users. In the invite form, choose to invite by email addresses, not by a file, and type the addresses separated by commas. The form then warns that they are outside the allowed domains; the warning can take a moment to appear. Allow those addresses for this invite and send the invitations once. Invite nobody else. Then close the invite form, and stop when the Users list is shown';

/**
 * The status the console shows for a disabled person: "Inactive", as the Users list read on 27 Nov 2026. The brief
 * calls that state "Disabled" ("Points to note"): which word the screen should use is an open question for the
 * brief's author. Tests compare with this constant, so the answer changes one line.
 */
export const DISABLED_STATUS = 'Inactive';

/**
 * `agentContext` on every IAM describe — IAM's pages, vocabulary and its own "never touch" rules. What holds for
 * the whole console (navigation, lists, dialogs, loading; the admin's own account, the Tenant Owner, SSO, mail to
 * real people) is in the agent `context` in e2e.config.ts and is not repeated here.
 */
export const IAM_CONTEXT = [
  // Access profiles and client organizations are the MSP's (lib/tenant.ts): a direct customer's console has neither.
  tenant() === 'msp'
    ? 'The identity and access pages are under "People & Access" in the navigation: Users, Service accounts, Teams, Roles and Access profiles. "My sessions", the signed-in person\'s own sessions, is under "Account".'
    : 'The identity and access pages are under "People & Access" in the navigation: Users, Service accounts, Teams and Roles; this is a direct customer, so there are no access profiles and no client organizations. "My sessions", the signed-in person\'s own sessions, is under "Account".',
  `A disabled person shows status "${DISABLED_STATUS}". The source of truth of a person is Manual, SCIM or LDAP.`,
  `Test data is only what has a name or an email starting with "${IAM_PREFIX}-". Every other person, service account, team, role and access profile belongs to the people who use this tenant: open it only to read it, and change it only where the instruction names it.`,
  'When a step needs a person (the owner of a service account, the holder of a role or of an access profile), it is the test user the instruction names, never anyone else.',
  'A person whose source of truth is SCIM or LDAP is managed by a directory: a warning about changing such a person is read and then cancelled, never confirmed.',
  ...(tenant() === 'msp' ? ['The client organization "acme" is not test data: it may be picked in an organization picker, and is never renamed, changed or removed.'] : []),
].join(' ');
