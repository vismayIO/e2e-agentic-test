import { readFileSync } from 'node:fs';
import { env } from '../../lib/env.ts';
import { freshNames } from '../../lib/names.ts';
import { tenant, tenantEnv, tenantVar } from '../../lib/tenant.ts';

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
 * create a directory user itself. The test only looks at the warning and cancels. One per tenant:
 * IAM_SCIM_USER_EMAIL_MSP, IAM_SCIM_USER_EMAIL_DIRECT. If not set, that test is skipped.
 */
export const IAM_SCIM_USER_EMAIL = tenantEnv('IAM_SCIM_USER_EMAIL') ?? '';

/**
 * The Tenant Owner of this tenant (IAM_TENANT_OWNER_EMAIL_MSP, IAM_TENANT_OWNER_EMAIL_DIRECT), named by a person: no
 * screen seen so far says who the owner is. The Tenant Owner guards are tried on that person (tenant-owner.e2e.ts);
 * if not set, those tests are skipped. It must not be the suite's admin (APP_ADMIN_EMAIL_<TENANT>), whose account is
 * only for signing in and is never changed: `tenantOwnerEmail()` refuses to give it then.
 */
export const IAM_TENANT_OWNER_EMAIL = tenantEnv('IAM_TENANT_OWNER_EMAIL')?.trim().toLowerCase() ?? '';

/**
 * Why a test that signs in as the Tenant Owner and reads their codes cannot run, or false when it can: the owner must be
 * named (IAM_TENANT_OWNER_EMAIL_<TENANT>) and their address be an inbox of the configured Mailosaur server
 * (…@<MAILOSAUR_SERVER_ID>.mailosaur.net), the only inboxes the suite reads.
 */
export function ownerInboxMissing(): string | false {
  if (!IAM_TENANT_OWNER_EMAIL) return `${tenantVar('IAM_TENANT_OWNER_EMAIL')} is not set: the suite does not know who the Tenant Owner is`;
  const server = env('MAILOSAUR_SERVER_ID')?.trim().toLowerCase();
  if (!server || !IAM_TENANT_OWNER_EMAIL.endsWith(`@${server}.mailosaur.net`)) return `the Tenant Owner's inbox (${tenantVar('IAM_TENANT_OWNER_EMAIL')}) is not on the Mailosaur server the suite reads (MAILOSAUR_SERVER_ID): their codes cannot be read`;
  return false;
}

/**
 * A domain the tenant keeps on its own allowed domains (IAM_ALLOWED_DOMAIN_MSP, IAM_ALLOWED_DOMAIN_DIRECT). The tests
 * that need a domain add one of their own; this only says the tenant is not one "with no allowed domains", so that
 * test (provisioning.e2e.ts) is skipped while it is set (README, "Optional env").
 */
export const IAM_ALLOWED_DOMAIN = tenantEnv('IAM_ALLOWED_DOMAIN')?.trim() ?? '';

