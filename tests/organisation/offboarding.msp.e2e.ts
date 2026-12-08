import { randomInt, randomUUID } from 'node:crypto';
import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { latestCode, mailsSince, waitForMail, type Mail } from '../../lib/mailosaur.ts';
import { tenantEnv, tenantVar } from '../../lib/tenant.ts';
import { namesShown } from '../app/agent.ts';
import { ADMIN_NAME, adminSignIn, bringBackLogin, completeWelcome, keepLogin, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, pageLoaded, shortDate, type Ctx } from '../app/ui.ts';
import { CREATE_ALL_ORGS_PROFILE, CREATE_PROFILE_OVER, CREATE_ROLE, GIVE_UNTIL, LEAVE, REVOKE_HOLDER, SWITCHER, SWITCHER_NAMES } from '../app/access.ts';
import { expectNotSignedIn, tryToSignIn } from '../app/sign-in.ts';
import {
  CANCEL_CREATE, OPEN_PORTALS, ORGANISATION_CONTEXT, REMOVE_ATTRIBUTE, REOPEN, attributeOn, configuration, isoDay, scheduleMark, tryEveryChange, ORGANISATION_PREFIX, ORGANISATION_SESSION, ROLE_DESCRIPTION, SIGN_IN_CONTEXT,
  contactsShown, memberOf, memberWithLogin, menuItems, organisationNames, pageActions, portalsShown, rowMenu, runExport, schedule, sharedClient,
  signInAsClientAdmin, signInAtClient, slugShown, suspendNow, tryAtClient, webAddress, WRITE_NOTE, noStatusPicked, unfilteredStatuses,
} from './organisation.ts';
import {
  ENTRY, INVITE, SET_POLICY, createFromEssentials, currentOrganization, openAuditLog, openClient, policyShown, searchClients, startCreate,
  statusShown,
} from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';

/**
 * Brief SIT-OM-08 "Close them down for good, and only them", on the MSP tenant: Offboard is a lifecycle action on a
 * client organization, which only an MSP has. Only a client the test itself made in this run is ever offboarded
 * (`organisation-e2e-…`, checked in code before the code is entered); every other organization is only read. The
 * offboarding's six-digit code is emailed to the admin who runs it, the suite's admin, whose inbox is a test inbox:
 * it is read with latestCode, taking only an email after the code was asked for that speaks of offboarding
 * (offboardCode), so that a sign-in code sent to the same inbox meanwhile (another test signing the admin in again) is
 * not read instead. The same inbox gets the export's link once an offboarding with the export switched on completes
 * (BEH-OM-17). The brief does not say these emails name the client, so nothing requires it: instead every test that
 * reads this inbox is in one serial group ("Offboardings read from the admin's inbox"), so that no two of them overlap
 * and none reads another's email.
 *
 * No trace has shown the offboarding's own screens yet (the row menu's "Offboard" and the status "Offboarded" were
 * seen on 1 Dec 2026): its steps are named as the brief has them (a summary naming the client, a first step with the
 * impact and a reason, the export switch on step 2, the consent and the emailed code), and the agent finds them.
 *
 * Also here, as they need a client offboarded in the run: SIT-OM-16 (the offboarding's trail, the hold read-only and
 * reached by the MSP's admins only, nothing that moves the purge) and BEH-OM-04's slug kept during the hold. The purge
 * itself is 7 days later (coverage.ts).
 */
const { id, name, address } = organisationNames();
const TEXTS = z.object({ texts: z.array(z.string()) });
const ITEMS = z.object({ items: z.array(z.string()) });
const NAMED = z.object({ name: z.string() });
const SWITCH = z.object({ on: z.boolean() });
const CODE_RESULT = z.object({ accepted: z.boolean(), message: z.string() });
const LOCK = z.object({ locked: z.boolean(), minutes: z.number().nullable() });
const WEBSITE = z.object({ website: z.string() });
const DESCRIPTION = ROLE_DESCRIPTION;
/** A lifecycle action as a row menu or a page offers it: Suspend, Suspend now, Cancel suspension, Reactivate, Offboard. */
const LIFECYCLE = /suspen|reactivat|offboard/i;
/** An action that would move an offboarded client's purge: bring it forward, put it off, or end the hold by bringing the client back. */
/**
 * Brief "Points to note": "During the hold the MSP's admins can open the client read-only and run Export org data, and
 * nothing else". An action that only opens, shows or copies something, or the export: anything else offered during the
 * hold (a label that would hurry or delay the purge, whatever its words) is not one of these.
 */
const READ_OR_EXPORT = /^(open|view|show|close|copy|load more)\b|audit log|import history|export/i;
const REASON = z.object({ reason: z.string() });
/** SIT-OM-16 step 2: the offboarding's entry, read with what it records of the consent and the emailed code. */
const TRAIL = ENTRY.extend({ consent: z.boolean(), codeVerified: z.boolean(), at: z.string(), minutesAgo: z.number().nullable() });
/**
 * An audit entry's moment, as TRAIL reads it: `at`, written YYYY-MM-DDTHH:MM in the time the screen shows (or
 * YYYY-MM-DD when it shows a date only), or `minutesAgo` when it shows only a time relative to now. True when it falls
 * between `from` (less two minutes for the server's clock) and `to`, the moment it was read.
 */
function between(entry: { at: string; minutesAgo: number | null }, from: Date, to: Date): boolean {
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(entry.at.trim())) return [day(from), day(to)].includes(entry.at.trim());
  const at = entry.at.trim() ? new Date(entry.at.trim()).getTime() : entry.minutesAgo === null ? NaN : to.getTime() - entry.minutesAgo * 60_000;
  return at >= from.getTime() - 2 * 60_000 && at <= to.getTime() + 60_000;
}

/** BEH-OM-15: five wrong codes lock the step for 15 minutes; a code lasts 10 minutes. */
const LOCK_MINUTES = 15;
const CODE_LIFETIME = 10 * 60_000;
/** A lock read once a minute is seen lifted within this of the fifth wrong code: its 15 minutes, a minute and a read. */
const LOCK_LIFTED = LOCK_MINUTES * 60_000 + 90_000;

/** On the Client organizations list, searched for the client first. */
const START = 'choose "Offboard" from the row menu of the organization {name}, and stop when the first step of the offboarding is shown; pick, tick and type nothing yet';
const SUMMARY_NAMES = 'the name of the organization this offboarding is about, as its summary or first step names it, exactly as written';
const IMPACT = 'every line of the impact that the first step of this offboarding shows, each exactly as written';
const REASON_NEXT = 'pick any reason for the offboarding offered on this step, go on to the next step, and stop when it is shown; tick no consent and ask for no code';
const EXPORT_STATE = 'whether the switch that exports the organization\'s data, on this step of the offboarding, is on';
const EXPORT_ON = 'switch on the export of the organization\'s data on this step of the offboarding, and stop; go no further';
const CANCEL = 'cancel the offboarding without going any further, confirming that you leave it if asked, and stop when the Client organizations list is shown';
/** From step 2 to the code step. Om's consent comes later in the story ("Later he ticks the consent"). */
const TO_CODE = 'go on through the offboarding\'s steps to the step that asks for the six-digit code sent by email, and stop there. If that step has a button that sends the code, press it once. Tick the consent only if a code cannot be entered or sent without it; type no code';
const TO_CODE_WITH_CONSENT = 'go on through the offboarding\'s steps to the step that asks for the six-digit code sent by email, ticking the consent where it is asked, and stop there. If that step has a button that sends the code, press it once; type no code';
/** Reopened on a locked client: no code is asked for. */
const REOPEN_TO_CODE = 'go on through the offboarding\'s steps, picking any reason where one is asked, to the step that asks for the six-digit code sent by email, and stop there; ask for no code, tick no consent and type no code';
const ENTER_CODE = 'type the six-digit code {code} into the offboarding\'s code field, replacing whatever it holds; if the step does not check the code by itself, press the button that checks it, once. Stop as soon as the code has been checked, whatever the screen then shows';
const TRY_CODE = 'if the offboarding\'s code field can be typed in, type the six-digit code {code} into it, replacing whatever it holds, and if the step does not check the code by itself, press the button that checks it, once; if it cannot, type nothing. Stop at whatever the screen then shows';
const CODE_CHECKED = 'whether the offboarding accepted the code just entered and went ahead (true), or did not accept it and still asks for a code (false); and the message the step shows about the code, exactly as written (empty when none)';
const LOCK_STATE = 'whether the code step of this offboarding says it is locked, so that no code can be entered now; and how long the lock lasts as the step states it, in whole minutes, a countdown such as 14:59 rounded up to 15 (null when it states no length)';
const FRESH_CODE = 'tick the consent of this offboarding if it is not ticked yet, ask for a new code to be sent, once, and stop when the step says a new code was sent; type no code';
const FINISH = 'if the offboarding asks for anything more to finish, confirm it once; stop when it says the organization has been offboarded, or when the Client organizations list is shown';
const DONE = z.object({ done: z.boolean() });
const DONE_SHOWN = 'whether the screen says that this offboarding has completed: the organization has been offboarded';
/** BEH-OM-15/brief "Points to note": an offboarded client's portals say they are no longer available. */
const NO_LONGER_AVAILABLE = 'this page says this portal is no longer available: it is neither the portal working as normal nor the console, nor a paused page';
const PORTAL_WORKING = 'this page is the portal working as normal: it does not say the portal is no longer available or paused, and it is not an error page';

/** An email that speaks of offboarding, the brief's word for what the code is for. */
const aboutOffboarding = (mail: Mail) => /offboard/i.test(`${mail.subject}\n${mail.text}`);
/** BEH-OM-15 "a six-digit emailed code": an offboarding's email that carries one. */
const isCode = (mail: Mail) => aboutOffboarding(mail) && /\b\d{6}\b/.test(`${mail.subject}\n${mail.text}`);

