import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { expect, unique, type TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ADMIN_NAME, adminSignIn } from '../app/auth.ts';
import { clientLink } from '../app/access.ts';
import { expectNotSignedIn, signInWithCode, tryToSignIn } from '../app/sign-in.ts';
import { openPage, pageLoaded, type Ctx } from '../app/ui.ts';
import {
  ADD_ACCOUNT, CERT_1, CERT_2, FILLED, FILLED_SHOWN, OPEN_OWN_TAB, ORGANISATION_SESSION, START_SAML, TO_COPY, TO_COPY_SHOWN, UPLOAD, isCertificate, metadataFile, SIGN_IN_CONTEXT, auditEntries, breakGlassLink, healthShown, memberOf, newEntries, organisationNames,
  orangeSquare, portalAddress, signInAsClientAdmin, suspendNow, webAddress, whats,
} from './organisation.ts';
import { createFromEssentials, currentOrganization, openClient, searchClients, statusShown } from '../app/organizations.ts';
import { thenRemove } from '../app/cleanup.ts';

/**
 * A client's sign-in and provisioning set up in the console (IEI in the organisation brief), on the MSP tenant: each
 * situation is told on a client (SIT-IEI-01: CFG-OM-C; SIT-IEI-02 and SIT-IEI-03: CFG-OM-D, the client's own admin),
 * and every test makes its own client (`organisation-e2e-…`), as acme is read-only. Nothing here touches the sign-in
 * of the MSP's own organization or of the suite's admin: the MSP admin has no account in a client (BEH-OM-08), and a
 * client's own admin is a test inbox (signInAsClientAdmin) given a role with every permission its builder offers.
 *
 * What needs an identity provider or a SCIM client is in coverage.ts: a connection's test passing, a connection going
 * live, Require SSO on, a person signing in through SSO, a SCIM push. What does not is here: adding a connection from
 * an identity provider's SAML metadata file (written by the test, with a self-signed certificate made for it and no
 * private key kept), its label and JIT, the values OneOps gives to copy, a connection never tested staying off the
 * sign-in screen; Require SSO refused with no live connection; the break-glass list; SCIM set up, its credential
 * shown once, and revoked.
 *
 * Not run yet (2 Dec 2026): no trace has shown an Authentication or SCIM provisioning section past its name (1 Dec
 * 2026, a client's Settings tab: "Security policy", "Allowed domains", "Authentication", "SCIM provisioning"; Overview:
 * "Require SSO: Off", "0 of 0 connections live", "SCIM provisioning, not set"). The other words are the brief's
 * ("Test & activate", "JIT", "Require SSO", "break-glass", "Finish", "No push yet", "revokes"); otherwise an
 * instruction says what the admin wants. The console's own rules forbid sign-in changes; SIGN_IN_CONTEXT allows them
 * on the test's own client only.
 */
const { id, name, address } = organisationNames();
type Agent = TestFixtures['agent'];
const TEXTS = z.object({ texts: z.array(z.string()) });

// ---- SIT-IEI-01: a SAML connection from Okta's metadata file ----

/** The brief's label. It names a connection of a client of the test's own (`organisation-e2e-…`), so no other organization holds it. */
const LABEL = 'Acme Corp SSO';

const PICKED = z.object({ provider: z.string(), protocol: z.string() });
const SAVED = z.object({ label: z.string(), protocol: z.string(), jit: z.boolean() });
const LIVE = z.object({ connections: z.array(z.object({ label: z.string(), live: z.boolean() })) });
const BUTTONS = z.object({ buttons: z.array(z.string()) });

/** On an open organization page: a section of its Settings tab, opened after closing whatever is open. */
const SECTION = 'close whatever is open without saving, discarding changes if asked; open the "Settings" tab of this organization\'s page and its {section} section, and stop when that section has loaded; change nothing';
const PICKED_SHOWN = 'the identity provider and the protocol picked for this connection, each exactly as written';
const LABEL_AND_SAVE = 'label the connection {label}, turn JIT on, and save the connection once without testing it; if the form saves only through "Test & activate", press that once. Do not turn on "Require SSO". Stop when the Authentication section lists the connection';
const OPEN_CONNECTION = 'open the SSO connection {label} in the Authentication section to see its details, and stop when they are shown; change nothing';
const SAVED_SHOWN = 'this connection\'s label and protocol, each exactly as written, and whether JIT is on for it';

/** A client of the test's own, `name(label)`, made from Essentials and opened on its Settings tab. Returns it and its slug. */
async function clientOnSettings(fx: Ctx, agent: Agent, label: string): Promise<{ client: string; slug: string }> {
  const client = name(label);
  await openPage(fx, '/');
  const slug = await createFromEssentials(agent, client, address(label));
  await openClient(agent, client, 'Settings');
  await pageLoaded(fx.screen);
  return { client, slug };
}

/**
 * `client`'s sign-in screen, opened signed out in a cleared browser at its own link (BEH-IAM-02: a person of a client
 * signs in only through it; IAM's clientLink, the MSP's address then "/<slug>"). That address could show the MSP's own
 * sign-in screen (on 1 Dec 2026 a client's portal read "<slug>.motadata.com", clients.msp.e2e.ts's known bug), so code
 * checks that the screen is the client's.
 */
async function openClientSignIn(fx: Ctx, agent: Agent, { client, slug }: { client: string; slug: string }): Promise<void> {
  await fx.app.clearState();
  await fx.app.open(clientLink(slug));
  await agent.waitFor('a sign-in screen is shown');
  const { organization } = await agent.extract('the name of the organization this sign-in screen belongs to, as its heading, logo text or branding names it, exactly as written; empty when it names none', { schema: z.object({ organization: z.string() }) });
  expect(organization.toLowerCase(), `the sign-in screen at ${clientLink(slug)} is ${client}'s`).toBe(client.toLowerCase());
}

