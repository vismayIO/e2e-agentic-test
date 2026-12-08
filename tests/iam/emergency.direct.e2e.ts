import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { waitForMail } from '../../lib/mailosaur.ts';
import { ALONE } from '../../lib/suites.ts';
import { adminSignIn, completeWelcome, signIn } from '../app/auth.ts';
import { openPage } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { CREATE_FULL_ROLE, GIVE_ROLE } from '../app/access.ts';
import { signInWithCode } from '../app/sign-in.ts';
import { IAM_CONTEXT, IAM_PREFIX, IAM_SESSION, INVITE_BY_EMAIL, iamNames } from './iam.ts';
import { personRow } from './imports.ts';
import { DESCRIPTION, REVOKE_ALL_ROLES, roleCount } from './roles.ts';
import { ENTRIES, READ_ENTRIES, type Entry, type Member, lower, newEntries, opened, usesBy } from './emergency.ts';

/**
 * The emergency sign-in on a direct customer: its own organization, My Organization, names two of its members for
 * emergency access (the organisation brief's "break-glass accounts", in the Settings tab's "Authentication" section, as
 * the organisation module's direct tests word it, 1 Dec 2026), and one of them uses it.
 * Brief: BEH-IAM-25 ("a change nobody clicked (… an emergency sign-in) reaches a person, not only the log"). The MSP's
 * version, on a client of the test's own, is emergency.msp.e2e.ts, whose words these are.
 *
 * Require SSO is never turned on (the user's rule: the suite's admin signs in to this organization). `alone`: the
 * break-glass list is the whole tenant's sign-in setup (the user allowed it, 2 Dec 2026), and the organisation module's
 * test of the same list is `alone` too, so the two never overlap. The two members are test inboxes, made admins of the
 * organization (a role of the test's own with every permission its role builder offers), each signed in once (the list
 * takes active members). At the end their break-glass accounts are removed and the list read back as it was, and their
 * roles are revoked, whatever the checks found. retries 0: a second attempt would find the first one's accounts.
 */
type Agent = TestFixtures['agent'];
const data = iamNames();

const CONTEXT = `${IAM_CONTEXT} A break-glass (emergency access) account of My Organization whose email starts with "${IAM_PREFIX}-" is test data: it may be added and removed where the instruction says so. Every other break-glass account is left as it is. "Require SSO" is never turned on.`;
const OPEN_AUTHENTICATION = 'close whatever is open without saving, discarding changes if asked; open "My Organization" from the left navigation, its "Settings" tab and its "Authentication" section, and stop when that section has loaded; change nothing';
const ACCOUNTS = z.object({ accounts: z.array(z.object({ name: z.string(), email: z.string() })) });

/** The break-glass accounts the Authentication section lists, by email (lower-cased) or, where it shows none, by name. */
async function breakGlassListed(agent: Agent): Promise<string[]> {
  await agent.act(OPEN_AUTHENTICATION);
  const { accounts } = await agent.extract('every break-glass account the Authentication section lists: the person\'s name and email, each exactly as written (empty when one is not shown); an empty list when none is listed', { schema: ACCOUNTS });
  return accounts.map((a) => lower(a.email) || a.name.trim()).sort();
}

/**
 * The newest page of My Organization's audit log (newest first, ten rows, organisation module, 1 Dec 2026), with no
 * "Load more": the log is the whole tenant's history. Read before and after the use, the entries of the second page
 * that the first does not have are the new ones, as long as fewer than ten were written in between (this test is
 * `alone`, and only one sign-in and the admin's come between).
 */
async function newestEntries(agent: Agent): Promise<Entry[]> {
  await agent.act('close whatever is open without saving; open "My Organization" from the left navigation, open its "Organization actions" menu and choose "View audit log"; stop when the audit log has loaded, without pressing "Load more"');
  const { entries } = await agent.extract(READ_ENTRIES, { schema: ENTRIES });
  await agent.act('close the audit log and stop when the My Organization page is shown');
  return entries;
}

