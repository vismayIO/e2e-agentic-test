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

const IEI = 'IEI deferred to a later run';
const OFFBOARD = 'offboarding is never run on this tenant: the user ruled it out (it cannot be undone, and it purges the client\'s data after 7 days)';
const CLIENT_ADMIN = 'needs a client organization\'s own admin who signs in with the client admin\'s permissions: the suite signs in as the MSP admin only';
const SECOND_ADMIN = 'needs a second MSP admin with fewer permissions (no suspend, no offboard, a technician\'s reach) who signs in: the suite signs in as one admin';
const DIRECT = 'needs a direct customer\'s tenant made by Tenant Management signup: the suite runs on an MSP tenant';
const MEMBERS = 'needs a member of the client organization who signs in (sessions, sign-in methods): no test client has members';
const MAIL = 'needs a reader for notice emails: lib/mailosaur.ts reads only sign-in codes';
const REQUIRED_ATTR = 'needs a required organization attribute with no default: it puts every client of the tenant, acme included, into Missing details, and the user has not allowed that';
const RACE = 'needs two admins acting on the same client at the same moment, each on a screen loaded before the other acted: a test drives one browser';
const DNS = 'needs a domain whose DNS the test can change (a CNAME record) and the certificate the platform then issues';
const SLOW = 'needs a source of another module (such as IAM\'s members) made slow or down on demand';
const API = 'needs a direct request to the server\'s API: the agent-only tests act on the screen only';
const TIME = 'time must pass (a scheduled time, months, or the 7-day hold)';
const SCENE = 'sets the scene: nothing to check';
const SITES_IMPORT = 'a sites import of 300 rows takes the 296 good ones while the admin keeps working, and gives a reason beside each bad row';
const SITES_IMPORT_ACTOR = `the import is run by the MSP admin on a client of the test's own, not by Ajay, Finserve's own admin: Ajay's side ${CLIENT_ADMIN}`;
const FULL_CREATE = 'a client exists once Save & create organization is pressed after every step';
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

/** What the full create fills in and reads back after its one save. */
const FULL_CREATE_CHECKS = `"${FULL_CREATE}" fills business details (website, industry, employee range), lowers the session timeout in the security policy, adds an allowed domain, a first site as headquarters, a theme color and a tag, presses Save & create organization once, and reads back after the save the client in the list, its website, its tag, its allowed domain, its lowered session timeout and its one site marked as the headquarters; the theme color, the industry and the employee range are not read back`;

export const GAPS: Readonly<Record<string, string>> = {
  'SIT-IEI-01': IEI,
  'SIT-IEI-02': IEI,
  'SIT-IEI-03': IEI,
  'BEH-IEI-01': IEI,
  'BEH-IEI-02': IEI,
  'BEH-IEI-03': IEI,
  'BEH-IEI-04': IEI,
  'BEH-IEI-05': IEI,
  'BEH-IEI-06': IEI,
  'EX-IEI-01.1': IEI,
  'EX-IEI-02.1': IEI,
  'EX-IEI-02.2': IEI,
  'EX-IEI-04.1': IEI,
  'EX-IEI-04.2': IEI,
  'EX-IEI-05.1': IEI,
  'EX-OM-01.1': `a SCIM credential and a push are IEI: ${IEI}`,

  'BEH-OM-01': `${CLIENT_ADMIN}, and a second client admin of another client; the API part ${API}`,
  'BEH-OM-02': CLIENT_ADMIN,
  'EX-OM-02.1': CLIENT_ADMIN,
  'EX-OM-24.1': `${CLIENT_ADMIN}; and ${REQUIRED_ATTR}`,
  'SIT-OM-14': `${CLIENT_ADMIN}; Kevin ${SECOND_ADMIN}; the "Contractor Okta" connection is IEI (${IEI})`,

  'SIT-OM-03': DIRECT,

  'BEH-OM-15': OFFBOARD,
  'BEH-OM-17': `${OFFBOARD}; and ${TIME}`,
  'EX-OM-15.1': OFFBOARD,
  'EX-OM-17.1': `${OFFBOARD}; and ${TIME}`,
  'SIT-OM-08': OFFBOARD,
  'SIT-OM-16': `${OFFBOARD}: the trail it asks about is the offboarding's and the purge's`,

  'EX-OM-07.1': SLOW,
};