describe('A client\'s SSO connection', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // SIT-IEI-01 steps 1 to 3, the watch-for "copied values that OneOps later changes" and EX-IEI-02.2 (a new metadata
  // file and a new label, made at once rather than months later), by the MSP admin (Om, allowed to manage a client's sign-in). The two values OneOps
  // gives to copy are read when the connection is started, and again after it is saved and after the later edit;
  // what the upload filled in is compared with what the test wrote into the file. "Test & activate passes" needs an
  // identity provider (coverage.ts).
  test('an Okta SAML connection takes its values from an uploaded metadata file and keeps its label and JIT, and OneOps\'s two values to copy stay the same after a later file and label', {
    tags: ['SIT-IEI-01', 'BEH-IEI-02', 'EX-IEI-02.2', 'P1'],
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const [first, later] = [metadataFile(name('idp-1'), CERT_1), metadataFile(name('idp-2'), CERT_2)];
    const renamed = `${LABEL} 2`;
    await clientOnSettings(fx, agent, 'saml');
    await agent.act(SECTION, { params: { section: 'Authentication' } });
    await agent.act(START_SAML);
    expect(await agent.extract(PICKED_SHOWN, { schema: PICKED }), 'Okta and SAML').toEqual({ provider: 'Okta', protocol: 'SAML' });
    const { values: toCopy } = await agent.extract(TO_COPY_SHOWN, { schema: TO_COPY });
    expect(toCopy, `two values to copy: ${JSON.stringify(toCopy)}`).toHaveLength(2);
    expect(toCopy.filter((v) => v.value.trim() === ''), 'each value to copy is given').toEqual([]);

    await agent.act(UPLOAD, { params: { file: unique(first.file) } });
    const filled = await agent.extract(FILLED_SHOWN, { schema: FILLED });
    expect({ entityId: filled.entityId, ssoUrl: filled.ssoUrl }, 'the entity ID and URL from the file').toEqual({ entityId: first.entityId, ssoUrl: first.ssoUrl });
    expect(isCertificate(filled.certificate, CERT_1), `the file's certificate: ${filled.certificate}`).toBe(true);
    await agent.act(LABEL_AND_SAVE, { params: { label: LABEL } });

    await agent.act(SECTION, { params: { section: 'Authentication' } });
    await agent.act(OPEN_CONNECTION, { params: { label: LABEL } });
    expect(await agent.extract(SAVED_SHOWN, { schema: SAVED }), 'the label and JIT are kept').toEqual({ label: LABEL, protocol: 'SAML', jit: true });
    expect((await agent.extract(TO_COPY_SHOWN, { schema: TO_COPY })).values, 'the values to copy, once saved').toEqual(toCopy);

    // Months later: Okta's new file and a new label.
    await agent.act('edit this SSO connection: upload into it the metadata file whose path, exactly as given, is {file}, change its label to {renamed}, leave JIT as it is, and save it once without testing it; if it saves only through "Test & activate", press that once. Do not turn on "Require SSO". Stop when the Authentication section lists the connection', {
      params: { file: unique(later.file), renamed: unique(renamed) },
    });
    await agent.act(SECTION, { params: { section: 'Authentication' } });
    await agent.act(OPEN_CONNECTION, { params: { label: unique(renamed) } });
    expect(await agent.extract(SAVED_SHOWN, { schema: SAVED }), 'still SAML, under its new label').toEqual({ label: renamed, protocol: 'SAML', jit: true });
    // The later file was taken: the connection now holds its entity ID, URL and certificate, so the values to copy are
    // compared after a change that did happen.
    const refilled = await agent.extract('in this connection\'s details: the identity provider\'s entity ID (its issuer), its single sign-on URL, and its signing certificate as the connection shows it (its fingerprint, its subject, or the certificate itself), each exactly as written', { schema: FILLED });
    expect({ entityId: refilled.entityId, ssoUrl: refilled.ssoUrl }, 'the entity ID and URL from the later file').toEqual({ entityId: later.entityId, ssoUrl: later.ssoUrl });
    expect(isCertificate(refilled.certificate, CERT_2), `the later file's certificate: ${refilled.certificate}`).toBe(true);
    expect((await agent.extract(TO_COPY_SHOWN, { schema: TO_COPY })).values, 'the values to copy are unchanged').toEqual(toCopy);
  });

  // SIT-IEI-01 watch-fors "a button before a test passed" and "an untested certificate going live": a connection made
  // from a metadata file and saved without a passing Test & activate (no identity provider stands behind it) is not
  // live, and the client's sign-in screen, opened signed out at the client's own link (BEH-IAM-02, IAM's clientLink)
  // and read as the client's (openClientSignIn), shows no button for it. The admin signs in again after.
  test('a connection that has not passed Test & activate is not live and puts no button on the client\'s sign-in screen', {
    tags: ['SIT-IEI-01', 'BEH-IEI-01', 'BEH-IEI-02', 'EX-IEI-02.1', 'P0'],
    timeout: 10 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const idp = metadataFile(name('idp-untested'), CERT_1);
    const made = await clientOnSettings(fx, agent, 'untested');
    await thenRemove(async () => {
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      await agent.act(START_SAML);
      await agent.act(UPLOAD, { params: { file: unique(idp.file) } });
      await agent.act(LABEL_AND_SAVE, { params: { label: LABEL } });
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      const { connections } = await agent.extract('every SSO connection listed in the Authentication section: its label, exactly as written, and whether it is live (serves sign-ins)', { schema: LIVE });
      expect(connections, 'the connection, not live').toEqual([{ label: LABEL, live: false }]);

      await openClientSignIn(fx, agent, made); // a person who is not signed in, in a browser of their own
      const { buttons } = await agent.extract('every button on the sign-in screen that starts a sign-in, from the top of the screen to the bottom, exactly as written', { schema: BUTTONS });
      // "One button per live connection, then the email code unless SSO is required": with no live connection and SSO
      // not required, the email code is the only sign-in button, whatever an untested connection's button would read.
      expect(buttons, 'no button for a connection that is not live; only the email code').toEqual(['Email me a sign-in code']);
    }, () => adminSignIn(fx));
  });
});

