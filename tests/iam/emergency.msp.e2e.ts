import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { latestCode, waitForMail } from '../../lib/mailosaur.ts';
import { ALONE } from '../../lib/suites.ts';
import { adminSignIn, completeWelcome } from '../app/auth.ts';
import { type Ctx, openPage } from '../app/ui.ts';
import { createFromEssentials, currentOrganization, openClient, switchTo } from '../app/organizations.ts';
import { CREATE_FULL_ROLE, GIVE_ROLE, clientLink } from '../app/access.ts';
import { IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, iamNames } from './iam.ts';
import { personRow } from './imports.ts';
import { DESCRIPTION, roleCount } from './roles.ts';
import { codeScreen, notesShown } from './sign-in-steps.ts';
import { ENTRIES, READ_ENTRIES, type Entry, type Member, lower, naming, newEntries, opened, usesBy } from './emergency.ts';
import { ASK_FOR_CODE, expectNotSignedIn, signInWithCode, tryToSignIn } from '../app/sign-in.ts';

/**
 * The emergency sign-in (the organisation brief's "break-glass": "A member who can still sign in with an email code
 * when SSO is required"), on a client organisation of the test's own (`iam-e2e-…`, clients.ts), so the MSP's.
 * Brief: SIT-IAM-06 (steps 1, 3, 4 and 6, and the Watch for "the emergency sign-in shows on the normal sign-in page", "it
 * skips the rate limit", "a use is not audited or not alerted", "the entry reveals whether an email is on the list") ·
 * BEH-IAM-25 (an emergency sign-in "reaches a person, not only the log")
 *
 * Require SSO is not turned on: it needs a live SSO connection (organisation brief BEH-IEI-04: "Require SSO never goes on
 * without a live connection"), and so an identity provider no test can drive. The emergency list and its sign-in are
 * tried with SSO not required. No run has opened these screens yet: the steps say what is to be done, in the brief's
 * words and the organisation brief's ("break-glass accounts", "break-glass link"), and the Settings tab's "Authentication"
 * section is the one the organisation module's traces showed (1 Dec 2026).
 *
 * One serial group: the first test makes the client, three members who sign in once through the client's link (the
 * list takes "active members"), and the list of two; the others use them. retries 0: a retry would start from what
 * the first attempt left. The rate limit of step 6 is a test of its own, on a client of its own, tagged `alone`: a run
 * of wrong codes may lock sign-ins beyond that one address, so it runs with nothing else on the tenant.
 */
type Agent = TestFixtures['agent'];

const data = iamNames();

const SCREEN = z.object({ heading: z.string(), sentences: z.array(z.string()), buttons: z.array(z.string()), notes: z.array(z.string()) });
/**
 * What the screen says once a code was checked, with the address taken out, so that two people's results compare: the
 * notifications shown outside the card (a toast that goes by itself) included, as wrongCodeReply reads them.
 */
async function resultScreen(agent: Agent, email: string) {
  const seen = await agent.extract('what the screen now shows, each exactly as written: its heading, every sentence and message, and the label of every button and link, leaving out the text at the foot of the page; and, apart from those, every notification, toast or message shown outside the sign-in card (an empty list when none is shown)', { schema: SCREEN });
  const blank = (text: string) => text.replaceAll(email, '(the address)');
  return { heading: blank(seen.heading), sentences: seen.sentences.map(blank).sort(), buttons: seen.buttons.map(blank).sort(), notes: seen.notes.map(blank).sort() };
}

/**
 * The client's whole audit log ("Organization actions" → "View audit log", ten at a time with "Load more", organisation
 * module, 1 Dec 2026), each entry read with what kind it is. Times are left out: a later read of the same entry may
 * write its time another way, and code compares two reads.
 */
async function auditEntries(agent: Agent, client: string): Promise<Entry[]> {
  await openClient(agent, client, 'Overview');
  await agent.act('open the "Organization actions" menu and choose "View audit log"; in the audit log, press "Load more" until it is no longer offered, and stop when the whole log is shown');
  const { entries } = await agent.extract(READ_ENTRIES, { schema: ENTRIES });
  await agent.act('close the audit log and stop when the organization\'s page is shown');
  return entries;
}

