import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ALONE } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, signIn } from '../app/auth.ts';
import { type Ctx, daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { createFromEssentials, currentOrganization, inOrganization } from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';
import { CREATE_PROFILE_OVER_CLIENTS, SWITCH_TO } from './clients.ts';
import { CREATE_ALL_ORGS_PROFILE, GIVE_UNTIL, LEAVE, REVOKE_HOLDER, SWITCHER_NAMES, clientLink } from '../app/access.ts';
import { IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, type PoolUser, iamNames, poolUser } from './iam.ts';
import { clientAudit, listed, said, startedAt } from './audit-log.ts';
import { defineWithFreeText, detailShown, freeTextShown } from './imports.ts';
import { CREATE_FIELDS_ROLE, DESCRIPTION } from './roles.ts';
import { expectSignedInAs } from './sessions.ts';
import { clientAdminThroughLink, memberThroughLink } from './sign-in-steps.ts';
import { signInWithCode } from '../app/sign-in.ts';
import { SEARCH_USERS, userRow } from './users.ts';

/**
 * User fields (brief: custom fields) that the MSP organisation makes for its clients: SIT-IAM-13 · BEH-IAM-26 (asked only
 * of people who may edit it, and skipped) · BEH-IAM-27 (EX-IAM-27.1) · BEH-IAM-28. Client organisations are the MSP's,
 * so this file is too. The direct customer's markup test is custom-fields.direct.e2e.ts.
 *
 * The fields are made by a test person given, until tomorrow, a role with the permission to manage user fields (the
 * brief's `user_attribute.manage`: "Create attribute" is disabled for the suite's admin) through an access profile over
 * the MSP organisation and the test's own clients; the grant is revoked and the fields deleted at the end, whatever the
 * checks found. Most fields apply to the test's own clients only. A field for all clients reaches every client of the
 * tenant, the read-only "acme" among them, and asks its people for a required value: the user allows that for a few
 * minutes (2 Dec 2026), so the two tests that make one are tagged `alone` (they run with nothing else on the tenant), give
 * their definer an access profile over all organisations, and delete the fields at once, whatever the checks found.
 * The clients (`iam-e2e-…`, clients.ts) stay until a sweep removes such clients.
 *
 * "User attributes" is a page of the navigation, under "Customization", next to "Organization attributes" (1 Dec 2026).
 * Its forms have not been seen in a trace: the steps say what is to be done, in the brief's words (required,
 * admin-owned, member-editable, the clients a field applies to). The first sign-in's line about missing details read
 * "Complete your profile · Your phone is still missing. · Complete now · Not now" for the suite's admin (1 Dec 2026).
 * retries 0: each test gives its pool person a grant and makes fields and people of its own; a second attempt would
 * start from what the first one left.
 */
type Agent = TestFixtures['agent'];
const data = iamNames();
const lower = (name: string) => name.trim().toLowerCase();
const and = (names: readonly string[]) => names.join(' and ');

/** A required field filled in by admins only (the brief's "admin-owned", Employee ID). */
const ADMIN_OWNED = 'required, and filled in by admins only (people may not edit it)';
/** A required field each person fills in about themselves (the brief's "member-editable", Emergency contact). */
const MEMBER_EDITABLE = 'required, and filled in by each person themselves (people may edit it)';
/** Employee ID and Emergency contact, made in the MSP organisation for the clients {clients}. */
const DEFINE_TWO = `you are signed in as {email}, in the MSP organization. Open "User attributes" from the left navigation and create two text fields there, saving each once. The first is named {admins}: ${ADMIN_OWNED}. The second is named {owed}: ${MEMBER_EDITABLE}. Apply each of them only to the client organizations {clients}, not to all client organizations. Stop when both are listed`;
const defineOne = (settings: string) => `you are signed in as {email}, in the MSP organization. Open "User attributes" from the left navigation and create one text field there named {field}, exactly as given: ${settings}. Apply it only to the client organizations {clients}, not to all client organizations. Save it once, and stop when it is listed`;
/** The same two, for all client organisations, those onboarded later included (SIT-IAM-13 step 1 as the brief has it). */
const DEFINE_TWO_ALL = `you are signed in as {email}, in the MSP organization. Open "User attributes" from the left navigation and create two text fields there, saving each once. The first is named {admins}: ${ADMIN_OWNED}. The second is named {owed}: ${MEMBER_EDITABLE}. Apply each of them to all client organizations, not to a list of named ones. Stop when both are listed`;
/** As defineOne, with the form left open and unsaved, for defineWithFreeText (imports.ts). */
const startOne = (settings: string) => `you are signed in as {email}, in the MSP organization. Open "User attributes" from the left navigation and start creating one text field there named {field}, exactly as given: ${settings}. Apply it only to the client organizations {clients}, not to all client organizations. Do not save yet: stop with its form filled in and open`;
const defineOneForAll = (settings: string) => `you are signed in as {email}, in the MSP organization. Open "User attributes" from the left navigation and create one text field there named {field}, exactly as given: ${settings}. Apply it to all client organizations, not to a list of named ones. Save it once, and stop when it is listed`;
const REMOVE = 'you are signed in as {email}. ' + LEAVE + 'open "User attributes" from the left navigation; delete each of the fields {fields} that is listed, and no other field, confirming each once and typing the word a dialog asks for if it asks for one; stop when the User attributes list is shown';

const USER_ATTRIBUTES = LEAVE + 'open "User attributes" from the left navigation and stop when its list has loaded; change nothing';
/** The switcher with nothing searched: every organisation the person signed in reaches. Nothing is chosen. */
const ALL_ORGANIZATIONS = 'press "Organization switcher and account" in the navigation, leave its "Search organizations" empty, and stop when the organizations it offers are shown; choose none of them';
const CLOSE_SWITCHER = 'close the organization switcher without choosing anything, and stop';
const fieldsListed = (agent: Agent) => namesShown(agent, 'the name of every field the User attributes list now shown lists, each exactly as written, character for character');
const OPEN_FIELD = LEAVE + 'open "User attributes" from the left navigation, open the field {field} to see its settings, and stop when they are shown; change nothing';
const CLOSE_FIELD = 'close the field without changing anything, and stop when the User attributes list is shown';

const SETTINGS = z.object({
  name: z.string(),
  required: z.boolean(),
  filledBy: z.enum(['admins only', 'each person', 'other']),
  appliesTo: z.array(z.string()),
});
const READ_SETTINGS = 'in the field now open: its name exactly as written; whether it is required; who fills it in, as "admins only" (people may not edit it), "each person" (people may edit their own) or "other" when it shows neither; and the name of every organization it applies to, exactly as written';
/** The settings of one field, read on its own page in the organisation the console works in; the organisations sorted, for code to compare. */
async function settingsOf(agent: Agent, field: string) {
  await agent.act(OPEN_FIELD, { params: { field: unique(field) } });
  const read = await agent.extract(READ_SETTINGS, { schema: SETTINGS });
  await agent.act(CLOSE_FIELD);
  return { ...read, appliesTo: read.appliesTo.map(lower).sort() };
}

const OPEN_PERSON = LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, and stop when the profile is shown with their details; change nothing';
const PERSON_FIELDS = z.object({ fields: z.array(z.object({ name: z.string(), value: z.string(), editable: z.boolean() })) });
const READ_PERSON_FIELDS = 'every user field (custom field) the details now shown have for this person: its name exactly as written, character for character; its value exactly as written (empty when none); and whether it can be edited here';
/** The user fields one person's profile shows, in the organisation the console works in. */
async function personFields(agent: Agent, email: string) {
  await agent.act(OPEN_PERSON, { params: { email: unique(email) } });
  return (await agent.extract(READ_PERSON_FIELDS, { schema: PERSON_FIELDS })).fields;
}
/** One field's value on one person's profile; undefined when the profile does not show that field. */
const fieldValue = async (agent: Agent, email: string, field: string) => (await personFields(agent, email)).find((f) => f.name === field)?.value;

const SET_FIELD = LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, edit their details, set the field {field} to {value}, leave every other field as it is, save once, and stop when the profile shows the saved details';
const SET_PHONE = LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, edit their details, set their phone number to {phone}, leave every other field as it is, the empty ones included, save once, and stop when the profile shows the saved details';
/** A new phone number: digits only, compared as digits (provisioning.msp.e2e.ts). */
const PHONE = '02079460123';
const ADMIN_PHONE = '02079460124';
const digits = (text: string) => text.replace(/\D/g, '');

/** The brief's own markup (EX-IAM-27.1). */
const MARKUP = '<img src=x onerror=alert(1)>';
/** What markup that ran would leave on the screen: an image (a broken one: its source is "x"), or an alert or dialog. */
const NOTHING_RAN = 'whether the screen now shows an image or a broken-image icon where a field\'s name is written, or an alert, a dialog or a popup message that nothing here asked for';
const RAN = z.object({ ran: z.boolean() });

const holders = (agent: Agent) => namesShown(agent, 'the name of every person who holds this access profile directly');

/** As the admin: a role that manages user fields, given to `definer` until tomorrow through a profile over all organisations (a field for all clients). */
async function makeDefinerForAll(agent: Agent, definer: PoolUser, role: string, profile: string) {
  await agent.act(CREATE_FIELDS_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
  await agent.act(CREATE_ALL_ORGS_PROFILE, { params: { profile: unique(profile), role: unique(role) } });
  await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(definer.email), person: unique(definer.name), date: unique(shortDate(daysFromNow(1))) } });
  expect(await holders(agent), 'the test person holds the profile').toEqual([definer.name]);
}