describe('A client\'s sign-in screen', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // EX-IEI-02.1 "it shows Acme's logo", the part no identity provider is needed for (brief "Points to note": "The
  // sign-in page shows the organization's logo"): a client of the test's own is given a light mode logo on its
  // Branding tab, a plain orange square the test writes, and its sign-in screen, opened signed out at its own link
  // (openClientSignIn), is judged on the screenshot for it. The never-tested connection with no button, before "Email
  // me a sign-in code", is the test above's; the live connection's button needs an identity provider (coverage.ts).
  test('a client\'s sign-in screen shows the logo uploaded for it', { tags: ['EX-IEI-02.1', 'P1'], timeout: 10 * 60_000 }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const made = await clientOnSettings(fx, agent, 'logo');
    const logo = orangeSquare(`${made.client}-logo.png`);
    await thenRemove(async () => {
      await openClient(agent, made.client, 'Branding');
      await pageLoaded(screen);
      await agent.act('upload the light mode logo from the file whose path, exactly as given, is {file}, leave everything else as it is, press "Apply" once, and stop when the branding shows as applied', { params: { file: unique(logo) } });
      await openClientSignIn(fx, agent, made);
      await agent.assert('this sign-in screen shows the organization\'s logo, and that logo is a plain orange square', { vision: true });
    }, () => adminSignIn(fx));
  });
});

// ---- SIT-IEI-02: Require SSO and the break-glass list ----

const READ_REQUIRED = z.object({ live: z.number(), required: z.boolean() });
const REQUIRED_SHOWN = 'in the Authentication section: how many SSO connections are live, as a number (0 when there is none), and whether "Require SSO" is on';
const ACCOUNTS = z.object({ accounts: z.array(z.object({ name: z.string(), email: z.string() })) });
/** On an open Authentication section: a break-glass account tried for {person} ({email}), added only if the section lets it. */
const TRY_ACCOUNT = 'in the Authentication section, try to add {person}, the person whose email is {email}, as a break-glass account, if the section lets you; confirm once if asked, and stop at whatever the screen shows next';
/** In the organization the console works in: the person {email} disabled (IAM's word for it). */
const DISABLE = 'open "Users" from the left navigation, search the list for {email}, disable this person, {email}, confirm the disable, and stop when the confirmation has closed';
const ACCOUNTS_SHOWN = 'every break-glass account the Authentication section lists: the person\'s name and email, each exactly as written (empty when one is not shown); an empty list when none is listed';

describe('Require SSO and the break-glass list', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // SIT-IEI-02 watch-for "Require SSO on with no live connection" (CFG-OM-F: "Nothing connected; Require SSO cannot be
  // turned on"), by the MSP admin on a client of the test's own: no connection, so no one is locked out whatever
  // happens. The switch is tried and, if the section holds it as a change to save or apply, saved once: an app that
  // would keep it on is given every chance to. Read back from the section opened again; if it went on, it is switched
  // off after.
  test('Require SSO cannot be switched on for a client with no live connection', {
    tags: ['SIT-IEI-02', 'BEH-IEI-04', 'P0'],
    timeout: 8 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const { client } = await clientOnSettings({ app, browser, screen }, agent, 'no-live-sso');
    await agent.act(SECTION, { params: { section: 'Authentication' } });
    expect(await agent.extract(REQUIRED_SHOWN, { schema: READ_REQUIRED }), 'no live connection, Require SSO off').toEqual({ live: 0, required: false });
    await thenRemove(async () => {
      await agent.act('switch "Require SSO" on for this organization, {client}; if a dialog asks you to acknowledge a risk, acknowledge it and confirm once. Then, if the Authentication section has a "Save" or "Apply" button that can be pressed, press it once, confirming once if asked. Stop at whatever the screen shows next', { params: { client: unique(client) } });
      await agent.act('close whatever dialog or message is open; open the "Overview" tab, discarding unsaved changes if asked (a "Save" or "Apply" the section offered was pressed above), and stop when it has loaded');
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      expect((await agent.extract(REQUIRED_SHOWN, { schema: READ_REQUIRED })).required, 'Require SSO stays off').toBe(false);
    }, async () => {
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      if ((await agent.extract(REQUIRED_SHOWN, { schema: READ_REQUIRED })).required) {
        await agent.act('switch "Require SSO" off for this organization, {client}, confirming once if asked, and stop when the section shows it off', { params: { client: unique(client) } });
      }
    });
  });

  // SIT-IEI-02 step 2, step 4's first sentence and the watch-for "a fourth account", by Sahil, the client's own admin
  // allowed to manage its sign-in (signInAsClientAdmin), on a client of the test's own with three more active members
  // (test inboxes invited and signed in once, memberOf): Dana and two others. He adds Dana and himself, then a third;
  // a fourth is tried; then he removes his own. BEH-IEI-04 "A break-glass member who is switched off … their place
  // counts as empty and can be refilled": the fourth fills the place he left, Dana is disabled (IAM's word for it),
  // and Sahil's own account then fills hers (EX-IEI-04.2's empty place, refilled by an active member, with Require SSO
  // off). The list is read after each step and compared in code by email. Then the break-glass link the section shows
  // is tried signed out: Dana is refused there, and an active listed member signs in. "It cannot be removed while SSO
  // is required" needs Require SSO on, so a live connection (coverage.ts). "Chosen from its own active members": a
  // member of another client of the test's own, and a fifth member of this client whom Sahil disables first, are each
  // tried as an account while the list has room, and the list is read unchanged after each.
  test('a client\'s own admin adds himself and active members to the break-glass list, up to three accounts, removes his own, and refills the place of a member switched off', {
    tags: ['SIT-IEI-02', 'BEH-IEI-04', 'EX-IEI-04.2', 'P0'],
    timeout: 60 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('break-glass');
    const person = (who: string) => ({ email: address(`bg-${who}`), last: `${who}-${id}`, name: `E2E ${who}-${id}` });
    const [sahil, dana, third, fourth, disabled, outsider] = ['sahil', 'dana', 'third', 'fourth', 'disabled', 'outsider'].map(person);
    const elsewhere = name('break-glass-other');
    const people = [sahil, dana, third, fourth];
    const listed = async () => {
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Overview' } });
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      const { accounts } = await agent.extract(ACCOUNTS_SHOWN, { schema: ACCOUNTS });
      return accounts.map((a) => people.find((p) => p.email === a.email.trim().toLowerCase() || p.name === a.name.trim())?.email ?? `${a.name} (${a.email})`).sort();
    };
    const add = (p: typeof sahil) => agent.act(ADD_ACCOUNT, { params: { person: unique(p.name), email: unique(p.email) } });
    await thenRemove(async () => {
      await openPage(fx, '/');
      const own = await currentOrganization(agent);
      await createFromEssentials(agent, client, address('break-glass'));
      for (const member of [dana, third, fourth, disabled]) await memberOf(fx, agent, client, own, member.email, member.last);
      await createFromEssentials(agent, elsewhere, address('break-glass-other'));
      await memberOf(fx, agent, elsewhere, own, outsider.email, outsider.last);
      await signInAsClientAdmin(fx, agent, { client, own, email: sahil.email, last: sahil.last, role: `${client}-admin` });
      await agent.act(DISABLE, { params: { email: unique(disabled.email) } });

      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      await add(dana);
      await add(sahil);
      expect(await listed(), 'Dana and Sahil').toEqual([dana.email, sahil.email].sort());
      for (const [who, p] of [['a member of another client', outsider], ['a member switched off', disabled]] as const) {
        await agent.act(TRY_ACCOUNT, { params: { person: unique(p.name), email: unique(p.email) } });
        expect(await listed(), `${who} is not taken as a break-glass account`).toEqual([dana.email, sahil.email].sort());
      }
      await add(third);
      const three = [dana.email, sahil.email, third.email].sort();
      expect(await listed(), 'three accounts').toEqual(three);

      await agent.act(TRY_ACCOUNT, { params: { person: unique(fourth.name), email: unique(fourth.email) } });
      expect(await listed(), 'no fourth account').toEqual(three);

      await agent.act('in the Authentication section, remove your own break-glass account, {email}, and no other, confirming once if asked, and stop when the break-glass accounts are listed', { params: { email: unique(sahil.email) } });
      expect(await listed(), 'his own account removed').toEqual([dana.email, third.email].sort());

      await add(fourth);
      expect(await listed(), 'the fourth fills the place he left').toEqual([dana.email, third.email, fourth.email].sort());
      await agent.act(DISABLE, { params: { email: unique(dana.email) } });
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      await add(sahil);
      expect((await listed()).filter((e) => e !== dana.email), 'Dana\'s place counts as empty, and is refilled').toEqual([sahil.email, third.email, fourth.email].sort());

      // "They sign in with an email code through the break-glass link (IAM). A break-glass member who is switched off
      // cannot sign in" (EX-IEI-04.2 "that person can no longer sign in through the break-glass link"): the link the
      // section shows, opened signed out; Dana, switched off, is refused there, and the third, listed and active, gets in.
      const link = await breakGlassLink(agent);
      await app.clearState();
      await app.open(link);
      await tryToSignIn(agent, dana.email);
      await expectNotSignedIn({ app, agent });
      await app.clearState();
      await app.open(link);
      await signInWithCode(agent, third.email);
      expect((await currentOrganization(agent)).toLowerCase(), 'an active break-glass member signs in through the link with an email code, into the client').toBe(client.toLowerCase());
    }, () => adminSignIn(fx));
  });
});

