import type { ClauseMap } from '../../lib/brief.ts';
import type { Tenant } from '../../lib/tenant.ts';

/**
 * Coverage of docs/organisation/acceptance-brief.md (OM and IEI ids).
 *   GAPS: ids no test can check, and why: what is missing (data, a permission, infrastructure, time).
 *   CLAUSES: every clause of every id that has a test, quoted from `node lib/brief.ts organisation`, with the test
 *   that checks the whole clause or the reason it cannot be checked whole. A behaviour or an example is one clause of
 *   several sentences: where tests check parts of it, the entry says which test checks which part and what the rest
 *   needs, and the id reads "partial".
 */

const IDP = 'needs an identity provider app (Okta, Entra ID or another) set up for a test organization, whose connection test the platform can run';
const SCIM_CLIENT = 'needs a SCIM client that pushes joiners and leavers with a test organization\'s credential';
const SIGNUP = 'needs a Tenant Management signup run on demand (a new direct tenant, and one that fails partway): the suite tests a direct tenant that already exists';
/** Only where the brief names two different admins (BEH-OM-04, EX-OM-12.1); one admin on two tabs is tested instead. */
const RACE = 'needs two logins at once, one per admin, on the same client at the same moment: two logins need two browser contexts, and the runner gives a test one (its tabs share one login)';
/** The direct tenant's one organization is the one the suite's admin signs in to. */
const SECOND_DIRECT = 'needs a second direct organization: a direct tenant has one, and the suite\'s admin signs in to it';
const DNS = 'needs a domain whose DNS the test can change (a CNAME record) and the certificate the platform then issues';
const SLOW = 'needs a source of another module (such as IAM\'s members) made slow or down on demand';
const API = 'needs a direct request to the server\'s API: the agent-only tests act on the screen only';
const TIME = 'time must pass (a scheduled time, months, or the 7-day hold)';
const SCENE = 'sets the scene: nothing to check';
const SITES_IMPORT = 'a sites import of 300 rows takes the 296 good ones while the admin keeps working, and gives a reason beside each bad row';
const DEPARTMENTS_IMPORT = 'a departments import skips a row whose parent does not exist, and the rows below it';
const STRUCTURE = 'a client\'s structure, imported as sites and a department tree with a headquarters, is in place';
const ONE_HQ = 'at most one site is the headquarters: a new headquarters takes the mark from the old one';
/** SIT-OM-12 is Ajay's: the same three tests as the client's own admin (unmarked); the MSP admin's keep the known bugs of 1 Dec 2026. */
const AJAY = ', as the client\'s own admin';
const SITES_IMPORT_AJAY = SITES_IMPORT + AJAY;
const DEPARTMENTS_IMPORT_AJAY = DEPARTMENTS_IMPORT + AJAY;
const ONE_HQ_AJAY = ONE_HQ + AJAY;
const DELETED_DEPARTMENT = 'deleting a department deletes its branch, after a warning with the count, and a person\'s record then reads "Deleted department"';
const OVER_LIMITS = ['a sites file over 1,000 rows is refused', 'a sites file over 2 MB is refused', 'a departments file over 1,000 rows is refused', 'a departments file over 2 MB is refused'];
const OVER_LIMITS_AJAY = OVER_LIMITS.map((t) => t + AJAY);
const MSP_NOTE = 'an MSP note on a client is kept, and the client\'s own admin never sees it';
/** SIT-OM-08, offboarding.msp.e2e.ts: only clients the tests made are offboarded. */
const WRONG_CLIENT = 'an offboarding opened on a client names that client, and Cancel after its steps leaves the client as it was';
const IMPACT = 'the first step of an offboarding shows that the client\'s SSO and SCIM will be cut, and the export is off until switched on';
const EXPIRED = 'an offboarding\'s code is refused once it is more than 10 minutes old, and a fresh one then completes it';
const TWICE = 'of two offboardings of one client, the one taken on from a screen loaded before the other finished is refused, and the client is offboarded once';
const SLUG_RACE = 'of two create forms holding the same new slug, the one submitted second is refused as taken';
const POLICY_RACE = 'of two saves of a client\'s security policy at once, the second is refused';
const NO_PERMISSION = 'an admin not allowed to suspend or offboard finds Suspend, Reactivate and Offboard on no client row and in no client\'s actions';
const SUSPEND_ONLY = 'an admin allowed to suspend but not to offboard finds Suspend and Reactivate, and Offboard on no client row and in no client\'s actions';
const OFFBOARD_ONLY = 'an admin allowed to offboard but not to suspend finds Offboard, and Suspend and Reactivate on no client row and in no client\'s actions';
const DIRECT_READER = 'on a direct customer, a person not allowed to manage sign-in or provisioning reads the Authentication and SCIM provisioning sections with nothing to change';
/**
 * No run has shown the offboarding's code step yet (4 Dec 2026). Read from BEH-OM-15 ("runs only after … entered a
 * six-digit emailed code"), an accepted code runs the offboarding; if a run shows a confirmation after the code, the
 * used code can be entered again there, and this becomes a test.
 */