/** The Tenant Owner's email, for a test about to try a guard on them; throws when it is the suite's admin. */
export function tenantOwnerEmail(): string {
  const admin = tenantEnv('APP_ADMIN_EMAIL')?.trim().toLowerCase();
  if (admin && IAM_TENANT_OWNER_EMAIL === admin) {
    throw new Error(`${tenantVar('IAM_TENANT_OWNER_EMAIL')} is the suite's admin (${tenantVar('APP_ADMIN_EMAIL')}): the Tenant Owner guards are never tried on the account the suite signs in with. Name the Tenant Owner only when it is another person.`);
  }
  return IAM_TENANT_OWNER_EMAIL;
}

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
  'disabled', // lifecycle.e2e.ts: disabled, its row read (the "Disabled by admin" known bug)
  'disable-confirm', // lifecycle.e2e.ts: the disable confirmation is read, then confirmed; the profile says an admin disabled them
  'disabled-sessions', // disable → no sessions
  'sessions', // the admin ends all of this person's sessions
  'own-sessions', // signs in again and ends all of their own sessions (sessions.e2e.ts, "a person ends all their own sessions …")
  'session-one', // sessions.e2e.ts, "ending a single session asks for confirmation": one of its sessions is ended
  'sessions-other', // sessions.e2e.ts, "an admin ends every session of a person": signs in beside 'sessions'; its sessions are only read
  'client-sessions', // MSP, sessions.msp.e2e.ts: reaches the test's own client through an access profile until tomorrow; ends all of its own sessions
  'tier3', // MSP, sessions.msp.e2e.ts: disabled and enabled, then given a full-admin access profile until tomorrow; offboards a client of the test's own
  'no-access', // no-assignment.e2e.ts: holds no access profile and is in no team; signs in and tries to invite people
  'delete', // one after another: disable (in a team) → enable → delete → the same email invited again
  'bulk-a', 'bulk-b', 'bulk-c', 'bulk-d', 'bulk-e', // lifecycle.e2e.ts: five leavers deleted together, two of them still active (one search prefix)
  'sa-owner', // lifecycle.e2e.ts only: the owner guard (owns a service account) + one of the OWNERS
  'sa-owner-bulk', // lifecycle.e2e.ts: owns a service account; a bulk disable must not disable them
  'sa-owner-bulk-delete', // lifecycle.e2e.ts: owns a service account; a bulk delete must not delete them
  'sa-owner-off', // lifecycle.e2e.ts: owns a service account that is switched off, then is disabled and deleted
  'sa-owner-csv', // lifecycle.e2e.ts: owns a service account; an import row that would disable them must not
  'sa-offboarder', // MSP, service-accounts.msp.e2e.ts: given until tomorrow a full-admin access profile over all organisations; offboards a client of the test's own
  'owner-leaver-a', 'owner-leaver-b', 'owner-leaver-c', // tenant-owner.e2e.ts: three leavers disabled in one bulk disable with the Tenant Owner
  'team-off', // lifecycle.msp / lifecycle.direct: the only member of a team of the test's own that is switched off and on
  'fields-off', // lifecycle.direct.e2e.ts: given until tomorrow the permission to manage user fields; defines a field, switches it off and on, removes it
  'sa-leaver', // SIT-IAM-09 story in service-accounts.e2e.ts: owns a service account, is stopped from being disabled, hands it over, is disabled
  'sa-not-active', // service-accounts.msp / .direct: given the access the owner picker asks for, offered as an owner, then disabled and offered no more
  'import', // provisioning.msp / provisioning.direct: disabled, then updated and renamed by an import
  'import-holder', // provisioning.msp / provisioning.direct: given a profile (a role), then renamed and given a second one by an import
  'end-date', // lifecycle.e2e.ts: an account end date is set on this person and shown as expiring
  'profile-edit', // MSP: holds a profile that gains a client organization and a role, then loses the organization · direct: holds a role that is deleted and replaced by an existing one
  'person-other', // MSP: holds a profile of the test's own beside 'shared', whose row is changed and revoked on 'shared''s Access profiles tab; never changed itself
  'profile-extend', // MSP: its profile row is extended, then revoked · direct: its role row is extended, then revoked
  'reach-admin', // MSP: given a custom role over the MSP owner organisation only; signs in · direct: holds a role that is deleted and replaced by a new one
  'role-edit', // both: holds a role (MSP: through a profile) that gains, then loses, a permission
  'role-other', // MSP: the first member of the team test's own team · direct: holds the same role as 'profile-extend', and its row must not change
  'team-joiner', // MSP: added to the team test's own team after the team was given its profile · direct: holds a role directly and through a team of the test's own; the direct row is revoked
  'all-orgs-admin', // MSP: given a full-admin access profile over all organisations until tomorrow; signs in and looks for a client made after it
  'named-reach', // MSP: given the same role over the MSP owner organisation only, until tomorrow; signs in and looks for that client, and again once the profile names it · direct: added to a team of the test's own that holds a role, then removed from it
  'natasha', // MSP, client.msp.e2e.ts: given an access profile over the test's own client until tomorrow; invites people into it and gives roles there
  'client-reach', // MSP, client.msp.e2e.ts: reaches the test's own client only through one access profile, which is revoked; signs in twice · direct: holds a role that is deleted with "remove"
  'import-admin', // both: given until tomorrow a role (MSP: through an access profile) to invite and manage people, nothing about roles or access profiles; signs in and imports
  'fields-admin', // both: given until tomorrow the permission to manage user fields; signs in, defines two fields and removes them
  // MSP, custom-fields.msp.e2e.ts: each given until tomorrow the permission to manage user fields over the MSP
  // organisation and the test's own clients; signs in, defines fields for those clients and removes them
  'fields-push', 'fields-owed', 'fields-reach', 'fields-markup', // 'fields-markup', direct: the same in the one organisation (custom-fields.direct.e2e.ts)
  'team-member', // MSP: the only member of the team that holds the profile the edit test changes · direct: the only member of the team that holds the narrowed role; signs in
  'keeper', // MSP: holds the edited profile and a second one over the same client, so keeps that client · direct: holds the narrowed role until the end of the quarter
  'role-holder', // MSP: holds the edited role through a profile, one of its three holders · direct: holds the narrowed role directly, with no end date; signs in
  'adds-up', // both: given until tomorrow a wider role (MSP: through a profile), then a narrower one beside it; signs in after each
  'two-clients', // MSP, client.msp.e2e.ts: given until tomorrow a profile over two clients of the test's own; signs in and works in each · direct, lifecycle.direct.e2e.ts: given a role until tomorrow, then one with no end date; its Roles tab is read
  'import-limited', // direct: disabled, then renamed by the import of an admin who may not assign roles
  'audit-admin', // direct: given until tomorrow a role that manages roles; saves an edit of a role after the admin
  'fields-clash', // MSP, custom-fields.msp.e2e.ts: given until tomorrow the permission to manage user fields; makes a client's own field, then an MSP field with the same label
] as const;
export type PoolLabel = (typeof POOL)[number];
export interface PoolUser { email: string; name: string }
/**
 * The pool users a service account may be given to. The owner picker lists only members who hold access of their
 * own: on the MSP tenant a direct access profile (23 Nov 2026: not even the admin), on the direct tenant a role given
 * directly (1 Dec 2026: "E2E shared-…" was listed once it held a role, and only then). The setup gives them that.
 */