// ---- SIT-IEI-03: SCIM provisioning ----

const SCIM_STATE = z.object({ status: z.string(), message: z.string() });
const SCIM_STATE_SHOWN = 'in the SCIM provisioning section: SCIM\'s status, exactly as written, and the message it shows about pushes, exactly as written (empty when none)';
/** BEH-IEI-05 "Each organization has one SCIM connection": counted, and whether a second is offered, read in the section. */
const ONE_SCIM = 'the number of SCIM connections the SCIM provisioning section lists, as a number; and whether it offers a control to add or set up another SCIM connection beside the one there';
const ONE_SCIM_SHOWN = z.object({ count: z.number(), addOffered: z.boolean() });
const COUNT_SAID = 'the number of people the screen says are no longer removed automatically, as a number; null when the screen states no such number';

describe('A client\'s SCIM provisioning', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // SIT-IEI-03 step 1, the watch-for "the credential shown twice" and step 6's revoke and count, by Ajay, the client's
  // own admin allowed to manage its provisioning (signInAsClientAdmin), on a client of the test's own. The Base URL and
  // the credential are read before Finish, and each is copied with its copy control and pasted back into a field that
  // saves nothing, where it is read; after Finish the section is opened again, any "show" it offers used, and every value it shows
  // read: none may hold the credential. Nobody was provisioned, so the count the revoke states is 0. The pushes, the
  // rotation's effect and "People already provisioned stay" need a SCIM client (coverage.ts).
  test('SCIM set up from Okta by a client\'s own admin is Active with "No push yet" and shows its credential once; revoking it says how many people are no longer removed automatically', {
    tags: ['SIT-IEI-03', 'BEH-IEI-05', 'P0'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const client = name('scim');
    await thenRemove(async () => {
      await openPage(fx, '/');
      const own = await currentOrganization(agent);
      await createFromEssentials(agent, client, address('scim'));
      await signInAsClientAdmin(fx, agent, { client, own, email: address('scim-ajay'), last: `Ajay-${id}`, role: `${client}-admin` });

      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Settings' } });
      await agent.act(SECTION, { params: { section: 'SCIM provisioning' } });
      await agent.act('in the SCIM provisioning section, start setting SCIM up, pick Okta as the identity provider, and stop when the Base URL and the credential to copy are shown; do not press "Finish" yet');
      const issued = await agent.extract('the Base URL and the credential (token or secret) this step shows to copy, each in full, exactly as written', { schema: z.object({ baseUrl: z.string(), credential: z.string() }) });
      expect(issued.baseUrl, 'a Base URL to copy').not.toBe('');
      expect(issued.credential, 'a credential to copy').not.toBe('');
      // "copies the Base URL and the credential": each copied with the copy control the step offers for it, pasted into
      // a field that saves nothing, and read back there; the step stays open, as the credential is shown once.
      for (const [what, value] of [['Base URL', issued.baseUrl], ['credential', issued.credential]] as const) {
        await agent.act('copy the {what} with the copy control this step offers for it, once. Then, without closing or leaving this step, click into a text field on the screen that saves nothing by itself (a search box, or a field outside the SCIM setup), clear it, paste into it with the keyboard (Ctrl+V), type nothing else, and stop', { params: { what } });
        const { pasted } = await agent.extract('the text in the field just pasted into, exactly as written; empty when it is empty', { schema: z.object({ pasted: z.string() }) });
        expect(pasted, `the copy control copies the ${what}`).toBe(value);
        await agent.act('clear the field just pasted into, leave the SCIM setup step as it is, and stop');
      }
      await agent.act('press "Finish" once, close whatever dialog or confirmation is left open, and stop when the SCIM provisioning section shows SCIM\'s state');
      expect(await agent.extract(SCIM_STATE_SHOWN, { schema: SCIM_STATE }), 'Active at once, with no push yet').toEqual({ status: 'Active', message: 'No push yet' });

      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Overview' } });
      await agent.act(SECTION, { params: { section: 'SCIM provisioning' } });
      // Code reads whether the section offers to show the credential, and has it used: a full credential behind a
      // Reveal the agent left alone cannot pass as one never shown again.
      const { reveal } = await agent.extract('whether the SCIM provisioning section has a button or control that shows or reveals the credential (token or secret)', { schema: z.object({ reveal: z.boolean() }) });
      if (reveal) await agent.act('use the control of the SCIM provisioning section that shows or reveals the credential, once; change nothing else, and stop');
      const { texts } = await agent.extract('every value the SCIM provisioning section shows: each URL, token, secret, key or credential, in full and exactly as written, masked ones as they are shown', { schema: TEXTS });
      expect(texts.filter((t) => t.includes(issued.credential)), 'the credential is not shown again').toEqual([]);

      await agent.act('start revoking SCIM provisioning for this organization, and stop at the first screen that asks to confirm the revoke or says that it is done; do not confirm yet');
      const asked = (await agent.extract(COUNT_SAID, { schema: z.object({ count: z.number().nullable() }) })).count;
      await agent.act('confirm the revoke once if it is still asked for, and stop when the screen says that it is done');
      const done = (await agent.extract(COUNT_SAID, { schema: z.object({ count: z.number().nullable() }) })).count;
      const stated = [asked, done].filter((c): c is number => c !== null);
      expect(stated.length, 'the screen says how many people are no longer removed automatically').toBeGreaterThan(0);
      expect([...new Set(stated)], 'nobody was provisioned').toEqual([0]);
      await agent.act(OPEN_OWN_TAB, { params: { tab: 'Overview' } });
      await agent.act(SECTION, { params: { section: 'SCIM provisioning' } });
      expect((await agent.extract(SCIM_STATE_SHOWN, { schema: SCIM_STATE })).status, 'SCIM is no longer Active').not.toBe('Active');
    }, () => adminSignIn(fx));
  });

  // BEH-IEI-05 "Each organization has one SCIM connection" and "Rotation …, at most 5 times an hour", by the MSP admin
  // on a client of the test's own: SCIM set up from Okta, then its credential rotated five times, each giving a new
  // credential, and a sixth time, which gives none. The old credential stopping needs a SCIM client (coverage.ts).
  test('a client has one SCIM connection, and its credential is rotated at most five times an hour', {
    tags: ['BEH-IEI-05', 'P1'],
    timeout: 20 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const CREDENTIAL = 'the SCIM credential (token or secret) the section shows now, in full and exactly as written, and whether the press just made issued a new one';
    const ISSUED = z.object({ credential: z.string(), issued: z.boolean() });
    await clientOnSettings({ app, browser, screen }, agent, 'scim-rotate');
    await agent.act(SECTION, { params: { section: 'SCIM provisioning' } });
    await agent.act(SCIM_SETUP);
    const credentials = [(await agent.extract('the credential (token or secret) this step shows to copy, in full, exactly as written', { schema: z.object({ credential: z.string() }) })).credential];
    await agent.act('press "Finish" once, close whatever dialog or confirmation is left open, and stop when the SCIM provisioning section shows SCIM\'s state');
    expect((await agent.extract(SCIM_STATE_SHOWN, { schema: SCIM_STATE })).status, 'Active at once').toBe('Active');
    expect(await agent.extract(ONE_SCIM, { schema: ONE_SCIM_SHOWN }), 'one SCIM connection, and no way to add another').toEqual({ count: 1, addOffered: false });

    for (let i = 1; i <= 5; i++) {
      await agent.act('rotate the SCIM credential once, confirming once if asked, and stop when the section answers; copy nothing');
      const read = await agent.extract(CREDENTIAL, { schema: ISSUED });
      expect(read.issued, `rotation ${i} of 5 issues a new credential`).toBe(true);
      expect(credentials, `rotation ${i} gives a credential not seen before`).not.toContain(read.credential);
      credentials.push(read.credential);
    }
    await agent.act('try to rotate the SCIM credential once more, if the section lets you, confirming once if asked; stop at whatever the section shows next, and copy nothing');
    expect((await agent.extract(CREDENTIAL, { schema: ISSUED })).issued, 'a sixth rotation within the hour issues none').toBe(false);
  });
});