const USED_SAME = `a used code offered again to the offboarding that used it: once accepted, the offboarding runs, so the screen can offer a used code only to another client's offboarding (OFFBOARDED), which refuses any code it did not send; offering it again to the same offboarding ${API}`;
const LOCKED = 'five wrong codes lock the offboarding for 15 minutes, reopening keeps the lock and no code works meanwhile, and after it an old code is refused and a fresh one completes it';
const OFFBOARDED = 'an offboarding ends the client\'s people\'s access and its portals, runs once, its code works no more, and no other client is touched';
const FULL_CREATE = 'a client exists once Save & create organization is pressed after every step';
const CANCELLED = 'a create cancelled halfway through leaves nothing behind';
const SKIP_SETUP = 'Skip setup & create makes the client Active at once with Missing details, and filling Edit details clears the mark';
/** Account Manager for every client, for a few minutes (`alone`; the user allowed acme's mark meanwhile, 2 Dec 2026). */
const ALL_CLIENTS = 'a required attribute with no default for all clients marks an older client until it is filled, never stops Skip setup & create, and Save & create organization takes its value';
const MARK = 'Missing details stays until every system field and required attribute is filled';
const ONE_EMPTY = 'Missing details stays while any one system field is empty, and goes once it is filled';
const SLUG_ONCE = 'a create with another organization\'s slug typed never gives a second client that slug';
const PORTAL_PATH = 'a client made with Save & create organization has its portal at its MSP\'s address followed by its slug';
const POLICY_SAVED = 'a lowered session timeout and session limit are kept once saved, with no count shown first';
const POLICY_MEMBERS = 'lowering a client\'s session limit ends its members\' oldest sessions, with no count shown first, and their next sign-in keeps to it; no other client\'s sessions change';
const POLICY_IDLE = 'a shorter session timeout ends a member\'s session once it has sat idle that long, and they sign in again under it';
const SUBDOMAIN = 'a subdomain may be added while another client lists its parent domain, and both stand';
const PLACING = 'nobody is placed in a client by their email domain: a person of a domain two clients list joins one only when invited by hand';
const DIRECT_NOTHING_MSP = 'a direct customer sees no client list, no Suspend or Offboard, no contacts, no tags and no setup wizard';
const DIRECT_POLICY = 'a direct customer\'s security policy is kept once saved';
const DIRECT_DOMAIN = 'a direct customer adds an allowed domain';
const DIRECT_SITES = 'a direct customer adds two sites, each name once';
const DIRECT_ATTRIBUTE = 'a direct customer defines an attribute with no scope to choose';
const DIRECT_HOST = 'a direct customer\'s portal is at a host of its own, with no path after it';
const DIRECT_LINK = 'a direct customer reaches no client list and no lifecycle action by the client list\'s address';
const DIRECT_ENTRA = 'a direct customer adds a Microsoft Entra ID connection, and its secret is never shown again';
const OWN_ADMIN_BRANDS = 'a client\'s own admin applies its theme color and logos, sets and verifies a Custom URL, gives a portal its own domain, makes another portal primary and deletes the old one, with no MSP admin';
/** Skipped unless ORGANISATION_PLAN_MSP is Enterprise: the brief states the hiding for Enterprise only. */
const OWN_ADMIN_HIDES_FOOTER = 'on Enterprise, a client\'s own admin hides the Powered by footer, and the portal shows none';
const HELD_HOST = 'a hostname another organization\'s Custom URL holds is refused as a Custom URL and as a portal\'s own domain';
const PORTAL_HELD_HOST = 'a hostname another organization\'s portal holds as its own domain is refused as a Custom URL and as a portal\'s own domain';
const UNVERIFIED_HELD = 'open question for the brief\'s author: whether a hostname saved on another organization and not verified counts as "already used", or only a verified one; HELD_HOST and PORTAL_HELD_HOST read that a saved one does';
const CUSTOM_URL = 'a Custom URL of the organization\'s own shows its CNAME record and can be verified, and the portals keep their default addresses';
const DOMAIN_FAILS = 'a portal whose own domain fails verification leaves every other portal as it was';
const SCHEDULED = 'a scheduled suspension keeps the client Active with a clock, and offers Suspend now and Cancel suspension';
const UNTIL_THEN = 'until its scheduled suspension a client works as normal: its details can be changed, its portals work, its people sign in to it and its technician reaches it';
const ON_THE_MINUTE = 'a scheduled suspension cuts the client on its minute, ends its live sessions and refuses its sign-in, and only that client';
const READ_ONLY = 'a suspended client\'s configuration can be read but not changed';
const EVERYONE_ELSE = 'on a suspended client, an MSP admin not allowed to suspend changes nothing of its configuration either';
const STILL_OPEN = 'on a suspended client the MSP can still change the MSP note, tags and contacts';
const SUSPENDED_ACTIONS = 'a suspended client can be reactivated or offboarded, its audit log opened and its data exported';
const SUSPENDED_OFFBOARDED = 'a suspended client can be offboarded';
const PAUSED = 'a suspended client\'s portals show a paused page';
const KEVIN = 'a technician who reaches a client through an access profile no longer reaches it once it is suspended';
const CARRIES_ON = 'suspending a client leaves every other client Active and working';
const REACTIVATED = 'reactivation brings back exactly what was there, with nothing to re-enter';
const STAYS = 'a suspension stays in force: an hour later the client is still Suspended and its people are still refused';
/** The hour STAYS watches is what a night's run holds; a suspension of days or months is not. */
const LIFT_LATER = `a lift after more than the hour a night's run watches (days or months): ${TIME}`;
/** SIT-OM-13 and SIT-OM-14: the client's own admin and the MSP technician, and the attributes they see. */
const TYPE_LOCKED = 'an attribute\'s type is picked first from twelve, Required and Default are separate, and the type never changes';
const VALUES_GONE = 'deleting an attribute hides its values on the client\'s pages and in the client list';
const FILTER_GONE = 'a deleted attribute is no longer a filter of the client list';
const SHARED_GONE = 'deleting an attribute shared with a client hides its values on the client admin\'s pages';
const EDIT_ONLY = 'Edit details changes only the fields that were changed';
const REQUIRED_MARK = 'a required attribute kept for the MSP marks each client it applies to Missing details until it is filled, and an optional one shared to edit never does';
const SHARED_ONLY = 'a client\'s own admin edits the attribute shared to edit and only it, sees the one shared to view, and never sees the one kept for the MSP';
const LANDS = 'a client\'s own admin lands on their organization\'s page, not on a list, and is offered no Suspend, Offboard, MSP note or tags';
const OWN_DETAILS = 'a client\'s own admin edits its details and replaces its primary contact, and is not offered removing it';
const OWN_POLICY = 'a client\'s own admin shortens its session timeout and opens its audit log';
const OKTA_KEVIN = 'a client\'s own admin adds a "Contractor Okta" connection with JIT off; an MSP technician without the sign-in permission reads it with no Add, switch or menu, cannot change the security policy, and is offered no SCIM setup';
const OWN_PARTS = 'a client\'s own admin adds a site, a department, a Custom URL and, given the permission, an allowed domain';
const WITHHELD = 'a client\'s own admin not given the allowed-domains permission cannot change the allowed domains, and changes the security policy even without its permission';
/** SIT-OM-16, offboarding.msp.e2e.ts and audit.msp.e2e.ts. */
const TRAIL = 'an offboarding\'s audit entry says who offboarded the client, when, why, with the consent and the verified code; during the hold the client is read-only, can still be exported, and offers nothing that moves its purge';
const HOLD_REACH = 'during the hold only the MSP\'s admins reach an offboarded client: a technician who reached it through an access profile no longer does';
const HOLD_SLUG = 'an offboarded client\'s slug stays taken during its hold';
const LIFECYCLE_AUDIT = 'a lifecycle change writes one entry with who, when, from, to and reason';
/** SIT-IEI-01 to 03, sign-in-setup.msp.e2e.ts. */
const SAML = 'an Okta SAML connection takes its values from an uploaded metadata file and keeps its label and JIT, and OneOps\'s two values to copy stay the same after a later file and label';
const UNTESTED = 'a connection that has not passed Test & activate is not live and puts no button on the client\'s sign-in screen';
const NO_LIVE_SSO = 'Require SSO cannot be switched on for a client with no live connection';
const BREAK_GLASS = 'a client\'s own admin adds himself and active members to the break-glass list, up to three accounts, removes his own, and refills the place of a member switched off';
const SCIM = 'SCIM set up from Okta by a client\'s own admin is Active with "No push yet" and shows its credential once; revoking it says how many people are no longer removed automatically';
const GUEST = 'needs a guest of a client organization: no screen the traces up to 2 Dec 2026 showed makes a person a guest, and IAM\'s brief and tests name no guest: open question for the brief\'s author: how a member of a client becomes a guest';
/** BEH-OM-03 and BEH-OM-04, clients.msp.e2e.ts. */
const UNIQUE_NAME = 'the name of a client is unique in the tenant';
const BAD_SLUG = 'no client gets a portal slug that is not 2 to 40 lowercase letters, digits or hyphens';
const OWN_SLUG = 'the slug of the MSP\'s own organization is refused for a client as taken';
const OWN_NAME = 'the name of the MSP\'s own organization is refused for a client';
/** The direct customer's version (my-organization.direct.e2e.ts); the MSP's also reads EX-OM-08.1's "stays Active". */
const MY_ORG_NO_LIFECYCLE = 'My Organization offers no Suspend and no Offboard';
const MY_ORG_NO_LIFECYCLE_MSP = 'My Organization offers no Suspend and no Offboard, and stays Active';
const OTHER_CLIENT = 'a client\'s own admin who opens another client\'s page or its Authentication section by its link is refused and sees nothing of it, and does not find it by search';
/** Batch of 2 Dec 2026: BEH-OM-07 to 25, BEH-IEI-01 to 06 and their examples. */
const LIST_ONLY_CLIENTS = 'My Organization is never in the client list';
const EVERY_STATUS = 'the client list holds every status until a status is picked, and the Suspended filter shows only suspended clients';
const ALL_PAGES = 'search and filters run over all clients, not only the page loaded';
const BY_DOMAIN = 'search finds a client by its allowed domain';
const BY_TAG = 'the tag filter shows only clients with that tag';
const OPENED = 'a client\'s page opens with its name in its header and facts about it';
const ATTR_FILTERS = 'an attribute of every type can be a filter of the client list';
const HEALTH_NAMES = 'Configuration health names allowed domains, SSO, SCIM and the security policy, and counts an added allowed domain';
const HEALTH_POLICY = 'Configuration health counts a security policy the admin has saved';
const HEALTH_SIGN_IN = 'Configuration health counts SCIM while it is on, and no SSO for a connection that is not live';
const NOTICES = 'suspending and reactivating a client tell its primary contact, plus the contacts the admin ticks';
const NOTICE_REPLACED = 'replacing the primary contact changes who is told of a suspension';
const CONTACT_ACCESS = 'a client\'s contacts have no platform access';
const SCHEDULE_RANGE = 'a suspension is never scheduled in the past or more than 365 days ahead, and is up to 365 days ahead';
const SUSPEND_NOW_CANCELS = 'a lifecycle change cancels the schedule: Suspend now leaves no scheduled suspension, and a Cancel suspension from a screen loaded before it is refused';
const OFFBOARD_CANCELS = 'offboarding a client with a scheduled suspension cancels the schedule';
const NO_CONSENT = 'an offboarding does not run without the consent ticked';
const RESEND = 'an offboarding\'s code is sent again at most three times';
const SCIM_CUT = 'an offboarding stops the client\'s SCIM provisioning';
const CODE_LASTS = 'an offboarding\'s code is accepted until it is 10 minutes old';
const PAST_MSP = 'a client\'s own admin lengthens the session timeout past what the MSP set, opens View audit log, and sees no MSP note, tag or MSP-only attribute';
const POLICY_RANGE = 'a session timeout or session limit outside the platform\'s range is refused';
const RENAMED = 'a renamed site or department shows its new name on a person\'s record, and a deleted site reads "Deleted site"';
const AT_LIMIT = ['a sites file of 1,000 rows under 2 MB is imported whole', 'a departments file of 1,000 rows under 2 MB is imported whole'];
/** BEH-OM-20's file limits on the direct customer's own organization (`alone`, my-organization.direct.e2e.ts). */
const DIRECT_LIMITS = [...OVER_LIMITS, ...AT_LIMIT].map((t) => `on a direct customer, ${t}`);
const DIRECT_DEPT_UNIQUE = 'on a direct customer, department names are unique within the organization';
const DIRECT_IMPORT = 'a direct customer\'s sites import takes the good rows and gives a reason beside the bad one';
const DIRECT_BRANCH = 'on a direct customer, deleting a department deletes its branch, after a warning with the count';
const DIRECT_PORTAL = 'a direct customer\'s organization has one primary portal';
const DIRECT_MOTADATA = 'a direct customer\'s Motadata host is refused as a Custom URL, and no certificate is uploaded';
const MOTADATA = ['a Motadata host is refused as a Custom URL', 'a Motadata host is refused as a portal\'s own domain'];
const REQUIRED_SAVE = 'Edit details saves only once every required attribute the admin may edit has a value';
const NARROWED = 'narrowing an attribute\'s scope hides its values on the clients it no longer applies to';
const NARROWED_FILTER = 'a narrowed attribute\'s filter no longer finds the clients it no longer applies to';
const NARROWED_SHARED = 'narrowing an attribute shared with clients hides its values on the pages of the client it no longer applies to, as its own admin sees them';
const SCHEDULE_AUDIT = 'scheduling a suspension and cancelling it each write one entry with who and when';
const SIGN_IN_AUDIT = 'every sign-in and provisioning setup change of a client writes one audit entry saying who, when and what';
const ATTRIBUTE_AUDIT = 'setting an attribute\'s value on a client writes one entry in its audit log';
/** BEH-OM-18 on the direct customer's own organization, each set back to the value in force (`alone`). */
const DIRECT_LIMIT_ENDS = 'on a direct customer, lowering the concurrent session limit ends the oldest sessions of a person above it';
const DIRECT_IDLE = 'on a direct customer, a shorter session timeout ends a session idle that long at its next check';
const DIRECT_EDIT_AUDIT = 'an edit of a direct customer\'s details writes one audit entry';
const FAILING = 'a connection whose test fails is not live and puts no button on the sign-in screen, and an eleventh test within the hour is refused';
const KEPT_PROTOCOL = 'a client\'s connection keeps its protocol, and its saved secret is never shown again';
const JIT_DEFAULT = 'JIT is per connection and off by default';
const DIRECT_JIT = 'on a direct customer, JIT is per connection and off by default';
const SCIM_ROTATE = 'a client has one SCIM connection, and its credential is rotated at most five times an hour';
const HELD = 'while a client is suspended its connection, break-glass list and SCIM stay as they were and cannot be changed, and reactivation brings them back untested';
const MARK_ORDER = 'Missing details stays once the four system fields are filled with Account Manager empty, and goes only when it has a value too';
const SIGN_IN_SCREEN = 'the sign-in screen shows one button per live connection, then "Email me a sign-in code"';
/** The direct customer's own organization, changed for a while (`alone`, my-organization.direct.e2e.ts). */
const DIRECT_PLACING = 'on a direct customer, an allowed domain places nobody, and an organization with no allowed domains is valid';
const DIRECT_FAILING = 'on a direct customer, a connection whose test fails is not live and puts no button on the sign-in screen, and an eleventh test within the hour is refused';
const DIRECT_BREAK_GLASS = 'on a direct customer, the break-glass list holds up to three active members, and the place of one switched off is refilled';
const DIRECT_SCIM = 'on a direct customer, SCIM set up from Okta is Active at once and shows its credential once, is rotated at most five times an hour, and its revoke says how many people are no longer removed automatically';
const DIRECT_HQ = 'on a direct customer, at most one site is the headquarters: a new headquarters takes the mark from the old one';
const DIRECT_PRIMARY = 'on a direct customer, a primary portal cannot be deleted';
const DIRECT_SITE_AUDIT = 'on a direct customer, adding a site writes one audit entry, and opening the audit log writes none';
const DIRECT_ATTRIBUTE_AUDIT = 'on a direct customer, defining an attribute writes one audit entry';
const DIRECT_DRAFT = 'a direct customer\'s security policy edits are a draft until saved';
const DIRECT_RANGE = 'on a direct customer, a session timeout pushed past the top of its range is kept within it';
const DIRECT_LIMIT_RANGE = 'on a direct customer, a concurrent session limit pushed past the top of its range is kept within it';
const DIRECT_LIMIT_BOTTOM = 'on a direct customer, a concurrent session limit pushed past the bottom of its range is kept within it';
const DIRECT_PORTAL_DOMAIN = 'on a direct customer, a portal\'s own domain is proved by a CNAME record only, and its failed verification leaves every other portal as it was';
const DIRECT_CUSTOM_URL = 'on a direct customer, a Custom URL is proved by a CNAME record only, and until verified the portal keeps its default address over HTTPS';
const DIRECT_MOTADATA_PORTAL = 'on a direct customer, a Motadata host is refused as a portal\'s own domain, and no certificate is uploaded';
const DIRECT_SAML = 'on a direct customer, a SAML connection\'s imported values are shown for review, and its protocol and the values to copy never change';
const LOGO = 'a client\'s sign-in screen shows the logo uploaded for it';
const DIRECT_POLICY_RACE = 'on a direct customer, of two saves of the security policy at once the second is refused';
const DIRECT_REQUIRED_SAVE = 'on a direct customer, Edit details saves only once every required attribute the admin may edit has a value';
const DIRECT_EDIT_ONLY = 'on a direct customer, Edit details changes only the fields that were changed';
const DIRECT_VALUES_GONE = 'on a direct customer, deleting an attribute hides its values on the organization\'s pages';
const DIRECT_RENAMED = 'on a direct customer, a person\'s record shows a renamed site and department by their new names, and "Deleted site" and "Deleted department" once they are deleted';
/** Require SSO on the direct customer's organization: the user's rule (2 Dec 2026) keeps it off there. */
const DIRECT_REQUIRE_SSO = 'Require SSO is never switched on for the organization the suite\'s admin signs in to (the user\'s rule, 2 Dec 2026), and a direct tenant has no other organization: needs a second direct organization';
/**
 * The tenant each configuration of the brief (part 5) is on (lib/tenant.ts). A client of an MSP, and its own admin,
 * live in the MSP's tenant. `npm run verify` uses it to check that a situation's tests run only where that situation is.
 */