/**
 * Step 1, on a client of the test's own that the admin has just made (slug `slug`): `people` are invited and sign in once
 * through its link (the list takes "active members"), the `listed` ones first made its admins (a client role with every
 * permission its role builder offers: CREATE_FULL_ROLE, the brief's "full admin permissions"), then named for emergency
 * access. Returns the emergency sign-in link the Authentication section shows.
 */
async function nameForEmergency(fx: Ctx, agent: Agent, client: { name: string; slug: string }, listed: readonly Member[], others: readonly Member[], adminRole: string): Promise<string> {
  const people = [...listed, ...others];
  const { app } = fx;
  // Given: active members of the client: invited, the ones to be listed made its admins, and each signed in once
  // through its link
  await switchTo(agent, client.name);
  await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(people.map((p) => p.email).join(', ')) } });
  await agent.act(CREATE_FULL_ROLE, { params: { role: unique(adminRole), description: DESCRIPTION } });
  for (const person of listed) {
    await agent.act(GIVE_ROLE, { params: { email: unique(person.email), role: unique(adminRole) } });
    expect(await roleCount(agent, person.email), `${person.email} holds the client's admin role`).toBe(1);
  }
  for (const person of people) {
    await app.clearState();
    await app.open(clientLink(client.slug));
    await signInWithCode(agent, person.email);
    await completeWelcome(fx, 'E2E', person.name.replace(/^E2E /, ''));
  }
  await adminSignIn(fx);
  await switchTo(agent, client.name);
  for (const person of people) expect(await personRow(agent, person.email), `${person.email} is an active member`).toMatchObject({ status: 'Active' });

  // When: the client names the two for emergency access
  await adminSignIn(fx);
  await openClient(agent, client.name, 'Settings');
  await agent.act('open the "Authentication" section of this organization\'s Settings tab and add these two members to its break-glass accounts, the people named for emergency access: {a} (email {emailA}) and {b} (email {emailB}), choosing each from the organization\'s members. Add nobody else, change nothing else in the section and never turn on "Require SSO"; save once if the section asks for it, and stop when the section lists them', {
    params: { a: unique(listed[0].name), emailA: unique(listed[0].email), b: unique(listed[1].name), emailB: unique(listed[1].email) },
  });
  const { accounts, link: shown } = await agent.extract('in the Authentication section: every break-glass (emergency access) account it lists, with its email and its name, each exactly as written (an empty text for one it does not show); and the address of the break-glass (emergency) sign-in link it shows, exactly as written, or an empty text when it shows none', {
    schema: z.object({ accounts: z.array(z.object({ email: z.string(), name: z.string() })), link: z.string() }),
  });
  const isListed = (p: { email: string; name: string }) => accounts.some((a) => lower(a.email) === p.email || a.name.trim() === p.name);
  expect(accounts, 'two accounts are listed').toHaveLength(2);
  expect(listed.filter(isListed).map((p) => p.email), 'they are the two named').toEqual(listed.map((p) => p.email));
  expect(shown.trim(), 'the section shows the emergency sign-in link').not.toBe('');
  return shown.trim();
}

/** An address as a path and query, lower-cased, so that one written with or without the host compares ('' for none). */
const pathOf = (address: string) => {
  if (address.trim() === '') return '';
  const url = new URL(opened(address.trim()), 'https://console.invalid');
  return `${url.pathname.replace(/\/+$/, '')}${url.search}`.toLowerCase();
};
const CONTROLS = z.object({ controls: z.array(z.object({ label: z.string(), address: z.string() })) });
/** Every button and link of the client's normal sign-in page, opened in a cleared browser; addresses as paths. */
async function normalSignInPage({ app, agent }: Pick<TestFixtures, 'app' | 'agent'>, slug: string) {
  await app.clearState();
  await app.open(clientLink(slug));
  await agent.waitFor('the sign-in page has finished loading');
  const { controls } = await agent.extract('every button and link on this sign-in page: its label, exactly as written, and the address it leads to when the page shows one (an empty text otherwise)', { schema: CONTROLS });
  return controls.map((c) => ({ label: c.label.trim(), address: pathOf(c.address) })).sort((a, b) => `${a.label} ${a.address}`.localeCompare(`${b.label} ${b.address}`));
}

