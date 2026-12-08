import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { latestCode } from '../../lib/mailosaur.ts';
import { ALONE } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, completeWelcome, signIn } from '../app/auth.ts';
import { type Ctx, openPage } from '../app/ui.ts';
import { ASK_FOR_CODE, TYPE_CODE } from '../app/sign-in.ts';
import { thenRemove } from '../app/cleanup.ts';
import { GIVE_ROLE, LEAVE } from '../app/access.ts';
import { IAM_CONTEXT, IAM_SESSION, INVITE_BY_EMAIL, iamNames, ownerInboxMissing, tenantOwnerEmail } from './iam.ts';
import { REVOKE_ALL_ROLES, roleCount } from './roles.ts';
import { REASSIGN, REOPEN, accountRow, create, details, openAccount } from './service-accounts.ts';
import { expectSignedInAs } from './sessions.ts';
import { expectSwitchedOff, readMessage, userRow } from './users.ts';

/**
 * The Tenant Owner's own handover, on a direct customer (SIT-IAM-16 is told at CFG-IAM-B, TENANT_OF 'direct'): "Pratik
 * transfers ownership to Ananya with a fresh email code (TM)", what each of them holds afterwards, and the disable of
 * the former owner. The guards that refuse to remove the owner by any path are tenant-owner.e2e.ts's, on both tenants.
 * Brief: SIT-IAM-16 (steps 4 to 7, its "Success looks like" and Watch for "the tenant is ever without an owner", "a
 * service account or a second person becomes owner", "the transfer works without a fresh code") · BEH-IAM-04 and
 * EX-IAM-04.1 (the transfer is a Tier 3 action: each one gets a code of its own, for the Tenant Owner too: straight
 * after his first transfer, Ananya hands the ownership back and Pratik starts a second transfer, whose code step comes
 * a few minutes after his first code was used (the run prints how long); his first code, already used, is refused, and
 * the second's own code completes it, so Ananya owns the tenant for the steps that follow).
 *
 * Pratik is the tenant's real Tenant Owner (IAM_TENANT_OWNER_EMAIL_DIRECT, never the suite's admin), whose inbox must
 * be one the suite reads (iam.ts, ownerInboxMissing): the test signs in as him and reads his codes, and is skipped
 * otherwise. Ananya is a person the test invites (`iam-e2e-…`, a test inbox), who signs in once and holds no role. The
 * Nightly Backup account is a service account of the test's own, owned by Pratik. A third person the test invites,
 * the control, is given exactly the roles Pratik holds and signs in: what the console offers the control is what
 * Pratik's roles give, and Pratik is compared with it after the handover. Divya is the suite's admin. At the
 * end Ananya hands the ownership back to Pratik the same way, with her own fresh code, and whatever the checks found,
 * the removal enables Pratik again and hands the ownership back if it is still Ananya's. If Pratik owns an active
 * service account of his own besides the test's, the disable of step 7 is refused by BEH-IAM-14's guard, and the test
 * fails there: that account is not the test's to reassign.
 *
 * No trace has shown the transfer (Tenant Management's flow): the steps say what the user wants and the agent finds
 * the controls. A code is entered on its step and code reads whether it was accepted. Which powers a person has is read
 * as what the console offers them (powersShown): every action that changes something on every page of the navigation,
 * and the owner's own power to transfer the ownership. Ananya's must hold every action the suite's admin (one admin
 * role) is offered, and the transfer; Pratik's must be the control's, so no transfer.
 * `alone`: the ownership of the whole tenant moves for a while. retries 0: a second attempt would start from a moved
 * ownership.
 */
type Agent = TestFixtures['agent'];
const data = iamNames();

const CONTEXT = `${IAM_CONTEXT} This test hands the ownership of the tenant (the Tenant Owner) from the Tenant Owner to a test person and back, on purpose, and disables and enables the Tenant Owner where the instruction says so. Do exactly what each instruction describes, once.`;