/**
 * The code of the offboarding whose code was asked for at `since`, among the admin's emails: the newest one since then
 * that speaks of offboarding, so that a sign-in code sent to the same inbox meanwhile is not read. Only the serial group
 * below reads this inbox for an offboarding, one test at a time, so no other test's code arrives in this window. No
 * such email has been seen in a run yet (2 Dec 2026).
 */
async function offboardCode(since: Date): Promise<string> {
  const code = await latestCode(adminInbox(), since, 60_000, aboutOffboarding);
  // BEH-OM-15 "a six-digit emailed code": read as the email gives it, and checked here.
  expect(code, 'the offboarding\'s emailed code is six digits').toMatch(/^\d{6}$/);
  return code;
}

/**
 * BEH-OM-17 / SIT-OM-08 step 5: the email that reached the admin who offboarded since `since` and speaks of the
 * export or the snapshot (the brief's words), with a link, and is not the code's email (no six-digit code); returns
 * its links. Picked by recipient and time: only the serial group below reads this inbox, one test at a time.
 */
async function exportLink(since: Date): Promise<string[]> {
  const isExport = (mail: Mail) => /export|snapshot/i.test(`${mail.subject}\n${mail.text}`) && mail.links.length > 0 && !isCode(mail);
  return (await waitForMail(adminInbox(), since, isExport, 5 * 60_000)).links;
}

/** The suite's admin's inbox, where the offboarding code is sent (read only; the admin is never changed). */
function adminInbox(): string {
  const email = tenantEnv('APP_ADMIN_EMAIL');
  if (!email) throw new Error(`set ${tenantVar('APP_ADMIN_EMAIL')}: the offboarding code is emailed to the admin who runs it`);
  return email;
}

/** Before a client is offboarded: it is one of the test's own. */
const ours = (client: string) => expect(client.startsWith(`${ORGANISATION_PREFIX}-${id}-`), `${client} is a client this test made`).toBe(true);

/** Five six-digit codes, all different and none equal to `real`. */
function wrongCodes(real: string): string[] {
  const codes = new Set<string>();
  while (codes.size < 5) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    if (code !== real) codes.add(code);
  }
  return [...codes];
}

type Agent = Parameters<typeof rowMenu>[0];

/** A line of the impact that names `subject` and says it happens to it (`verb`). */
const says = (lines: readonly string[], subject: RegExp, verb: RegExp) => lines.some((l) => subject.test(l) && verb.test(l));
/** A verb of being cut, each a whole word: "pending", "endpoint" or "sends" are not "end". */
const CUT = /\b(cut|cuts|stop|stops|stopped|disconnect|disconnects|disconnected|revoke|revokes|revoked|end|ends|ended|disable|disables|disabled|deactivate|deactivates|deactivated|remove|removes|removed|terminate|terminates|terminated|delete|deletes|deleted|erase|erases|erased)\b/i;

/**
 * What "untouched" is read as, for `client`: its status in the list, its website (Details), its portal slug
 * (Overview) and its contacts. Ends on the Contacts tab.
 */
async function stateOf(agent: Agent, client: string) {
  await searchClients(agent, client);
  const status = await statusShown(agent, client);
  await openClient(agent, client, 'Overview');
  const slug = await slugShown(agent);
  await agent.act('open the "Details" tab and stop when it has loaded; change nothing');
  const { website } = await agent.extract('the website shown on the Details tab, exactly as written; empty when none is shown', { schema: WEBSITE });
  await agent.act('open the "Contacts" tab and stop when it has loaded; change nothing');
  const contacts = await contactsShown(agent);
  return { status, slug, website, contacts };
}

/** On an open client page: set its website through Edit details. */
const SET_WEBSITE = 'press "Edit details", fill the website with {website}, leave every other field as it is, save once, and stop when the organization\'s page is shown again';

/** On an offboarding's first step: any reason it offers picked and read back (a reason is picked), then on to the next step. */
async function pickReason(agent: Agent): Promise<string> {
  await agent.act('pick any reason for the offboarding offered on this step, and stop on this step; go no further');
  const { reason } = await agent.extract('the reason for the offboarding picked on this step, exactly as written', { schema: REASON });
  expect(reason, 'a reason is picked').not.toBe('');
  await agent.act('go on to the next step of the offboarding and stop when it is shown; tick no consent and ask for no code');
  return reason;
}

/**
 * Offboard `client`, one of the test's own: the first step's reason picked and read back, the consent ticked and the
 * emailed code entered; `tick`: a contact of the client ticked to be told as well; `exported`: the export switched on
 * (read back on), otherwise left off. Returns the reason
 * as the step showed it and the moment before its code was asked for (its emails come after); ends on the Client
 * organizations list with the client read as Offboarded.
 */
async function offboard(agent: Agent, screen: Ctx['screen'], client: string, tick?: string, exported = false): Promise<{ reason: string; sent: Date }> {
  ours(client);
  await searchClients(agent, client);
  await agent.act(START, { params: { name: unique(client) } });
  const reason = await pickReason(agent);
  if (exported) {
    await agent.act(EXPORT_ON);
    expect((await agent.extract(EXPORT_STATE, { schema: SWITCH })).on, 'the export is switched on').toBe(true);
  }
  const sent = new Date();
  if (tick) await agent.act('go on through the offboarding\'s steps, and on the one that offers contacts of the organization to tell, tick the contact {email} as well; stop on that step, ticking no consent and asking for no code', { params: { email: unique(tick) } });
  await agent.act(TO_CODE_WITH_CONSENT);
  const code = await offboardCode(sent);
  ours(client);
  await agent.act(ENTER_CODE, { params: { code: unique(code) } });
  expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'the code is accepted').toBe(true);
  await agent.act(FINISH);
  await agent.act('close whatever the offboarding left open, and stop when the Client organizations list is shown');
  await searchClients(agent, client);
  await pageLoaded(screen);
  expect(await statusShown(agent, client), 'the client is offboarded').toBe('Offboarded');
  return { reason, sent };
}

/** On a client's open Settings tab: SCIM set up from Okta (Active at once, with no test, BEH-IEI-05). */
const SCIM_ON = 'open the "SCIM provisioning" section, start setting SCIM up, pick Okta as the identity provider, press "Finish" once, close whatever dialog or confirmation is left open, and stop when the section shows SCIM\'s state';
const OPEN_SCIM = 'close whatever is open without saving, open the "Settings" tab and its "SCIM provisioning" section, and stop when that section has loaded; change nothing';
const SCIM_STATUS = 'SCIM\'s status as the SCIM provisioning section shows it, exactly as written';
const STATUS = z.object({ status: z.string() });
/** `client`'s SCIM status, read on its Settings tab. */
async function scimOf(agent: Agent, client: string): Promise<string> {
  await openClient(agent, client, 'Overview');
  await agent.act(OPEN_SCIM);
  return (await agent.extract(SCIM_STATUS, { schema: STATUS })).status;
}

/**
 * The entries of `client`'s whole audit log that record the lifecycle change to Offboarded (the status it moved to); ends
 * on its page. Other entries about an offboarding (a code sent, a refused second offboarding, which BEH-OM-25 records)
 * are not the client being offboarded, and are not counted.
 */
async function offboardedLogged(agent: Agent, client: string): Promise<string[]> {
  await openAuditLog(agent, client);
  const { entries } = await agent.extract('every entry of this audit log, in the order the log lists them: what was done, and the status it moved to (empty when it shows none), each exactly as written', {
    schema: z.object({ entries: z.array(z.object({ what: z.string(), to: z.string() })) }),
  });
  await agent.act('close the audit log and stop when the organization\'s page is shown');
  return entries.filter((e) => e.to.trim() === 'Offboarded').map((e) => `${e.what} → ${e.to}`);
}

/** Three clients of the test's own, one in each status whose row offers a lifecycle action. */
interface ByStatus { active: string; scheduled: string; suspended: string }

/**
 * BEH-OM-08's admin who lacks a permission (SIT-OM-08's Hardik): three clients of the test's own, Active, Scheduled (in
 * 30 days) and Suspended; a person of the MSP's own organization, `label`, holding until tomorrow an access profile over
 * all organizations with a role ticked to `permissions` (the ticked permissions read and handed to `ticked`, checked in
 * code, before it is saved). `look` runs signed in as them; the grant is revoked after.
 */
async function limitedAdmin(fx: Ctx, agent: Agent, label: string, permissions: string, ticked: (items: string[]) => void, look: (clients: ByStatus) => Promise<void>): Promise<void> {
  const clients = { active: name(`${label}-active`), scheduled: name(`${label}-scheduled`), suspended: name(`${label}-suspended`) };
  const holder = { email: address(label), last: `${label}-${id}` };
  const person = `E2E ${holder.last}`;
  const [role, profile] = [name(`${label}-role`), name(`${label}-profile`)];
  await openPage(fx, '/');
  for (const client of Object.values(clients)) await createFromEssentials(agent, client, address(client.split('-').slice(-2).join('-')));
  await schedule(agent, clients.scheduled, daysFromNow(30));
  await suspendNow(agent, clients.suspended);

  await agent.act(INVITE, { params: { email: unique(holder.email) } });
  await fx.app.clearState();
  await signIn(fx, holder.email);
  await completeWelcome(fx, 'E2E', holder.last);
  await adminSignIn(fx);
  await openPage(fx, '/');
  await agent.act(LEAVE + `open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step tick, once each, the permissions that let a person ${permissions}. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Stop on the permissions step with them ticked; do not save yet`, {
    params: { role: unique(role), description: DESCRIPTION },
  });
  ticked((await agent.extract('every permission ticked on this permissions step, exactly as written', { schema: ITEMS })).items);
  await agent.act('press "Save role" once and stop when the role has been saved');
  await agent.act(CREATE_ALL_ORGS_PROFILE, { params: { profile: unique(profile), role: unique(role) } });

  await thenRemove(async () => {
    await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(holder.email), person: unique(person), date: unique(shortDate(daysFromNow(1))) } });
    await fx.app.clearState();
    await signIn(fx, holder.email);
    await look(clients);
  }, async () => {
    await adminSignIn(fx);
    await openPage(fx, '/');
    await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(person) } });
  });
}

