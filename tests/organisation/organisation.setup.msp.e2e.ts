import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, rememberAdmin } from '../app/auth.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { DATA_FILE, ORGANISATION_CONTEXT, ORGANISATION_SESSION, type SharedClient, organisationNames } from './organisation.ts';
import { createFromEssentials } from '../app/organizations.ts';

/**
 * Organisation setup on the MSP tenant, once per run. It makes a client organization, which only an MSP holds, so
 * its session is used by the MSP's tests only; the tests of every tenant and the direct customer's run on the kit's
 * light `admin` session.
 *   1. admin login (the kit): the saved login if it works, otherwise one OTP
 *   2. removal of old `organisation-e2e-` data: none yet, it waits for tests/app/cleanup-organisation.ts (`sweepOrganisation`)
 *   3. one client organization shared by the tests that read or edit it, made from Essentials alone
 *   4. session save: every MSP organisation test reuses it
 *
 * Names are made in this file's scope: a retry imports the file again and makes a new client.
 */
const { name, address } = organisationNames();
const client = { name: name('shared'), contact: address('contact') };

test.setup('sign in as the admin and create the shared client organization', {
  sessions: [ORGANISATION_SESSION],
  timeout: 10 * 60_000,
  agentContext: ORGANISATION_CONTEXT,
}, async ({ app, browser, screen, session, agent }) => {
  const fx = { app, browser, screen };
  console.log(`[organisation setup] admin login: ${(await adminSignIn(fx)) === 'reused' ? 'saved login reused, no OTP' : 'new OTP login'}`);

  // The client: Essentials only (name, contact email, the slug as it fills in), the brief's "Skip setup & create".
  await openPage(fx, '/');
  const slug = await createFromEssentials(agent, client.name, client.contact);
  await pageLoaded(screen);
  expect(await namesShown(agent, 'every organization name in the Client organizations table'), 'the shared client is listed').toContain(client.name);

  mkdirSync(dirname(DATA_FILE), { recursive: true });
  writeFileSync(DATA_FILE, JSON.stringify({ ...client, slug } satisfies SharedClient, null, 2));
  await rememberAdmin(fx);
  await session.save(ORGANISATION_SESSION);
});