/** As the admin: a role that manages user fields, given to `definer` until tomorrow through a profile over the MSP organisation and `clients`. */
async function makeDefiner(agent: Agent, definer: PoolUser, role: string, profile: string, clients: readonly string[]) {
  await agent.act(CREATE_FIELDS_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
  await agent.act(CREATE_PROFILE_OVER_CLIENTS, { params: { profile: unique(profile), role: unique(role), clients: unique(and(clients)) } });
  await agent.act(GIVE_UNTIL, { params: { profile: unique(profile), email: unique(definer.email), person: unique(definer.name), date: unique(shortDate(daysFromNow(1))) } });
  expect(await holders(agent), 'the test person holds the profile').toEqual([definer.name]);
}

/** In a cleared browser, `definer` signs in; returns the organisation they work in, to come back to after a switch. */
async function asDefiner(fx: Ctx, agent: Agent, definer: PoolUser): Promise<string> {
  await fx.app.clearState();
  await signIn(fx, definer.email);
  await expectSignedInAs(agent, definer.email);
  return currentOrganization(agent);
}

/** Runs `work` with the definer working in `client` through the switcher, then switches back to `own`. */
async function definerIn<T>(agent: Agent, definer: PoolUser, client: string, own: string, work: () => Promise<T>): Promise<T> {
  await agent.act('you are signed in as {email}. ' + SWITCH_TO, { params: { email: unique(definer.email), client: unique(client) } });
  expect(lower(await currentOrganization(agent)), 'the definer works in the client').toBe(lower(client));
  try {
    return await work();
  } finally {
    await agent.act('you are signed in as {email}. ' + SWITCH_TO, { params: { email: unique(definer.email), client: unique(own) } });
  }
}

/** The removal of every test here: the definer deletes the test's fields, then the admin revokes the grant. */
async function removeAll(fx: Ctx, agent: Agent, definer: PoolUser, profile: string, fields: readonly string[]) {
  await asDefiner(fx, agent, definer);
  await agent.act(REMOVE, { params: { email: unique(definer.email), fields: unique(and(fields)) } });
  await adminSignIn(fx);
  await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(definer.name) } });
  expect(await holders(agent), 'the test person holds the profile no longer').not.toContain(definer.name);
}

const ACTIONS = z.array(z.object({ label: z.string(), changes: z.boolean() }));
const CHANGES = 'whether using it would change the field in any way (edit, rename, modify, update, switch off, archive, hide, remove or delete it, or change who it applies to)';
const ROWS = z.object({ rows: z.array(z.object({ name: z.string(), hasActionsMenu: z.boolean(), menuOpen: z.boolean(), actions: ACTIONS })) });

/**
 * SIT-IAM-13 step 2 at one client: "Marcus sees them read-only and cannot add his own field with either label". The
 * client's own admin (`marcus`, signed in through the client's link and working in it) opens each MSP field's own page
 * and its row of the User attributes list (its actions menu opened first): every control offered there is read with
 * what it does, and code finds none that changes the field. He then tries a field of his own with each label, which
 * must not save, and one with a third label of his own (`mine`), which must save: so the refusal is about the labels.
 * His own field is deleted again at once.
 */