export const CLAUSES: ClauseMap = {
  'SIT-OM-01': {
    'Hardik opens Create organization and types Gamma Solutions and its contact email. The slug fills in as gamma-solutions; finserve-bank is refused as taken.': { gap: 'checked in two tests: the slug filling in by "the slug fills in from the name", and a taken slug refused by "a slug another organization holds is refused as taken" (a known bug: the client is created with the slug suffixed)' },
    'He fills the other steps: business details, security policy, an allowed domain, a first site as headquarters, a theme color, tags and the required Account Manager.': { gap: `${FULL_CREATE_CHECKS}. The required Account Manager is not filled: ${REQUIRED_ATTR}` },
    'He presses Save & create organization. The client exists, with its portal at northbridge.motadata.com/gamma-solutions.': { gap: `checked in two tests: the client existing by "${FULL_CREATE}", and its portal at the MSP's address followed by "/<slug>" by "a client's portal is at its MSP's address followed by its slug" (a known bug: the slug is a subdomain)` },
    'A colleague who cancels halfway through leaves nothing behind.': { test: 'a create cancelled halfway through leaves nothing behind' },
    'For the next client Om fills only Essentials and presses Skip setup & create. It is Active at once and shows Missing details.': { test: 'Skip setup & create makes the client Active at once with Missing details, and filling Edit details clears the mark' },
    'A week later Hardik fills Edit details, and the mark goes.': { test: 'Skip setup & create makes the client Active at once with Missing details, and filling Edit details clears the mark' },
    'One save and the client is ready. Nobody finds a half-made organization later.': { gap: `"one save and the client is ready": ${FULL_CREATE_CHECKS}. Nothing half-made after Cancel (no client, and its slug still free) is checked by "a create cancelled halfway through leaves nothing behind". A save that fails partway needs a failure made on demand` },
    'anything left after Cancel': { test: 'a create cancelled halfway through leaves nothing behind' },
    'two clients with one slug': { test: 'a slug another organization holds is refused as taken' },
    'a slug edited after create': { test: 'a slug never changes after create' },
    'Skip setup & create refusing while a required attribute is empty': { gap: REQUIRED_ATTR },
    'the mark clearing too early or never': { gap: `the mark clearing once the system fields are filled is checked by "Skip setup & create makes the client Active at once with Missing details, and filling Edit details clears the mark"; clearing too early ${REQUIRED_ATTR}` },
  },
  'SIT-OM-04': {
    "Finserve Bank's auditors ask for shorter sessions and fewer sessions per person.": { gap: SCENE },
    'Om lowers the session timeout and the session limit. The section shows two unsaved changes.': { test: 'security policy edits are a draft until saved' },
    'He saves. People above the new limit lose their oldest sessions (IAM). He is not shown a count first.': { gap: `the save and no count first are checked by "a lowered session timeout and session limit are kept once saved, with no count shown first"; the oldest sessions ending ${MEMBERS}` },
    'He adds partners.finserve.com. Pinecrest Insurance already lists finserve.com, and both stand.': { test: 'one allowed domain may sit on two organizations, and both stand' },
    'A new Pinecrest hire with a finserve.com address is invited by hand, not placed by domain (IAM).': { gap: `inviting into a client is IAM's, done by the client: ${CLIENT_ADMIN}` },
    'Finserve signs in under the stricter policy the same day. No other client changes.': { gap: MEMBERS },
    'a value saved outside the range': { test: 'a session timeout or session limit outside the platform\'s range is refused' },
    'an unsaved draft applying': { test: 'security policy edits are a draft until saved' },
    'a domain refused because another client uses it': { test: 'one allowed domain may sit on two organizations, and both stand' },
    'a person placed by their email domain': { gap: `placing people is IAM's: needs a person who joins a client, and ${CLIENT_ADMIN}` },
  },
  'SIT-OM-05': {
    "Sahil picks a theme color, uploads Acme's logos and presses Apply. Acme is on Enterprise, so he hides the Powered by footer.": { gap: `${CLIENT_ADMIN}; and acme is read only` },
    "He sets support.acmehealth.org as Acme's Custom URL, copies the CNAME record and presses Verify.": { gap: DNS },
    'The portals keep their default addresses until the certificate is issued.': { gap: DNS },
    "Partner Portal's own domain fails verification. Customer Support keeps working.": { gap: DNS },
    'He makes Customer Support the primary portal. The old primary can now be deleted; the new one cannot.': { test: 'a new primary portal cannot be deleted, and the old one then can' },
    "Acme's customers see Acme, at Acme's address, with no help from the MSP.": { gap: `${CLIENT_ADMIN}; and ${DNS}` },
    'a portal answering on a custom domain before its certificate exists': { gap: DNS },
    "one portal's failure taking another down": { gap: DNS },
    'a hostname another customer uses being accepted': { gap: `needs another organization's verified Custom URL: ${DNS}. A Motadata host refused is checked by "a Motadata host is refused as a Custom URL and as a portal's own domain"` },
    'the primary portal being deletable': { test: 'an organization has one primary portal, which cannot be deleted' },
  },
  'SIT-OM-06': {
    "Om schedules Voltaic Energy's suspension for the 1st at 09:00, for non-payment. The primary contact will be told.": { gap: `the schedule is checked by "a scheduled suspension keeps the client Active with a clock, and offers Suspend now and Cancel suspension" (the next day at 09:00); the primary contact named under "Notified" by "suspending a client tells its primary contact", for Suspend now; the notice email ${MAIL}` },
    "Voltaic's row shows a clock. Until the 1st it works as normal.": { gap: `the clock is checked by "a scheduled suspension keeps the client Active with a clock, and offers Suspend now and Cancel suspension"; working as normal ${MEMBERS}` },
    'At 09:00 every Voltaic session ends and sign-in is refused by every method, break-glass included (IAM).': { gap: `${TIME}; and ${MEMBERS}` },
    'Kevin no longer reaches Voltaic. Its settings and SSO setup can be read but not changed, and its portals show a paused page.': { gap: `settings read but not changed are checked by "a suspended client's configuration can be read but not changed"; Kevin ${SECOND_ADMIN}; the SSO setup is IEI (${IEI}); the paused page needs the portal's address opened in a tab of its own, and the tests keep one tab` },
    "Every other client carries on. A person removed in Voltaic's Okta meanwhile is still switched off (IAM).": { gap: `another client staying Active is checked for the setup's client by "a suspended client can be reactivated or offboarded, its audit log opened and its data exported"; the Okta leaver is IEI (${IEI})` },
    'The invoice is paid and Om reactivates. People, teams, settings, portals, slug and SSO are as they were.': { gap: `the website, a tag, the slug and the primary contact coming back are checked by "reactivation brings back exactly what was there, with nothing to re-enter"; people and teams ${MEMBERS}; SSO is IEI (${IEI})` },
    'The cut happens on the agreed minute and hits only Voltaic. One press brings it back.': { gap: `the agreed minute: ${TIME}; one press bringing it back is checked by "reactivation brings back exactly what was there, with nothing to re-enter"` },
    'the suspension firing early or never': { gap: TIME },
    'a live session after 09:00': { gap: `${TIME}; and ${MEMBERS}` },
    'another client affected': { gap: `checked for one other client (the setup's, still Active) by "a suspended client can be reactivated or offboarded, its audit log opened and its data exported"; the other clients' members ${MEMBERS}` },
    'settings still editable': { test: 'a suspended client\'s configuration can be read but not changed' },
    'the suspension lifting by itself': { gap: TIME },
    'a check blocking reactivation': { test: 'reactivation brings back exactly what was there, with nothing to re-enter' },
    'a leaver coming back with access': { gap: `a leaver comes from the identity provider: ${IEI}` },
  },
  'SIT-OM-11': {
    'Hardik filters Client organizations to Suspended, then to clients tagged Renewal Q3.': { gap: 'checked in two tests: the Suspended filter by "the client list holds every status until a status is picked, and the Suspended filter shows only suspended clients", and a tag filter by "the tag filter shows only clients with that tag"' },
    'He searches "finserve" and finds the client by its domain. Northbridge\'s own organization is never in this list.': { gap: 'checked in two tests: search by domain by "search finds a client by its allowed domain", and the MSP\'s own organization by "My Organization is never in the client list"' },
    'He opens Finserve Bank. Its header and facts appear at once.': { gap: `"at once" is measured against a slow source: ${SLOW}` },
    "Needs attention shows that Finserve's SCIM is Failing, and opens that section.": { gap: `SCIM is IEI: ${IEI}` },
    'The members source is slow today. That card shows a retry, and the rest of the page works (IAM).': { gap: SLOW },
    "He adds an MSP note. Finserve's own admin never sees it.": { gap: `adding an MSP note is checked on a suspended client by "on a suspended client the MSP can still change the MSP note, tags and contacts"; the client's admin not seeing it ${CLIENT_ADMIN}` },
    "Hardik finds today's work in seconds, and one slow source never blocks him.": { gap: SLOW },
    'a filter returning the wrong rows': { test: 'the client list holds every status until a status is picked, and the Suspended filter shows only suspended clients' },
    'My Organization suspendable by any path': { gap: `on screen it is checked by "My Organization offers no Suspend and no Offboard"; any other path ${API}` },
    'the page blocking on one slow source': { gap: SLOW },
    'a missing figure reading as zero': { gap: SLOW },
    'the MSP note visible to the client': { gap: CLIENT_ADMIN },
  },
  'SIT-OM-12': {
    'Ajay uploads 300 branches. The import runs while he keeps working.': { gap: `${SITES_IMPORT_ACTOR}. "${SITES_IMPORT}" uploads 300 rows, reads the import's status as still running before leaving the tab, opens two other tabs, and comes back to find it complete` },
    'A notice says 296 were imported. Import history gives a reason beside each of the four bad rows, and he loads them again.': { gap: `${SITES_IMPORT_ACTOR}. "${SITES_IMPORT}" reads 296 in the notice, 296 imported and four rows not imported, each with a reason, in Import history, and loads the four, put right, again` },
    'His departments file names a parent that does not exist. That row and its children are skipped.': { test: 'a departments import skips a row whose parent does not exist, and the rows below it' },
    'He makes London HQ the headquarters. The old HQ loses the mark at once.': { test: 'at most one site is the headquarters: a new headquarters takes the mark from the old one' },
    'He deletes a department. Its sub-departments go with it, and people records show "Deleted department" (IAM).': { gap: `the sub-departments going are checked by "deleting a department deletes its branch, after a warning with the count"; people records ${MEMBERS}` },
    "Finserve's real structure is in place in an afternoon, and every row is accounted for.": { gap: `${SITES_IMPORT_ACTOR}. "Every row is accounted for" is checked for sites only by "${SITES_IMPORT}" (296 imported, 4 with a reason, the 4 reloaded, 300 sites) and for departments by "a departments import skips a row whose parent does not exist, and the rows below it". The structure in place, in far less than an afternoon (the test's limit is 12 minutes), is checked by "a client's structure, imported as sites and a department tree with a headquarters, is in place": three sites and a department with two sub-departments imported into one client, one site made the headquarters, and every site, the one headquarters and each department's parent read back` },
    'a row dropped without a reason': { gap: `${SITES_IMPORT_ACTOR}. "${SITES_IMPORT}" reads a reason beside each of the four rows not imported, and "a departments import skips a row whose parent does not exist, and the rows below it" a reason beside each of its three; a row in neither the imported count nor the list of rows not imported would show as a count that is not 296 or 4` },
    'a child with no parent': { test: 'a departments import skips a row whose parent does not exist, and the rows below it' },
    'two HQs at once': { test: 'at most one site is the headquarters: a new headquarters takes the mark from the old one' },
    'a file over 1,000 rows or 2 MB accepted': { test: 'a sites file over 1,000 rows or over 2 MB is refused' },
  },
  'SIT-OM-13': {
    'Om adds Account Manager, required and kept for the MSP, and Compliance frameworks, which clients can edit.': { gap: REQUIRED_ATTR },
    'Account Manager has no default, so each of the 50 clients shows Missing details until it is filled. The optional Compliance frameworks never causes the mark.': { gap: REQUIRED_ATTR },
    "Sahil opens Acme's details. He edits Compliance frameworks, but never sees Account Manager.": { gap: `${CLIENT_ADMIN}; and acme is read only` },
    "Om tries to change an attribute's type. It is locked.": { test: 'an attribute\'s type is picked first from twelve, Required and Default are separate, and the type never changes' },
    'He deletes an old attribute. Its values leave every page and filter.': { test: 'deleting an attribute hides its values on every page and filter' },
    'The MSP holds the facts it needs on every client, and clients see only what was shared.': { gap: CLIENT_ADMIN },
    'an MSP-only attribute visible to a client': { gap: CLIENT_ADMIN },
    'a type change getting through': { test: 'an attribute\'s type is picked first from twelve, Required and Default are separate, and the type never changes' },
    'an existing value overwritten': { test: 'Edit details changes only the fields that were changed' },
    'a deleted attribute still usable as a filter': { test: 'deleting an attribute hides its values on every page and filter' },
  },

  'BEH-OM-03': {
    'A client organization exists only once the admin presses Save & create organization or Skip setup & create. It is written in one go, and Cancel leaves nothing. The name is unique in the tenant. Skip setup & create works once Essentials is filled, even with required attributes empty. A live client shows Missing details until its system fields and required attributes are filled, and stays Active. A required attribute added later with no default puts older clients into Missing details too. A direct customer\'s organization is made with its tenant: both exist or neither.': { gap: `partly: Save & create organization by "a client exists once Save & create organization is pressed after every step"; Skip setup & create, Active and Missing details until the system fields are filled by "Skip setup & create makes the client Active at once with Missing details, and filling Edit details clears the mark"; Cancel by "a create cancelled halfway through leaves nothing behind"; the unique name by "the name of a client is unique in the tenant". Not checked: "written in one go" needs a save that fails partway on demand; the required attributes ${REQUIRED_ATTR}; a direct customer's organization ${DIRECT}` },
  },
  'BEH-OM-04': {
    'A portal slug is 2 to 40 lowercase letters, digits or hyphens. It is refused when another organization in the tenant holds it or it is a reserved word; of two admins racing, one wins. It never changes after create. Suspension never frees it; offboarding frees it at the purge, 7 days later. A returning client is a new organization and may then take the old name and slug.': { gap: `partly: the format by "a portal slug that is not 2 to 40 lowercase letters, digits or hyphens is refused" and "a portal slug of 2 and of 40 lowercase letters, digits or hyphens is accepted" (a known bug: the form asks for 3 to 40); a taken slug by "a slug another organization holds is refused as taken" (a known bug); never changing by "a slug never changes after create"; suspension by "suspension never frees a slug" (a known bug). Not checked: reserved words (the brief does not list them; a question for its author); two admins racing ${RACE}; offboarding, the purge and a returning client: ${OFFBOARD}` },
  },
  'BEH-OM-07': {
    "The MSP's list holds client organizations only, in every status until the admin picks one. Search and filters run over all clients, not only the page loaded, and every attribute and tag can be a filter. A client's page opens without waiting on another module: a slow source shows its own retry, and a missing figure never reads as zero. Configuration health counts allowed domains, SSO, SCIM and security policy; SSO counts with one live connection, and SCIM while it is on.": { gap: `partly, test by test: client organizations only by "My Organization is never in the client list"; Active and Suspended listed until a status is picked, and the Suspended filter, by "the client list holds every status until a status is picked, and the Suspended filter shows only suspended clients"; search and a status filter over all clients by "search and filters run over all clients, not only the page loaded" (a client read on the last page is found by search from the first page, and, with the search cleared, among the results of a filter to its status, read page by page; it needs more clients than one page holds, and today they come from earlier runs' leftovers, as there is no cleanup yet: on a tenant with one page the test fails saying so) and search by domain by "search finds a client by its allowed domain"; a tag as a filter by "the tag filter shows only clients with that tag"; an attribute of every type the create form offers as a filter by "an attribute of every type can be a filter of the client list"; Configuration health counting an allowed domain, and naming a domain item and a security policy item, by "Configuration health counts allowed domains and the security policy". Not checked: Offboarded among "every status": ${OFFBOARD}; Configuration health counting the security policy: the brief does not say when a security policy counts as done (whether the default one does), a question for its author; the page not waiting on another module, its retry and a missing figure: ${SLOW}; Configuration health counting SSO and SCIM: ${IEI}` },
  },
  'BEH-OM-08': {
    "Sensitive actions need their own permission, and the server refuses and audits what a screen hides. Only an admin allowed to suspend runs Suspend and Reactivate, and only an admin allowed to offboard runs Offboard, in each case only on a client organization; My Organization and a direct organization can never be suspended or offboarded. Only an admin allowed to manage an organization's sign-in or provisioning changes its SSO, Require SSO, break-glass list or SCIM; anyone else at most reads. A client's Require SSO never affects MSP staff, who have no account in the client.": { gap: `partly: My Organization offering no Suspend or Offboard and staying Active by "My Organization offers no Suspend and no Offboard" and "My Organization stays Active". Not checked: the permissions ${SECOND_ADMIN}; the server refusing and auditing ${API}; a direct organization ${DIRECT}; sign-in, provisioning and Require SSO: ${IEI}` },
  },
  'BEH-OM-10': {
    'Contacts exist on client organizations only, with no platform access. Each client has one primary contact, made from the Essentials email; it can be replaced but never removed, and replacing it changes who gets the notices. Suspend, reactivate and offboard always tell the primary contact, plus any contacts the admin ticks.': { gap: `partly: client organizations only by "contacts exist on client organizations only: My Organization has none" (a known bug: My Organization has a Contacts tab); one primary contact from the Essentials email by "a client has one primary contact, made from the Essentials email"; replaced by "the primary contact can be replaced"; never removed by "the primary contact can never be removed"; Suspend naming the primary contact under "Notified" by "suspending a client tells its primary contact". Not checked: no platform access needs a contact who tries to sign in to a client; who gets the notices, and the notices themselves, ${MAIL}; offboard: ${OFFBOARD}` },
  },
  'BEH-OM-11': {
    "Suspending a client ends its members' sessions, refuses sign-in by every method, and removes MSP staff access. Its portals show a paused page, and its configuration can be read but not changed; the MSP can still change the MSP note, tags and contacts. Every other organization carries on. It applies fully or not at all.": { gap: `partly: configuration read but not changed by "a suspended client's configuration can be read but not changed"; MSP note, tags and contacts by "on a suspended client the MSP can still change the MSP note, tags and contacts"; another organization carrying on (the setup's client stays Active) by "a suspended client can be reactivated or offboarded, its audit log opened and its data exported". Not checked: sessions and sign-in ${MEMBERS}; MSP staff access ${SECOND_ADMIN}; the paused page needs the portal's address opened in a tab of its own, and the tests keep one tab; all or nothing needs a suspension that fails partway on demand` },
  },
  'BEH-OM-12': {
    'A suspension can be set up to 365 days ahead, never in the past. Until then the client stays Active, with a clock in the list, and offers Suspend now and Cancel suspension. Any lifecycle change cancels the schedule. A lifecycle action on a client whose state changed since the screen loaded is refused, and nothing is applied twice.': { gap: `partly: 365 days ahead and never in the past by "a suspension is never scheduled in the past or more than 365 days ahead"; Active with a clock, Suspend now and Cancel suspension by "a scheduled suspension keeps the client Active with a clock, and offers Suspend now and Cancel suspension"; a lifecycle change cancelling the schedule by "a lifecycle change cancels the schedule: Suspend now leaves no scheduled suspension". Not checked: a screen loaded before the state changed ${RACE}` },
  },
  'BEH-OM-13': {
    "A suspension never lifts by itself. Reactivation is a person's action. It brings back exactly what was there, with nothing to re-enter, and no check ever blocks it.": { gap: `partly: reactivation by a person, nothing to re-enter, the website, a tag, the slug and the primary contact coming back, and no check blocking it by "reactivation brings back exactly what was there, with nothing to re-enter". Not checked: never lifting by itself: ${TIME}; people, teams and SSO coming back ${MEMBERS}, and SSO is IEI (${IEI})` },
  },
  'BEH-OM-18': {
    "Every organization sets its own session timeout and concurrent session limit within the platform's range; the MSP sets no limits of its own for its clients. Edits are a draft until saved. A value outside the range is refused, and of two saves at once the second is refused. Lowering the limit ends the oldest sessions of people above it. A shorter timeout applies from each session's next check.": { gap: `partly: setting the timeout and limit by "a lowered session timeout and session limit are kept once saved, with no count shown first"; the draft by "security policy edits are a draft until saved"; a timeout and a limit outside the range refused and nothing saved by "a session timeout or session limit outside the platform's range is refused". Not checked: the MSP setting no limits for its clients ${CLIENT_ADMIN}; two saves at once ${RACE}; sessions ending and the next check ${MEMBERS}` },
  },
  'BEH-OM-19': {
    'Allowed domains belong to one organization, and one domain may sit on several. Zero domains is valid and means invite-only. No organization claims a person by domain (IAM), so a shared domain never puts anyone in either organization.': { gap: `partly: one domain on several by "one allowed domain may sit on two organizations, and both stand"; zero domains valid by "an organization with no allowed domains is valid". Not checked: invite-only and nobody claimed by domain are IAM's: they need a person who joins a client, and ${CLIENT_ADMIN}` },
  },
  'BEH-OM-20': {
    'Site and department names are unique within an organization. At most one site is the headquarters. Deleting a department deletes its branch, after a warning with the count. A deleted site or department reads "Deleted site" or "Deleted department" elsewhere, and a renamed one shows its new name. A CSV import takes the good rows and skips the bad, up to 1,000 rows and 2 MB, and its results file gives every row\'s reason.': { gap: `partly: unique names by "site names are unique within an organization" and "department names are unique within an organization"; one headquarters by "at most one site is the headquarters: a new headquarters takes the mark from the old one"; a deleted branch and its warning by "deleting a department deletes its branch, after a warning with the count"; imports, with the imported count and a reason beside each skipped row as Import history shows them, by "${SITES_IMPORT}", "a departments import skips a row whose parent does not exist, and the rows below it" and "a sites file over 1,000 rows or over 2 MB is refused". Not checked: "Deleted site", "Deleted department" and a new name elsewhere are read on people records (IAM): ${MEMBERS}; the results file giving every row's reason, imported rows included: the file is a download, and nothing in tests/app or lib opens a downloaded file for the agent to read` },
  },
  'BEH-OM-22': {
    "A Custom URL or a portal's own domain is proved by a CNAME record only. Until it is verified with a valid certificate, the portal keeps its default address over HTTPS. One portal's failed domain never affects another. Each organization has one primary portal, which cannot be deleted.": { gap: `partly: one primary portal that cannot be deleted by "an organization has one primary portal, which cannot be deleted" and "a new primary portal cannot be deleted, and the old one then can". Not checked: the CNAME, the certificate, the default address over HTTPS and a failed domain: ${DNS}` },
  },
  'BEH-OM-23': {
    "A hostname already used by any organization's Custom URL or portal on the platform is refused, and so is a Motadata host. The platform issues each certificate itself once a domain is verified; nobody uploads one.": { gap: `partly: a Motadata host by "a Motadata host is refused as a Custom URL and as a portal's own domain". Not checked: a hostname another organization uses needs one verified on another organization: ${DNS}; certificates ${DNS}` },
  },
  'BEH-OM-24': {
    "An attribute's type is picked first from twelve and never changes. Required and Default are separate. Edit details saves only once every required attribute that person may edit has a value, and changes only the fields they changed. Narrowing an attribute's scope, or deleting it, hides its values everywhere.": { gap: `partly: twelve types picked first, Required and Default separate, and the type locked by "an attribute's type is picked first from twelve, Required and Default are separate, and the type never changes"; only the changed fields by "Edit details changes only the fields that were changed"; deleting by "deleting an attribute hides its values on every page and filter". Not checked: saving waits on required attributes ${REQUIRED_ATTR}; "that person may edit" and a narrowed scope are seen by a client: ${CLIENT_ADMIN}` },
  },
  'BEH-OM-25': {
    'Every create, edit, lifecycle change, setting change, attribute change, MSP note and tag change, and every sign-in or provisioning setup change, writes one lasting audit entry saying who, when and what. A lifecycle change also records from, to and reason. A refused action is recorded; viewing is not. A page\'s audit log shows only that organization\'s events. A client admin sees the View audit log link; the audit module\'s own permission decides what they read.': { gap: `partly: create by "creating a client writes one audit entry saying who, when and what"; a lifecycle change with from, to and reason by "a lifecycle change writes one entry with who, when, from, to and reason"; an edit, a setting change, an MSP note and a tag change by "an edit, a setting change, an MSP note and a tag change each write one entry"; refused and viewing by "a refused action is recorded, and viewing is not"; one organization's events by "a page's audit log shows only that organization's events". Not checked: an attribute change (an attribute is the tenant's, and which audit log shows its entry is not known: a question for the brief's author); "lasting": ${TIME}; sign-in and provisioning: ${IEI}; the client admin ${CLIENT_ADMIN}` },
  },

  'EX-OM-03.1': {
    'the client is created Active and shows Missing details. The mark stays once website, address, industry and employee range are filled, and goes only when Account Manager has a value too.': { gap: `partly: created Active with Missing details by "Skip setup & create makes the client Active at once with Missing details, and filling Edit details clears the mark" (with no required attribute on the tenant, the mark goes once the four system fields are filled). Not checked: the mark staying until Account Manager has a value ${REQUIRED_ATTR}` },
  },
  'EX-OM-04.1': {
    "both are refused as taken. After Beacon's purge on day 7 its slug is free, and a returning Beacon, made as a new organization, may take its old name and slug. Old links to that address then reach the new organization.": { gap: `partly: a suspended client's slug refused as taken by "suspension never frees a slug" (a known bug). Not checked: Beacon, offboarded, and its purge: ${OFFBOARD}` },
  },
  'EX-OM-08.1': {
    'it is refused and the refusal is in the audit log. My Organization is never in the client list, offers no Suspend, and stays Active.': { gap: `partly: never in the client list by "My Organization is never in the client list"; no Suspend by "My Organization offers no Suspend and no Offboard"; Active by "My Organization stays Active". Not checked: the direct request refused and audited ${API}` },
  },
  'EX-OM-11.1': {
    'they can read it, open the audit log, export, reactivate or offboard, and change the MSP note, tags and contacts. Security policy, allowed domains, branding, portals, sites, departments, attribute values and Edit details are read-only, for them and for everyone else.': { gap: `partly: reading, the audit log, export, Reactivate and Offboard offered by "a suspended client can be reactivated or offboarded, its audit log opened and its data exported" (export and offboard are offered, not run: export emails the admin, and ${OFFBOARD}); MSP note, tags and contacts by "on a suspended client the MSP can still change the MSP note, tags and contacts"; read-only configuration by "a suspended client's configuration can be read but not changed". Not checked: "for everyone else" ${CLIENT_ADMIN}` },
  },
  'EX-OM-12.1': {
    'the second action is refused. Voltaic stays suspended, and its schedule is gone, because Suspend now was a lifecycle change.': { gap: `partly: suspended with its schedule gone after Suspend now by "a lifecycle change cancels the schedule: Suspend now leaves no scheduled suspension". Not checked: the second admin's action on a stale screen ${RACE}` },
  },
  'EX-OM-13.1': {
    'it goes through, and any readiness lines shown are information only. People, settings, portals, slug and SSO connections return as they were, and the connections serve sign-ins without a new test. Nothing lifted the suspension before Om did.': { gap: `partly: it goes through with readiness lines as information only, and the website, a tag, the slug and the primary contact return, by "reactivation brings back exactly what was there, with nothing to re-enter". Not checked: people ${MEMBERS}; SSO connections: ${IEI}; three months suspended: ${TIME}` },
  },
  'EX-OM-20.1': {
    'the other rows are imported. That row and the two below it are skipped, and the results file in Import history gives each skipped row\'s reason.': { test: 'a departments import skips a row whose parent does not exist, and the rows below it' },
  },
  'EX-OM-23.1': {
    "both are refused. Pinecrest's portals keep their default addresses, and Acme's are untouched.": { gap: `partly: a motadata.com host refused and the default addresses kept by "a Motadata host is refused as a Custom URL and as a portal's own domain". Not checked: Acme's verified Custom URL ${DNS}; and acme is read only` },
  },
};