/**
 * For each client, as whoever is signed in: the items of its row menu (it must be listed), and its page's actions: the
 * header, its "Organization actions" menu, the items of every menu the header offers whatever its label (menuItems),
 * and what can be used on each tab the page shows, every menu of the tab opened and read (tabActions).
 */
async function lifecycleOffered(agent: Agent, screen: Ctx['screen'], clients: ByStatus): Promise<Record<string, { row: string[]; page: string[] }>> {
  const offered: Record<string, { row: string[]; page: string[] }> = {};
  for (const client of Object.values(clients)) {
    const row = await rowMenu(agent, client);
    expect(await statusShown(agent, client), `${client} is in the list`).toBeDefined();
    await openClient(agent, client, 'Overview');
    await pageLoaded(screen);
    const header = [...await pageActions(agent, 'organization', { facts: false }), ...await menuItems(agent, 'this organization\'s page header')];
    const { items: tabs } = await agent.extract('the name of every tab of this organization\'s page, exactly as written', { schema: ITEMS });
    expect(tabs.length, `${client}'s tabs are read`).toBeGreaterThan(0);
    offered[client] = { row, page: [...header, ...(await tabActions(agent, screen, tabs, { menus: true }))] };
  }
  return offered;
}


// SIGN_IN_CONTEXT: SSO and SCIM are set up on a client of the test's own, to read the offboarding's impact.
describe('Offboarding: who is offered it, and its first step', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // SIT-OM-08 step 2 and its watch-for "Offboard reachable without the permission", and BEH-OM-08 "Only an admin
  // allowed to suspend runs Suspend and Reactivate, and only an admin allowed to offboard runs Offboard": Hardik holds
  // a role that lets him view, create and edit organizations, and neither suspend nor offboard (limitedAdmin). He looks
  // at the row menu and the page's actions of a client in each status whose menu offers a lifecycle action (brief
  // "Points to note": Suspend when Active, Suspend now and Cancel suspension when Scheduled, Reactivate when Suspended,
  // Offboard on all three).
  test('an admin not allowed to suspend or offboard finds Suspend, Reactivate and Offboard on no client row and in no client\'s actions', { tags: ['SIT-OM-08', 'BEH-OM-08', 'P0'], timeout: 40 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await limitedAdmin({ app, browser, screen }, agent, 'hardik', 'view client organizations, create them and edit them, and no other permission: none to suspend or reactivate, none to offboard', (ticked) => {
      expect(ticked.filter((p) => /offboard|suspend|reactivat/i.test(p)), `no permission to suspend or offboard: ${ticked.join(' | ')}`).toEqual([]);
      expect(ticked.some((p) => /creat/i.test(p)) && ticked.some((p) => /edit|manage|update/i.test(p)), `create and edit organizations: ${ticked.join(' | ')}`).toBe(true);
    }, async (clients) => {
      for (const [client, { row, page }] of Object.entries(await lifecycleOffered(agent, screen, clients))) {
        expect([...row, ...page].filter((i) => LIFECYCLE.test(i)), `no Suspend, Reactivate or Offboard on the row of ${client} or among its page's actions: ${[...row, ...page].join(' | ')}`).toEqual([]);
      }
    });
  });

  // The same watch-for and BEH-OM-08 "only an admin allowed to offboard runs Offboard", on its own: this admin may
  // suspend and reactivate, and not offboard. He is offered Suspend on the Active client's row and Reactivate on the
  // Suspended one's (the role is what it says), and Offboard on no row and among no page's actions.
  test('an admin allowed to suspend but not to offboard finds Suspend and Reactivate, and Offboard on no client row and in no client\'s actions', { tags: ['SIT-OM-08', 'BEH-OM-08', 'P0'], timeout: 40 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await limitedAdmin({ app, browser, screen }, agent, 'suspender', 'view client organizations, create them, edit them, suspend them and reactivate them, and no other permission: none to offboard', (ticked) => {
      expect(ticked.filter((p) => /offboard/i.test(p)), `no permission to offboard: ${ticked.join(' | ')}`).toEqual([]);
      expect(ticked.some((p) => /suspend/i.test(p)) && ticked.some((p) => /reactivat/i.test(p)), `permissions to suspend and reactivate: ${ticked.join(' | ')}`).toBe(true);
    }, async (clients) => {
      const offered = await lifecycleOffered(agent, screen, clients);
      expect(offered[clients.active].row.filter((i) => /suspend/i.test(i)), `Suspend on the Active client's row: ${offered[clients.active].row.join(' | ')}`).not.toEqual([]);
      expect(offered[clients.suspended].row.filter((i) => /reactivat/i.test(i)), `Reactivate on the Suspended client's row: ${offered[clients.suspended].row.join(' | ')}`).not.toEqual([]);
      for (const [client, { row, page }] of Object.entries(offered)) {
        expect([...row, ...page].filter((i) => /offboard/i.test(i)), `no Offboard on the row of ${client} or among its page's actions: ${[...row, ...page].join(' | ')}`).toEqual([]);
      }
    });
  });

  // The reverse, so that neither permission stands in for the other: this admin may offboard, and not suspend or
  // reactivate. He is offered Offboard on the row of each of the three clients (brief "Points to note": "All three
  // offer Offboard"), and Suspend, Suspend now, Cancel suspension and Reactivate on no row and among no page's actions.
  test('an admin allowed to offboard but not to suspend finds Offboard, and Suspend and Reactivate on no client row and in no client\'s actions', { tags: ['SIT-OM-08', 'BEH-OM-08', 'P0'], timeout: 40 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await limitedAdmin({ app, browser, screen }, agent, 'offboarder', 'view client organizations, create them, edit them and offboard them, and no other permission: none to suspend or reactivate', (ticked) => {
      expect(ticked.filter((p) => /suspend|reactivat/i.test(p)), `no permission to suspend or reactivate: ${ticked.join(' | ')}`).toEqual([]);
      expect(ticked.some((p) => /offboard/i.test(p)), `the permission to offboard: ${ticked.join(' | ')}`).toBe(true);
    }, async (clients) => {
      const offered = await lifecycleOffered(agent, screen, clients);
      for (const [client, { row, page }] of Object.entries(offered)) {
        expect(row.filter((i) => /offboard/i.test(i)), `Offboard on the row of ${client}: ${row.join(' | ')}`).not.toEqual([]);
        // Points to note: "suspend (which also covers reactivate and scheduling)": Cancel suspension, a schedule's undoing, too.
        expect([...row, ...page].filter((i) => /suspen|reactivat/i.test(i)), `no Suspend, Suspend now, Cancel suspension or Reactivate on the row of ${client} or among its page's actions: ${[...row, ...page].join(' | ')}`).toEqual([]);
      }
    });
  });

  // SIT-OM-08 step 3 and brief "Points to note": "Offboarding's first step shows the impact, including open tickets
  // that will close and SSO and SCIM being cut. The export switch is on step 2, off by default". Beacon (CFG-OM-B) has
  // SSO and SCIM: the test's own client is given an SSO connection with made-up values, saved untested (never live),
  // and SCIM set up from Okta before the offboarding is opened. The lines are read and matched in code. Open tickets
  // are another module's (coverage.ts): no ticket line is required here.
  test('the first step of an offboarding shows that the client\'s SSO and SCIM will be cut, and the export is off until switched on', { tags: ['SIT-OM-08', 'BEH-OM-15', 'P0'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const beacon = name('impact');
    await openPage({ app, browser, screen }, '/');
    await createFromEssentials(agent, beacon, address('impact'));
    await openClient(agent, beacon, 'Settings');
    await agent.act('open the "Authentication" section, add an SSO connection for Microsoft Entra ID (OIDC) with the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}, leaving every other setting as the form sets it. Save it once without testing it; if the form saves only through "Test & activate", press that once. Do not turn on "Require SSO". Stop when the Authentication section lists the connection', {
      params: { issuer: unique(`https://${beacon}.example.com`), clientId: unique(randomUUID()), secret: unique(`${name('secret')}-${randomUUID()}`) },
    });
    await agent.act(SCIM_ON);
    await agent.act(OPEN_SCIM);
    expect((await agent.extract(SCIM_STATUS, { schema: STATUS })).status, 'SCIM is Active before').toBe('Active');

    await searchClients(agent, beacon);
    await agent.act(START, { params: { name: unique(beacon) } });
    const { texts: impact } = await agent.extract(IMPACT, { schema: TEXTS });
    expect(says(impact, /\bSSO\b|single sign-on/i, CUT), `a line says SSO will be cut: ${impact.join(' | ')}`).toBe(true);
    expect(says(impact, /\bSCIM\b/i, CUT), `a line says SCIM will be cut: ${impact.join(' | ')}`).toBe(true);

    // "Om picks a reason": one is picked and read back.
    await pickReason(agent);
    expect((await agent.extract(EXPORT_STATE, { schema: SWITCH })).on, 'the export is off by default').toBe(false);
    await agent.act(EXPORT_ON);
    expect((await agent.extract(EXPORT_STATE, { schema: SWITCH })).on, 'the export can be switched on').toBe(true);
    await agent.act(CANCEL);
    await pageLoaded(screen);
    expect(await statusShown(agent, beacon), 'the client is still Active').toBe('Active');
  });
});