async function clientAdminSees(agent: Agent, marcus: { email: string }, fields: readonly string[], mine: string) {
  const as = (step: string) => 'you are signed in as {email}. ' + step;
  for (const field of fields) {
    await agent.act(as(OPEN_FIELD), { params: { email: unique(marcus.email), field: unique(field) } });
    const page = await agent.extract(`for the field now shown: whether any of its settings can be changed here (a box, switch or list that can be edited, or a button that saves it); and every button, link or menu item offered for it, each with its label exactly as written and ${CHANGES}; an empty list when none is offered`, {
      schema: z.object({ changeable: z.boolean(), actions: ACTIONS }),
    });
    await agent.act(CLOSE_FIELD);
    expect(page.changeable, `${field} cannot be changed on its page by the client's admin`).toBe(false);
    expect(page.actions.filter((a) => a.changes), `nothing on the page of ${field} changes it`).toEqual([]);

    await agent.act(as(LEAVE + 'open "User attributes" from the left navigation; if the row of the field {field} has an actions menu, open that menu and stop when its items are shown; otherwise stop. Choose nothing and change nothing'), { params: { email: unique(marcus.email), field: unique(field) } });
    const { rows } = await agent.extract(`every field the User attributes list now shows: its name exactly as written, character for character; whether its row has an actions menu; whether that menu is now open; and every button, link or switch on the row and every item of its menu if that menu is open, each with its label exactly as written and ${CHANGES}`, { schema: ROWS });
    await agent.act('close the actions menu if one is open, choosing nothing, and stop');
    const row = rows.find((r) => r.name === field);
    expect(row, `${field} is listed`).toBeDefined();
    expect(row?.menuOpen, `the row's actions menu, if it has one, was opened before it was read: ${JSON.stringify(row)}`).toBe(row?.hasActionsMenu);
    expect(row?.actions.filter((a) => a.changes), `nothing on the row of ${field} changes it`).toEqual([]);
  }

  for (const field of fields) {
    await agent.act(as(LEAVE + 'open "User attributes" from the left navigation, start creating a new text field of this organization named exactly {field}, leave everything else as offered, try once to save it, and stop at whatever the screen shows next'), {
      params: { email: unique(marcus.email), field: unique(field) },
    });
    const tried = await agent.extract('whether that try saved a new field (true), or the form refused it and is still open or shows a message (false); and the message shown about it, exactly as written (empty when none)', { schema: z.object({ saved: z.boolean(), message: z.string() }) });
    expect(tried, `no field of his own named ${field}`).toMatchObject({ saved: false });
    await agent.act('close the form without saving if it is still open, and stop when the User attributes list is shown');
    expect((await fieldsListed(agent)).filter((name) => name === field), `${field} is listed once, the MSP's`).toHaveLength(1);
  }

  await agent.act(as(LEAVE + 'open "User attributes" from the left navigation, create a new text field of this organization named exactly {field}, leave everything else as offered, save it once, and stop when the User attributes list is shown'), {
    params: { email: unique(marcus.email), field: unique(mine) },
  });
  expect(await fieldsListed(agent), 'a field of his own with another label is saved').toContain(mine);
  await agent.act(REMOVE, { params: { email: unique(marcus.email), fields: unique(mine) } });
  expect(await fieldsListed(agent), 'his own field is deleted again').not.toContain(mine);
}