const START_TRANSFER = LEAVE + 'find where the console lets you, the Tenant Owner, transfer the ownership of this tenant (the Tenant Owner) to another person, and start that transfer. Where it asks for the new owner, type {search} into its search if it has one, and stop when what it then offers as the new owner is shown; choose nobody yet';
const OFFERED = 'the name and the email of every person, and the name of every account, the transfer now offers as the new owner, each as written; an empty list when it offers none';
const TO_CODE = 'in the ownership transfer now open, where it asks for the new owner, search for {email} and choose {person} (email {email}) and nobody else; then go on through its steps to the step that asks for the six-digit code sent by email, and stop there. If that step has a button that sends the code, press it once; type no code';
const ENTER_CODE = 'type the six-digit code {code} into the transfer\'s code field, replacing whatever it holds; if the step does not check the code by itself, press the button that checks it, once. Stop as soon as the code has been checked, whatever the screen then shows';
const CODE_CHECKED = 'whether the transfer accepted the code just entered and went ahead (true), or did not accept it and still asks for a code (false); and the message the step shows about the code, exactly as written (empty when none)';
const FINISH = 'if the transfer asks for anything more to finish, confirm it once; stop when it says the ownership has been transferred';
const CHECKED = z.object({ accepted: z.boolean(), message: z.string() });

/** The disable the admin tries on a person: a refusal is read, a confirmation is confirmed. */
const TRY_DISABLE = LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, and try once to disable this person, {email}: use the way the app offers to disable them, and confirm once if a confirmation opens. If the app offers no way to disable them, do nothing. Stop at whatever the screen shows next';
const CLOSE = 'close whatever is shown on top of the Users list without disabling anyone, and stop when the Users list is shown';

/**
 * The powers the console offers the person signed in, for code to compare: every page of the left navigation, each
 * with every action on it that changes something and can be pressed now, as "<page>: <action>"; and whether the
 * console offers them a way to transfer the ownership of the tenant, the one power only the Tenant Owner has (looked
 * for, never started). Read page by page: nothing is changed.
 */
const OFFERED_NOW = z.object({ offered: z.boolean() });
async function powersShown(agent: Agent) {
  await agent.act(LEAVE + 'open every collapsed group of the left navigation, so that every page it offers is shown; open no page and change nothing, and stop');
  const pages = await namesShown(agent, 'the name of every page the left navigation offers, in every group (not the group headings themselves)');
  const actions: string[] = [];
  for (const page of pages) {
    await agent.act(LEAVE + 'open {page} from the left navigation and stop when that page is shown; change nothing', { params: { page: unique(page) } });
    const here = await namesShown(agent, 'the label of every button, link or menu item on the page now shown that would invite, import, create, add, edit, assign, revoke, remove, disable, enable or delete something, and that can be pressed now (leave out one that is greyed out or disabled)');
    actions.push(...here.map((label) => `${page.trim()}: ${label.trim()}`));
  }
  await agent.act(LEAVE + 'find where the console lets the person signed in transfer the ownership of this tenant (the Tenant Owner) to another person: look through its pages, menus and the account menu, but press nothing that starts a transfer and change nothing. If you find it, stop where it is shown; if the console offers it nowhere, stop on the last page you looked at');
  const transfer = (await agent.extract('whether the screen now shows a way to transfer the ownership of the tenant (the Tenant Owner) to another person that can be pressed now (false when there is none, or it is greyed out or disabled)', { schema: OFFERED_NOW })).offered;
  return { actions: [...new Set(actions)].sort(), transfer };
}

/** The names of the roles `email` holds, each read from its row's details on the person's "Roles" tab. */
async function rolesHeld(agent: Agent, email: string): Promise<string[]> {
  const held: string[] = [];
  const count = await roleCount(agent, email);
  for (let row = 1; row <= count; row++) {
    await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its "Roles" tab, open role row number {row} of that tab, counting from the top, by clicking the row itself, not its actions menu, and stop when the details of that role assignment are shown; change nothing', { params: { email: unique(email), row: unique(String(row)) } });
    held.push((await agent.extract('the name of the role of the assignment whose details are shown, exactly as written', { schema: z.object({ role: z.string() }) })).role.trim());
  }
  return held;
}