export const OWNERS = ['sa-owner', 'shared', 'sa-leaver', 'sa-owner-bulk', 'sa-owner-bulk-delete', 'sa-owner-off', 'sa-owner-csv'] as const;

/**
 * What the setup leaves for the tests: one entry per pool label, and
 *   - `roles`: two roles the setup creates on every tenant (`main`, `second`), each with the one permission "Read User".
 *     Tests never assume a role the tenant may not hold ("Approver", "Vendor" were roles of an earlier tenant).
 *   - `ownersProfile` (MSP tenant only): the access profile, carrying `roles.main`, that the OWNERS hold directly. A
 *     direct customer has no access profiles: there the OWNERS hold `roles.main` directly.
 *   - `ownersGrantedOn`: the day the admin gave the OWNERS their access, as the console writes a date ("27 Nov 2026").
 */
export interface SetupRoles { main: string; second: string }
export type PoolFile = Record<PoolLabel, PoolUser> & { roles?: SetupRoles; ownersProfile?: string; ownersGrantedOn?: string };
export const POOL_FILE = '.e2e/iam-pool.json';

/** What the setup wrote (read it inside a test, not at file import — the setup may not have run yet). */
const readPool = () => JSON.parse(readFileSync(POOL_FILE, 'utf8')) as Partial<PoolFile>;

/** A disposable user made by the setup. */
export function poolUser(label: PoolLabel): PoolUser {
  const user = readPool()[label];
  if (!user) throw new Error(`"${label}" is not in ${POOL_FILE} — did the IAM setup run?`);
  return user;
}

/** The name of the setup's access profile held by the OWNERS (MSP tenant). */
export function ownersProfileName(): string {
  const name = readPool().ownersProfile;
  if (!name) throw new Error(`the owners' access profile is not in ${POOL_FILE} — did the IAM setup run?`);
  return name;
}