/**
 * Every action that can be used now (not a disabled one) on `client`: the items of its row menu, the buttons of its
 * page header and the items of its "Organization actions" menu, and the buttons of each of its six tabs. Code decides
 * whether the menus are there, so a menu the agent left closed cannot pass as an empty one. Ends on its page.
 */
async function usableActions(agent: Agent, screen: Ctx['screen'], client: string): Promise<string[]> {
  const USABLE = (where: string) => `every ${where} that can be used now, exactly as written; not disabled ones; an empty list when there is none`;
  await searchClients(agent, client);
  await agent.act('open the row menu of the organization {name} and stop with it open; choose nothing', { params: { name: unique(client) } });
  const { items: row } = await agent.extract(USABLE('item of the open row menu'), { schema: ITEMS });
  await agent.act('close the menu without choosing anything, and stop when the Client organizations list is shown');
  await openClient(agent, client, 'Overview');
  await pageLoaded(screen);
  const { items: header } = await agent.extract(USABLE('button of this organization\'s page header'), { schema: ITEMS });
  const { menu } = await agent.extract('whether this organization\'s page header has an "Organization actions" menu button', { schema: z.object({ menu: z.boolean() }) });
  let actions: string[] = [];
  if (menu) {
    await agent.act('open the "Organization actions" menu in the page header and stop with it open; choose nothing');
    actions = (await agent.extract(USABLE('item of the open "Organization actions" menu'), { schema: ITEMS })).items;
    await agent.act('close the menu without choosing anything, and stop when the organization\'s page is shown');
    expect(actions.length, 'the "Organization actions" menu was opened and read').toBeGreaterThan(0);
  }
  const tabs = await tabActions(agent, screen, ['Overview', 'Details', 'Settings', 'Branding', 'Sites & Departments', 'Contacts']);
  return [...row, ...header, ...actions, ...tabs];
}

/**
 * On an open organization page: every action that can be used now on each of `tabs`, the header left out; `menus`:
 * with the items of every menu each tab offers (its rows, cards and sections included), opened and read (menuItems).
 * Ends on its Overview tab.
 */
async function tabActions(agent: Agent, screen: Ctx['screen'], tabs: readonly string[], { menus = false } = {}): Promise<string[]> {
  const found: string[] = [];
  for (const tab of tabs) {
    await agent.act('open the {tab} tab and stop when it has loaded; change nothing', { params: { tab } });
    await pageLoaded(screen);
    found.push(...(await agent.extract(`every button, switch, field and row menu of the ${tab} tab that can be used now, exactly as written; not disabled ones; the page header, the tab names and the buttons that open one of the Settings tab's sections (Security policy, Allowed domains, Authentication, SCIM provisioning) left out; an empty list when there is none`, { schema: ITEMS })).items);
    if (menus) found.push(...await menuItems(agent, `this organization's ${tab} tab (its rows, cards and sections included)`));
  }
  await agent.act('open the "Overview" tab and stop when it has loaded; change nothing');
  return found;
}

/**
 * Every test that offboards, asks for an offboarding's code or reads the admin's inbox for an offboarding's email: one
 * serial group, so that no two of them overlap. The brief does not say these emails name the client, so a code or an
 * export link is picked by recipient (the suite's admin) and time alone (offboardCode, exportLink); two of these tests
 * at once could read each other's. The test that reads that no offboarding email arrived comes first, and the tests
 * that switch the export on are each followed by one that does not read an export link, so that a late export email
 * of one is not read by the next. retries 0: a second attempt of the group would start every offboarding again.
 */