export const TENANT_OF: Readonly<Record<string, Tenant>> = {
  'CFG-OM-A': 'direct', // direct customer
  'CFG-OM-B': 'msp', // MSP with many clients
  'CFG-OM-C': 'msp', // whitelabelled client
  'CFG-OM-D': 'msp', // the client's own admin
  'CFG-OM-E': 'msp', // the MSP's own organization
  'CFG-OM-F': 'msp', // a client set up in a hurry
};

export const GAPS: Readonly<Record<string, string>> = {
  'EX-IEI-01.1': `${IDP}, with a new secret whose test fails on demand`,
  'EX-IEI-04.1': `Require SSO goes on only with a live connection (BEH-IEI-04), here on a client the test would make: ${IDP}`,
  'EX-IEI-05.1': SCIM_CLIENT,
  'EX-OM-01.1': `needs two organizations with SCIM, each with its own credential, and ${SCIM_CLIENT}`,

  'EX-OM-07.1': SLOW,
};

export const CLAUSES: ClauseMap = {
  'SIT-OM-01': {
    // The slug filling in, and a taken slug refused (a known bug: the client is created with the slug suffixed).
    'Hardik opens Create organization and types Gamma Solutions and its contact email. The slug fills in as gamma-solutions; finserve-bank is refused as taken.': { tests: ['the slug fills in from the name', 'a slug another organization holds is refused as taken'] },
    // FULL_CREATE fills every step but the attribute and reads back each value after the save (website, address,
    // industry, employee range, lowered timeout, allowed domain, the one site as headquarters, theme color, tag);
    // ALL_CLIENTS fills them with the required Account Manager, and reads its value back.
    'He fills the other steps: business details, security policy, an allowed domain, a first site as headquarters, a theme color, tags and the required Account Manager.': { tests: [FULL_CREATE, ALL_CLIENTS] },
    // PORTAL_PATH is a known bug: the slug is a subdomain.
    'He presses Save & create organization. The client exists, with its portal at northbridge.motadata.com/gamma-solutions.': { tests: [FULL_CREATE, PORTAL_PATH] },
    'A colleague who cancels halfway through leaves nothing behind.': { test: CANCELLED },
    'For the next client Om fills only Essentials and presses Skip setup & create. It is Active at once and shows Missing details.': { test: 'Skip setup & create makes the client Active at once with Missing details, and filling Edit details clears the mark' },
    'A week later Hardik fills Edit details, and the mark goes.': { tests: [SKIP_SETUP], gap: `the client being a week old when Edit details is filled: ${TIME}; the test fills it minutes after the create` },
    // FULL_CREATE and ALL_CLIENTS: after the one save, the client is Active with no Missing details.
    'One save and the client is ready. Nobody finds a half-made organization later.': { tests: [FULL_CREATE, ALL_CLIENTS, CANCELLED], gap: 'a save that fails partway needs the server made to fail a create half done, on demand' },
    'anything left after Cancel': { test: CANCELLED },
    // The refusal (a known bug: suffixed), no second client holding a taken slug, and the second of two forms racing refused.
    'two clients with one slug': { tests: ['a slug another organization holds is refused as taken', SLUG_ONCE, SLUG_RACE] },
    'a slug edited after create': { test: 'a slug never changes after create' },
    'Skip setup & create refusing while a required attribute is empty': { test: ALL_CLIENTS },
    'the mark clearing too early or never': { tests: [SKIP_SETUP, MARK, ONE_EMPTY, ALL_CLIENTS] },
  },
  'SIT-OM-03': {
    // Landing on My Organization (the navigation entry marked when the console first opens) and Active; the portal's
    // default address a host alone, with no path (DIRECT_HOST, every night), and compared exactly with
    // ORGANISATION_PORTAL_HOST_DIRECT (skipped while it is not set).
    'Lighthouse Analytics finishes its signup (TM). Pratik lands on My Organization, already Active, with its portal at lighthouse.motadata.com.': { tests: ['a direct customer lands on My Organization, already Active', DIRECT_HOST, 'a direct customer\'s portal is at its own address'], gap: `the signup itself ${SIGNUP}; the exact host needs ORGANISATION_PORTAL_HOST_DIRECT set to the direct tenant's own address (the brief's "lighthouse.motadata.com"): no screen of the tenant states what the address should be` },
    'He sees no client list, no Suspend or Offboard, no contacts, no tags and no setup wizard.': { test: DIRECT_NOTHING_MSP },
    'He sets the security policy, adds an allowed domain and two sites, and defines an attribute with no scope to choose.': { tests: [DIRECT_POLICY, DIRECT_DOMAIN, DIRECT_SITES, DIRECT_ATTRIBUTE] },
    'He adds an SSO connection for Microsoft Entra and enters its Issuer URL, Client ID and secret.': { test: DIRECT_ENTRA },
    'Test & activate passes, and "Continue with Microsoft Entra ID" is on the sign-in screen.': { gap: `a passing test and the live connection it makes: ${IDP}` },
    'A signup that fails partway leaves neither a tenant nor an organization (TM).': { gap: SIGNUP },
    // DIRECT_NOTHING_MSP reads, over the navigation and every tab, header and menu of My Organization: no client list,
    // Suspend (scheduling included), Reactivate or Offboard, contacts, tags, MSP note, Missing details, Export org data,
    // hold or purge, setup wizard, and no other organization in the switcher; DIRECT_LINK: no client list by its address.
    'Pratik runs his own organization and its sign-in from the first day, and sees nothing only an MSP needs.': { tests: [DIRECT_NOTHING_MSP, DIRECT_LINK, DIRECT_POLICY, DIRECT_DOMAIN, DIRECT_SITES, DIRECT_ATTRIBUTE, DIRECT_ENTRA], gap: `"from the first day" ${SIGNUP}; his sign-in running through the connection (Test & activate passing, the connection live) ${IDP}; a portal slug: open question for the brief's author: the glossary makes the portal slug "a client's address under its MSP", yet "Any portal can be primary. The primary portal cannot be deleted, and its slug is locked" speaks of every portal, so whether a direct customer's portals may show a slug is not stated` },
    'a lifecycle action reachable by link or API': { tests: [DIRECT_LINK, DIRECT_NOTHING_MSP], gap: `by API ${API}` },
    'a tenant with no organization, or the reverse': { gap: `the direct tenant holding its organization is checked by "a direct customer lands on My Organization, already Active"; an organization with no tenant, or a tenant left without one, ${SIGNUP}` },
    'an attribute screen asking for a scope': { test: 'a direct customer defines an attribute with no scope to choose' },
    'the secret shown again': { test: DIRECT_ENTRA },
  },
  'SIT-OM-04': {
    "Finserve Bank's auditors ask for shorter sessions and fewer sessions per person.": { gap: SCENE },
    'Om lowers the session timeout and the session limit. The section shows two unsaved changes.': { test: 'security policy edits are a draft until saved' },
    // POLICY_SAVED: the save, and no count or warning before or at the save; POLICY_MEMBERS: the same while a member is
    // above the new limit, and the oldest session ending (the sessions started more than a minute apart).
    'He saves. People above the new limit lose their oldest sessions (IAM). He is not shown a count first.': { tests: [POLICY_SAVED, POLICY_MEMBERS] },
    'He adds partners.finserve.com. Pinecrest Insurance already lists finserve.com, and both stand.': { test: SUBDOMAIN },
    'A new Pinecrest hire with a finserve.com address is invited by hand, not placed by domain (IAM).': { test: PLACING },
    // POLICY_SAVED: the setup's client, which no test changes, keeps its policy; POLICY_MEMBERS: a member's sign-in after
    // the save keeps to the lowered limit, and another client's member at its limit keeps every session; POLICY_IDLE: a
    // session from before the save and one from after it, each ended by the shorter timeout.
    'Finserve signs in under the stricter policy the same day. No other client changes.': { tests: [POLICY_SAVED, POLICY_MEMBERS, POLICY_IDLE] },
    'a value saved outside the range': { tests: ['a session timeout or session limit outside the platform\'s range is refused'], gap: `on the screen, each slider is pushed past both ends, saved, and the value kept read back inside the range the screen states; a value outside the range sent past the screen ${API}` },
    'an unsaved draft applying': { test: 'security policy edits are a draft until saved' },
    'a domain refused because another client uses it': { test: 'one allowed domain may sit on two organizations, and both stand' },
    'a person placed by their email domain': { test: PLACING },
  },
  'SIT-OM-05': {
    "Sahil picks a theme color, uploads Acme's logos and presses Apply. Acme is on Enterprise, so he hides the Powered by footer.": { tests: [OWN_ADMIN_BRANDS, OWN_ADMIN_HIDES_FOOTER], gap: 'the footer hidden on Enterprise needs ORGANISATION_PLAN_MSP set to the MSP tenant\'s plan, and the tenant on Enterprise: no screen the traces of 1 Dec 2026 showed states or sets an organization\'s or the tenant\'s plan' },
    "He sets support.acmehealth.org as Acme's Custom URL, copies the CNAME record and presses Verify.": { tests: [CUSTOM_URL, OWN_ADMIN_BRANDS] },
    'The portals keep their default addresses until the certificate is issued.': { tests: [CUSTOM_URL, OWN_ADMIN_BRANDS], gap: `the addresses once the certificate is issued ${DNS}` },
    "Partner Portal's own domain fails verification. Customer Support keeps working.": { tests: [DOMAIN_FAILS, OWN_ADMIN_BRANDS] },
    'He makes Customer Support the primary portal. The old primary can now be deleted; the new one cannot.': { tests: ['a new primary portal cannot be deleted, and the old one then can', OWN_ADMIN_BRANDS] },
    "Acme's customers see Acme, at Acme's address, with no help from the MSP.": { tests: [OWN_ADMIN_BRANDS, OWN_ADMIN_HIDES_FOOTER], gap: `the portal served at Acme's own address (its Custom URL) ${DNS}` },
    'a portal answering on a custom domain before its certificate exists': { tests: [CUSTOM_URL], gap: `a request to the custom domain itself needs that domain pointed at the platform: ${DNS}` },
    "one portal's failure taking another down": { test: DOMAIN_FAILS },
    // HELD_HOST: held as a Custom URL; PORTAL_HELD_HOST: held as a portal's own domain.
    'a hostname another customer uses being accepted': { tests: [HELD_HOST, PORTAL_HELD_HOST], gap: `${UNVERIFIED_HELD}; a hostname another organization has verified ${DNS}` },
    'the primary portal being deletable': { test: 'an organization has one primary portal, which cannot be deleted' },
  },
  'SIT-OM-06': {
    // SCHEDULED: the day, the time and the reason; ON_THE_MINUTE: an email about the suspension has reached the primary
    // contact by the time it takes effect.
    "Om schedules Voltaic Energy's suspension for the 1st at 09:00, for non-payment. The primary contact will be told.": { tests: [SCHEDULED, ON_THE_MINUTE], gap: 'when the primary contact is told: open question for the brief\'s author: "will be told" does not say whether at the schedule or when the suspension takes effect; the test reads that the email has arrived by the time it takes effect, which holds for both' },
    // UNTIL_THEN: while scheduled, Active, its details and sites changed, its portals working, its person signing in and
    // a technician with an access profile over it reaching it; ON_THE_MINUTE: its live sessions working until the minute.
    "Voltaic's row shows a clock. Until the 1st it works as normal.": { tests: [SCHEDULED, UNTIL_THEN, ON_THE_MINUTE] },
    // ON_THE_MINUTE: two sessions of two people, and sign-in by emailed code through the client's link and its break-glass link.
    'At 09:00 every Voltaic session ends and sign-in is refused by every method, break-glass included (IAM).': { tests: [ON_THE_MINUTE], gap: `sign-in through an SSO button ${IDP}` },
    // HELD: an SSO connection, a break-glass account and SCIM the client holds, read before and during the suspension.
    // HELD also reads Require SSO, off (it never goes on without a live connection), as it was during the suspension.
    'Kevin no longer reaches Voltaic. Its settings and SSO setup can be read but not changed, and its portals show a paused page.': { tests: [KEVIN, READ_ONLY, PAUSED, HELD], gap: `Require SSO held on and unchangeable while suspended: turning it on needs a live connection, ${IDP}` },
    // CARRIES_ON and ON_THE_MINUTE: another client's person's session, open before the suspension, still works after it.
    "Every other client carries on. A person removed in Voltaic's Okta meanwhile is still switched off (IAM).": { tests: [CARRIES_ON, ON_THE_MINUTE], gap: `the Okta leaver: ${SCIM_CLIENT}; ${IDP}` },
    // REACTIVATED: each connection's label, Client ID, issuer and live state; HELD: the connection, the break-glass list and SCIM.
    'The invoice is paid and Om reactivates. People, teams, settings, portals, slug and SSO are as they were.': { tests: [REACTIVATED, HELD], gap: `a connection that was live serving sign-ins again: ${IDP}` },
    'The cut happens on the agreed minute and hits only Voltaic. One press brings it back.': { tests: [ON_THE_MINUTE, CARRIES_ON, REACTIVATED] },
    'the suspension firing early or never': { test: ON_THE_MINUTE },
    'a live session after 09:00': { test: ON_THE_MINUTE },
    // Status, an edit, a fresh sign-in and an open session of another client, read after the suspension.
    'another client affected': { tests: [CARRIES_ON, ON_THE_MINUTE] },
    'settings still editable': { test: READ_ONLY },
    'the suspension lifting by itself': { tests: [STAYS], gap: LIFT_LATER },
    'a check blocking reactivation': { test: 'reactivation brings back exactly what was there, with nothing to re-enter' },
    'a leaver coming back with access': { gap: `a leaver comes from the identity provider: ${SCIM_CLIENT}; and their coming back through a live connection ${IDP}` },
  },
  // Offboarding runs only on clients the tests made (offboarding.msp.e2e.ts). "Beacon's people are deactivated" is read
  // as its person's open session ended and their next sign-in refused; "Other clients keep working" as another client's person still signing in, its portals working and its SCIM Active.
  'SIT-OM-08': {
    // WRONG_CLIENT after Cancel: status, slug, website, contacts, portals (listed as before, each working), SCIM, the
    // audit log, its person's sign-in and no email about the offboarding or the export.
    'Om means to offboard Beacon Legal LLP but opens Finserve Bank. The summary names Finserve, and he cancels. Finserve is untouched.': { test: WRONG_CLIENT },
    'Hardik finds no Offboard on any row, and a direct call is refused.': { tests: [NO_PERMISSION, SUSPEND_ONLY], gap: `a direct call ${API}` },
    // Beacon (CFG-OM-B) has open tickets, SSO and SCIM: the test's client is given an SSO connection and SCIM first.
    'On Beacon, step 1 shows open tickets will close and SSO and SCIM will be cut. Om picks a reason and switches on the export.': {
      tests: [IMPACT],
      gap: 'open tickets that will close: needs an open ticket on the client, which another module (Tickets) makes; whether the line is shown for a client with no open ticket is an open question for the brief\'s author ("Offboarding\'s first step shows the impact, including open tickets that will close" ties it to no condition, and Beacon has open tickets)',
    },
    'He mistypes the code five times, and the step locks for 15 minutes. Later he ticks the consent and enters a fresh code.': { test: LOCKED },
    "Beacon's people are deactivated, its portals go offline and its connections stop (IAM). A link to the export is emailed to him. Other clients keep working.": { tests: [OFFBOARDED, SCIM_CUT], gap: `its SSO connections stopping: a live connection to stop ${IDP}; a SCIM push refused after it ${SCIM_CLIENT}` },
    "On day 4 the primary contact is told of the purge. On day 7 Beacon's data is gone for good.": { gap: `the purge notice on day 4 and the purge on day 7: ${TIME}` },
    'The one action that cannot be undone needs the right person, the right client and a real code, and the data goes on the date promised.': { tests: [NO_PERMISSION, SUSPEND_ONLY, WRONG_CLIENT, LOCKED, EXPIRED, OFFBOARDED], gap: `the data going on the date promised, the purge on day 7: ${TIME}; ${USED_SAME}` },
    'anything changing after Cancel': { test: WRONG_CLIENT },
    'a used or expired code working': { tests: [LOCKED, OFFBOARDED, EXPIRED], gap: USED_SAME },
    'the lock cleared by reopening': { test: LOCKED },
    // SUSPEND_ONLY: the offboard permission on its own, held back from an admin who may suspend and reactivate. Both
    // read each client's row menu, page header, "Organization actions" menu and what can be used on each of its tabs.
    'Offboard reachable without the permission': { tests: [NO_PERMISSION, SUSPEND_ONLY], gap: `reaching it by a direct request ${API}` },
    // OFFBOARDED: no second Offboard offered after it; TWICE: a second offboarding from a screen loaded before is refused.
    'an offboarding that runs twice': { tests: [OFFBOARDED, TWICE] },
    'another client touched': { test: OFFBOARDED },
    'data left after day 7': { gap: TIME },
  },
  'SIT-OM-11': {
    'Hardik filters Client organizations to Suspended, then to clients tagged Renewal Q3.': { tests: [EVERY_STATUS, BY_TAG] },
    'He searches "finserve" and finds the client by its domain. Northbridge\'s own organization is never in this list.': { tests: [BY_DOMAIN, LIST_ONLY_CLIENTS] },
    'He opens Finserve Bank. Its header and facts appear at once.': { tests: [OPENED], gap: `"at once" is measured against a slow source: ${SLOW}` },
    "Needs attention shows that Finserve's SCIM is Failing, and opens that section.": { gap: `SCIM shown Failing needs a push that fails: ${SCIM_CLIENT}` },
    'The members source is slow today. That card shows a retry, and the rest of the page works (IAM).': { gap: SLOW },
    "He adds an MSP note. Finserve's own admin never sees it.": { test: MSP_NOTE },
    "Hardik finds today's work in seconds, and one slow source never blocks him.": {
      tests: ['the client list holds every status until a status is picked, and the Suspended filter shows only suspended clients', 'the tag filter shows only clients with that tag', 'search finds a client by its allowed domain'],
      gap: `"in seconds": open question for the brief's author: the brief gives no figure, and an agent step's time includes the model's own, so it cannot measure the app's speed; one slow source never blocking him ${SLOW}`,
    },
    // EVERY_STATUS reads every page of the Suspended result; BY_TAG every row of the tag's.
    'a filter returning the wrong rows': { tests: [EVERY_STATUS, BY_TAG] },
    'My Organization suspendable by any path': { tests: [MY_ORG_NO_LIFECYCLE_MSP, 'My Organization is never in the client list'], gap: `a path past the screen ${API}` },
    'the page blocking on one slow source': { gap: SLOW },
    'a missing figure reading as zero': { gap: SLOW },
    'the MSP note visible to the client': { test: MSP_NOTE },
  },
  // Every SIT-OM-12 story test runs as Ajay, the client's own admin of a client of the test's own (signInAsClientAdmin);
  // the file limits too (OVER_LIMITS_AJAY; the MSP admin's versions are BEH-OM-20's). "In an afternoon": each test's time limit is minutes.
  'SIT-OM-12': {
    'Ajay uploads 300 branches. The import runs while he keeps working.': { test: SITES_IMPORT_AJAY },
    'A notice says 296 were imported. Import history gives a reason beside each of the four bad rows, and he loads them again.': { test: SITES_IMPORT_AJAY },
    'His departments file names a parent that does not exist. That row and its children are skipped.': { test: DEPARTMENTS_IMPORT_AJAY },
    'He makes London HQ the headquarters. The old HQ loses the mark at once.': { test: ONE_HQ_AJAY },
    'He deletes a department. Its sub-departments go with it, and people records show "Deleted department" (IAM).': { test: DELETED_DEPARTMENT },
    "Finserve's real structure is in place in an afternoon, and every row is accounted for.": { tests: [SITES_IMPORT_AJAY, DEPARTMENTS_IMPORT_AJAY, STRUCTURE] },
    'a row dropped without a reason': { tests: [SITES_IMPORT_AJAY, DEPARTMENTS_IMPORT_AJAY] },
    'a child with no parent': { test: DEPARTMENTS_IMPORT_AJAY },
    'two HQs at once': { tests: [ONE_HQ_AJAY, STRUCTURE] },
    'a file over 1,000 rows or 2 MB accepted': { tests: OVER_LIMITS_AJAY },
  },
  'SIT-OM-13': {
    // Account Manager's and Compliance frameworks' settings are read back from their forms by REQUIRED_MARK; that
    // clients can edit Compliance frameworks is Sahil's edit in SHARED_ONLY.
    'Om adds Account Manager, required and kept for the MSP, and Compliance frameworks, which clients can edit.': { tests: [REQUIRED_MARK, SHARED_ONLY] },
    // ALL_CLIENTS: Account Manager for every client, then every Active client of the tenant read marked, an older client
    // marked until it is filled, and one made after; REQUIRED_MARK: two clients, each marked until it is filled, and the
    // optional one never marking.
    'Account Manager has no default, so each of the 50 clients shows Missing details until it is filled. The optional Compliance frameworks never causes the mark.': { tests: [REQUIRED_MARK, SHARED_ONLY, ALL_CLIENTS] },
    "Sahil opens Acme's details. He edits Compliance frameworks, but never sees Account Manager.": { test: SHARED_ONLY },
    "Om tries to change an attribute's type. It is locked.": { test: TYPE_LOCKED },
    // The pages the MSP admin reads after the delete: the client's Details tab, Edit details form, Overview tab and its
    // row in the client list; the client's own admin's Overview, Details and Edit details after attributes shared to
    // view and to edit are deleted (SHARED_GONE); the filters by FILTER_GONE (a known bug: no attribute is offered as a
    // filter at all).
    'He deletes an old attribute. Its values leave every page and filter.': { tests: [VALUES_GONE, SHARED_GONE, FILTER_GONE] },
    // The MSP holding its facts: a required attribute marks each client until it is filled (REQUIRED_MARK); the
    // client seeing only what was shared: the attributes shared to edit and to view, and not the one kept (SHARED_ONLY).
    'The MSP holds the facts it needs on every client, and clients see only what was shared.': { tests: [REQUIRED_MARK, SHARED_ONLY] },
    'an MSP-only attribute visible to a client': { test: SHARED_ONLY },
    'a type change getting through': { test: TYPE_LOCKED },
    // The MSP admin's saves by EDIT_ONLY; the client's own admin's saves by SHARED_ONLY: the first leaving the value
    // shared to view and the system fields, the second, made while Account Manager (not in his form) holds the MSP's
    // value, leaving it and every other field as they were.
    'an existing value overwritten': { tests: [EDIT_ONLY, SHARED_ONLY] },
    'a deleted attribute still usable as a filter': { test: FILTER_GONE },
  },
  'SIT-OM-14': {
    "Sahil signs in and lands on Acme's page, not on a list (IAM).": { test: LANDS },
    "He edits Acme's details and replaces the primary contact. Removing it is not offered.": { test: OWN_DETAILS },
    // No Suspend, Offboard, MSP note or tags among his header's actions, the items of every menu the header and each of
    // his six tabs offer, whatever it is labelled, and each tab's labels (LANDS); the note, the tag and the MSP-only
    // attribute the MSP set on none of his tabs and in no entry of his audit log (PAST_MSP).
    "He has no Suspend, Offboard, MSP note or tags. He shortens Acme's session timeout, and opens View audit log.": { tests: [LANDS, OWN_POLICY, PAST_MSP] },
    'He adds a "Contractor Okta" connection for Acme, with JIT off.': { test: OKTA_KEVIN },
    "Kevin can read Acme's Authentication section but has no Add, switch or menu. A direct call is refused and audited.": { tests: [OKTA_KEVIN], gap: `a direct call refused and audited ${API}` },
    "Sahil pastes a link to Finserve Bank's page. He is refused and sees nothing of Finserve.": { test: OTHER_CLIENT },
    // The client's part: details, contact, security policy, audit log and a connection; the MSP's part: its note, tag,
    // MSP-only attribute and security policy set on the client (PAST_MSP), and lifecycle, MSP note and tags not his;
    // another client refused by link and not found by search.
    "The MSP and the client each run their own part, and no client reaches another's.": { tests: [LANDS, OWN_DETAILS, OWN_POLICY, PAST_MSP, OKTA_KEVIN, OTHER_CLIENT] },
    // By link: each tab's address and the Allowed domains, Authentication and SCIM sections'; by search: the switcher,
    // and the client list's address searched for Finserve.
    'another client\'s record or connections reachable by link, search or API': { tests: [OTHER_CLIENT], gap: `by API ${API}` },
    // His header and every menu it has, his six tabs and every menu each has, whatever they are labelled, and the
    // client list's address opened as him, its buttons and row menus.
    'a lifecycle action reachable': { tests: [LANDS], gap: `a lifecycle request sent past the screen ${API}` },
    // Kevin tries the security policy and, in the Authentication section, JIT, a rename and a break-glass removal: each
    // read back as it was; and no button, switch or menu there that would add, change, test or remove anything.
    'a security policy or sign-in change without its permission': { tests: [OKTA_KEVIN], gap: `a change sent past the screen ${API}` },
    'the primary contact removable': { test: OWN_DETAILS },
  },

  // SIT-OM-16 on clients the tests offboard themselves (offboarding.msp.e2e.ts); the purge is 7 days later.
  'SIT-OM-16': {
    'The auditor asks how Beacon Legal LLP was closed.': { gap: SCENE },
    'Om shows the trail: who offboarded it, when, the reason, the consent and the verified code.': { test: TRAIL },
    // Read-only: the website, the MSP note, the tags, the contacts, the security policy and the allowed domains tried and
    // read back, and nothing usable but opening and the export (TRAIL); only the MSP's admins: the admin opens it, a
    // technician who reached it through an access profile no longer does, through the switcher or by its page's
    // address, and Beacon's own admin is refused at sign-in (HOLD_REACH), nor does its member (OFFBOARDED).
    "During the hold Beacon was read-only, and only Northbridge's admins could reach its data.": { tests: [TRAIL, HOLD_REACH, OFFBOARDED] },
    'On day 7 the purge ran. Only the offboard and purge events remain, with names hashed.': { gap: `the purge on day 7: ${TIME}` },
    // On screen: every usable action of the row menu, the header, "Organization actions" and each tab only opens,
    // shows or exports, and a purge date or days left shown stay as they were after the export and the edits tried.
    'The auditor asks whether anyone could have delayed or hurried the purge. Nobody could.': { tests: [TRAIL], gap: `a request sent past the screen ${API}` },
    'A clean answer from the trail alone, with nothing kept that should have gone.': { tests: [TRAIL], gap: `nothing kept after the purge on day 7: ${TIME}` },
    // The offboarding (TRAIL), a suspension and a reactivation (LIFECYCLE_AUDIT), a scheduled suspension firing on its
    // minute (ON_THE_MINUTE), Suspend now on a scheduled client (SUSPEND_NOW_CANCELS), and a suspension scheduled (its
    // reason by SCHEDULED, its actor by SCHEDULE_AUDIT): each read with an actor and its reason.
    'a lifecycle change with no actor or reason': {
      tests: [TRAIL, LIFECYCLE_AUDIT, ON_THE_MINUTE, SUSPEND_NOW_CANCELS, SCHEDULED, SCHEDULE_AUDIT],
      gap: `the purge's own entry, its actor and its reason: ${TIME}; open question for the brief's author: whether Cancel suspension, which changes no status and takes no reason, is a lifecycle change that must record one`,
    },
    'personal data in the events that remain': { gap: `the events that remain after the purge on day 7: ${TIME}` },
    'a Beacon record readable after the purge': { gap: `the purge on day 7: ${TIME}` },
    'an action that moves the purge date': { tests: [TRAIL], gap: `a request sent past the screen ${API}` },
  },
  // SIT-IEI-01 to 03 on clients of the tests' own (sign-in-setup.msp.e2e.ts): a connection's test, a live connection,
  // Require SSO on, SSO sign-ins and SCIM pushes need an identity provider or a SCIM client.
  'SIT-IEI-01': {
    "Om adds a connection in Acme Healthcare's Authentication section and picks Okta and SAML.": { test: SAML },
    "He copies OneOps's two values into Acme's Okta app, then uploads Okta's metadata file and checks the values it filled in.": { tests: [SAML], gap: `pasting the two values into Acme's Okta app ${IDP}; the metadata file is one the test writes as Okta gives one, with a certificate made for it` },
    'He labels it "Acme Corp SSO" and turns JIT on. Test & activate passes.': { tests: [SAML, UNTESTED], gap: `Test & activate passing ${IDP}` },
    'The sign-in screen shows "Continue with Acme Corp SSO" above "Email me a sign-in code".': { gap: `the button is for a live connection, and a connection goes live when its test passes: ${IDP}` },
    'A nurse signs in through Okta for the first time, enters her name and gets an account with the default role (IAM).': { gap: `${IDP}, and a person who signs in through it` },
    'Months later Okta changes its signing certificate. Om uploads the new file and picks the wrong certificate. The re-test fails and the live setup stays. He picks the other one and it passes.': { gap: `a re-test, failing then passing, of a live connection ${IDP}` },
    "Acme's staff sign in with the Okta account they already have, and a bad edit never breaks sign-in.": { gap: `signing in through the connection, and a live connection to edit: ${IDP}` },
    'a button before a test passed': { test: UNTESTED },
    'copied values that OneOps later changes': { tests: [SAML], gap: `the months passing: ${TIME}; the edits that could change them (a new metadata file, a new label) are made at once` },
    'JIT giving more than the default role': { gap: `JIT makes a member on a first SSO sign-in: ${IDP}, and a person who signs in through it` },
    'an untested certificate going live': { tests: [UNTESTED], gap: `a new certificate on a live connection kept off until its re-test passes (step 6): ${IDP}` },
  },
  'SIT-IEI-02': {
    'Sahil switches Require SSO on. A dialog says Acme has no break-glass account yet.': { gap: `Require SSO goes on only with a live connection (BEH-IEI-04), as Acme's Okta connection is here: ${IDP}` },
    "He closes it and adds Dana Whitfield and himself from Acme's active members.": { test: BREAK_GLASS },
    'He switches Require SSO on. Members now see only the Okta button.': { gap: `Require SSO on and a live Okta connection: ${IDP}` },
    "He removes his own account. Dana's is the last, and it cannot be removed while SSO is required.": { tests: [BREAK_GLASS], gap: `the last account kept while SSO is required needs Require SSO on, so a live connection: ${IDP}` },
    'Okta goes down for an hour. Dana opens the break-glass link and signs in with an email code (IAM).': { gap: `needs Require SSO on with a live connection that then fails: ${IDP}` },
    "Later Sahil switches off Acme's last live connection. Require SSO turns off by itself, and the admins are told.": { gap: `a live connection to switch off, and the notice its switching off sends: ${IDP}` },
    'Acme signs in through Okta only, and an Okta outage never locks Acme out.': { gap: `Require SSO on, a live Okta connection and its outage: ${IDP}` },
    'Require SSO on with no live connection': { test: NO_LIVE_SSO },
    'the last account removable': { gap: `needs Require SSO on: ${IDP}` },
    'a fourth account': { test: BREAK_GLASS },
    'a guest offered': { gap: GUEST },
    'Require SSO coming back on by itself': { gap: `needs Require SSO on, then turned off by its last live connection: ${IDP}` },
  },
  'SIT-IEI-03': {
    'Ajay opens SCIM provisioning, picks Okta, copies the Base URL and the credential, shown once, and presses Finish. SCIM is Active and says "No push yet".': { test: SCIM },
    'A new hire is added in Okta and arrives in OneOps. A leaver is removed in Okta and is switched off (IAM).': { gap: SCIM_CLIENT },
    'Ajay rotates the credential but forgets to paste it into Okta. The old one stops at once.': { gap: `the old credential stopping shows only in a push made with it: ${SCIM_CLIENT}` },
    "Okta's next push is refused. The card turns Failing with the reason, and Finserve's admins are told once.": { gap: `a refused push, and the notice it sends: ${SCIM_CLIENT}` },
    'He pastes the new credential into Okta. The next push succeeds, and the card is Active again by itself.': { gap: SCIM_CLIENT },
    'A year later Finserve moves to Entra and Ajay revokes SCIM. People already provisioned stay, and the page says how many are no longer removed automatically.': { tests: [SCIM], gap: `people already provisioned staying needs people pushed by a SCIM client: ${SCIM_CLIENT}; the count is read with nobody provisioned (0)` },
    'People come and go in OneOps as they do in Okta, and a break shows where the admin already looks.': { gap: SCIM_CLIENT },
    'the credential shown twice': { test: SCIM },
    'an old credential working after rotation': { gap: SCIM_CLIENT },
    'a push for another organization accepted': { gap: SCIM_CLIENT },
    'people removed by the revoke': { gap: `needs people provisioned by a SCIM client before the revoke: ${SCIM_CLIENT}` },
    'a notice on every retry': { gap: `retried pushes, and the notices they would send: ${SCIM_CLIENT}` },
    'Failing that never clears': { gap: SCIM_CLIENT },
  },
  // A client's own admin (signInAsClientAdmin) and a second client of the test's own holding a website, a site, a
  // department, a contact, an attribute value, an allowed domain, an SSO connection, a break-glass account and SCIM
  // (its Base URL and credential read at setup): refused by every tab's link and the Allowed domains, Authentication and
  // SCIM sections', nothing of it at the client list's address or in its search, not offered by the organization
  // switcher, and absent from his own tabs and log.
  'BEH-OM-01': {
    "Everything an organization holds is its own: record, settings, sites, departments, contacts, attribute values, portals, audit entries, SSO connections, break-glass list and SCIM credential. No client of an MSP can see or change another's, by screen, link, search or API. A SCIM credential works only for its own organization.": {
      tests: [OTHER_CLIENT],
      gap: `by API ${API}; "change": what he cannot open he cannot change, and nothing is sent past the screen; a SCIM credential used for another organization ${SCIM_CLIENT}`,
    },
  },
  // Details, contacts, branding, portals, the security policy, the audit log link, the shared attribute values, no MSP
  // note, tags or MSP-only attribute, and only his own organization: the SIT-OM-13/14 and SIT-OM-05 tests; sites,
  // departments, a Custom URL and allowed domains with and without the MSP's permission: OWN_PARTS and WITHHELD.
  'BEH-OM-02': {
    "A client's own admin works only in their own organization. They change its details, sites, departments, contacts, branding, portals, custom domains and the attribute values shared for editing. They can always change its security policy, which the MSP cannot block, and its allowed domains when the MSP has given them that permission. They can open the audit log link. They never see the MSP note, the tags or MSP-only attributes.": {
      tests: [LANDS, OWN_DETAILS, OWN_POLICY, OTHER_CLIENT, OWN_PARTS, WITHHELD, OWN_ADMIN_BRANDS, SHARED_ONLY, MSP_NOTE, PAST_MSP],
      gap: `a custom domain verified and serving ${DNS}`,
    },
  },
  'BEH-OM-03': {
    // No client while its full create form is still open (FULL_CREATE); the unique name with a slug of its own, so that
    // only the name can be refused; Missing details until two, then four system fields, then a required attribute
    // added later to an older client, are filled (MARK, MARK_ORDER), and while any one system field is empty (ONE_EMPTY).
    'A client organization exists only once the admin presses Save & create organization or Skip setup & create. It is written in one go, and Cancel leaves nothing. The name is unique in the tenant. Skip setup & create works once Essentials is filled, even with required attributes empty. A live client shows Missing details until its system fields and required attributes are filled, and stays Active. A required attribute added later with no default puts older clients into Missing details too. A direct customer\'s organization is made with its tenant: both exist or neither.': {
      tests: [FULL_CREATE, SKIP_SETUP, CANCELLED, UNIQUE_NAME, OWN_NAME, MARK, MARK_ORDER, ONE_EMPTY, ALL_CLIENTS, 'a direct customer lands on My Organization, already Active'],
      gap: `"written in one go" needs a save that fails partway on demand; "or neither" ${SIGNUP}`,
    },
  },
  'BEH-OM-04': {
    // The format: a client made after an invalid value was typed holds a valid slug (BAD_SLUG), and the edges 40 and 2,
    // each made and read back (the 2-character one a known bug); taken by another client, by My Organization and by
    // an offboarded client in its hold, and kept by a suspended one (each tried with "Skip setup & create").
    'A portal slug is 2 to 40 lowercase letters, digits or hyphens. It is refused when another organization in the tenant holds it or it is a reserved word; of two admins racing, one wins. It never changes after create. Suspension never frees it; offboarding frees it at the purge, 7 days later. A returning client is a new organization and may then take the old name and slug.': {
      tests: [BAD_SLUG, 'a portal slug of 40 lowercase letters, digits or hyphens is accepted', 'a portal slug of 2 lowercase letters or digits is accepted', 'a slug another organization holds is refused as taken', SLUG_ONCE, OWN_SLUG, SLUG_RACE, 'a slug never changes after create', 'suspension never frees a slug', HOLD_SLUG],
      gap: `reserved words: open question for the brief's author: the brief says a slug "is refused when … it is a reserved word" and names none; the race is tried by SLUG_RACE as one admin on two tabs, and two admins racing ${RACE}; the slug freed at the purge, 7 days later, and a returning client taking the old name and slug: ${TIME}`,
    },
  },
  // Client organizations only (My Organization never listed); the list as the navigation opens it, unsearched, read
  // with no status picked and page by page: Active and Suspended listed (EVERY_STATUS), and Offboarded during the hold
  // (OFFBOARDED); search and a status
  // filter over all pages; search by domain; a tag filter; an attribute of each of the twelve types offered as a
  // filter, and the Text one used; the health card's four items named, an allowed domain counted, a saved security
  // policy counted, SCIM counted while on and not after its revoke, and a connection that is not live not counted.
  'BEH-OM-07': {
    "The MSP's list holds client organizations only, in every status until the admin picks one. Search and filters run over all clients, not only the page loaded, and every attribute and tag can be a filter. A client's page opens without waiting on another module: a slow source shows its own retry, and a missing figure never reads as zero. Configuration health counts allowed domains, SSO, SCIM and security policy; SSO counts with one live connection, and SCIM while it is on.": {
      tests: [LIST_ONLY_CLIENTS, EVERY_STATUS, OFFBOARDED, ALL_PAGES, BY_DOMAIN, BY_TAG, ATTR_FILTERS, HEALTH_NAMES, HEALTH_POLICY, HEALTH_SIGN_IN],
      gap: `the page not waiting on another module, its retry and a missing figure: ${SLOW}; SSO counting with one live connection: ${IDP}; the default security policy: open question for the brief's author: "Configuration health counts … security policy" does not say whether the default policy a client is made with counts as done (HEALTH_POLICY reads that a saved one does)`,
    },
  },
  'BEH-OM-08': {
    // My Organization (the MSP's own, and a direct customer's) offers no Suspend or Offboard, its "Organization actions"
    // read whole, and stays Active; an MSP admin with neither permission finds Suspend, Reactivate and Offboard nowhere,
    // one allowed to suspend but not to offboard finds Suspend and Reactivate and Offboard nowhere, and one allowed to
    // offboard but not to suspend the reverse; a technician without the sign-in permissions reads a client's
    // Authentication section (a connection and a break-glass account) and SCIM section (set up) with nothing to change,
    // and his tries to change the connection and the list leave them as they were, and so does a direct customer's
    // person without them (DIRECT_READER); the client's Users list neither the suite's admin nor that technician, of
    // the MSP's staff (OKTA_KEVIN).
    "Sensitive actions need their own permission, and the server refuses and audits what a screen hides. Only an admin allowed to suspend runs Suspend and Reactivate, and only an admin allowed to offboard runs Offboard, in each case only on a client organization; My Organization and a direct organization can never be suspended or offboarded. Only an admin allowed to manage an organization's sign-in or provisioning changes its SSO, Require SSO, break-glass list or SCIM; anyone else at most reads. A client's Require SSO never affects MSP staff, who have no account in the client.": {
      tests: [MY_ORG_NO_LIFECYCLE, MY_ORG_NO_LIFECYCLE_MSP, 'My Organization stays Active', DIRECT_NOTHING_MSP, NO_PERMISSION, SUSPEND_ONLY, OFFBOARD_ONLY, OKTA_KEVIN, DIRECT_READER],
      gap: `the server refusing and auditing what a screen hides ${API}; a client's Require SSO not affecting MSP staff needs Require SSO on, which needs a live connection: ${IDP} (that MSP staff have no account in the client is read by OKTA_KEVIN)`,
    },
  },
  // Client organizations only (both tenants); one primary contact from Essentials, replaced, never removed; no
  // platform access (the primary and a Billing contact refused at sign-in); Suspend and reactivate tell the primary
  // contact and a ticked Billing contact; a replaced primary contact told instead of the old one; the
  // offboarding tells the primary contact and a ticked Billing contact (TRAIL): each an email read in its inbox.
  'BEH-OM-10': {
    'Contacts exist on client organizations only, with no platform access. Each client has one primary contact, made from the Essentials email; it can be replaced but never removed, and replacing it changes who gets the notices. Suspend, reactivate and offboard always tell the primary contact, plus any contacts the admin ticks.': {
      tests: ['contacts exist on client organizations only: My Organization has none', DIRECT_NOTHING_MSP, 'a client has one primary contact, made from the Essentials email', 'the primary contact can be replaced', 'the primary contact can never be removed', OWN_DETAILS, CONTACT_ACCESS, NOTICES, NOTICE_REPLACED, TRAIL],
    },
  },
  // Read-only: Edit details, the security policy, allowed domains, SSO and SCIM setup, branding, portals, sites and
  // departments, each tried and read back, by the suite's admin and by an MSP admin not allowed to suspend; the paused page opened at each portal's address; Kevin (an access profile
  // over the client) no longer reaching it; another client with a member of its own Active and working; a scheduled
  // suspension ending a member's live session and refusing their emailed-code sign-in through the client's link and
  // through its break-glass link (ON_THE_MINUTE: the member is its break-glass account).
  'BEH-OM-11': {
    "Suspending a client ends its members' sessions, refuses sign-in by every method, and removes MSP staff access. Its portals show a paused page, and its configuration can be read but not changed; the MSP can still change the MSP note, tags and contacts. Every other organization carries on. It applies fully or not at all.": {
      tests: [READ_ONLY, EVERYONE_ELSE, PAUSED, KEVIN, CARRIES_ON, ON_THE_MINUTE, STILL_OPEN, SUSPENDED_ACTIONS],
      gap: `sign-in by SSO: ${IDP}; "fully or not at all" needs a suspension that fails partway, on demand`,
    },
  },
  // Never in the past (yesterday, and today at the hour before the current one), not 366 days ahead, and accepted 365
  // days ahead at a time the picker offers within 365 days; Active with a clock and Suspend now and Cancel suspension
  // (and working as normal until then); Suspend now and Offboard each cancelling the schedule.
  'BEH-OM-12': {
    'A suspension can be set up to 365 days ahead, never in the past. Until then the client stays Active, with a clock in the list, and offers Suspend now and Cancel suspension. Any lifecycle change cancels the schedule. A lifecycle action on a client whose state changed since the screen loaded is refused, and nothing is applied twice.': {
      // The stale screen and "nothing is applied twice": a Cancel suspension after Suspend now (SUSPEND_NOW_CANCELS) and
      // a second offboarding (TWICE), each from a tab loaded before the other acted.
      tests: [SCHEDULE_RANGE, SCHEDULED, UNTIL_THEN, SUSPEND_NOW_CANCELS, OFFBOARD_CANCELS, TWICE],
    },
  },
  // The website, a tag, an attribute value, the slug, the primary contact, the security policy, an allowed domain, a
  // site and a department, the theme color, the portals, an SSO connection, a person and a team, read before the
  // suspension and after a reactivation that asks for nothing.
  'BEH-OM-13': {
    "A suspension never lifts by itself. Reactivation is a person's action. It brings back exactly what was there, with nothing to re-enter, and no check ever blocks it.": {
      tests: [REACTIVATED, STAYS],
      gap: `never lifting by itself: ${LIFT_LATER}; a connection that served sign-ins serving them again: ${IDP}`,
    },
  },
  'BEH-OM-15': {
    "Offboarding runs only after the admin has seen the impact, ticked the consent and entered a six-digit emailed code. The code works once and lasts 10 minutes; resend stops after 3; five wrong codes in 15 minutes lock the step for 15 minutes. It then ends every member's access, takes portals offline, cuts SSO and SCIM and sets the client Offboarded, all together or not at all. Other clients keep running, and nothing brings the client back.": {
      // The six digits read in code on every code taken (offboardCode); "lasts 10 minutes" from both sides (CODE_LASTS,
      // EXPIRED); four wrong codes not locking and the fifth locking (LOCKED); the fourth resend read on screen and in
      // the inbox (RESEND); a member's open session ended (OFFBOARDED); SCIM read stopped, with a status (SCIM_CUT).
      tests: [IMPACT, NO_CONSENT, RESEND, LOCKED, EXPIRED, CODE_LASTS, OFFBOARDED, SCIM_CUT, TRAIL],
      gap: `SSO cut needs a connection that served sign-ins: ${IDP}; "all together or not at all" needs an offboarding that fails partway, on demand; "the code works once": ${USED_SAME}`,
    },
  },
  // Read-only during the hold, its export still offered and nothing that moves the purge (TRAIL); only the MSP's admins
  // reach it: its people refused at sign-in (OFFBOARDED), a technician with an access profile no longer (HOLD_REACH).
  'BEH-OM-17': {
    "When the export is switched on, a link to a snapshot is emailed once the offboarding completes. The data is held for 7 days, read-only, for the MSP's admins only, who can still export it. The primary contact gets a purge notice on day 4. On day 7 everything is deleted for good, with no override. Only the offboard and purge audit events remain, with names hashed.": {
      tests: [TRAIL, HOLD_REACH, OFFBOARDED],
      gap: `the purge notice on day 4, the deletion on day 7 with no override, and only the offboard and purge events left with names hashed: ${TIME}`,
    },
  },
  // Setting the values: POLICY_SAVED (a client) and DIRECT_POLICY (a direct organization); the draft: the client's and
  // the direct organization's draft tests; outside the range: each slider pushed past both ends, saved, and the kept
  // value read inside the range the screen states; the oldest sessions ending: POLICY_MEMBERS.
  'BEH-OM-18': {
    // The client's range read equal to My Organization's (POLICY_RANGE); the MSP's own lower value on a client not
    // capping its own admin, who lengthens past it (PAST_MSP).
    // Two saves at once: two tabs of one admin, each loaded before the first save (POLICY_RACE, DIRECT_POLICY_RACE).
    "Every organization sets its own session timeout and concurrent session limit within the platform's range; the MSP sets no limits of its own for its clients. Edits are a draft until saved. A value outside the range is refused, and of two saves at once the second is refused. Lowering the limit ends the oldest sessions of people above it. A shorter timeout applies from each session's next check.": {
      // On a direct customer, the limit and the timeout are each raised for a while and set back to the value in force
      // on a test person's sessions (DIRECT_LIMIT_ENDS, DIRECT_IDLE), which ends none of the suite's admin's.
      tests: [POLICY_SAVED, DIRECT_POLICY, 'security policy edits are a draft until saved', DIRECT_DRAFT, POLICY_RANGE, DIRECT_RANGE, DIRECT_LIMIT_RANGE, DIRECT_LIMIT_BOTTOM, POLICY_RACE, DIRECT_POLICY_RACE, POLICY_MEMBERS, POLICY_IDLE, DIRECT_LIMIT_ENDS, DIRECT_IDLE, PAST_MSP],
      gap: `a value outside the range sent past the screen ${API}; on a direct customer, the session timeout pushed past the bottom of its range: the slider keeps its bottom value, saved below the value in force on the one organization the suite's admin signs in to, so it ends every session of the admin idle that long; the screen shows when each session started, not how long it has been idle, so no test can first read that none of the admin's sessions (their login is shared by every run and every machine) is idle that long, as '${DIRECT_LIMIT_BOTTOM}' reads their session count before the limit's bottom: ${SECOND_DIRECT}`,
    },
  },
  // One domain on two clients, a subdomain beside its parent, zero domains, and nobody placed by a domain two clients
  // list (a person of it joins a client only when invited by hand); on a direct customer, nobody placed by its allowed
  // domain, and zero domains (DIRECT_PLACING).
  'BEH-OM-19': {
    'Allowed domains belong to one organization, and one domain may sit on several. Zero domains is valid and means invite-only. No organization claims a person by domain (IAM), so a shared domain never puts anyone in either organization.': {
      tests: ['one allowed domain may sit on two organizations, and both stand', SUBDOMAIN, 'an organization with no allowed domains is valid', PLACING, DIRECT_DOMAIN, DIRECT_PLACING],
      gap: 'one domain on several organizations, on a direct customer: needs a second organization, which a direct tenant does not have',
    },
  },
  // Unique site and department names (both tenants); the headquarters moved by Make HQ and set by an import; a branch
  // deleted after a warning whose count is the branch's (both tenants); "Deleted department", "Deleted site" and new
  // names on a person's record; imports taking the good rows with a reason beside each bad one, and the results file
  // giving a reason for every row, imported or skipped (both tenants); files over 1,000 rows or 2 MB refused, and of
  // exactly 1,000 rows imported whole (both tenants).
  'BEH-OM-20': {
    'Site and department names are unique within an organization. At most one site is the headquarters. Deleting a department deletes its branch, after a warning with the count. A deleted site or department reads "Deleted site" or "Deleted department" elsewhere, and a renamed one shows its new name. A CSV import takes the good rows and skips the bad, up to 1,000 rows and 2 MB, and its results file gives every row\'s reason.': {
      tests: ['site names are unique within an organization', 'department names are unique within an organization', DIRECT_SITES, DIRECT_DEPT_UNIQUE, ONE_HQ, ONE_HQ_AJAY, DIRECT_HQ, STRUCTURE, DELETED_DEPARTMENT, DIRECT_BRANCH, RENAMED, DIRECT_RENAMED, SITES_IMPORT, SITES_IMPORT_AJAY, DEPARTMENTS_IMPORT, DEPARTMENTS_IMPORT_AJAY, DIRECT_IMPORT, ...OVER_LIMITS, ...OVER_LIMITS_AJAY, ...AT_LIMIT, ...DIRECT_LIMITS],
      gap: `the warning's count is checked as 2 or 3 for a parent with two sub-departments: open question for the brief's author: "after a warning with the count" does not say whether the department deleted is counted with its branch; on a direct customer, a file of exactly 1,000 rows: its two tests are held until a cleanup sweep can delete what they leave`,
    },
  },
  // One primary portal (clients and, read only, a direct customer's), not deletable on clients; a CNAME record and no
  // other kind asked for a Custom URL, which stays unverified, the portals keeping their default addresses, served
  // over HTTPS; a portal's failed own domain leaving every other portal as it was and working.
  'BEH-OM-22': {
    "A Custom URL or a portal's own domain is proved by a CNAME record only. Until it is verified with a valid certificate, the portal keeps its default address over HTTPS. One portal's failed domain never affects another. Each organization has one primary portal, which cannot be deleted.": {
      tests: ['an organization has one primary portal, which cannot be deleted', 'a new primary portal cannot be deleted, and the old one then can', DIRECT_PORTAL, DIRECT_PRIMARY, CUSTOM_URL, DOMAIN_FAILS, DIRECT_PORTAL_DOMAIN, DIRECT_CUSTOM_URL],
      gap: `a domain verified with a valid certificate, and the portal served on it after: ${DNS}`,
    },
  },
  // A Motadata host refused as a client's Custom URL, as a client portal's own domain and as a direct customer's
  // Custom URL, each form read for a certificate upload while open.
  'BEH-OM-23': {
    "A hostname already used by any organization's Custom URL or portal on the platform is refused, and so is a Motadata host. The platform issues each certificate itself once a domain is verified; nobody uploads one.": {
      tests: [HELD_HOST, PORTAL_HELD_HOST, ...MOTADATA, DIRECT_MOTADATA, DIRECT_MOTADATA_PORTAL],
      gap: `${UNVERIFIED_HELD}; a hostname another organization has verified, and the platform issuing a certificate once a domain is verified: ${DNS}; a hostname held by another organization, on a direct customer: the direct tenant is a deployment of its own (lib/tenant.ts) with one organization, so ${SECOND_DIRECT}; and whether its own Custom URL tried as its own portal's domain is "used by any organization's Custom URL": open question for the brief's author`,
    },
  },
  // Twelve types, the type picked first and locked, Required and Default separate (both tenants; a required one with no
  // default read back by REQUIRED_MARK); a save waiting on a required attribute the MSP admin may edit, and a client
  // admin's save going through with one he may not; only the changed fields saved; a narrowed scope and a delete hiding
  // the values on the MSP's pages, the list and its filter, and on the client admin's pages. FILTER_GONE is a known bug
  // of BEH-OM-07 (no attribute is offered as a filter, 1 Dec 2026), which stops it before its after-delete check.
  'BEH-OM-24': {
    "An attribute's type is picked first from twelve and never changes. Required and Default are separate. Edit details saves only once every required attribute that person may edit has a value, and changes only the fields they changed. Narrowing an attribute's scope, or deleting it, hides its values everywhere.": {
      // A direct customer's attribute has no scope to narrow ("A direct admin defines attributes the same way, with no
      // scope") and no client list to filter: the narrowing and filter tests are the MSP's alone.
      tests: [TYPE_LOCKED, DIRECT_ATTRIBUTE, REQUIRED_MARK, REQUIRED_SAVE, DIRECT_REQUIRED_SAVE, SHARED_ONLY, EDIT_ONLY, DIRECT_EDIT_ONLY, NARROWED, NARROWED_FILTER, NARROWED_SHARED, VALUES_GONE, SHARED_GONE, DIRECT_VALUES_GONE, FILTER_GONE],
    },
  },
  // The tenant's own sign-in screen read against its live connections' labels and Require SSO (both tenants); a
  // client's connection never tested putting no button there; the protocol and the two values to copy kept through a
  // later file and label, and a protocol change tried; a metadata file's values shown for review; a saved secret not
  // shown on reopening or when asked for (a client's, and a direct customer's own).
  'BEH-IEI-02': {
    'The sign-in screen shows one labelled button per live connection, then "Email me a sign-in code" unless SSO is required. Nothing routes by email domain. A connection\'s protocol and the values the admin copies into the identity provider never change once set. Imported values are shown for review, and a saved secret is never shown again.': {
      tests: [SIGN_IN_SCREEN, UNTESTED, SAML, KEPT_PROTOCOL, DIRECT_ENTRA, DIRECT_SAML],
      gap: `a button for a live connection, and the email code hidden while SSO is required, need a live connection (Require SSO goes on only with one): ${IDP}; nothing routing by email domain needs a live connection a domain could route to: ${IDP}`,
    },
  },
  // Create, edit, setting, MSP note and tag changes; Suspend and Reactivate with from, to and reason; scheduling and
  // cancelling; an SSO connection added and SCIM set up; a refused action recorded and viewing not; only that
  // organization's events; on a direct customer, a site, an attribute and an edit; a client admin opening View audit
  // log (PAST_MSP); the offboarding's entry (TRAIL).
  'BEH-OM-25': {
    'Every create, edit, lifecycle change, setting change, attribute change, MSP note and tag change, and every sign-in or provisioning setup change, writes one lasting audit entry saying who, when and what. A lifecycle change also records from, to and reason. A refused action is recorded; viewing is not. A page\'s audit log shows only that organization\'s events. A client admin sees the View audit log link; the audit module\'s own permission decides what they read.': {
      // Each change counted as the new entries between a read before and after it, and its what read as naming the
      // change. A refused action: the second of two security policy saves at once (BEH-OM-18), on a client and on a
      // direct customer. Sign-in and provisioning setup on a client: a connection added, JIT switched, the connection
      // deleted, the break-glass list added to and removed from, an allowed domain added, SCIM set up, rotated and
      // revoked (SIGN_IN_AUDIT). On a direct customer, a setting change (DIRECT_POLICY), an allowed domain
      // (DIRECT_DOMAIN), a connection added (DIRECT_ENTRA), JIT switched (DIRECT_JIT), and SCIM set up, rotated and
      // revoked (DIRECT_SCIM) as well.
      tests: ['creating a client writes one audit entry saying who, when and what', LIFECYCLE_AUDIT, SCHEDULE_AUDIT, 'an edit, a setting change, an MSP note and a tag change each write one entry', SIGN_IN_AUDIT, 'a refused action is recorded, and viewing is not', 'a page\'s audit log shows only that organization\'s events', ATTRIBUTE_AUDIT, DIRECT_ATTRIBUTE_AUDIT, DIRECT_EDIT_AUDIT, DIRECT_SITE_AUDIT, DIRECT_POLICY, DIRECT_DOMAIN, DIRECT_ENTRA, DIRECT_SCIM, DIRECT_JIT, DIRECT_POLICY_RACE, PAST_MSP, TRAIL],
      gap: `"lasting": ${TIME}; an attribute's definition changed on the MSP: open question for the brief's author: an attribute is the tenant's, and the brief does not say which organization's audit log holds its entry (its value changed on a client is ATTRIBUTE_AUDIT's); what a client admin reads in the log is decided by the audit module's own permission: another module`,
    },
  },

  // Account Manager existing before Skip setup & create: ALL_CLIENTS. MARK_ORDER: a client made Active with Missing
  // details, Account Manager added to it at once; with Account Manager empty, the client's own admin (who does not
  // see it, EX-OM-24.1) fills the four system fields, the mark stays, and it goes once the MSP admin fills Account
  // Manager. MARK: the same, with the attribute added after the four are filled.
  'EX-OM-03.1': {
    'the client is created Active and shows Missing details. The mark stays once website, address, industry and employee range are filled, and goes only when Account Manager has a value too.': { tests: [MARK_ORDER, MARK, ALL_CLIENTS] },
  },
  'EX-OM-04.1': {
    "both are refused as taken. After Beacon's purge on day 7 its slug is free, and a returning Beacon, made as a new organization, may take its old name and slug. Old links to that address then reach the new organization.": {
      tests: ['suspension never frees a slug', HOLD_SLUG],
      gap: `Beacon "offboarded three days ago" is tried on the day of its offboarding, within the same hold; its slug free after the purge on day 7, a returning Beacon taking its old name and slug, and old links reaching it: ${TIME}`,
    },
  },
  // On the MSP: never in the client list, first shown or searched for; no Suspend in the header or in "Organization
  // actions", read whole ("View audit log" read in it shows it was opened), and Active, all on the MSP (CFG-OM-E).
  'EX-OM-08.1': {
    'it is refused and the refusal is in the audit log. My Organization is never in the client list, offers no Suspend, and stays Active.': {
      tests: [LIST_ONLY_CLIENTS, MY_ORG_NO_LIFECYCLE_MSP],
      gap: `the direct request refused and audited: ${API}`,
    },
  },
  // PAST_MSP: lengthened past a shorter value the MSP saved, the audit log and what he does not see; WITHHELD:
  // lengthened while the MSP has withheld the security-policy permission from his role ("cannot prevent it").
  'EX-OM-02.1': {
    'it saves: nothing the MSP sets caps it, and Northbridge cannot prevent it. On the same page he can open View audit log, and he sees no MSP note, no tags and no MSP-only attribute.': { tests: [PAST_MSP, WITHHELD] },
  },
  // The suspension and SCIM parts that need no identity provider or SCIM client.
  'BEH-IEI-01': {
    'A connection serves sign-ins only after a live test of its values passes. A new certificate, secret or URL on a live connection is tested first, and the old setup keeps serving until it passes. A connection switched back on is tested again. At most 10 tests per organization per hour.': {
      tests: [UNTESTED, FAILING, DIRECT_FAILING],
      gap: `a test that passes, a live connection's new certificate, secret or URL tested while the old setup serves, and a connection switched back on tested again: ${IDP}`,
    },
  },
  'BEH-IEI-03': {
    'JIT is per connection and off by default. When on, a first sign-in makes the member once, with the default role and the mapped email (IAM), and the member enters their own name. A JIT member is never taken over or removed by SCIM. A live connection must be switched off before it is deleted, and neither touches the members it made.': {
      tests: [JIT_DEFAULT, DIRECT_JIT],
      gap: `a first sign-in through a connection with JIT on (the member made once, the default role, the mapped email, the name entered), a live connection switched off before its delete and the members it made left: ${IDP}; SCIM never taking over or removing a JIT member: ${SCIM_CLIENT}`,
    },
  },
  'BEH-IEI-04': {
    'Require SSO never goes on without a live connection. With no break-glass account, the admin must acknowledge the risk; that is audited and a warning stays. An organization has up to three break-glass accounts, chosen from its own active members who are not guests. They sign in with an email code through the break-glass link (IAM). A break-glass member who is switched off cannot sign in; their place counts as empty and can be refilled. The last one cannot be removed while SSO is required. Switching off the last live connection turns Require SSO off and tells the admins; it never comes back on by itself.': {
      tests: [NO_LIVE_SSO, BREAK_GLASS, DIRECT_BREAK_GLASS],
      // The break-glass link read from the Authentication section with Require SSO off (as IAM's emergency tests read
      // it): a switched-off member refused there, an active one signed in with an email code (both tenants).
      gap: `the acknowledgement with no break-glass account, its audit entry and warning, the last account kept while SSO is required, and the last live connection switched off: each needs Require SSO on, which needs a live connection: ${IDP}; members who are guests: ${GUEST}; Require SSO on a direct customer's organization: ${DIRECT_REQUIRE_SSO}`,
    },
  },
  'BEH-IEI-05': {
    'Each organization has one SCIM connection. Its credential is issued on Finish and shown in full once, and SCIM is Active at once, with no test. Rotation stops the old credential at once, at most 5 times an hour. Revoking refuses every later push and leaves provisioned people as they are; the admin is told how many are no longer removed automatically. A refused push turns the card Failing; admins are told once, and it returns to Active on the next accepted push.': {
      tests: [SCIM, SCIM_ROTATE, DIRECT_SCIM],
      gap: `the old credential stopping, pushes refused after the revoke, provisioned people left as they are (the count on revoke is read with nobody provisioned: 0), Failing and back to Active, and the admins told once: ${SCIM_CLIENT}`,
    },
  },
  'BEH-IEI-06': {
    'While a client is suspended, its connections, Require SSO, break-glass list and SCIM stay as they are, read-only, and SCIM still applies pushes, so a person who leaves meanwhile stays switched off. Reactivation brings them back untested. Offboarding stops every connection and the SCIM credential at once, for good.': {
      tests: [HELD, SCIM_CUT],
      gap: `Require SSO staying as it was needs it on, so a live connection: ${IDP}; SCIM applying pushes during the suspension, and a leaver staying switched off: ${SCIM_CLIENT}; a connection serving sign-ins again untested after the reactivation, and stopped by an offboarding, needs a live connection: ${IDP}`,
    },
  },
  // The suite's admin (every permission) reads, opens the audit log, runs the export, and changes the note, tags and
  // contacts of a suspended client, and reactivates (REACTIVATED) and offboards (SUSPENDED_OFFBOARDED) one; the parts
  // named read-only are tried and read back unchanged by that admin (READ_ONLY) and by an MSP admin not allowed to
  // suspend (EVERYONE_ELSE). Everyone else does not reach it: its own people are refused at sign-in (ON_THE_MINUTE), a
  // technician with an access profile over it no longer reaches it (KEVIN).
  'EX-OM-11.1': {
    'they can read it, open the audit log, export, reactivate or offboard, and change the MSP note, tags and contacts. Security policy, allowed domains, branding, portals, sites, departments, attribute values and Edit details are read-only, for them and for everyone else.': {
      tests: [READ_ONLY, EVERYONE_ELSE, STILL_OPEN, SUSPENDED_ACTIONS, REACTIVATED, SUSPENDED_OFFBOARDED, ON_THE_MINUTE, KEVIN],
    },
  },
  // The schedule read before Suspend now (Active, the day chosen); the stale screen is the first of two tabs.
  'EX-OM-12.1': {
    'the second action is refused. Voltaic stays suspended, and its schedule is gone, because Suspend now was a lifecycle change.': {
      test: SUSPEND_NOW_CANCELS,
      gap: `the two MSP admins are one admin on two tabs, the first loaded before Suspend now (its menu read offering Cancel suspension); two admins: ${RACE}`,
    },
  },
  // The client is read Suspended just before Reactivate; its person (memberOf) is listed and signs in again after.
  'EX-OM-13.1': {
    'it goes through, and any readiness lines shown are information only. People, settings, portals, slug and SSO connections return as they were, and the connections serve sign-ins without a new test. Nothing lifted the suspension before Om did.': {
      test: REACTIVATED,
      gap: `"suspended for three months": the client is reactivated minutes after its suspension, and nothing lifting it over months ${TIME}; the SSO connection is read back as it was, and its serving sign-ins without a new test ${IDP}`,
    },
  },
  // On a client of the test's own: five wrong codes, the lock read as 15 minutes, kept on reopening, the client's
  // status, slug, website and contacts unchanged meanwhile, and a fresh code after the lock completing the offboarding.
  'EX-OM-15.1': {
    'the step locks for 15 minutes, and closing and reopening it does not clear the lock. Nothing about Beacon changes. After the lock, he can go on with a fresh code.': { test: LOCKED },
  },
  // Offboarded with the export switched on (TRAIL): during the hold read-only, exported again, and nothing offered
  // that moves the purge; the MSP admin opens it (HOLD_REACH).
  'EX-OM-17.1': {
    'Om is emailed a link to a snapshot. During the hold Northbridge\'s admins can open Beacon read-only and export it again. On day 4 Beacon\'s primary contact gets the purge notice. On day 7 everything is deleted, and nobody can move that date. Only the offboard and purge audit events remain, with names hashed.': {
      tests: [TRAIL, HOLD_REACH],
      gap: `the purge notice on day 4, the deletion on day 7, and only the offboard and purge events left with names hashed: ${TIME}; a request that moves the purge date sent past the screen ${API}`,
    },
  },
  // Import history read on screen and the results file downloaded and read in code (a known bug: the import is refused).
  'EX-OM-20.1': {
    'the other rows are imported. That row and the two below it are skipped, and the results file in Import history gives each skipped row\'s reason.': { tests: [DEPARTMENTS_IMPORT, DEPARTMENTS_IMPORT_AJAY] },
  },
  'EX-OM-24.1': {
    'the save goes through and changes only Compliance frameworks. Acme still shows Missing details until an MSP admin fills Account Manager.': { test: SHARED_ONLY },
  },
  // A client of the test's own: its logo read on its sign-in screen (LOGO); with a never-tested connection and no live
  // one, the screen's sign-in buttons read as "Email me a sign-in code" alone (UNTESTED).
  'EX-IEI-02.1': {
    'it shows Acme\'s logo, one button, "Continue with Acme Corp SSO", and then "Email me a sign-in code". Nothing picks a connection from the member\'s email domain.': {
      tests: [UNTESTED, LOGO],
      gap: `the live connection's one button, "Continue with Acme Corp SSO", before "Email me a sign-in code", and nothing picking a connection from the member's email domain: ${IDP}`,
    },
  },
  // The later metadata file and label are uploaded at once, not months later; the file read back as taken, and the two
  // values and the protocol read back.
  'EX-IEI-02.2': {
    'the two values are unchanged, so nothing in the Okta app needs editing, and the connection is still SAML.': { test: SAML },
  },
  'EX-IEI-04.2': {
    'that person can no longer sign in through the break-glass link. Their place counts as empty, Require SSO stays on, and an admin allowed to manage Acme\'s sign-in can fill it with another active member who is not a guest.': {
      tests: [BREAK_GLASS],
      gap: `the switched-off member refused at the break-glass link, and the place counted empty and refilled by another active member, are tried with Require SSO off; the Given, Require SSO on, and Require SSO staying on need a live connection: ${IDP}; "who is not a guest": ${GUEST}`,
    },
  },
  'EX-OM-23.1': {
    "both are refused. Pinecrest's portals keep their default addresses, and Acme's are untouched.": { gap: `partly: a motadata.com host refused and the default addresses kept by "a Motadata host is refused as a Custom URL" and "a Motadata host is refused as a portal's own domain". Not checked: Acme's verified Custom URL ${DNS}` },
  },
};