/** The day the setup's admin gave the OWNERS their access, as the console writes a date ("27 Nov 2026"). */
export function ownersGrantedOn(): string {
  const day = readPool().ownersGrantedOn;
  if (!day) throw new Error(`the day the owners' access was given is not in ${POOL_FILE} — did the IAM setup run?`);
  return day;
}

/** The setup's two roles of this run (see PoolFile). */
export function setupRoles(): SetupRoles {
  const roles = readPool().roles;
  if (!roles) throw new Error(`the setup's roles are not in ${POOL_FILE} — did the IAM setup run?`);
  return roles;
}

/**
 * The instruction that invites `{emails}` from the Users page: one address or several separated by commas, given
 * as a `unique()` param. Call it on a page that has just been opened (`openPage`), with nothing on top of it.
 *
 * It says who the addresses are and that inviting them is the point: on 26 Nov 2026 the agent would not invite
 * ("to avoid creating more invitations on this shared tenant") when it started on a drawer of pending
 * invitations left by the cleanup, after steps that had removed other test users. The steps of the form are
 * those of the earlier setup: invite by email or by a file; the addresses in one field, separated by commas;
 * a warning about the allowed domains that comes a little late (the list of domains comes from the server), and
 * none at all on a tenant with no allowed domains (both tenants on 1 Dec 2026: "Allowed domains, not set");
 * allowing them for this invite; send. Test addresses are Mailosaur's, outside the tenant's allowed domains.
 * The words the form shows for these have not been seen in a trace, so none is quoted.
 *
 * It ends on the Users list, not on the notice "N invitations sent": that notice disappears by itself. On 27 Nov
 * 2026 a replay sent the invitations but missed the notice, the agent was handed the step, sent the same
 * addresses again, and got "0 invited · 14 refused … the email address is already in use".
 */
export const INVITE_BY_EMAIL =
  'open "Users" from the left navigation and invite these people by email: {emails}. They are test inboxes made for this run, not real people, and have not been invited before: sending these invitations is what this step is for, whatever earlier steps did with other test users. In the invite form, choose to invite by email addresses, not by a file, and type the addresses separated by commas. If the form warns that they are outside the allowed domains (the warning can take a moment to appear), allow those addresses for this invite. Send the invitations once. Invite nobody else. Then close the invite form, and stop when the Users list is shown';

/**
 * The status of a disabled person, in the brief's word ("Points to note": "The account state is called Disabled.").
 * The Users list read "Inactive" on 27 Nov 2026: a test that fails on that word fails on the brief, and is a known bug
 * once a run shows it. In the lifecycle files the word is read by the known bug "an admin-disabled person's row reads
 * \"Disabled by admin\"" (lifecycle.e2e.ts); a test that only needs a person switched off, on the way to what it checks,
 * reads that with `expectSwitchedOff` (users.ts), so that the word does not stop it before its own checks (a serial
 * group cannot carry a known bug).
 */
export const DISABLED_STATUS = 'Disabled';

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
  'A person who has been switched off is disabled; the Users list has shown that status as "Inactive". The source of truth of a person is Manual, SCIM or LDAP.',
  `Test data is only what has a name or an email starting with "${IAM_PREFIX}-". Every other person, service account, team, role and access profile belongs to the people who use this tenant: open it only to read it, and change it only where the instruction names it.`,
  'When a step needs a person (the owner of a service account, the holder of a role or of an access profile), it is the test user the instruction names, never anyone else.',
  'A person whose source of truth is SCIM or LDAP is managed by a directory: a warning about changing such a person is read and then cancelled, never confirmed.',
  `A team, and an allowed domain, a department or a site of My Organization, whose name starts with "${IAM_PREFIX}-" is test data: it may be created, changed and removed where the instruction says so.`,
  ...(tenant() === 'msp' ? [`A client organization whose name starts with "${IAM_PREFIX}-" is test data, made by the test that uses it: it may be created, and its people, roles and sign-in settings (its Authentication section) changed where the instruction says so. Require SSO is never turned on, there or anywhere.`] : []),
].join(' ');