describe('IAM emergency sign-in on a direct customer', { session: IAM_SESSION, agentContext: CONTEXT, retries: 0 }, () => {
  /**
   * BEH-IAM-25: the first listed member opens the emergency link signed out and proves her email with a code; the use
   * is audited by an entry that names her, and the organization's other listed admin is alerted. The alert is read as
   * an email to her (open question for the brief's author: the brief does not say how admins are alerted, nor which of
   * them): her inbox gets nothing else after her own first sign-in, so any email counts; its words are not judged.
   */
  test('a listed member signs in through the emergency sign-in with a code, the use is audited, and the organization\'s other listed admin is alerted', {
    tags: [ALONE, 'BEH-IAM-25', 'P0'],
    timeout: 30 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const listed: Member[] = [
      { email: data.address('direct-listed-a'), name: `E2E direct-listed-a-${data.id}` },
      { email: data.address('direct-listed-b'), name: `E2E direct-listed-b-${data.id}` },
    ];
    const [member, other] = listed;
    const adminRole = data.name('direct-emergency-admin-role');
    await openPage(fx, '/');
    const before = await breakGlassListed(agent);
    expect(3 - before.length, `the list (up to three accounts, organisation brief BEH-IEI-04) has room for two: ${before.join(' | ')}`).toBeGreaterThanOrEqual(2);

    await thenRemove(async () => {
      // Given: two active members, admins of the organization: invited, given the admin role, each signed in once
      await openPage(fx, '/');
      await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(listed.map((p) => p.email).join(', ')) } });
      await agent.act(CREATE_FULL_ROLE, { params: { role: unique(adminRole), description: DESCRIPTION } });
      for (const person of listed) {
        await agent.act(GIVE_ROLE, { params: { email: unique(person.email), role: unique(adminRole) } });
        expect(await roleCount(agent, person.email), `${person.email} holds the admin role`).toBe(1);
      }
      for (const person of listed) {
        await app.clearState();
        await signIn(fx, person.email);
        await completeWelcome(fx, 'E2E', person.name.replace(/^E2E /, ''));
      }
      await adminSignIn(fx);
      await openPage(fx, '/');
      for (const person of listed) expect(await personRow(agent, person.email), `${person.email} is an active member`).toMatchObject({ status: 'Active' });

      // Given: both named for emergency access; the section shows the emergency link
      await agent.act(OPEN_AUTHENTICATION);
      await agent.act('in the Authentication section, add these two members to the break-glass accounts of this organization, the people named for emergency access: {a} (email {emailA}) and {b} (email {emailB}), choosing each from the organization\'s members. Add nobody else, change nothing else in the section and never turn on "Require SSO"; confirm or save once each if asked, and stop when the section lists them', {
        params: { a: unique(member.name), emailA: unique(member.email), b: unique(other.name), emailB: unique(other.email) },
      });
      const { link } = await agent.extract('the address of the break-glass (emergency) sign-in link the Authentication section shows, exactly as written; an empty text when it shows none', { schema: z.object({ link: z.string() }) });
      expect(link.trim(), 'the section shows the emergency sign-in link').not.toBe('');
      expect(await breakGlassListed(agent), 'the two are listed beside the accounts that were there').toEqual([...before, member.email, other.email].sort());
      const logBefore = await newestEntries(agent);

      // When: she opens the emergency link signed out and proves her email with a code
      const usedAt = new Date();
      await app.clearState();
      await app.open(opened(link.trim()));
      await signInWithCode(agent, member.email);
      expect((await agent.extract('whether the console is open for the person who just signed in: its left navigation and a page of the console are shown, and not a sign-in page or a message that they cannot get in', { schema: z.object({ open: z.boolean() }) })).open, 'she gets in').toBe(true);

      // Then: the use is audited, by an entry naming her
      await adminSignIn(fx);
      await openPage(fx, '/');
      expect(usesBy(newEntries(logBefore, await newestEntries(agent)), member), 'an audit entry for her emergency sign-in').not.toEqual([]);

      // Then: the organization's other listed admin is alerted (waitForMail fails when no email comes in a minute)
      const alert = await waitForMail(other.email, usedAt, () => true);
      console.log(`[emergency] the alert to the other admin: ${alert.subject}`);
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      await agent.act(OPEN_AUTHENTICATION);
      await agent.act('in the Authentication section, remove the break-glass account of every person whose email is one of {emails}, if listed, and no other account, confirming once each if asked; stop when the break-glass accounts are listed', { params: { emails: unique(listed.map((p) => p.email).join(', ')) } });
      expect(await breakGlassListed(agent), 'the list is as it was').toEqual(before);
      for (const person of listed) {
        await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(person.email) } });
        expect(await roleCount(agent, person.email), `${person.email} holds no role any more`).toBe(0);
      }
    });
  });
});