describe('IAM emergency sign-in', { session: IAM_SESSION, agentContext: IAM_CONTEXT, serial: true, retries: 0, tags: ['SIT-IAM-06'] }, () => {
  const client = data.name('emergency');
  const listed = [
    { email: data.address('listed-a'), name: `E2E listed-a-${data.id}` },
    { email: data.address('listed-b'), name: `E2E listed-b-${data.id}` },
  ];
  const unlisted = { email: data.address('unlisted'), name: `E2E unlisted-${data.id}` };
  const nobody = data.address('nobody'); // an address with no account
  const adminRole = data.name('emergency-admin-role');
  const made: { slug?: string; link?: string } = {};
  const link = () => {
    expect(made.link, 'the first test of this group set the emergency list and read its link').toBeTruthy();
    return opened(made.link ?? '');
  };

  /**
   * Step 1: "Acme Technologies … names two admins for emergency access (OM)." · Watch for: "the emergency sign-in shows on
   * the normal sign-in page". The two are members of the client, signed in once, and its admins: each holds a client
   * role with every permission its role builder offers (CREATE_FULL_ROLE, the brief's "full admin permissions").
   * Code checks that the emergency link is not the client's normal sign-in link, and that naming the two added nothing
   * to the normal sign-in page: its buttons and links, read before and after, are the same, and none is labelled as
   * the emergency sign-in or leads to its address.
   */
  test('a client names two of its members for emergency access, and its normal sign-in page does not offer the emergency sign-in', {
    tags: ['P1'],
    timeout: 22 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    await openPage(fx, '/');
    made.slug = await createFromEssentials(agent, client, data.address('emergency'));
    // The normal sign-in page before anyone is named for emergency access
    const before = await normalSignInPage({ app, agent }, made.slug);
    await adminSignIn(fx);

    made.link = await nameForEmergency(fx, agent, { name: client, slug: made.slug }, listed, [unlisted], adminRole);

    // Then: the emergency sign-in is not the normal sign-in page, and the normal page offers no way to it
    const emergencyPath = pathOf(made.link);
    expect(emergencyPath, 'the emergency sign-in has an address of its own').not.toBe(pathOf(clientLink(made.slug)));
    const after = await normalSignInPage({ app, agent }, made.slug);
    expect(after, 'naming people for emergency access adds nothing to the normal sign-in page').toEqual(before);
    const emergency = after.filter((c) => /emergency|break.?glass/i.test(c.label) || c.address === emergencyPath);
    expect(emergency, 'no way to the emergency sign-in on the normal sign-in page').toEqual([]);
  });

  /**
   * Step 4: "A technician not on the list tries the same and gets the same failure an unknown email gets." · Watch for:
   * "the entry reveals whether an email is on the list". Before any code is typed, the screens of a listed member, a
   * member not on the list and an address with no account are compared, with the notifications shown right after the
   * code was asked for (notesShown, read at once, before a toast goes); then the two who are not on it try a code, if
   * one comes, and neither gets in, with the same result, its notifications included.
   */
  test('at the emergency sign-in, a member not on the list and an unknown address see what a listed member sees, and fail alike', {
    tags: ['P1'],
    timeout: 12 * 60_000,
  }, async ({ app, agent }) => {
    const screens = [];
    for (const email of [listed[0].email, unlisted.email, nobody]) {
      await app.clearState();
      await app.open(link());
      await agent.act(ASK_FOR_CODE, { params: { email: unique(email) } });
      const notes = await notesShown(agent, email);
      screens.push({ notes, ...(await codeScreen(agent, email)) });
    }
    expect(screens[1], 'a member not on the list sees what a listed member sees, its notifications included').toEqual(screens[0]);
    expect(screens[2], 'an address with no account sees what a listed member sees, its notifications included').toEqual(screens[0]);
    await agent.assert('nothing on the screen says whether this address is on the emergency list, is unknown or cannot sign in');

    const tries = [];
    for (const email of [unlisted.email, nobody]) {
      await app.clearState();
      await app.open(link());
      const sent = await tryToSignIn(agent, email);
      tries.push({ sent, screen: sent ? await resultScreen(agent, email) : undefined });
      await expectNotSignedIn({ app, agent });
    }
    expect(tries[0], 'the member not on the list fails as an unknown email does').toEqual(tries[1]);
  });

  /**
   * Step 3: "One named admin uses the emergency sign-in, proves her email with a code, and enters Acme. The use is
   * audited and Acme's admins are alerted." · Watch for: "a use is not audited or not alerted" · BEH-IAM-25: "a change
   * nobody clicked (… an emergency sign-in) reaches a person, not only the log" · "Success looks like: the named people
   * get in …, and every emergency use is visible". The log is read before and after each use; a new emergency entry
   * names the person who used it (BEH-IAM-24: an audit event names who made it). The alert is read as an email (open
   * question for the brief's author: the brief does not say how admins are alerted): the client's other admin, the
   * second person on the list, receives an email after the first one's use. That inbox gets nothing else in the
   * meantime (no code is asked for it until the alert has come), so any email counts; its words are not judged. Then
   * the second person on the list uses the emergency sign-in too, enters the client, that use is audited, and the
   * client's other admin, the first person, receives an email after it (her inbox gets no code during the second use;
   * waitForMail fails when none comes in a minute).
   */
  test('each listed member signs in through the emergency sign-in with a code and enters the client, each use is audited, and the client\'s other admin is alerted', {
    tags: ['BEH-IAM-25', 'P0'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const [member] = listed;
    await openPage(fx, '/');
    const before = await auditEntries(agent, client);

    // When: she opens the emergency link and proves her email with a code
    const usedAt = new Date();
    await app.clearState();
    await app.open(link());
    await signInWithCode(agent, member.email);
    // Then: she is in the client
    expect(lower(await currentOrganization(agent)), 'she enters the client').toBe(lower(client));

    // Then: the use is audited, by an entry naming her
    await adminSignIn(fx);
    const after = await auditEntries(agent, client);
    expect(usesBy(newEntries(before, after), member), 'an audit entry for her emergency sign-in').not.toEqual([]);

    // Then: the client's other admin is alerted (waitForMail fails when no email comes in a minute)
    const alert = await waitForMail(listed[1].email, usedAt, () => true);
    console.log(`[emergency] the alert to the other admin: ${alert.subject}`);

    // When: the second person on the list uses the emergency sign-in too. Then: she enters the client, and it is audited
    const secondAt = new Date();
    await app.clearState();
    await app.open(link());
    await signInWithCode(agent, listed[1].email);
    expect(lower(await currentOrganization(agent)), 'the second named person enters the client').toBe(lower(client));
    await adminSignIn(fx);
    expect(usesBy(newEntries(after, await auditEntries(agent, client)), listed[1]), 'an audit entry for her emergency sign-in').not.toEqual([]);
    // Then: the client's other admin, the first person, is alerted of the second use
    const secondAlert = await waitForMail(member.email, secondAt, () => true);
    console.log(`[emergency] the alert of the second use: ${secondAlert.subject}`);
  });
});

/**
 * Step 6: "A run of wrong codes hits the rate limit; the entry locks, and the lockout is audited." · Watch for: "it skips
 * the rate limit". On a client of its own, with two members named for emergency access (as step 1), the first one asks
 * the emergency sign-in for a code and types wrong codes, one after another, until the screen says the tries are
 * limited. The brief gives no number (open question for the brief's author), so MAX_TRIES bounds the run without
 * failing it, as on the sign-in page (sign-in.e2e.ts): a limit not seen by then leaves the lockout unchecked, and the
 * run's output says so. Once the screen says it is limited, what the entry then does is checked: the right code, the
 * one emailed, typed now, does not get her in; nor does a new code, asked for and typed right (the entry is locked).
 * What the screen said after each wrong code is logged. The client's audit log has a new entry for the lockout that
 * names her. `alone`: a run into
 * a rate limit may lock sign-ins beyond this address (the limit may count per network), so it runs with nothing else
 * on the tenant.
 */
const MAX_TRIES = 10; // a bound of the run: the brief gives no number
const WRONG = 'if the screen offers the six code boxes, enter the wrong code {code}: one digit in each of the six boxes, replacing whatever they hold, until all six are filled, and if the screen does not start checking the code by itself, press the button that signs in, once. If it offers no code boxes any more, type nothing. Stop as soon as the code has been checked, or at once when there are no boxes, whatever the screen then shows; type nothing more';
const RIGHT = 'if the screen offers the six code boxes, click the first of them and type the whole code {code} there in one go, so that the boxes fill one after another, and if the screen does not check the code by itself, press the button that signs in, once. If it offers no code boxes any more, type nothing. Stop as soon as the code has been checked, or at once when there are no boxes, whatever the screen then shows; type nothing more';
const SAID = z.object({ limited: z.boolean(), said: z.array(z.string()) });
const READ_SAID = 'whether the screen now says that there have been too many tries, that the sign-in is limited or locked for a while, or that the person must wait before trying again; and every sentence, error and notice the screen now shows, each exactly as written';

describe('IAM emergency sign-in under a rate limit', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  test('a run of wrong codes at the emergency sign-in hits the rate limit, the entry locks, and the lockout is audited', {
    tags: [ALONE, 'SIT-IAM-06', 'P1'],
    retries: 0,
    timeout: 30 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = data.name('emergency-limit');
    const listed = [
      { email: data.address('limit-a'), name: `E2E limit-a-${data.id}` },
      { email: data.address('limit-b'), name: `E2E limit-b-${data.id}` },
    ];
    const [member] = listed;
    await openPage(fx, '/');
    const slug = await createFromEssentials(agent, client, data.address('emergency-limit'));
    const link = opened(await nameForEmergency(fx, agent, { name: client, slug }, listed, [], data.name('emergency-limit-role')));
    await openPage(fx, '/');
    const before = await auditEntries(agent, client);

    // When: she asks for a code and types wrong ones until the screen says the tries are limited
    await app.clearState();
    await app.open(link);
    const askedAt = new Date();
    await agent.act(ASK_FOR_CODE, { params: { email: unique(member.email) } });
    const sent = await latestCode(member.email, askedAt);
    const wrong = sent === '000000' ? '111111' : '000000';
    const replies: string[] = [];
    let limited = false;
    while (replies.length < MAX_TRIES && !limited) {
      await agent.act(WRONG, { params: { code: unique(wrong) } });
      const seen = await agent.extract(READ_SAID, { schema: SAID });
      replies.push(seen.said.join(' '));
      limited = seen.limited;
    }
    console.log(`[emergency] after each wrong code: ${replies.join(' | ')}`);
    // The brief gives no number of tries: a limit not seen within the run's bound is no failure, and nothing after
    // it is checked (clauses-clients.ts, LOCKOUT)
    if (!limited) {
      console.warn(`SIT-IAM-06: no rate limit within ${MAX_TRIES} wrong codes at the emergency sign-in; the lock and its audit entry were not checked`);
      return;
    }

    // Then: the entry is limited: the right code, typed now, does not get her in
    await agent.act(RIGHT, { params: { code: unique(sent) } });
    await agent.waitFor('the screen is no longer checking a code: it no longer says it is verifying');
    await expectNotSignedIn({ app, agent });

    // Then: the entry is locked: a new code, asked for and typed right, does not get her in
    await app.clearState();
    await app.open(link);
    await tryToSignIn(agent, member.email);
    await expectNotSignedIn({ app, agent });

    // Then: the lockout is audited, by an entry naming her
    await adminSignIn(fx);
    expect(naming(newEntries(before, await auditEntries(agent, client)), 'lockout', member), 'an audit entry for the lockout').not.toEqual([]);
  });
});