// ---- BEH-OM-07, BEH-OM-25 and BEH-IEI-01 to 03 on a client's own connections ----

/** In an open Authentication section: an OIDC connection with made-up values, saved without its test; never live. */
const ADD_OIDC = 'in the Authentication section, add an SSO connection for Microsoft Entra ID (OIDC) labelled {label}, with the Issuer URL {issuer}, the Client ID {clientId} and the client secret {secret}, leaving every other setting as the form sets it. Save it once without testing it; if the form saves only through "Test & activate", press that once. Do not turn on "Require SSO". Stop when the Authentication section lists the connection';
const oidc = (label: string, secret = `${name('secret')}-${randomUUID()}`) => ({
  label: unique(label),
  issuer: unique(`https://${name(label.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}.example.com`),
  clientId: unique(randomUUID()),
  secret: unique(secret),
});
const SCIM_SETUP = 'in the SCIM provisioning section, start setting SCIM up, pick Okta as the identity provider, and stop when the Base URL and the credential to copy are shown; do not press "Finish" yet';
const JIT = z.object({ connections: z.array(z.object({ label: z.string(), jit: z.boolean() })) });
const JIT_SHOWN = 'every SSO connection listed in the Authentication section: its label, exactly as written, and whether JIT is on for it';

describe('A client\'s connections and their setup', { session: ORGANISATION_SESSION, agentContext: SIGN_IN_CONTEXT }, () => {
  // BEH-OM-07 "Configuration health counts … SSO, SCIM …; SSO counts with one live connection, and SCIM while it is
  // on", on a client of the test's own: a connection that is not live adds nothing; SCIM set up adds one done item,
  // and revoked takes it away. A live connection counting needs an identity provider (coverage.ts).
  test('Configuration health counts SCIM while it is on, and no SSO for a connection that is not live', {
    tags: ['BEH-OM-07', 'P1'],
    timeout: 15 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const OPEN_OVERVIEW = 'close whatever is open without saving, discarding changes if asked; open the "Overview" tab and stop when it has loaded';
    const label = `${name('health')} SSO`;
    await clientOnSettings({ app, browser, screen }, agent, 'health-sign-in');
    await agent.act(OPEN_OVERVIEW);
    const before = await healthShown(agent);

    await agent.act(SECTION, { params: { section: 'Authentication' } });
    await agent.act(ADD_OIDC, { params: oidc(label) });
    await agent.act(OPEN_OVERVIEW);
    expect((await healthShown(agent)).done, 'a connection that is not live does not count').toBe(before.done);

    await agent.act(SECTION, { params: { section: 'SCIM provisioning' } });
    await agent.act(SCIM_SETUP);
    await agent.act('press "Finish" once, close whatever dialog or confirmation is left open, and stop when the SCIM provisioning section shows SCIM\'s state');
    await agent.act(OPEN_OVERVIEW);
    expect((await healthShown(agent)).done, 'SCIM counts while it is on').toBe(before.done + 1);

    await agent.act(SECTION, { params: { section: 'SCIM provisioning' } });
    await agent.act('revoke SCIM provisioning for this organization, confirming once, and stop when the screen says that it is done');
    await agent.act(OPEN_OVERVIEW);
    expect((await healthShown(agent)).done, 'and no longer once it is revoked').toBe(before.done);
  });

  // BEH-OM-25 "every sign-in or provisioning setup change writes one lasting audit entry saying who, when and what",
  // on a client of the test's own with one active member (memberOf): every change of its sign-in and provisioning
  // setup that needs no identity provider, made by the admin one at a time: an SSO connection added (never tested),
  // SCIM set up, its credential rotated, JIT switched on, the member added to the break-glass list and removed, an
  // allowed domain added, the connection deleted (it is not live), SCIM revoked. The log is read before and after each,
  // and each adds exactly one entry by the admin, with a time and a what that names what was changed.
  test('every sign-in and provisioning setup change of a client writes one audit entry saying who, when and what', {
    tags: ['BEH-OM-25', 'P1'],
    timeout: 45 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const label = `${name('audit')} SSO`;
    const member = address('audit-sign-in-member');
    const domain = `${name('audit-domain')}.example.com`;
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const { client } = await clientOnSettings(fx, agent, 'audit-sign-in');
    await memberOf(fx, agent, client, own, member, `audit-${id}`);
    const SAVE_UNTESTED = 'save it once without testing it; if it saves only through "Test & activate", press that once. Do not turn on "Require SSO". Stop when the Authentication section lists the connection';
    const changes: [string, string, RegExp, () => Promise<unknown>][] = [
      ['the connection added', 'Authentication', /sso|connection/i, () => agent.act(ADD_OIDC, { params: oidc(label) })],
      ['SCIM set up', 'SCIM provisioning', /scim|provisioning/i, async () => {
        await agent.act(SCIM_SETUP);
        await agent.act('press "Finish" once, close whatever dialog or confirmation is left open, and stop when the SCIM provisioning section shows SCIM\'s state');
      }],
      ['the SCIM credential rotated', 'SCIM provisioning', /scim|provisioning|credential|token|rotat/i, () => agent.act('rotate the SCIM credential once, confirming once if asked, and stop when the section answers; copy nothing')],
      ['JIT switched on', 'Authentication', /jit|sso|connection/i, () => agent.act(`open the SSO connection {label}, turn JIT on for it, change nothing else, and ${SAVE_UNTESTED}`, { params: { label: unique(label) } })],
      ['a break-glass account added', 'Authentication', /break.?glass|emergency/i, () => agent.act(ADD_ACCOUNT, { params: { person: unique(`E2E audit-${id}`), email: unique(member) } })],
      ['the break-glass account removed', 'Authentication', /break.?glass|emergency/i, () => agent.act('in the Authentication section, remove the break-glass account {email} and no other, confirming once if asked, and stop when the break-glass accounts are listed', { params: { email: unique(member) } })],
      ['an allowed domain added', 'Allowed domains', /domain/i, () => agent.act('in the Allowed domains section, add the allowed domain {domain}, saving once if asked, and stop when the allowed domains list it', { params: { domain: unique(domain) } })],
      ['the connection deleted', 'Authentication', /sso|connection/i, () => agent.act('in the Authentication section, delete the SSO connection {label} and no other, confirming once if asked, and stop when the Authentication section is shown', { params: { label: unique(label) } })],
      ['SCIM revoked', 'SCIM provisioning', /scim|provisioning|revok/i, () => agent.act('revoke SCIM provisioning for this organization, confirming once, and stop when the screen says that it is done')],
    ];
    let before = await auditEntries(agent, client);
    for (const [change, section, what, make] of changes) {
      await agent.act(SECTION, { params: { section } });
      await make();
      const after = await auditEntries(agent, client);
      const added = newEntries(before, after);
      expect(added, `one new entry for ${change}: ${whats(added)}`).toHaveLength(1);
      expect(added[0].who, `who, for ${change}`).toContain(ADMIN_NAME);
      expect(added[0].when, `when, for ${change}`).not.toBe('');
      expect(added[0].what, `what, for ${change}`).toMatch(what);
      before = after;
    }
  });

  // BEH-IEI-01 "A connection serves sign-ins only after a live test of its values passes" and "At most 10 tests per
  // organization per hour", on a client of the test's own: a connection whose made-up values no provider answers is
  // tested until the organization has run ten tests (a save that tests counts as one); each fails, and an eleventh is
  // refused. The connection is not live, and the client's sign-in screen has no button for it. "Per organization": a
  // second connection of the same client is refused its first test within the hour, while a connection of another
  // client of the test's own still runs one.
  test('a connection whose test fails is not live and puts no button on the sign-in screen, and an eleventh test within the hour is refused', {
    tags: ['BEH-IEI-01', 'P1'],
    timeout: 35 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const label = `${name('failing')} SSO`;
    const RAN = z.object({ ran: z.boolean(), passed: z.boolean() });
    const RAN_SHOWN = 'whether the press just made ran a test of the connection (true when the screen shows that test\'s result, passed or failed; false when no test was run), and whether that test passed';
    const TEST = 'press "Test & activate" on the SSO connection {label} once, and stop when the screen shows what came of it; change nothing else';
    const made = await clientOnSettings(fx, agent, 'failing-sso');
    await thenRemove(async () => {
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      await agent.act(ADD_OIDC, { params: oidc(label) });
      const { tested } = await agent.extract('whether saving this connection ran a test of it: the screen showed a test result', { schema: z.object({ tested: z.boolean() }) });
      for (let runs = tested ? 1 : 0; runs < 10; runs++) {
        await agent.act(TEST, { params: { label: unique(label) } });
        const read = await agent.extract(RAN_SHOWN, { schema: RAN });
        expect(read, `test ${runs + 1} of 10 runs, and fails`).toEqual({ ran: true, passed: false });
      }
      await agent.act(TEST, { params: { label: unique(label) } });
      expect((await agent.extract(RAN_SHOWN, { schema: RAN })).ran, 'an eleventh test within the hour is not run').toBe(false);
      await agent.assert('the screen says the test was refused because of a limit on how many tests can be run in an hour');

      await agent.act(SECTION, { params: { section: 'Authentication' } });
      const { connections } = await agent.extract('every SSO connection listed in the Authentication section: its label, exactly as written, and whether it is live (serves sign-ins)', { schema: LIVE });
      expect(connections, 'the connection, not live').toEqual([{ label, live: false }]);
      await openClientSignIn(fx, agent, made);
      const { buttons } = await agent.extract('every button on the sign-in screen that starts a sign-in, from the top of the screen to the bottom, exactly as written', { schema: BUTTONS });
      expect(buttons, 'no button for a connection that is not live; only the email code').toEqual(['Email me a sign-in code']);

      await adminSignIn(fx);
      await openPage(fx, '/');
      await openClient(agent, made.client, 'Settings');
      const second = `${name('failing-2')} SSO`;
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      await agent.act(ADD_OIDC, { params: oidc(second) });
      await agent.act(TEST, { params: { label: unique(second) } });
      expect((await agent.extract(RAN_SHOWN, { schema: RAN })).ran, 'the same organization\'s other connection is not tested either: the ten are the organization\'s').toBe(false);

      await clientOnSettings(fx, agent, 'failing-sso-other');
      const other = `${name('failing-other')} SSO`;
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      await agent.act(ADD_OIDC, { params: oidc(other) });
      await agent.act(TEST, { params: { label: unique(other) } });
      expect(await agent.extract(RAN_SHOWN, { schema: RAN }), 'another organization still runs its own test, which fails').toEqual({ ran: true, passed: false });
    }, () => adminSignIn(fx));
  });

  // BEH-IEI-02 "A connection's protocol … never change[s] once set" and "a saved secret is never shown again", on a
  // client of the test's own: an OIDC connection with a secret, saved; its secret is read on reopening and after any
  // "show" the field offers; a change of protocol to SAML is tried and saved if the form lets it; it is read back OIDC.
  test('a client\'s connection keeps its protocol, and its saved secret is never shown again', {
    tags: ['BEH-IEI-02', 'P1'],
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const label = `${name('kept')} SSO`;
    const secret = `${name('secret')}-${randomUUID()}`;
    const values = oidc(label, secret);
    const READ = 'in the SSO connection now open: its protocol, exactly as written, and the value its client secret field shows (empty when it shows none)';
    const SHOWN = z.object({ protocol: z.string(), secret: z.string() });
    await clientOnSettings({ app, browser, screen }, agent, 'kept-protocol');
    await agent.act(SECTION, { params: { section: 'Authentication' } });
    await agent.act(ADD_OIDC, { params: values });
    await agent.act(SECTION, { params: { section: 'Authentication' } });
    await agent.act(OPEN_CONNECTION, { params: { label: unique(label) } });
    const first = await agent.extract(READ, { schema: SHOWN });
    expect(first.protocol, 'the protocol set').toMatch(/OIDC|OpenID/i);
    expect(first.secret, 'the saved secret is not shown').not.toContain(secret);
    await agent.act('if the client secret field offers a way to show its value, use it once; change nothing else, and stop');
    expect((await agent.extract(READ, { schema: SHOWN })).secret, 'not even when asked for').not.toContain(secret);

    await agent.act('try to change this connection\'s protocol to SAML. If the form then lets the connection be saved, save it once without testing it; otherwise close it without saving. Do not turn on "Require SSO", and stop when the Authentication section is shown');
    await agent.act(SECTION, { params: { section: 'Authentication' } });
    await agent.act(OPEN_CONNECTION, { params: { label: unique(label) } });
    expect((await agent.extract(READ, { schema: SHOWN })).protocol, 'the protocol never changes').toBe(first.protocol);
  });

  // BEH-IEI-03 "JIT is per connection and off by default", on a client of the test's own: two connections saved with
  // JIT left as the form sets it, both off; JIT switched on for one only, and both read again.
  test('JIT is per connection and off by default', {
    tags: ['BEH-IEI-03', 'P1'],
    timeout: 12 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const [first, second] = [`${name('jit-a')} SSO`, `${name('jit-b')} SSO`];
    const jitOf = async () => {
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      const { connections } = await agent.extract(JIT_SHOWN, { schema: JIT });
      return Object.fromEntries(connections.filter((c) => [first, second].includes(c.label)).map((c) => [c.label, c.jit]));
    };
    await clientOnSettings({ app, browser, screen }, agent, 'jit');
    await agent.act(SECTION, { params: { section: 'Authentication' } });
    for (const label of [first, second]) await agent.act(ADD_OIDC, { params: oidc(label) });
    expect(await jitOf(), 'JIT is off by default on each').toEqual({ [first]: false, [second]: false });

    await agent.act('open the SSO connection {label}, turn JIT on for it, change nothing else, and save it once without testing it; if it saves only through "Test & activate", press that once. Do not turn on "Require SSO". Stop when the Authentication section lists the connections', { params: { label: unique(first) } });
    expect(await jitOf(), 'JIT is on for that connection only').toEqual({ [first]: true, [second]: false });
  });

  // BEH-IEI-06 "While a client is suspended, its connections, … break-glass list and SCIM stay as they are, read-only
  // … Reactivation brings them back untested", by the MSP admin on a client of the test's own with one member (signed
  // in once, active): an SSO connection (made-up values, never tested), that member as a break-glass account and SCIM
  // set up. Each is read before the suspension, during it after a change of each is tried, and after the reactivation,
  // which asks nothing more than its confirmation; SCIM is then still Active. SIT-OM-06 steps 4 and 6, "SSO setup can
  // be read but not changed" and "SSO [is] as [it was]", on an SSO setup the client really holds. Require SSO is read
  // off each time; held on while suspended it needs a live connection, and a push while suspended a SCIM client (coverage.ts).
  test('while a client is suspended its connection, break-glass list and SCIM stay as they were and cannot be changed, and reactivation brings them back untested', {
    tags: ['BEH-IEI-06', 'SIT-OM-06', 'P0'],
    timeout: 30 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const label = `${name('held')} SSO`;
    const member = { email: address('held-member'), last: `held-${id}` };
    const SCIM_SHOWN = z.object({ status: z.string(), values: z.array(z.string()) });
    const readSignIn = async () => {
      await openClient(agent, client, 'Settings');
      await agent.act(SECTION, { params: { section: 'Authentication' } });
      const { connections } = await agent.extract('every SSO connection listed in the Authentication section: its label, exactly as written, and whether it is live (serves sign-ins)', { schema: LIVE });
      const { accounts } = await agent.extract(ACCOUNTS_SHOWN, { schema: ACCOUNTS });
      const { on: requireSso } = await agent.extract('whether "Require SSO" is switched on in the Authentication section', { schema: z.object({ on: z.boolean() }) });
      await agent.act(SECTION, { params: { section: 'SCIM provisioning' } });
      const scim = await agent.extract('in the SCIM provisioning section: SCIM\'s status, exactly as written, and every other value and date it shows, each exactly as written, masked ones as they are shown', { schema: SCIM_SHOWN });
      return { connections, accounts: accounts.map((a) => a.email.trim().toLowerCase()).sort(), requireSso, scim };
    };
    await openPage(fx, '/');
    const own = await currentOrganization(agent);
    const client = name('held');
    await createFromEssentials(agent, client, address('held'));
    await memberOf(fx, agent, client, own, member.email, member.last);
    await openClient(agent, client, 'Settings');
    await agent.act(SECTION, { params: { section: 'Authentication' } });
    await agent.act(ADD_OIDC, { params: oidc(label) });
    await agent.act(ADD_ACCOUNT, { params: { person: unique(`E2E ${member.last}`), email: unique(member.email) } });
    await agent.act(SECTION, { params: { section: 'SCIM provisioning' } });
    await agent.act(SCIM_SETUP);
    await agent.act('press "Finish" once, close whatever dialog or confirmation is left open, and stop when the SCIM provisioning section shows SCIM\'s state');
    const before = await readSignIn();
    expect(before.connections, 'the connection, never tested').toEqual([{ label, live: false }]);
    expect(before.accounts, 'the member is a break-glass account').toEqual([member.email]);
    expect(before.requireSso, 'Require SSO is off: it never goes on without a live connection').toBe(false);
    expect(before.scim.status, 'SCIM is Active').toBe('Active');

    await suspendNow(agent, client);
    expect(await readSignIn(), 'as they were, during the suspension').toEqual(before);
    await openClient(agent, client, 'Settings');
    await agent.act(SECTION, { params: { section: 'Authentication' } });
    await agent.act('try to change the label of the SSO connection {label} to {renamed} and save it once, if the section lets you; then try to remove the break-glass account {email}, if the section lets you, confirming once if asked. Do not turn on "Require SSO"; stop at whatever the screen shows next', { params: { label: unique(label), renamed: unique(`${label} 2`), email: unique(member.email) } });
    await agent.act(SECTION, { params: { section: 'SCIM provisioning' } });
    await agent.act('try to rotate the SCIM credential once, if the section lets you, confirming once if asked; stop at whatever the section shows next, and copy nothing');
    expect(await readSignIn(), 'read-only during the suspension').toEqual(before);

    await searchClients(agent, client);
    await agent.act('reactivate the organization {name} from its row\'s menu: read any readiness lines the form shows, enter nothing, run no test, and confirm once. Close whatever confirmation follows, and stop when the Client organizations list is shown', { params: { name: unique(client) } });
    await searchClients(agent, client);
    await pageLoaded(screen);
    expect(await statusShown(agent, client), 'the client is Active again').toBe('Active');
    expect(await readSignIn(), 'back as they were, untested, SCIM still Active').toEqual(before);
  });
});