const ENABLE = 'on the Users list now shown, enable this person, {email}, confirm it if asked, and stop when the Users list shows them again';
/** Undo of a disable that went through: the person is enabled again at once. */
async function enableIfOff(agent: Agent, email: string) {
  const row = await userRow(agent, email);
  if (row && row.status !== 'Active') {
    await agent.act(ENABLE, { params: { email: unique(email) } });
    expect(await userRow(agent, email), `${email} is Active again`).toMatchObject({ status: 'Active' });
  }
  return row;
}

/**
 * The admin tries to disable `email`, the Tenant Owner: refused, still Active, and told to transfer the Tenant Owner
 * first (SIT-IAM-16 step 1, the brief's words "transfer" and "owner").
 */
async function expectOwnerGuard(agent: Agent, email: string, who: string) {
  await agent.act(TRY_DISABLE, { params: { email: unique(email) } });
  const told = await readMessage(agent);
  await agent.act(CLOSE);
  expect(await userRow(agent, email), `${who} is the Tenant Owner: not disabled`).toMatchObject({ status: 'Active' });
  expect(told, `the admin is told to transfer the Tenant Owner first (${who})`).toMatch(/transfer/i);
  expect(told, `about the Tenant Owner (${who})`).toMatch(/owner/i);
}

describe('IAM the Tenant Owner\'s handover', { session: IAM_SESSION, agentContext: CONTEXT, retries: 0 }, () => {
  test('the Tenant Owner hands the ownership over with a fresh code, the new owner holds every power without a role, and the former owner keeps only what his roles give and can then be disabled', {
    tags: [ALONE, 'SIT-IAM-16', 'BEH-IAM-04', 'EX-IAM-04.1', 'P0'],
    skip: ownerInboxMissing(),
    timeout: 130 * 60_000, // four full reads of what the console offers (powersShown), page by page
  }, async ({ app, browser, screen, agent }) => {
    const fx: Ctx = { app, browser, screen };
    const pratik = tenantOwnerEmail();
    const ananya = { email: data.address('heir'), last: `heir-${data.id}` };
    const ananyaName = `E2E ${ananya.last}`;
    const control = { email: data.address('owner-roles'), last: `owner-roles-${data.id}` };
    let controlRoles = false; // set once the control is given a role, for the removal
    const bot = data.name('nightly-backup');
    let ananyaOwns = false; // set when a code is accepted on Pratik's transfer, cleared when the ownership is back

    /** `who` signs in, starts a transfer to `to`, and stops on its code step; returns their sign-in code and when the transfer's code was asked for. */
    const startTransfer = async (who: string, to: { name: string; email: string }, firstSearch: string) => {
      await app.clearState();
      const signedInAt = new Date();
      await signIn(fx, who);
      const signInCode = await latestCode(who, signedInAt);
      await expectSignedInAs(agent, who);
      await agent.act(`you are signed in as {me}, the Tenant Owner of this tenant. ${START_TRANSFER}`, { params: { me: unique(who), search: unique(firstSearch) } });
      const offered = await namesShown(agent, OFFERED);
      const askedAt = new Date();
      await agent.act(TO_CODE, { params: { person: unique(to.name), email: unique(to.email) } });
      return { signInCode, offered, askedAt };
    };
    const enterCode = async (code: string) => {
      await agent.act(ENTER_CODE, { params: { code: unique(code) } });
      return agent.extract(CODE_CHECKED, { schema: CHECKED });
    };
    /** Ananya, the Tenant Owner now, starts handing the ownership back to Pratik; returns her sign-in code and the hand-back's code. */
    const startHandBack = async (pratikName: string) => {
      const back = await startTransfer(ananya.email, { name: pratikName, email: pratik }, pratik);
      return { signInCode: back.signInCode, code: await latestCode(ananya.email, back.askedAt) };
    };
    const finish = async (code: string) => {
      expect(await enterCode(code), 'the code sent for the hand-back is accepted').toMatchObject({ accepted: true });
      await agent.act(FINISH);
      ananyaOwns = false;
    };

    // Given: Ananya, invited and signed in once, holding no role
    await openPage(fx, '/');
    const pratikRow = await userRow(agent, pratik);
    expect(pratikRow, 'Pratik, the Tenant Owner, is listed, Active').toMatchObject({ status: 'Active' });
    const pratikName = pratikRow?.name ?? pratik;
    await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(ananya.email) } });
    await app.clearState();
    await signIn(fx, ananya.email);
    await completeWelcome(fx, 'E2E', ananya.last);
    await adminSignIn(fx);
    await openPage(fx, '/');
    expect(await roleCount(agent, ananya.email), 'Ananya holds no role').toBe(0);

    // Given (step 6): Pratik owns the Nightly Backup service account
    await create({ app, browser, screen, agent }, bot, { email: pratik, name: pratikName });

    await thenRemove(async () => {
      // Given: what Pratik's own roles give him, read on the control: a person given exactly his roles, signed in
      const hisRoles = await rolesHeld(agent, pratik);
      await agent.act(INVITE_BY_EMAIL, { params: { emails: unique(control.email) } });
      await app.clearState();
      await signIn(fx, control.email);
      await completeWelcome(fx, 'E2E', control.last);
      await adminSignIn(fx);
      await openPage(fx, '/');
      for (const role of hisRoles) {
        controlRoles = true;
        await agent.act(GIVE_ROLE, { params: { email: unique(control.email), role: unique(role) } });
      }
      expect((await rolesHeld(agent, control.email)).sort(), 'the control holds exactly Pratik\'s roles').toEqual([...hisRoles].sort());
      await app.clearState();
      await signIn(fx, control.email);
      await expectSignedInAs(agent, control.email);
      const hisRolesGive = await powersShown(agent);

      // When (step 4): Pratik starts the transfer; the service account is looked for among the new owners offered
      const first = await startTransfer(pratik, { name: ananyaName, email: ananya.email }, bot);
      // Then (Watch for: "a service account … becomes owner"): it is not offered
      expect(first.offered.filter((option) => option.includes(bot)), 'no service account is offered as the new owner').toEqual([]);
      const codeT = await latestCode(pratik, first.askedAt);
      expect(codeT, 'the transfer gets a code of its own, not the sign-in code').not.toBe(first.signInCode);

      // Then (Watch for: "the transfer works without a fresh code"): a code sent earlier, or a wrong one, does not do it
      for (const [code, which] of [[first.signInCode, 'the sign-in code'], ['000000', 'a wrong code']] as const) {
        const checked = await enterCode(code);
        ananyaOwns ||= checked.accepted;
        expect(checked, `${which} does not transfer the ownership`).toMatchObject({ accepted: false });
      }
      // …the fresh one does
      const done = await enterCode(codeT);
      ananyaOwns ||= done.accepted;
      const codeTUsedAt = Date.now();
      expect(done, 'the code sent for the transfer is accepted').toMatchObject({ accepted: true });
      await agent.act(FINISH);

      // When (BEH-IAM-04 / EX-IAM-04.1): as soon as it can, Pratik starts a second Tier 3 action. The transfer is the only
      // one the brief names, and Pratik owns nothing to transfer now: Ananya hands the ownership straight back with her
      // own fresh code, and Pratik at once starts transferring it to her again
      const back = await startHandBack(pratikName);
      expect(back.code, 'the hand-back gets a code of its own, not Ananya\'s sign-in code').not.toBe(back.signInCode);
      await finish(back.code);
      const second = await startTransfer(pratik, { name: ananyaName, email: ananya.email }, ananya.email);
      console.log(`[tenant owner] Pratik's second transfer reached its code step ${Math.round((second.askedAt.getTime() - codeTUsedAt) / 1000)} s after his first code was used`);
      const codeT2 = await latestCode(pratik, second.askedAt);
      // Then: a new code is asked for, and his first transfer's code, already used, does not work again
      expect(codeT2, 'a new code for his second transfer, not the first one\'s').not.toBe(codeT);
      const reused = await enterCode(codeT);
      ananyaOwns ||= reused.accepted;
      expect(reused, 'his first transfer\'s code does not work again').toMatchObject({ accepted: false });
      // …and the second transfer's own code completes it: Ananya owns the tenant again, for the steps that follow
      const again = await enterCode(codeT2);
      ananyaOwns ||= again.accepted;
      expect(again, 'the code sent for his second transfer is accepted').toMatchObject({ accepted: true });
      await agent.act(FINISH);

      // Then (step 5): Pratik keeps only what his own roles give him: what the control, holding his roles, is offered
      await expectSignedInAs(agent, pratik);
      const pratikNow = await powersShown(agent);
      expect(pratikNow.transfer, 'Pratik is no longer offered the owner\'s transfer').toBe(false);
      expect(pratikNow, 'Pratik is offered only what his roles give: what the control is offered').toEqual(hisRolesGive);

      // Then (step 5): Ananya has every power, without any role
      await app.clearState();
      await signIn(fx, ananya.email);
      await expectSignedInAs(agent, ananya.email);
      const ananyaNow = await powersShown(agent);
      await adminSignIn(fx);
      await openPage(fx, '/');
      const adminHas = (await powersShown(agent)).actions;
      expect(ananyaNow.transfer, 'Ananya is offered the owner\'s transfer').toBe(true);
      expect(adminHas.length, 'the admin\'s powers were read').toBeGreaterThan(0);
      expect(adminHas.filter((power) => !ananyaNow.actions.includes(power)), 'Ananya is offered every power the admin\'s role gives').toEqual([]);
      expect(await roleCount(agent, ananya.email), 'Ananya still holds no role').toBe(0);

      // Then (Watch for: "the tenant is ever without an owner", "a second person becomes owner"): the guard is Ananya's now
      await expectOwnerGuard(agent, ananya.email, 'Ananya');

      // When (step 6): Divya reassigns the Nightly Backup account to Ananya
      await openAccount(agent, bot);
      await agent.act(REASSIGN, { params: { owner: unique(ananyaName) } });
      await openAccount(agent, bot, REOPEN);
      expect((await details(agent)).owner, 'the account is Ananya\'s').toBe(ananyaName);
      expect(await accountRow(agent, bot), 'and listed as hers').toMatchObject({ owner: ananyaName });

      // When / Then (step 7): Divya disables Pratik
      await agent.act(TRY_DISABLE, { params: { email: unique(pratik) } });
      await expectSwitchedOff(agent, pratik, 'Pratik, the owner no longer, is disabled');

      // Undo, then the hand-back: Pratik enabled again, and Ananya hands the ownership back with her own fresh code
      await agent.act(ENABLE, { params: { email: unique(pratik) } });
      expect(await userRow(agent, pratik), 'Pratik is Active again').toMatchObject({ status: 'Active' });
      const last = await startHandBack(pratikName);
      expect(last.code, 'the hand-back gets a code of its own, not Ananya\'s sign-in code').not.toBe(last.signInCode);
      await finish(last.code);

      // Then: the tenant has its owner again: the guard is Pratik's
      await adminSignIn(fx);
      await openPage(fx, '/');
      await expectOwnerGuard(agent, pratik, 'Pratik');
    }, async () => {
      await adminSignIn(fx);
      await openPage(fx, '/');
      const row = await enableIfOff(agent, pratik);
      await enableIfOff(agent, ananya.email);
      if (controlRoles) await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(control.email) } });
      if (ananyaOwns) {
        await finish((await startHandBack(row?.name ?? pratik)).code);
        await adminSignIn(fx);
      }
    });
  });
});

/**
 * SIT-IAM-01 step 2 (CFG-IAM-A, a direct customer): "Pratik … signs in with an email code". Pratik is the tenant's real
 * Tenant Owner, whose inbox the suite must read (skipped otherwise): in a browser with no login he asks for a code on
 * the tenant's own sign-in page (the organisation's sign-in link, sign-in.e2e.ts) and types the one his inbox got.
 * The link in Tenant Management's first email is not here (CLAUSES). Nothing of the tenant changes: not `alone`.
 */
describe('IAM the Tenant Owner signs in', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  test('the Tenant Owner signs in with a code sent to his email', {
    tags: ['SIT-IAM-01', 'P1'],
    skip: ownerInboxMissing(),
    timeout: 5 * 60_000,
  }, async ({ app, agent }) => {
    const pratik = tenantOwnerEmail();
    await app.clearState();
    await app.open('/login');
    const asked = new Date();
    await agent.act(ASK_FOR_CODE, { params: { email: unique(pratik) } });
    await agent.act(TYPE_CODE, { params: { code: unique(await latestCode(pratik, asked)) } });
    await expectSignedInAs(agent, pratik);
  });
});