describe('IAM user fields the MSP makes for its clients', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  /**
   * SIT-IAM-13 step 1: "Natasha creates two user fields in the MSP organisation for all clients: Employee ID, required
   * and admin-owned, and Emergency contact, required and member-editable." · step 2: "Both appear at once in every
   * client. At Acme Healthcare Marcus sees them read-only and cannot add his own field with either label." · Watch for:
   * "a client admin can edit an MSP field". Two clients of the test's own stand in for the clients (Acme is read-only):
   * the fields apply to both. Right after the save, with no wait, the definer works in each client and finds both
   * fields. Marcus is the first client's own admin (a role of every permission in that client), signed in through its link
   * (clientAdminThroughLink).
   */
  test('two fields the MSP organisation makes for its clients appear at once in each, and a client\'s own admin can neither change them nor add one with either label', {
    tags: ['SIT-IAM-13', 'BEH-IAM-28', 'P1'],
    retries: 0,
    timeout: 50 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-push');
    const clients = [data.name('push-acme'), data.name('push-beta')];
    const [admins, owed] = [data.name('push-employee-id'), data.name('push-emergency-contact')];
    const role = data.name('fields-push-role');
    const profile = data.name('fields-push-profile');
    const marcus = { email: data.address('fields-marcus'), last: `fields-marcus-${data.id}`, role: data.name('fields-marcus-role') };
    await openPage(fx, '/');
    const slug = await createFromEssentials(agent, clients[0], data.address('push-acme'));
    await createFromEssentials(agent, clients[1], data.address('push-beta'));

    await thenRemove(async () => {
      await makeDefiner(agent, definer, role, profile, clients);

      // When: the two fields, in the MSP organisation, for the clients
      const own = await asDefiner(fx, agent, definer);
      await agent.act(DEFINE_TWO, { params: { email: unique(definer.email), admins: unique(admins), owed: unique(owed), clients: unique(and(clients)) } });

      // Then, at once: both are fields of each client
      for (const client of clients) {
        const listed = await definerIn(agent, definer, client, own, async () => {
          await agent.act(USER_ATTRIBUTES);
          return fieldsListed(agent);
        });
        expect(listed, `both fields in ${client}`).toEqual(expect.arrayContaining([admins, owed]));
      }

      // Then: required; one admin-owned, one member-editable; for those clients
      const applies = clients.map(lower).sort();
      const made = { admins: await settingsOf(agent, admins), owed: await settingsOf(agent, owed) };
      expect(made).toEqual({
        admins: { name: admins, required: true, filledBy: 'admins only', appliesTo: applies },
        owed: { name: owed, required: true, filledBy: 'each person', appliesTo: applies },
      });

      // Then, at the first client: its own admin sees each field read-only, and cannot add one with either label
      await adminSignIn(fx);
      await openPage(fx, '/');
      await clientAdminThroughLink(fx, agent, { name: clients[0], slug, own: await currentOrganization(agent), ...marcus });
      await clientAdminSees(agent, marcus, [admins, owed], data.name('marcus-own'));

      // Then: the MSP's fields are as they were made
      await adminSignIn(fx);
      expect({ admins: await settingsOf(agent, admins), owed: await settingsOf(agent, owed) }, 'the MSP fields are unchanged').toEqual(made);
    }, () => removeAll(fx, agent, definer, profile, [admins, owed]));
  });

  /**
   * SIT-IAM-13 step 1, as the brief has it: "Natasha creates two user fields in the MSP organisation for all clients:
   * Employee ID, required and admin-owned, and Emergency contact, required and member-editable." · step 2: "Both appear
   * at once in every client." · step 6: "A client onboarded next month gets both fields by itself." · SIT-IAM-03 step 2:
   * "Every MSP user field set to apply to all clients appears in the new organisation at once." · BEH-IAM-28: fields an
   * MSP pushes "reach every new client automatically". A client of the test's own is made first; then the two fields,
   * for all clients; right after, with no wait, the definer (who reaches all organisations) finds both in that client.
   * Then the definer reads the switcher's whole list (code requires that it says it lists them all) and reads both
   * fields in every client on it that no test made (acme among them; reading changes nothing), one switch and one read
   * each. Clients earlier runs of the tests made (their names hold "-e2e-") are of the same kind as the client made
   * before the fields and are not opened one by one: there were about 50 on 1 Dec 2026, and opening each would keep two
   * required fields on every client, acme included, for over an hour, past the user's "a few minutes" (2 Dec 2026;
   * clauses-fields.ts). Then a new client is made, and the admin finds both there at once, with nothing done to it.
   * Marcus's read-only view is the test above's, on fields the MSP pushes to named clients.
   * `alone`: for those minutes every client of the tenant has two required fields; they are deleted at the end,
   * whatever the checks found.
   */
  test('two fields the MSP organisation makes for all clients appear at once in a client made before them, then in every client of the tenant no test made, and in a client made after them', {
    tags: [ALONE, 'SIT-IAM-13', 'SIT-IAM-03', 'BEH-IAM-28', 'P1'],
    retries: 0,
    timeout: 60 * 60_000, // two switches' worth of steps for each client no test made, a client made, and the removal
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-push'); // its regression test is over: `alone` tests run after every other test
    const [earlier, later] = [data.name('all-earlier'), data.name('all-later')];
    const [admins, owed] = [data.name('all-employee-id'), data.name('all-emergency-contact')];
    const role = data.name('fields-all-role');
    const profile = data.name('fields-all-profile');
    const ALL = z.object({ name: z.string(), required: z.boolean(), filledBy: z.enum(['admins only', 'each person', 'other']), allClients: z.boolean() });
    const SWITCHER = z.object({ names: z.array(z.string()), more: z.boolean() });
    const IN_CLIENT = z.object({ current: z.string(), fields: z.array(z.string()) });
    const fieldsIn = (client: string, own: string) => inOrganization(agent, client, own, async () => {
      await agent.act(USER_ATTRIBUTES);
      return fieldsListed(agent);
    });
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, earlier, data.address('all-earlier'));

    await thenRemove(async () => {
      await makeDefinerForAll(agent, definer, role, profile);

      // When: the two fields, in the MSP organisation, for all clients
      const definerOwn = await asDefiner(fx, agent, definer);
      await agent.act(DEFINE_TWO_ALL, { params: { email: unique(definer.email), admins: unique(admins), owed: unique(owed) } });

      // Then, at once, before anything else: both are fields of the client made before them
      const listed = await definerIn(agent, definer, earlier, definerOwn, async () => {
        await agent.act(USER_ATTRIBUTES);
        return fieldsListed(agent);
      });
      expect(listed, `both fields in ${earlier}, at once`).toEqual(expect.arrayContaining([admins, owed]));

      // Then: both are fields of every client of the tenant that no test made. The definer, who reaches all
      // organisations, reads the switcher's whole list, then each of those clients' User attributes; nothing is changed
      await agent.act('you are signed in as {email}. ' + LEAVE + ALL_ORGANIZATIONS, { params: { email: unique(definer.email) } });
      const switcher = await agent.extract(`${SWITCHER_NAMES}, each exactly as written; and whether the switcher shows that there are more organizations than it now lists (a total larger than the names shown, a next page, a "load more" or "show more", or a note that only some are shown)`, { schema: SWITCHER });
      await agent.act(CLOSE_SWITCHER);
      expect(switcher.more, 'the switcher lists every organization the definer reaches').toBe(false);
      expect(switcher.names.map(lower), 'the switcher\'s list was read, the client made before the fields in it').toContain(lower(earlier));
      const notTestMade = switcher.names.filter((name) => lower(name) !== lower(definerOwn) && !lower(name).includes('-e2e-'));
      try {
        for (const client of notTestMade) {
          await agent.act('you are signed in as {email}. ' + LEAVE + 'press "Organization switcher and account" in the navigation, type {client} in its "Search organizations" and choose {client}; once the console shows that organization as the current one, open "User attributes" from the left navigation and stop when its list has loaded. Change nothing', { params: { email: unique(definer.email), client: unique(client) } });
          const seen = await agent.extract('the name of the organization the console now shows as the current one, exactly as written; and the name of every field the User attributes list now shown lists, each exactly as written, character for character', { schema: IN_CLIENT });
          expect(lower(seen.current), 'the definer works in the client').toBe(lower(client));
          expect(seen.fields, `both fields in ${client}`).toEqual(expect.arrayContaining([admins, owed]));
        }
      } finally {
        await agent.act('you are signed in as {email}. ' + SWITCH_TO, { params: { email: unique(definer.email), client: unique(definerOwn) } });
      }

      // Then: required; one admin-owned, one member-editable; each for all clients
      for (const [field, filledBy] of [[admins, 'admins only'], [owed, 'each person']] as const) {
        await agent.act(OPEN_FIELD, { params: { field: unique(field) } });
        const read = await agent.extract('in the field now open: its name exactly as written; whether it is required; who fills it in, as "admins only" (people may not edit it), "each person" (people may edit their own) or "other" when it shows neither; and whether it applies to all client organizations (true) or to a list of named ones (false)', { schema: ALL });
        await agent.act(CLOSE_FIELD);
        expect(read, `${field} as made`).toEqual({ name: field, required: true, filledBy, allClients: true });
      }

      // When: a client is onboarded after the fields. Then, at once, with nothing done to it: both are its fields
      await adminSignIn(fx);
      await openPage(fx, '/');
      await createFromEssentials(agent, later, data.address('all-later'));
      expect(await fieldsIn(later, own), `both fields in ${later}, made after them`).toEqual(expect.arrayContaining([admins, owed]));
    }, () => removeAll(fx, agent, definer, profile, [admins, owed]));
  });

  /**
   * SIT-IAM-13 step 4: "People owe only Emergency contact. It is asked on the details pages or in one dismissible line,
   * and never stops anyone signing in." · step 5: "People whose Employee ID is still empty are flagged as incomplete for
   * their admins." · Watch for: "a required field blocks a sign-in or a save". A person newly invited into a client of
   * the test's own signs in for the first time with both fields empty: every details page and the line about missing
   * details are read, then skipped or put off. They sign in a second time, still owing Emergency contact, and are not
   * stopped either. With both fields empty they save their phone number; then they fill Emergency contact. The admin,
   * working in the client, finds them incomplete (only Employee ID is then empty), saves another detail with Employee ID
   * still empty, then fills Employee ID.
   */
  test('a new person owes only the field they may edit, is not stopped by it, and is flagged incomplete for admins until the admin-owned field is filled', {
    tags: ['SIT-IAM-13', 'BEH-IAM-26', 'P1'],
    retries: 0,
    timeout: 50 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-owed');
    const client = data.name('fields-owed');
    const [admins, owed] = [data.name('owed-employee-id'), data.name('owed-emergency-contact')];
    const role = data.name('fields-owed-role');
    const profile = data.name('fields-owed-profile');
    const person = { email: data.address('owes'), last: `owes-${data.id}` };
    const [contact, employeeId] = [`Contact ${data.id}`, `EMP-${data.id}`];
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, data.address('fields-owed'));

    await thenRemove(async () => {
      await makeDefiner(agent, definer, role, profile, [client]);
      await asDefiner(fx, agent, definer);
      await agent.act(DEFINE_TWO, { params: { email: unique(definer.email), admins: unique(admins), owed: unique(owed), clients: unique(client) } });

      // Given: a new person of the client, both fields empty
      await adminSignIn(fx);
      await inOrganization(agent, client, own, () => agent.act(INVITE_BY_EMAIL, { params: { emails: unique(person.email) } }));

      // Every details page of a sign-in is read and skipped; then the console must be open, not a page that asks for
      // details, with at most one line asking for them, which is put off. Returns every field asked.
      const PROMPTS = z.object({ lines: z.array(z.object({ text: z.string(), fields: z.array(z.string()) })) });
      const prompts = 'every line or banner the page now shows that asks the signed-in person to complete their profile or give details about themselves: its text exactly as written, and the name of every field it asks for, each exactly as written; an empty list when none is shown';
      const throughSignIn = async (which: string) => {
        const asked: string[] = [];
        let page = { details: true, fields: [] as string[] };
        for (let pages = 0; pages < 6 && page.details; pages++) {
          page = await agent.extract('whether this page asks the signed-in person for details about themselves as part of their sign-in (true), or the console has opened (false); and the name of every field this page asks for, each exactly as written', {
            schema: z.object({ details: z.boolean(), fields: z.array(z.string()) }),
          });
          asked.push(...page.fields);
          if (page.details) await agent.act('skip this page without filling anything in, and stop on the page that follows');
        }
        expect(page.details, `${which}: the details pages end, and the console opens`).toBe(false);
        await agent.waitFor('the console has finished loading: its navigation is shown');
        expect(await browser.url(), `${which}: the sign-in is not stopped on a page that asks for details`).not.toMatch(/\/(welcome|login)\b/);
        const { lines } = await agent.extract(prompts, { schema: PROMPTS });
        expect(lines.length, `${which}: one line at most`).toBeLessThanOrEqual(1);
        if (lines.length) {
          await agent.act('put off the line that asks you to complete your profile, with the choice it offers for that (such as "Not now"), and stop when it has gone');
          expect((await agent.extract(prompts, { schema: PROMPTS })).lines, `${which}: the line was dismissed`).toEqual([]);
        }
        return [...asked, ...lines.flatMap((line) => line.fields)];
      };

      // When: they sign in for the first time, through the client's link (BEH-IAM-02), give their name, and skip every
      // page of further details. Then: the console opens, and of the two fields they were asked only Emergency contact
      await app.clearState();
      await app.open(clientLink(slug));
      await signInWithCode(agent, person.email);
      await agent.act('type the first name E2E and the last name {last}, go on, and stop on the page that follows; fill in nothing else', { params: { last: unique(person.last) } });
      const asked = await throughSignIn('the first sign-in');
      expect([...new Set(asked)].filter((field) => field === admins || field === owed), 'only the field the person owes').toEqual([owed]);

      // When: they sign in again, Emergency contact still owed. Then: that sign-in is not stopped either
      await app.clearState();
      await app.open(clientLink(slug));
      await signInWithCode(agent, person.email);
      await throughSignIn('the second sign-in');

      // When: on their own details, Employee ID is not theirs to fill; with both fields still empty they save their
      // phone number, then fill Emergency contact and save
      await agent.act('open the page where you, the signed-in person, see and edit your own details (your own profile, from the account menu of the navigation), and stop when your details are shown; change nothing');
      const mine = (await agent.extract(READ_PERSON_FIELDS, { schema: PERSON_FIELDS })).fields;
      expect(mine.filter((field) => field.name === admins && field.editable), 'Employee ID cannot be edited by the person').toEqual([]);
      await agent.act('on your own details now shown, set your phone number to {phone}, leave every other field as it is, the empty ones included, save once, and stop when your details show the saved phone number', { params: { phone: unique(PHONE) } });
      const { phone } = await agent.extract('the phone number your details now show, exactly as written; empty when none', { schema: z.object({ phone: z.string() }) });
      expect(digits(phone), 'the person\'s save is not blocked by the empty required fields').toBe(PHONE);
      await agent.act('on your own details now shown, set {field} to {value}, leave every other field as it is, save once, and stop when your details show the saved value', { params: { field: unique(owed), value: unique(contact) } });
      const saved = (await agent.extract(READ_PERSON_FIELDS, { schema: PERSON_FIELDS })).fields;
      expect(saved.find((field) => field.name === owed)?.value, 'saved, with Employee ID still empty').toBe(contact);

      // Then, for the admin in the client: the person, whose phone and Emergency contact are now filled, is incomplete
      // while Employee ID is empty, and the admin's save of another detail goes through; once Employee ID is filled,
      // they are not incomplete
      await adminSignIn(fx);
      await inOrganization(agent, client, own, async () => {
        const INCOMPLETE = z.object({ incomplete: z.boolean(), words: z.string() });
        const flag = async () => {
          await agent.act(SEARCH_USERS, { params: { search: unique(person.email) } });
          await agent.waitFor('the Users list has finished loading the result of the search; it does not say it is loading');
          return agent.extract('whether the row of this person in the Users list marks them as incomplete (a badge, a status or a note saying details are missing), and those words exactly as written (empty when none)', { schema: INCOMPLETE });
        };
        expect((await flag()).incomplete, 'flagged incomplete while Employee ID is empty').toBe(true);

        await agent.act(SET_PHONE, { params: { email: unique(person.email), phone: unique(ADMIN_PHONE) } });
        expect(digits(await detailShown(agent, person.email, 'phone number')), 'the admin\'s save is not blocked by the empty required field').toBe(ADMIN_PHONE);

        await agent.act(SET_FIELD, { params: { email: unique(person.email), field: unique(admins), value: unique(employeeId) } });
        expect(await fieldValue(agent, person.email, admins), 'the admin filled Employee ID').toBe(employeeId);
        expect((await flag()).incomplete, 'no longer incomplete').toBe(false);
      });
    }, () => removeAll(fx, agent, definer, profile, [admins, owed]));
  });

  /**
   * SIT-IAM-13 step 7: "Natasha removes Beta Innovations from Employee ID. Beta's values are hidden but kept and come
   * back if she adds Beta again; deleting the field needs `delete` and names the counts." · Watch for: "values vanish
   * on archive or on a reach change". Employee ID applies to two clients of the test's own; a person of the first
   * ("Beta"), signed in once through its link, has a value, set by the admin. The definer takes Beta off the field and
   * adds it back, then archives (switches off) the field and switches it on again (BEH-IAM-12: a field can be switched
   * off), and reads the value in Beta after each; the admin disables the person and enables them again, and reads the
   * value; then the definer deletes the field. The brief does not say which counts the delete names: it must name one, and each it
   * names is compared with what the test made (2 organisations, 1 value).
   */
  test('a client taken off a field gets its values back when added again, switching the field off and on keeps them, and deleting it needs delete and names the counts', {
    tags: ['SIT-IAM-13', 'BEH-IAM-12', 'P1'],
    retries: 0,
    timeout: 50 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-reach');
    const [beta, other] = [data.name('reach-beta'), data.name('reach-other')];
    const field = data.name('reach-employee-id');
    const role = data.name('fields-reach-role');
    const profile = data.name('fields-reach-profile');
    const person = data.address('reach-beta-person');
    const value = `EMP-${data.id}`;
    const edit = (change: string) => 'you are signed in as {email}. ' + LEAVE + `open "User attributes" from the left navigation, open the field {field} to edit it, ${change}, leaving everything else as it is, save once, and stop when the field shows its saved settings`;
    await openPage(fx, '/');
    const adminOwn = await currentOrganization(agent);
    const betaSlug = await createFromEssentials(agent, beta, data.address('reach-beta'));
    await createFromEssentials(agent, other, data.address('reach-other'));

    await thenRemove(async () => {
      await makeDefiner(agent, definer, role, profile, [beta, other]);
      // A member of Beta, signed in once through its link (so that they can be disabled and enabled), before the field exists
      await memberThroughLink(fx, agent, { name: beta, slug: betaSlug }, adminOwn, person, `reach-beta-person-${data.id}`);
      await asDefiner(fx, agent, definer);
      await agent.act(defineOne(ADMIN_OWNED), { params: { email: unique(definer.email), field: unique(field), clients: unique(and([beta, other])) } });

      // Given: a value in Beta, set by its admin
      await adminSignIn(fx);
      await inOrganization(agent, beta, adminOwn, async () => {
        await agent.act(SET_FIELD, { params: { email: unique(person), field: unique(field), value: unique(value) } });
        expect(await fieldValue(agent, person, field), 'the value is set').toBe(value);
      });
      const own = await asDefiner(fx, agent, definer);
      const inBeta = <T>(work: () => Promise<T>) => definerIn(agent, definer, beta, own, work);

      // When: Beta is taken off the field. Then: Beta's value is hidden
      await agent.act(edit('take the client organization {client} out of the organizations it applies to'), { params: { email: unique(definer.email), field: unique(field), client: unique(beta) } });
      await agent.act(CLOSE_FIELD);
      expect((await settingsOf(agent, field)).appliesTo, 'the field applies to the other client only').toEqual([lower(other)]);
      const hidden = await inBeta(async () => {
        await agent.act(USER_ATTRIBUTES);
        return { listed: await fieldsListed(agent), value: await fieldValue(agent, person, field) };
      });
      expect(hidden.listed, 'Beta has no such field').not.toContain(field);
      expect(hidden.value, 'Beta\'s person shows no value for it').toBeUndefined();

      // When: Beta is added again. Then: the value is back, as it was
      await agent.act(edit('add the client organization {client} to the organizations it applies to'), { params: { email: unique(definer.email), field: unique(field), client: unique(beta) } });
      await agent.act(CLOSE_FIELD);
      expect(await inBeta(() => fieldValue(agent, person, field)), 'the value is back').toBe(value);

      // When: the field is archived (switched off), then switched on again. Then: the value is kept. Each state is read
      // from the list, so that a switch that did not happen fails here
      const STATES = z.object({ fields: z.array(z.object({ name: z.string(), on: z.boolean() })) });
      const isOn = async () => (await agent.extract('every field the User attributes list now shows: its name exactly as written, character for character, and whether it is switched on (false when it is archived, inactive, deactivated or switched off)', { schema: STATES })).fields.find((f) => f.name === field)?.on;
      await agent.act('you are signed in as {email}. ' + LEAVE + 'open "User attributes" from the left navigation and switch the field {field} off (archive or deactivate it, whichever the page offers), confirming once if asked; change nothing else, and stop when the list shows the field switched off; if the list hides switched-off fields, show them', { params: { email: unique(definer.email), field: unique(field) } });
      expect(await isOn(), 'the field is archived').toBe(false);
      await agent.act('you are signed in as {email}. ' + LEAVE + 'open "User attributes" from the left navigation and switch the field {field} back on (restore or activate it), confirming once if asked; change nothing else, and stop when the list shows the field switched on', { params: { email: unique(definer.email), field: unique(field) } });
      expect(await isOn(), 'the field is switched on again').toBe(true);
      expect(await inBeta(() => fieldValue(agent, person, field)), 'the value is kept').toBe(value);

      // When: the person who holds the value is disabled (archived), then enabled again. Then: the value is kept
      await adminSignIn(fx);
      await inOrganization(agent, beta, adminOwn, async () => {
        await agent.act(LEAVE + 'open "Users" from the left navigation, empty the "Search users" box and type {email} in it, disable the person with that email, confirm the disable, and stop when the Users list is shown again', { params: { email: unique(person) } });
        expect((await userRow(agent, person))?.status, 'the person is disabled').not.toBe('Active');
        await agent.act('on the Users list now shown, enable this person, {email}, confirm it if asked, and stop when the Users list shows them again', { params: { email: unique(person) } });
        expect((await userRow(agent, person))?.status, 'the person is enabled again').toBe('Active');
        expect(await fieldValue(agent, person, field), 'the value is kept').toBe(value);
      });
      await asDefiner(fx, agent, definer);

      // When: the field is deleted. Then: the delete is locked until `delete` is typed, and names the counts
      const LOCK = z.object({ canDelete: z.boolean() });
      const lock = 'whether the button of this confirmation that would delete the field can be pressed now: false when it is disabled';
      await agent.act('you are signed in as {email}. ' + LEAVE + 'open "User attributes" from the left navigation, choose to delete the field {field}, and stop as soon as the delete confirmation is shown; type nothing and press no delete button', { params: { email: unique(definer.email), field: unique(field) } });
      expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'nothing typed').toBe(false);
      // "names the counts": the brief does not say which (an open question for its author, clauses-fields.ts). The
      // confirmation must name at least one, and each it names must be what the test made: the organisations the field
      // applies to (two), the values people hold in it (one). A count it does not name is read as null.
      const counts = await agent.extract('the counts this confirmation names: how many organizations (or clients) it says the field applies to, and how many values (or people with a value) it says the field holds, each as a number; null for one it does not name', {
        schema: z.object({ organisations: z.number().nullable(), values: z.number().nullable() }),
      });
      expect([counts.organisations, counts.values].filter((n) => n !== null), `the confirmation names a count: ${JSON.stringify(counts)}`).not.toHaveLength(0);
      expect(counts.organisations ?? 2, 'the organisations it names, if it names them: two').toBe(2);
      expect(counts.values ?? 1, 'the values it names, if it names them: one').toBe(1);
      await agent.act('type the word remove where the confirmation asks for a word, and stop there: press no delete button');
      expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'another word').toBe(false);
      await agent.act('clear the word typed in the confirmation, type the word delete there instead, and stop there: press no delete button');
      expect((await agent.extract(lock, { schema: LOCK })).canDelete, 'delete typed').toBe(true);
      await agent.act('press the button of this confirmation that deletes the field, once, and stop when the User attributes list is shown');
      expect(await fieldsListed(agent), 'the field is deleted').not.toContain(field);
    }, () => removeAll(fx, agent, definer, profile, [field]));
  });

  /**
   * SIT-IAM-13 Watch for: "a field's text renders as markup in a client" · BEH-IAM-27: "Text an admin writes into a field
   * definition always shows as plain text, never as markup, in every organisation it reaches" · EX-IAM-27.1: "the label
   * shows as those exact characters, and nothing runs". A field the MSP organisation makes for a client of the test's own,
   * labelled with the brief's own markup (`<img src=x onerror=alert(1)>`) after the test's name. Its label is read in
   * the MSP organisation where it was made, and in the client on the User attributes list and on a person's profile:
   * each must be those exact characters, with no image or alert where it shows. Every other input of the field's form
   * into which an admin types words (read from the form: it has not been seen in a trace) gets the same markup, and is
   * read back on the field's page, where it was made and in the client.
   */
  test('a field label written as markup shows as those exact characters in a client', {
    tags: ['SIT-IAM-13', 'BEH-IAM-27', 'EX-IAM-27.1', 'P0'],
    retries: 0,
    timeout: 25 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-markup');
    const client = data.name('fields-markup');
    const field = `${data.name('markup')} ${MARKUP}`;
    const textPrefix = data.name('markup-text');
    const text = `${textPrefix} ${MARKUP}`; // the definition's other free text, if its form has any
    const role = data.name('fields-markup-role');
    const profile = data.name('fields-markup-profile');
    const person = data.address('fields-markup-person');
    const ours = (names: string[]) => names.filter((name) => name.startsWith(data.name('markup')));
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    await createFromEssentials(agent, client, data.address('fields-markup'));

    await thenRemove(async () => {
      await makeDefiner(agent, definer, role, profile, [client]);
      await inOrganization(agent, client, own, () => agent.act(INVITE_BY_EMAIL, { params: { emails: unique(person) } }));
      await asDefiner(fx, agent, definer);
      const inputs = await defineWithFreeText(agent, startOne('optional, and filled in by admins only (people may not edit it)'), { email: unique(definer.email), field: unique(field), clients: unique(client) }, text);
      // Where it was made: the MSP organisation's list, and the field's page with the other texts of its definition
      expect(ours(await fieldsListed(agent)), 'the label, character for character, where it was made').toEqual([field]);
      expect(await agent.extract(NOTHING_RAN, { schema: RAN }), 'nothing runs where it was made').toEqual({ ran: false });
      const expected = { texts: inputs.map(() => text), ran: false };
      expect(await freeTextShown(agent, field, textPrefix), `where it was made, the other texts of the definition (${inputs.join(', ') || 'none in the form'}), character for character, and nothing ran`).toEqual(expected);

      await adminSignIn(fx);
      const seen = await inOrganization(agent, client, own, async () => {
        await agent.act(USER_ATTRIBUTES);
        const listed = ours(await fieldsListed(agent));
        const onList = await agent.extract(NOTHING_RAN, { schema: RAN });
        const onPerson = ours((await personFields(agent, person)).map((f) => f.name));
        const ran = onList.ran || (await agent.extract(NOTHING_RAN, { schema: RAN })).ran;
        return { listed, onPerson, ran, other: await freeTextShown(agent, field, textPrefix) };
      });
      expect(seen, 'the label, character for character, in the list and on a person, the other texts on the field\'s page, and nothing ran').toEqual({ listed: [field], onPerson: [field], ran: false, other: expected });
    }, () => removeAll(fx, agent, definer, profile, [field]));
  });

  /**
   * EX-IAM-27.1 as the brief has it: "Given Natasha creates an MSP user field labelled `<img src=x onerror=alert(1)>` for
   * all clients · When Marcus opens a person in Acme Healthcare · Then the label shows as those exact characters, and
   * nothing runs." · BEH-IAM-27: "in every organisation it reaches". The field is optional and for all clients, labelled
   * with the brief's markup after the test's name. Acme Healthcare is a client of the test's own, made before the field,
   * with a person in it; Marcus is its own admin, signed in through its link (clientAdminThroughLink), who opens that
   * person. `alone`: the field reaches every client of the tenant for those minutes; it is deleted at the end.
   */
  test('a field label written as markup, for all clients, shows as those exact characters on a person a client\'s admin opens', {
    tags: [ALONE, 'BEH-IAM-27', 'EX-IAM-27.1', 'P0'],
    retries: 0,
    timeout: 30 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-markup'); // its regression test is over: `alone` tests run after every other test
    const client = data.name('all-markup');
    const field = `${data.name('all-markup-field')} ${MARKUP}`;
    const role = data.name('fields-all-markup-role');
    const profile = data.name('fields-all-markup-profile');
    const person = data.address('all-markup-person');
    const marcus = { email: data.address('all-markup-marcus'), last: `all-markup-marcus-${data.id}`, role: data.name('all-markup-marcus-role') };
    const ours = (names: string[]) => names.filter((name) => name.startsWith(data.name('all-markup-field')));
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const slug = await createFromEssentials(agent, client, data.address('all-markup'));
    await inOrganization(agent, client, own, () => agent.act(INVITE_BY_EMAIL, { params: { emails: unique(person) } }));

    await thenRemove(async () => {
      await makeDefinerForAll(agent, definer, role, profile);
      await asDefiner(fx, agent, definer);
      await agent.act(defineOneForAll('optional, and filled in by admins only (people may not edit it)'), { params: { email: unique(definer.email), field: unique(field) } });
      expect(ours(await fieldsListed(agent)), 'the label, character for character, where it was made').toEqual([field]);

      // When: Marcus, the client's own admin, opens a person of the client
      await adminSignIn(fx);
      await openPage(fx, '/');
      await clientAdminThroughLink(fx, agent, { name: client, slug, own, ...marcus });
      await agent.act('you are signed in as {admin}. ' + OPEN_PERSON, { params: { admin: unique(marcus.email), email: unique(person) } });
      const onPerson = ours((await agent.extract(READ_PERSON_FIELDS, { schema: PERSON_FIELDS })).fields.map((f) => f.name));
      const ran = (await agent.extract(NOTHING_RAN, { schema: RAN })).ran;

      // Then: the label shows as those exact characters, and nothing runs
      expect({ onPerson, ran }, 'the label, character for character, on the person, and nothing ran').toEqual({ onPerson: [field], ran: false });
    }, () => removeAll(fx, agent, definer, profile, [field]));
  });

  /**
   * BEH-IAM-28: "a label clash is logged rather than overwritten". A client of the test's own has a field of its own,
   * labelled L, made there by 'fields-clash' (given the permission over the MSP organisation and that client, until
   * tomorrow, and working in the client through the switcher). Then the MSP organisation makes a field labelled L for
   * that client. The client's own field must be as it was, and the client's audit log must record the clash. Every
   * field is removed and the grant revoked at the end, whatever the checks found.
   */
  test('a field the MSP makes with the label of a client\'s own field leaves the client\'s field as it was, and the clash is in the client\'s audit log', {
    tags: ['BEH-IAM-28', 'P1'],
    retries: 0,
    timeout: 35 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-clash');
    const client = data.name('fields-clash');
    const label = data.name('clash-label');
    const role = data.name('fields-clash-role');
    const profile = data.name('fields-clash-profile');
    const FIELDS = z.object({ fields: z.array(z.object({ name: z.string(), required: z.boolean(), filledBy: z.enum(['admins only', 'each person', 'other']) })) });
    const sameLabel = async () => {
      await agent.act(USER_ATTRIBUTES);
      return (await agent.extract('every field the User attributes list now shown lists: its name exactly as written, character for character; whether it is required; and who fills it in, as "admins only" (people may not edit it), "each person" (people may edit their own) or "other" when it shows neither', { schema: FIELDS })).fields.filter((f) => f.name === label);
    };
    await openPage(fx, '/');
    await createFromEssentials(agent, client, data.address('fields-clash'));
    let own = '';

    await thenRemove(async () => {
      await makeDefiner(agent, definer, role, profile, [client]);
      own = await asDefiner(fx, agent, definer);

      // Given: the client's own field L, optional and filled in by each person
      const before = await definerIn(agent, definer, client, own, async () => {
        await agent.act('you are signed in as {email}. ' + LEAVE + 'open "User attributes" from the left navigation and create one text field of this organization named {field}, exactly as given: optional, and filled in by each person themselves (people may edit it). Save it once, and stop when it is listed', { params: { email: unique(definer.email), field: unique(label) } });
        return sameLabel();
      });
      expect(before, 'the client has its own field L').toEqual([{ name: label, required: false, filledBy: 'each person' }]);
      const since = startedAt();

      // When: the MSP organisation makes a field with the same label for that client. Whatever the screen says next is
      // what the checks below are about: the step does not judge it.
      await agent.act(`you are signed in as {email}, in the MSP organization. Open "User attributes" from the left navigation and create one text field there named {field}, exactly as given: ${ADMIN_OWNED}. Apply it only to the client organization {client}, not to all client organizations. Try once to save it, and stop at whatever the screen shows next`, {
        params: { email: unique(definer.email), field: unique(label), client: unique(client) },
      });

      // Then: the client's own field is as it was, not overwritten
      const after = await definerIn(agent, definer, client, own, sameLabel);
      expect(after.filter((f) => f.filledBy === 'each person' && !f.required), 'the client\'s own field L is as it was').toEqual(before);

      // Then: the clash is in the client's audit log
      await adminSignIn(fx);
      const entries = (await clientAudit(agent, client, since)).filter((e) => said(e).includes(label.toLowerCase()));
      expect(entries.filter((e) => e.kind === 'clash'), `the clash is logged: ${listed(entries)}`).not.toEqual([]);
    }, async () => {
      // The definer deletes both fields labelled L: the MSP's, then the client's own
      own = await asDefiner(fx, agent, definer);
      await agent.act(REMOVE, { params: { email: unique(definer.email), fields: unique(label) } });
      await definerIn(agent, definer, client, own, () => agent.act(REMOVE, { params: { email: unique(definer.email), fields: unique(label) } }));
      await adminSignIn(fx);
      await agent.act(REVOKE_HOLDER, { params: { profile: unique(profile), person: unique(definer.name) } });
      expect(await holders(agent), 'the test person holds the profile no longer').not.toContain(definer.name);
    });
  });
});