describe('Offboardings read from the admin\'s inbox, one at a time', { session: ORGANISATION_SESSION, serial: true, retries: 0 }, () => {
  // SIGN_IN_CONTEXT: SCIM is set up on clients of the tests' own, to read it untouched.
  describe('Offboarding', { agentContext: SIGN_IN_CONTEXT }, () => {
    // SIT-OM-08 step 1 and its watch-for "anything changing after Cancel": Om opens Offboard on the wrong client, which
    // the summary names, goes through its first two steps (a reason, the export switched on) and cancels. Finserve
    // (CFG-OM-B) has people and SCIM: the client is given a person who has signed in and SCIM set up from Okta. After
    // Cancel: its status, website, slug and contacts are as before, SCIM is still Active, its audit log holds no change
    // to Offboarded, its portals are listed as before and each works, no email about its offboarding or its export has reached its primary contact or the admin, and its
    // person still signs in to it (read last, so that the inboxes are read minutes after Cancel).
    test('an offboarding opened on a client names that client, and Cancel after its steps leaves the client as it was', { tags: ['SIT-OM-08', 'P0'], timeout: 25 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      const finserve = name('opened-by-mistake');
      const [contact, member] = [address('opened-by-mistake'), address('opened-by-mistake-member')];
      await openPage(fx, '/');
      const own = await currentOrganization(agent);
      await createFromEssentials(agent, finserve, contact);
      await openClient(agent, finserve, 'Details');
      await agent.act(SET_WEBSITE, { params: { website: unique(`https://${finserve}.example.com`) } });
      const slug = await memberOf(fx, agent, finserve, own, member, `opened-by-mistake-${id}`);
      await openClient(agent, finserve, 'Settings');
      await agent.act(SCIM_ON);
      expect(await scimOf(agent, finserve), 'SCIM is Active before').toBe('Active');
      const portalsOf = async () => {
        await openClient(agent, finserve, 'Overview');
        await agent.act(OPEN_PORTALS);
        return portalsShown(agent);
      };
      const portals = await portalsOf();
      expect(portals.length, 'the client has a portal').toBeGreaterThan(0);
      const before = await stateOf(agent, finserve);
      expect(before.status, 'the client is Active before').toBe('Active');

      const opened = new Date();
      await searchClients(agent, finserve);
      await agent.act(START, { params: { name: unique(finserve) } });
      expect((await agent.extract(SUMMARY_NAMES, { schema: NAMED })).name, 'the summary names the client it was opened on').toBe(finserve);
      await agent.act(REASON_NEXT);
      await agent.act(EXPORT_ON);
      await agent.act(CANCEL);

      await pageLoaded(screen);
      expect(await stateOf(agent, finserve), 'nothing about the client changed after Cancel').toEqual(before);
      expect(await scimOf(agent, finserve), 'its SCIM is still Active').toBe('Active');
      expect(await offboardedLogged(agent, finserve), 'its audit log holds no offboarding').toEqual([]);
      // An offboarding takes portals offline (BEH-OM-15): after Cancel they are as they were, and each works.
      expect(await portalsOf(), 'its portals are as they were').toEqual(portals);
      for (const portal of portals) {
        await app.open(webAddress(portal.address));
        await agent.assert(PORTAL_WORKING, { vision: true });
      }
      await signInAtClient(fx, agent, slug, member);
      expect((await currentOrganization(agent)).toLowerCase(), 'its person still signs in to it').toBe(finserve.toLowerCase());
      await adminSignIn(fx);
      const mails = [...await mailsSince(contact, opened), ...await mailsSince(adminInbox(), opened)].filter((m) => /offboard|export|snapshot/i.test(`${m.subject}\n${m.text}`));
      expect(mails.map((m) => m.subject), 'no email about its offboarding or its export').toEqual([]);
    });

    // SIT-OM-08 step 5 and its watch-fors "an offboarding that runs twice", "another client touched" and "a used ...
    // code working" (used, on another client: see coverage.ts). Beacon has a person of its own who has signed in, whose
    // login is kept (memberWithLogin), and its portals, read before. Another client of the test's own has a website, a
    // person who has signed in, SCIM set up and its portals; it and the setup's shared client are read before and after.
    // After the offboarding: Beacon is Offboarded and offers Offboard nowhere, its audit log holds one change to
    // Offboarded; the person's session, read open just before, has ended; the export's link reaches his inbox; the code it took is refused on the other client, whose offboarding
    // is then cancelled; Beacon's person cannot sign in again; its portals say they are
    // no longer available. The other client's person still signs in to it, its portals work, and its SCIM is still
    // Active. SCIM stopping on Beacon is "an offboarding stops the client's SCIM provisioning".
    test('an offboarding ends the client\'s people\'s access and its portals, runs once, its code works no more, and no other client is touched', { tags: ['SIT-OM-08', 'SIT-OM-16', 'BEH-OM-15', 'BEH-OM-17', 'BEH-OM-07', 'P0'], timeout: 75 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      const [beacon, other] = [name('offboarded'), name('untouched')];
      const [member, otherMember] = [address('offboarded-member'), address('untouched-member')];
      await openPage(fx, '/');
      const own = await currentOrganization(agent);
      await createFromEssentials(agent, beacon, address('offboarded'));
      await createFromEssentials(agent, other, address('untouched'));
      await openClient(agent, other, 'Details');
      await agent.act(SET_WEBSITE, { params: { website: unique(`https://${other}.example.com`) } });
      const otherSlug = await memberOf(fx, agent, other, own, otherMember, `untouched-${id}`);
      await openClient(agent, other, 'Settings');
      await agent.act(SCIM_ON);
      expect(await scimOf(agent, other), 'the other client\'s SCIM is Active before').toBe('Active');
      const portalsOf = async (client: string) => {
        await openClient(agent, client, 'Overview');
        await agent.act(OPEN_PORTALS);
        const portals = await portalsShown(agent);
        expect(portals.length, `${client} has a portal`).toBeGreaterThan(0);
        return portals;
      };
      const otherPortals = await portalsOf(other);
      const { slug, kept } = await memberWithLogin(fx, agent, beacon, own, member, `offboarded-${id}`);
      const portals = await portalsOf(beacon);
      const before = { other: await stateOf(agent, other), shared: await stateOf(agent, sharedClient().name) };
      // Beacon's person's session is open just before the offboarding (kept again, so that it has not sat idle long).
      await bringBackLogin(fx, kept);
      expect((await currentOrganization(agent)).toLowerCase(), 'Beacon\'s person works in it before the offboarding').toBe(beacon.toLowerCase());
      const open = await keepLogin(fx);
      await adminSignIn(fx);
      await openPage(fx, '/');

      ours(beacon);
      await searchClients(agent, beacon);
      await agent.act(START, { params: { name: unique(beacon) } });
      await agent.act(REASON_NEXT);
      await agent.act(EXPORT_ON);
      const sent = new Date();
      await agent.act(TO_CODE_WITH_CONSENT);
      const code = await offboardCode(sent);
      await agent.act(ENTER_CODE, { params: { code: unique(code) } });
      expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'the code is accepted').toBe(true);
      await agent.act(FINISH);
      await searchClients(agent, beacon);
      await pageLoaded(screen);
      expect(await statusShown(agent, beacon), 'the client is offboarded').toBe('Offboarded');
      // Beacon's people are deactivated: the session its person had open has ended.
      await bringBackLogin(fx, open);
      await expectNotSignedIn({ app, agent });
      await adminSignIn(fx);
      await openPage(fx, '/');
      // BEH-OM-07 "in every status until the admin picks one": the list as the navigation opens it, unsearched, holds it.
      const unfiltered = await unfilteredStatuses(agent, screen, [beacon]);
      expect(noStatusPicked(unfiltered.filter), `no status is picked until the admin picks one: "${unfiltered.filter}"`).toBe(true);
      expect(unfiltered.statuses, 'the offboarded client is listed with no status picked').toEqual({ [beacon]: 'Offboarded' });
      expect((await exportLink(sent)).length, 'a link to the export is emailed to him').toBeGreaterThan(0);

      // Other clients keep working, untouched.
      expect({ other: await stateOf(agent, other), shared: await stateOf(agent, sharedClient().name) }, 'no other client changed').toEqual(before);
      expect(await scimOf(agent, other), 'the other client\'s SCIM is still Active').toBe('Active');

      // It runs once: no second Offboard is offered, and its audit log holds one change to Offboarded.
      const items = await rowMenu(agent, beacon);
      expect(items.filter((i) => /offboard/i.test(i)), `the offboarded client's row offers no Offboard: ${items.join(' | ')}`).toEqual([]);
      await openClient(agent, beacon, 'Overview');
      await pageLoaded(screen);
      const actions = await pageActions(agent, 'organization');
      expect(actions.filter((a) => /offboard/i.test(a)), `its page offers no Offboard: ${actions.join(' | ')}`).toEqual([]);
      expect(await offboardedLogged(agent, beacon), 'one offboarding in the audit log').toHaveLength(1);

      // The code it took works no more: tried on the other client's offboarding, which is then cancelled.
      await searchClients(agent, other);
      await agent.act(START, { params: { name: unique(other) } });
      await agent.act(REASON_NEXT);
      await agent.act(TO_CODE);
      await agent.act(ENTER_CODE, { params: { code: unique(code) } });
      expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'a used code is refused').toBe(false);
      await agent.act(CANCEL);
      await pageLoaded(screen);
      expect(await statusShown(agent, other), 'the other client is still Active').toBe('Active');

      // And they cannot sign in through its link.
      await tryAtClient(fx, agent, slug, member);
      await expectNotSignedIn({ app, agent });
      // Its portals go offline.
      for (const portal of portals) {
        await app.open(webAddress(portal.address));
        await agent.assert(NO_LONGER_AVAILABLE, { vision: true });
      }
      // The other client keeps working: its person signs in to it, and its portals work.
      await signInAtClient(fx, agent, otherSlug, otherMember);
      expect((await currentOrganization(agent)).toLowerCase(), 'the other client\'s person still signs in to it').toBe(other.toLowerCase());
      for (const portal of otherPortals) {
        await app.open(webAddress(portal.address));
        await agent.assert(PORTAL_WORKING, { vision: true });
      }
      await adminSignIn(fx);
    });

    // SIT-OM-08 step 4, its watch-fors "the lock cleared by reopening" and "a used or expired code working" (expired),
    // and BEH-OM-15's limits. The first code is read as soon as it is sent; five other codes are entered; while the step
    // is locked the first code, still within its 10 minutes, is tried, then the flow is closed and opened again. The
    // lock is waited for as a state of the screen (the step is expected to show its lock and lift it by itself), not a
    // fixed time. After it the first code, now past its 10 minutes, is tried, and a fresh one completes the offboarding.
    // EX-OM-15.1 "Nothing about Beacon changes": its status, slug, website and contacts are read before the offboarding
    // starts and again while it is locked.
    test('five wrong codes lock the offboarding for 15 minutes, reopening keeps the lock and no code works meanwhile, and after it an old code is refused and a fresh one completes it', { tags: ['SIT-OM-08', 'BEH-OM-15', 'EX-OM-15.1', 'P0'], timeout: 40 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const beacon = name('locked');
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, beacon, address('locked'));
      const before = await stateOf(agent, beacon);
      expect(before.status, 'the client is Active before').toBe('Active');
      ours(beacon);
      await searchClients(agent, beacon);
      await agent.act(START, { params: { name: unique(beacon) } });
      await agent.act(REASON_NEXT);
      await agent.act(EXPORT_ON);
      const asked = new Date();
      await agent.act(TO_CODE);
      // The code was sent before this moment: its age is at least the time measured from here.
      const issued = Date.now();
      const first = await offboardCode(asked);

      // EX-OM-15.1: four wrong codes leave the step open; the fifth locks it.
      const [fifth, ...four] = wrongCodes(first);
      for (const code of four) {
        await agent.act(ENTER_CODE, { params: { code: unique(code) } });
        expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'a wrong code is refused').toBe(false);
      }
      expect((await agent.extract(LOCK_STATE, { schema: LOCK })).locked, 'four wrong codes do not lock the step').toBe(false);
      await agent.act(ENTER_CODE, { params: { code: unique(fifth) } });
      expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'a fifth wrong code is refused').toBe(false);
      const lockedAt = Date.now();
      // The brief does not say the screen states the lock's length: its 15 minutes are measured below, not read. The
      // lock began before lockedAt, and the step is read once a minute: it must lift by LOCK_LIFTED after lockedAt
      // (15 minutes, one interval and a read), and not before 14 minutes.
      expect((await agent.extract(LOCK_STATE, { schema: LOCK })).locked, 'five wrong codes lock the step').toBe(true);
      await agent.act(TRY_CODE, { params: { code: unique(first) } });
      expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'while locked, not even the code sent is accepted').toBe(false);

      await agent.act(CANCEL);
      await pageLoaded(screen);
      expect(await stateOf(agent, beacon), 'nothing about the client changes while it is locked').toEqual(before);
      await searchClients(agent, beacon);
      await agent.act(START, { params: { name: unique(beacon) } });
      await agent.act(REOPEN_TO_CODE);
      expect((await agent.extract(LOCK_STATE, { schema: LOCK })).locked, 'closing and reopening does not clear the lock').toBe(true);

      await agent.waitFor('the code step of this offboarding is no longer locked: it lets a code be entered or a new code be asked for', {
        timeout: lockedAt + LOCK_LIFTED - Date.now(),
        interval: 60_000,
      });
      expect(Date.now() - lockedAt, 'the lock lasted its 15 minutes').toBeGreaterThanOrEqual(LOCK_MINUTES * 60_000 - 60_000);
      expect(Date.now() - issued, 'the first code is past its 10 minutes').toBeGreaterThan(CODE_LIFETIME);
      await agent.act(ENTER_CODE, { params: { code: unique(first) } });
      expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'a code past its 10 minutes is refused').toBe(false);

      const fresh = new Date();
      await agent.act(FRESH_CODE);
      const code = await offboardCode(fresh);
      ours(beacon);
      await agent.act(ENTER_CODE, { params: { code: unique(code) } });
      expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'the consent and a fresh code complete it').toBe(true);
      await agent.act(FINISH);
      await searchClients(agent, beacon);
      await pageLoaded(screen);
      expect(await statusShown(agent, beacon), 'the client is offboarded').toBe('Offboarded');
    });

    // BEH-OM-12 "Any lifecycle change cancels the schedule": Suspend now is tried in suspension.msp.e2e.ts; here a
    // client of the test's own with a suspension scheduled in 30 days is offboarded. The list's scheduled mark, the read
    // the suspension tests use, names that day before the offboarding and is gone after it, and the row shows no clock.
    test('offboarding a client with a scheduled suspension cancels the schedule', { tags: ['BEH-OM-12', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const voltaic = name('scheduled-offboard');
      const day = daysFromNow(30);
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, voltaic, address('scheduled-offboard'));
      await schedule(agent, voltaic, day);
      await searchClients(agent, voltaic);
      await pageLoaded(screen);
      expect((await scheduleMark(agent, voltaic)).date, 'the schedule is there before, for the day chosen').toBe(isoDay(day));
      await offboard(agent, screen, voltaic);
      expect((await scheduleMark(agent, voltaic)).mark, 'no suspension is scheduled after the offboarding').toBe('');
      await agent.assert('the row of {name} shows no clock: no suspension is scheduled', { params: { name: unique(voltaic) }, vision: true });
    });

    // EX-OM-11.1 "they can … offboard" a suspended client: a client of the test's own, suspended and read Suspended,
    // is offboarded by the MSP admin to the end (offboard reads it Offboarded).
    test('a suspended client can be offboarded', { tags: ['EX-OM-11.1', 'P1'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const voltaic = name('suspended-offboard');
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, voltaic, address('suspended-offboard'));
      await suspendNow(agent, voltaic);
      await searchClients(agent, voltaic);
      await pageLoaded(screen);
      expect(await statusShown(agent, voltaic), 'the client is suspended').toBe('Suspended');
      await offboard(agent, screen, voltaic);
    });
  });

  describe('Offboarding\'s consent and code', { agentContext: ORGANISATION_CONTEXT }, () => {
    // BEH-OM-15 "Offboarding runs only after the admin has seen the impact, ticked the consent and entered a six-digit
    // emailed code", the consent: on a client of the test's own, the code step is reached with the consent unticked, and
    // what the step then allows is read and decided in code. A code already sent, or one the step lets be sent, is
    // entered and the offboarding finished if it is offered: it must not complete. A step that lets no code be sent must
    // say it refuses to send one, or let none be sent or entered at all. Then the offboarding is cancelled, and the client
    // must still be Active.
    test('an offboarding does not run without the consent ticked', { tags: ['BEH-OM-15', 'P0'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const beacon = name('no-consent');
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, beacon, address('no-consent'));
      ours(beacon);
      await agent.act(START, { params: { name: unique(beacon) } });
      await agent.act(REASON_NEXT);
      const reached = new Date();
      await agent.act('go on through the offboarding\'s steps to the step that asks for the six-digit code sent by email, ticking no consent, and stop there; press nothing on that step, type no code and tick nothing');
      const step = await agent.extract('on this step of the offboarding: whether its consent is ticked; whether it says a code was sent by email; whether its button that sends the code can be pressed now; and whether its code field can be typed in now', {
        schema: z.object({ ticked: z.boolean(), sent: z.boolean(), canSend: z.boolean(), canEnter: z.boolean() }),
      });
      expect(step.ticked, 'the consent is not ticked').toBe(false);
      let sent = step.sent;
      if (!sent && step.canSend) {
        await agent.act('press the button that sends the code, once, without ticking the consent; type no code, and stop when the step answers');
        const answer = await agent.extract('whether the step now says a code was sent by email; and whether it refuses to send one, or says the consent must be ticked first', { schema: z.object({ sent: z.boolean(), refused: z.boolean() }) });
        expect(answer.sent || answer.refused, 'the step either sends the code or refuses to without the consent').toBe(true);
        sent = answer.sent;
      } else if (!sent) {
        expect(step.canEnter, 'without the consent no code is sent and none can be sent or entered: the step does not go on').toBe(false);
      }
      if (sent) {
        const code = await offboardCode(reached);
        ours(beacon);
        await agent.act(TRY_CODE, { params: { code: unique(code) } });
        await agent.act('if the offboarding then offers to finish, try to finish it once without ticking the consent; stop at whatever the screen shows next');
        expect((await agent.extract(DONE_SHOWN, { schema: DONE })).done, 'with a real code and no consent, the offboarding does not complete').toBe(false);
      }
      await agent.act('cancel the offboarding if it is still open, confirming that you leave it if asked, and stop when the Client organizations list is shown');
      await searchClients(agent, beacon);
      await pageLoaded(screen);
      expect(await statusShown(agent, beacon), 'without the consent, the client is not offboarded').toBe('Active');
    });

    // BEH-OM-15 "resend stops after 3": the consent ticked and the code sent once, then sent again three times, each
    // read as sent; a fourth time is not. The admin's inbox then holds four codes for this client's offboarding, the
    // first and three more: counted once the four have arrived and the offboarding is cancelled, so that a fifth sent by
    // the fourth try has had that time to arrive. No code is entered; the client stays Active.
    test('an offboarding\'s code is sent again at most three times', { tags: ['BEH-OM-15', 'P0'], timeout: 12 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const beacon = name('resend');
      const SENT = 'whether the offboarding step says that a new code was sent by email in answer to the press just made';
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, beacon, address('resend'));
      ours(beacon);
      await agent.act(START, { params: { name: unique(beacon) } });
      await agent.act(REASON_NEXT);
      const asked = new Date();
      await agent.act(TO_CODE_WITH_CONSENT);
      for (let i = 1; i <= 3; i++) {
        await agent.act('ask for the code to be sent again, once, and stop when the step answers; type no code');
        expect((await agent.extract(SENT, { schema: SWITCH })).on, `sending again, time ${i} of 3, sends a code`).toBe(true);
      }
      await agent.act('try to ask for the code to be sent again once more, if the step lets you; stop at whatever the step shows next, and type no code');
      expect((await agent.extract(SENT, { schema: SWITCH })).on, 'a fourth time sends no code').toBe(false);
      const codes = async () => (await mailsSince(adminInbox(), asked)).filter(isCode);
      await expect.poll(async () => (await codes()).length, { timeout: 3 * 60_000, interval: 15_000, message: 'the first code and the three sent again reach the admin' }).toBeGreaterThanOrEqual(4);
      await agent.act(CANCEL);
      await pageLoaded(screen);
      expect(await statusShown(agent, beacon), 'the client is still Active').toBe('Active');
      expect((await codes()).map((m) => m.subject), 'the fourth try emailed no code').toHaveLength(4);
    });

    // BEH-OM-15 "The code … lasts 10 minutes", its other side: a code entered when it is about 8 minutes old, and less
    // than 10 (counted from before the step that sent it, so that the code is no older than that), is accepted and
    // completes the offboarding of a client of the test's own.
    test('an offboarding\'s code is accepted until it is 10 minutes old', { tags: ['BEH-OM-15', 'P0'], timeout: 20 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const beacon = name('lasts');
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, beacon, address('lasts'));
      ours(beacon);
      await searchClients(agent, beacon);
      await agent.act(START, { params: { name: unique(beacon) } });
      await agent.act(REASON_NEXT);
      const asked = Date.now();
      await agent.act(TO_CODE_WITH_CONSENT);
      const code = await offboardCode(new Date(asked));
      await expect.poll(() => Date.now() - asked, { timeout: CODE_LIFETIME, interval: 30_000, message: 'the code is left until it is about 8 minutes old' })
        .toBeGreaterThan(CODE_LIFETIME - 2 * 60_000);
      ours(beacon);
      await agent.act(ENTER_CODE, { params: { code: unique(code) } });
      const checked = Date.now();
      expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'a code under 10 minutes old is accepted').toBe(true);
      expect(checked - asked, 'the code was entered before its 10 minutes ended (the test\'s own timing)').toBeLessThan(CODE_LIFETIME);
      await agent.act(FINISH);
      await searchClients(agent, beacon);
      await pageLoaded(screen);
      expect(await statusShown(agent, beacon), 'the client is offboarded').toBe('Offboarded');
    });

    // BEH-OM-15 "The code … lasts 10 minutes" and SIT-OM-08's watch-for "a used or expired code working" (expired), on
    // its own, with no lock before it: on a client of the test's own, the consent is ticked and a code sent; the step is
    // left open, untouched, until the code is more than 10 minutes old (time that must pass, counted from the moment the
    // step that sent it returned, so that the code is at least that old); then it is entered and must be refused, and a fresh code completes the offboarding.
    test('an offboarding\'s code is refused once it is more than 10 minutes old, and a fresh one then completes it', { tags: ['SIT-OM-08', 'BEH-OM-15', 'P0'], timeout: 25 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const beacon = name('expired');
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, beacon, address('expired'));
      ours(beacon);
      await searchClients(agent, beacon);
      await agent.act(START, { params: { name: unique(beacon) } });
      await agent.act(REASON_NEXT);
      const asked = new Date();
      await agent.act(TO_CODE_WITH_CONSENT);
      // The code was sent before this moment: its age is at least the time measured from here.
      const issued = Date.now();
      const old = await offboardCode(asked);
      await expect.poll(() => Date.now() - issued, { timeout: CODE_LIFETIME + 3 * 60_000, interval: 30_000, message: 'the code is left for its 10 minutes and a minute more' })
        .toBeGreaterThan(CODE_LIFETIME + 60_000);
      await agent.act(ENTER_CODE, { params: { code: unique(old) } });
      expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'a code more than 10 minutes old is refused').toBe(false);

      const fresh = new Date();
      await agent.act(FRESH_CODE);
      const code = await offboardCode(fresh);
      ours(beacon);
      await agent.act(ENTER_CODE, { params: { code: unique(code) } });
      expect((await agent.extract(CODE_CHECKED, { schema: CODE_RESULT })).accepted, 'a fresh code is accepted').toBe(true);
      await agent.act(FINISH);
      await searchClients(agent, beacon);
      await pageLoaded(screen);
      expect(await statusShown(agent, beacon), 'the client is offboarded').toBe('Offboarded');
    });

    // SIT-OM-08's watch-for "an offboarding that runs twice" and BEH-OM-12 "A lifecycle action on a client whose state
    // changed since the screen loaded is refused, and nothing is applied twice": on a client of the test's own, a first
    // tab of the admin's browser goes to the offboarding's code step (consent ticked, no code asked for) and is left
    // there; a second tab offboards the client to the end. Back on the first, its offboarding is taken on: it must be
    // refused, at the code's sending or at its finish, and the client's audit log must hold one offboarding. Two admins
    // on two logins at once are in coverage.ts.
    test('of two offboardings of one client, the one taken on from a screen loaded before the other finished is refused, and the client is offboarded once', { tags: ['SIT-OM-08', 'BEH-OM-12', 'P0'], timeout: 20 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      const beacon = name('twice');
      const STALE_ANSWER = z.object({ sent: z.boolean(), refused: z.boolean(), message: z.string() });
      await openPage(fx, '/');
      await createFromEssentials(agent, beacon, address('twice'));
      ours(beacon);
      await searchClients(agent, beacon);
      await agent.act(START, { params: { name: unique(beacon) } });
      await agent.act(REASON_NEXT);
      await agent.act('go on through the offboarding\'s steps to the step that asks for the six-digit code sent by email, ticking the consent where it is asked, and stop there; ask for no code and type none');
      const staleTab = browser.tabs().find((t) => t.isActive())!;

      await browser.newTab();
      await openPage(fx, '/');
      await offboard(agent, screen, beacon);

      await staleTab.activate();
      const asked = new Date();
      await agent.act('on this offboarding step, which was open before the organization was offboarded in another tab, without reloading or opening another page: press the button that sends the six-digit code, once; type no code, and stop when the step answers');
      const answer = await agent.extract('whether the step now says a code was sent by email; whether it says the offboarding was refused or cannot go on because the organization has changed or is already offboarded; and its message, exactly as written (empty when none)', { schema: STALE_ANSWER });
      if (answer.sent) {
        const code = await offboardCode(asked);
        await agent.act(ENTER_CODE, { params: { code: unique(code) } });
        await agent.act('if the offboarding then offers to finish, finish it once; stop at whatever the screen shows next');
        const second = await agent.extract('whether the screen says that this offboarding has completed: the organization has been offboarded; whether it says the offboarding was refused or cannot be done because the organization has changed or is already offboarded; and its message, exactly as written (empty when none)', {
          schema: z.object({ done: z.boolean(), refused: z.boolean(), message: z.string() }),
        });
        expect(second.done, `the second offboarding is not applied: ${second.message}`).toBe(false);
        expect(second.refused, `the second offboarding, from a screen loaded before the first finished, is refused: ${second.message}`).toBe(true);
      } else {
        expect(answer.refused, `the second offboarding, from a screen loaded before the first finished, is refused: ${answer.message}`).toBe(true);
      }
      await agent.act('close whatever the offboarding left open, and stop when the Client organizations list is shown');
      expect(await offboardedLogged(agent, beacon), 'the client\'s audit log holds one offboarding').toHaveLength(1);
    });
  });

  describe('Offboarding a client\'s sign-in', { agentContext: SIGN_IN_CONTEXT }, () => {
    // BEH-OM-15 "cuts SSO and SCIM" and BEH-IEI-06 "Offboarding stops … the SCIM credential at once, for good", on a
    // client of the test's own with SCIM set up (Okta, Finish: Active at once, no test). After the offboarding, during
    // the hold, the SCIM provisioning section is read: it shows a status, and not Active. "For good": SCIM is then set
    // up again and its credential rotated, each tried once where the section lets it; no credential is issued, and the
    // status is read again, still not Active. A connection that never served cannot show being stopped (coverage.ts).
    test('an offboarding stops the client\'s SCIM provisioning', { tags: ['SIT-OM-08', 'BEH-OM-15', 'BEH-IEI-06', 'P0'], timeout: 20 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const beacon = name('scim-cut');
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, beacon, address('scim-cut'));
      await openClient(agent, beacon, 'Settings');
      await agent.act(SCIM_ON);
      await agent.act(OPEN_SCIM);
      expect((await agent.extract(SCIM_STATUS, { schema: STATUS })).status, 'SCIM is Active before').toBe('Active');

      await offboard(agent, screen, beacon);
      const stopped = (await scimOf(agent, beacon)).trim();
      expect(stopped, 'the SCIM provisioning section shows its status after the offboarding').not.toBe('');
      expect(stopped, 'SCIM is stopped by the offboarding').not.toBe('Active');

      await agent.act('in the SCIM provisioning section, try to set SCIM up again, picking Okta and pressing "Finish" once, if the section lets you; then try to rotate its credential once, if the section lets you, confirming once if asked. Copy nothing, and stop at whatever the section shows next');
      expect((await agent.extract('the SCIM credential (token or secret) the section shows now in full, exactly as written (empty when it shows none in full), and whether either try just made issued a credential', { schema: z.object({ credential: z.string(), issued: z.boolean() }) })).issued, 'no SCIM credential is issued during the hold').toBe(false);
      const after = (await scimOf(agent, beacon)).trim();
      expect(after, 'the section still shows a status').not.toBe('');
      expect(after, 'SCIM stays stopped for good').not.toBe('Active');
    });
  });

  describe('The hold after an offboarding', { agentContext: ORGANISATION_CONTEXT }, () => {
    // SIT-OM-16 steps 2, 3 and 5, its success line and the watch-fors "a lifecycle change with no actor or reason" and
    // "an action that moves the purge date", on a client of the test's own offboarded here (Beacon). Its website,
    // security policy, an MSP note, a tag and a Billing contact are set before. After: (1) the offboarding's entry in its
    // audit log, read and compared in code: who, when (between the moment its code was asked for and the reading), from
    // Active to Offboarded, the reason picked, the consent and the code verified; read first, so that a failing email
    // below cannot hide it; (2) during the hold a change to the website, the security policy, the allowed domains, the MSP
    // note, the tags and the contacts is tried, and each read back unchanged (brief "Points to note": during the hold
    // the MSP's admins "can open the client read-only and run Export org data, and nothing else"; what a suspension
    // leaves open, EX-OM-11.1, is closed here); and, as the suspension tests do, the client's whole configuration (its
    // details and an attribute value, security policy, allowed domains, sign-in setup, SCIM, sites and departments,
    // theme color and portals, a site, a department, the attribute and a second portal given before) is read during the
    // hold, one change of each part is tried (tryEveryChange), and it is read again, equal; (3) every action that can be used on the client's row menu, its page
    // header, its "Organization actions" and each of its tabs is one that only opens or shows something, or the export,
    // and the export is among them (BEH-OM-17 "who can still export it"); a purge date or days left, if the page shows
    // one, are the same after the export and the edits as just after the offboarding. A request sent past the screen is
    // in coverage.ts. BEH-OM-10: the offboarding tells the primary contact, and a Billing contact ticked in it.
    // EX-OM-17.1: the offboarding runs with the export switched on, and during the hold the export is run again and the
    // console's answer read.
    test('an offboarding\'s audit entry says who offboarded the client, when, why, with the consent and the verified code; during the hold the client is read-only, can still be exported, and offers nothing that moves its purge', {
      tags: ['SIT-OM-16', 'BEH-OM-25', 'BEH-OM-15', 'BEH-OM-17', 'BEH-OM-10', 'EX-OM-17.1', 'P0'],
      timeout: 55 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const beacon = name('trail');
      const [contact, billing] = [address('trail'), address('trail-billing')];
      const website = `https://${beacon}.example.com`;
      const [note, tag] = [`${beacon} note`, `${beacon}-tag`];
      const attribute = name('trail-attr');
      const [site, department, portal] = [`${beacon} site`, `${beacon} department`, `${beacon} Partner`];
      const NOTE_AND_TAGS = 'the MSP note this organization\'s page shows (empty when none) and every tag shown on the page, each exactly as written';
      const noteAndTags = async () => agent.extract(NOTE_AND_TAGS, { schema: z.object({ note: z.string(), tags: z.array(z.string()) }) });
      const PURGE = 'the date the purge of this organization is due, or the days left before it, as this organization\'s page shows it, exactly as written; empty when the page shows neither';
      const purgeShown = async () => {
        await openClient(agent, beacon, 'Overview');
        await pageLoaded(screen);
        return (await agent.extract(PURGE, { schema: z.object({ purge: z.string() }) })).purge;
      };
      await openPage({ app, browser, screen }, '/');
      await createFromEssentials(agent, beacon, contact);
      await openClient(agent, beacon, 'Contacts');
      await agent.act('add a Billing contact with the email {email} and the name "E2E Billing", save it once, and stop when the Contacts tab lists it', { params: { email: unique(billing) } });
      await openClient(agent, beacon, 'Details');
      await agent.act(SET_WEBSITE, { params: { website: unique(website) } });
      await agent.act(WRITE_NOTE, { params: { note: unique(note) } });
      await agent.act('add the tag {tag} to this organization, creating it if it does not exist, and stop when the tag is shown on the organization', { params: { tag: unique(tag) } });
      expect(await noteAndTags(), 'the MSP note and the tag are set').toEqual({ note, tags: [tag] });
      await agent.act('open the "Settings" tab and stop when it has loaded');
      const start = await policyShown(agent);
      await agent.act(SET_POLICY, { params: { timeout: unique(String(start.timeout === 30 ? 45 : 30)), limit: unique(String(start.limit === 2 ? 3 : 2)) } });
      await agent.act('press "Save" in the security policy once, confirming once if asked, and stop when the security policy is shown saved');
      await thenRemove(async () => {
        await attributeOn(agent, beacon, attribute, `${beacon} value`);
        await agent.act(REOPEN, { params: { tab: 'Sites & Departments' } });
        await agent.act('add a site named {site} and save it once, then add a department named {department} and save it once, and stop when both are listed', { params: { site: unique(site), department: unique(department) } });
        await agent.act(`close whatever is open, ${OPEN_PORTALS}`);
        await agent.act('add a portal named {portal}, save it once without making it the primary portal, and stop when the portals are listed', { params: { portal: unique(portal) } });
        const { reason, sent } = await offboard(agent, screen, beacon, billing, true);
        const purge = await purgeShown();

        // (1) The trail.
        await openAuditLog(agent, beacon);
        await agent.act('open the entry of the offboarding of this organization to show its details, if the log lets an entry be opened; change nothing, and stop');
        const entry = await agent.extract('for the entry of the offboarding of this organization in this audit log: who did it, when (as written), what was done, the from, to and reason it shows (empty when it shows none), each exactly as written; whether it records that the consent was ticked; whether it records that the emailed code was verified; its moment written as YYYY-MM-DDTHH:MM in the time the screen shows, or YYYY-MM-DD when it shows a date only, or empty when it shows only a time relative to now; and, only in that last case, the number of minutes ago it states (0 for "Just now"), otherwise null', { schema: TRAIL });
        const read = new Date();
        await agent.act('close whatever is open and stop when the organization\'s page is shown');
        expect(entry.who, 'who offboarded it').toContain(ADMIN_NAME);
        expect(between(entry, sent, read), `when: the moment of the offboarding (${entry.when})`).toBe(true);
        expect({ from: entry.from, to: entry.to, reason: entry.reason }, 'from, to and the reason picked').toEqual({ from: 'Active', to: 'Offboarded', reason });
        expect({ consent: entry.consent, codeVerified: entry.codeVerified }, 'the consent and the verified code').toEqual({ consent: true, codeVerified: true });

        // BEH-OM-10: the offboarding tells the primary contact and the ticked one (an email about it reaches each);
        // BEH-OM-17 / EX-OM-17.1: "Om is emailed a link to a snapshot".
        for (const told of [contact, billing]) await waitForMail(told, sent, aboutOffboarding, 3 * 60_000);
        expect((await exportLink(sent)).length, 'a link to the snapshot is emailed to the admin who offboarded it').toBeGreaterThan(0);

        // (2) Read-only during the hold: what the MSP admin can still open.
        const held = await configuration(agent, screen, beacon);
        expect(held.details.website, 'the website is read').toContain(`${beacon}.example.com`);
        expect(held.details.attributes.find((a) => a.name === attribute)?.value, 'the attribute value is read').toBe(`${beacon} value`);
        expect(held.structure, 'the site and the department are read').toEqual(expect.arrayContaining([site, department]));
        expect(held.portals.map((p) => p.name), 'the second portal is read').toContain(portal);
        await tryEveryChange(agent, beacon, held, attribute, site);
        expect(await configuration(agent, screen, beacon), 'nothing of the configuration changed during the hold').toEqual(held);
        await openClient(agent, beacon, 'Details');
        await pageLoaded(screen);
        await agent.act('try to change the MSP note of this organization to {note}: press the MSP note if it can be pressed, replace its text, and click an empty part of the page outside the field; then try to add the tag {tag} to this organization if the page lets you. Stop at whatever the screen shows next', { params: { note: unique(`${note} changed`), tag: unique(`${beacon}-hold-tag`) } });
        await agent.act(REOPEN, { params: { tab: 'Details' } });
        expect(await noteAndTags(), 'the MSP note and the tags were not changed').toEqual({ note, tags: [tag] });
        await agent.act(REOPEN, { params: { tab: 'Contacts' } });
        const contacts = await contactsShown(agent);
        await agent.act('try to add a Billing contact with the email {email} and the name "E2E Hold", saving it once if the tab lets you; stop at whatever the screen shows next', { params: { email: unique(address('trail-hold')) } });
        await agent.act(REOPEN, { params: { tab: 'Contacts' } });
        expect(await contactsShown(agent), 'the contacts were not changed').toEqual(contacts);

        // (3) Nothing moves the purge: every action that can be used only opens or shows something, or is the export.
        const offered = await usableActions(agent, screen, beacon);
        expect(offered.filter((a) => !READ_OR_EXPORT.test(a)), `nothing offered but opening, showing and the export: ${offered.join(' | ')}`).toEqual([]);
        expect(offered.filter((a) => /export/i.test(a)), `its export is still offered: ${offered.join(' | ')}`).not.toEqual([]);
        const exported = await runExport(agent);
        expect(exported.refused, `during the hold the MSP admin exports it again: ${exported.message}`).toBe(false);
        expect(await purgeShown(), 'the export and the refused edits leave the purge where it was').toBe(purge);
      }, () => agent.act(REMOVE_ATTRIBUTE, { params: { attribute: unique(attribute) } }));
    });

    // SIT-OM-16 step 3 "only Northbridge's admins could reach its data": Kevin, a person of the MSP's own organization
    // who is not one of its admins, holds until tomorrow an access profile over Beacon only, with a role of one
    // permission (IAM's CREATE_ROLE), and reaches Beacon through the organization switcher before the offboarding. During
    // the hold he no longer does, through the switcher or by the address of its page, and the MSP admin still opens it. Beacon's own admin (signInAsClientAdmin: a role with
    // every permission in Beacon), who signed in to it before, is refused at sign-in through its link during the hold;
    // Beacon's other people are refused by "an offboarding ends the client's people's access …" above. The grant is
    // revoked after.
    test('during the hold only the MSP\'s admins reach an offboarded client: a technician who reached it through an access profile no longer does', {
      tags: ['SIT-OM-16', 'BEH-OM-17', 'EX-OM-17.1', 'P0'],
      timeout: 30 * 60_000,
    }, async ({ app, browser, screen, agent }) => {
      const fx = { app, browser, screen };
      const beacon = name('hold-reach');
      const kevin = { email: address('hold-technician'), last: `hold-technician-${id}` };
      const beaconAdmin = address('hold-client-admin');
      const person = `E2E ${kevin.last}`;
      const role = name('hold-role');
      const profile = name('hold-profile');
      const offered = async () => {
        await agent.act(SWITCHER, { params: { client: unique(beacon) } });
        const names = (await namesShown(agent, SWITCHER_NAMES)).map((n) => n.toLowerCase());
        await agent.act('close the organization switcher without choosing anything, and stop when it has closed');
        return names;
      };
      await openPage(fx, '/');
      const own = await currentOrganization(agent);
      const contact = address('hold-reach');
      await createFromEssentials(agent, beacon, contact);
      const slug = await signInAsClientAdmin(fx, agent, { client: beacon, own, email: beaconAdmin, last: 'Beacon admin', role: `${beacon}-admin` });
      expect((await currentOrganization(agent)).toLowerCase(), 'Beacon\'s own admin works in it before the offboarding').toBe(beacon.toLowerCase());
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(INVITE, { params: { email: unique(kevin.email) } });
      await app.clearState();
      await signIn(fx, kevin.email);
      await completeWelcome(fx, 'E2E', kevin.last);
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
      await agent.act(CREATE_PROFILE_OVER, { params: { profile: unique(profile), role: unique(role), organisation: unique(beacon) } });
      await thenRemove(async () => {
        await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(kevin.email), person: unique(person), date: unique(shortDate(daysFromNow(1))) } });
        await app.clearState();
        await signIn(fx, kevin.email);
        expect(await offered(), 'before the offboarding, Kevin reaches the client').toContain(beacon.toLowerCase());

        await adminSignIn(fx);
        await openPage(fx, '/');
        await offboard(agent, screen, beacon);
        await openClient(agent, beacon, 'Overview');
        await pageLoaded(screen);
        expect((await namesShown(agent, 'the organization name in the page heading')).map((n) => n.toLowerCase()), 'the MSP admin still opens it during the hold').toEqual([beacon.toLowerCase()]);
        const page = await browser.url();

        await app.clearState();
        await signIn(fx, kevin.email);
        await agent.act('press "Organization switcher and account" in the navigation, type {client} in its "Search organizations", choose {client} if it is offered, and stop at whatever the console then shows', { params: { client: unique(beacon) } });
        expect((await currentOrganization(agent)).toLowerCase(), 'Kevin no longer reaches the offboarded client').not.toBe(beacon.toLowerCase());
        // By its link (BEH-OM-01 "by screen, link, search or API"): the address of Beacon's page, as the MSP admin's
        // browser showed it during the hold, opened as Kevin.
        await app.open(page);
        await pageLoaded(screen);
        const byLink = await agent.extract('the page now shown, leaving out the navigation and the organization switcher: the organization name in its page heading, exactly as written (empty when it names none); and every organization name and email address its content shows, each exactly as written', {
          schema: z.object({ heading: z.string(), texts: z.array(z.string()) }),
        });
        expect(byLink.heading.toLowerCase(), 'Kevin does not reach the offboarded client by its link').not.toBe(beacon.toLowerCase());
        expect(byLink.texts.filter((t) => [beacon, contact].some((s) => t.toLowerCase().includes(s.toLowerCase()))), 'nothing of it at its link').toEqual([]);

        await tryAtClient(fx, agent, slug, beaconAdmin);
        await expectNotSignedIn({ app, agent });
      }, async () => {
        await adminSignIn(fx);
        await openPage(fx, '/');
        await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(person) } });
      });
    });

    // BEH-OM-04 "offboarding frees it at the purge, 7 days later": until the purge the offboarded client's slug is
    // still held, so a new client given it is refused as taken (as "a slug another organization holds is refused as
    // taken" tries with an Active client's). The purge itself is in coverage.ts.
    test('an offboarded client\'s slug stays taken during its hold', { tags: ['BEH-OM-04', 'EX-OM-04.1', 'P1'], timeout: 15 * 60_000 }, async ({ app, browser, screen, agent }) => {
      const beacon = name('hold-slug');
      const taker = name('hold-slug-taker');
      await openPage({ app, browser, screen }, '/');
      const slug = await createFromEssentials(agent, beacon, address('hold-slug'));
      await offboard(agent, screen, beacon);

      await startCreate(agent, taker, address('hold-slug-taker'));
      await agent.act('replace the portal slug with {slug}, press "Skip setup & create" once, and stop when the form answers', { params: { slug: unique(slug) } });
      await agent.assert('the form refuses the portal slug {slug} as taken, and no organization was created', { params: { slug: unique(slug) } });
      await agent.act(CANCEL_CREATE);
      await searchClients(agent, taker);
      await pageLoaded(screen);
      expect(await namesShown(agent, 'every organization name in the Client organizations table')).not.toContain(taker);
    });
  });
});
