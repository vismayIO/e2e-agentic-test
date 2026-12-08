import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { ADMIN_SESSION } from '../app/auth.ts';
import { openPage, pageLoaded } from '../app/ui.ts';
import { ORGANISATION_CONTEXT } from './organisation.ts';

/**
 * Brief BEH-IEI-02, the part that can be read without changing anything, on every tenant: "The sign-in screen shows
 * one labelled button per live connection, then "Email me a sign-in code" unless SSO is required." The tenant's own
 * organization is read (its live connections, and whether it requires SSO), then the sign-in screen is opened in this
 * test's browser with its state cleared, as tests/iam/sign-in.e2e.ts does for another person: the saved login of the
 * run is not signed out. Nothing is changed on the organization the suite signs in to (Require SSO is never turned on there).
 * The button label "Continue with …" is the brief's ("Continue with Acme Corp SSO").
 */
const READ = z.object({ live: z.array(z.string()), required: z.boolean() });
const BUTTONS = z.object({ buttons: z.array(z.string()) });
const EMAIL_CODE = 'Email me a sign-in code';

describe('Sign-in screen', { session: ADMIN_SESSION, agentContext: ORGANISATION_CONTEXT }, () => {
  // "labelled": each connection's button carries its label, as the brief's "Continue with Acme Corp SSO" for the
  // connection labelled "Acme Corp SSO". The organization's live connections and Require SSO are read, and what the
  // screen must show follows from them in code.
  test('the sign-in screen shows one button per live connection, then "Email me a sign-in code"', { tags: ['BEH-IEI-02', 'P1'], timeout: 5 * 60_000 }, async ({ app, browser, screen, agent }) => {
    await openPage({ app, browser, screen }, '/');
    await agent.act('open "My Organization" from the left navigation, open its "Settings" tab and then its "Authentication" section, and stop when that section has loaded; change nothing');
    await pageLoaded(screen);
    const { live, required } = await agent.extract('in the Authentication section: the label of every SSO connection that is live, each exactly as written (an empty list when none is), and whether "Require SSO" is on', { schema: READ });

    await app.clearState(); // a person who is not signed in, in a browser of their own
    await app.open('/login');
    await agent.waitFor('the sign-in screen is shown');
    const { buttons } = await agent.extract('every button on the sign-in screen that starts a sign-in, from the top of the screen to the bottom, exactly as written', { schema: BUTTONS });
    // The brief orders the email code after the connections, and gives no order among the connections.
    if (required) expect(buttons, 'SSO is required: no email code').not.toContain(EMAIL_CODE);
    else expect(buttons.at(-1), 'the email code comes last').toBe(EMAIL_CODE);
    const sso = required ? buttons : buttons.slice(0, -1);
    expect([...sso].sort(), 'one labelled button per live connection').toEqual(live.map((label) => `Continue with ${label}`).sort());
  });
});
