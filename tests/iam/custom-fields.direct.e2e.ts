import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { adminSignIn, signIn } from '../app/auth.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { thenRemove } from '../app/cleanup.ts';
import { IAM_CONTEXT, IAM_SESSION, iamNames, poolUser } from './iam.ts';
import { CREATE_FIELDS_ROLE, DESCRIPTION, GIVE_ROLE_UNTIL, REVOKE_ALL_ROLES, roleCount } from './roles.ts';
import { LEAVE } from '../app/access.ts';
import { defineWithFreeText, freeTextShown } from './imports.ts';

/**
 * User fields on a direct customer, the one organisation a field reaches there. The MSP's, made for its clients, are in
 * custom-fields.msp.e2e.ts.
 * Brief: BEH-IAM-27: "Text an admin writes into a field definition always shows as plain text, never as markup, in every
 * organisation it reaches."
 *
 * The field is defined by 'fields-markup', given until tomorrow a role with the permission to manage user fields (the
 * brief's `user_attribute.manage`, roles.ts CREATE_FIELDS_ROLE), with the words of lifecycle.direct.e2e.ts's field test
 * ("User attributes", 1 Dec 2026). Every other input of its form into which an admin types words (a description, help
 * text …; which ones has not been seen in a trace, so they are read from the form) gets the same markup, and is read
 * back on the field's page. It is optional, so that no person signing in during the run is asked for it. The
 * field and the role row are removed at the end, whatever the checks found. retries 0: names are new on a retry.
 */
const data = iamNames();

/** The brief's own markup (EX-IAM-27.1). */
const MARKUP = '<img src=x onerror=alert(1)>';
/** What markup that ran would leave on the screen: an image (a broken one: its source is "x"), or an alert or dialog. */
const NOTHING_RAN = 'whether the screen now shows an image or a broken-image icon where a field\'s name is written, or an alert, a dialog or a popup message that nothing here asked for';
const RAN = z.object({ ran: z.boolean() });

describe('IAM user fields of a direct customer', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  test('a field label written as markup shows as those exact characters, on the list and on a person', {
    tags: ['BEH-IAM-27', 'P0'],
    retries: 0,
    timeout: 18 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const definer = poolUser('fields-markup');
    const person = poolUser('shared'); // read only: whose profile shows the field
    const role = data.name('fields-markup-role');
    const field = `${data.name('markup')} ${MARKUP}`;
    const text = `${data.name('markup-text')} ${MARKUP}`; // the definition's other free text, if its form has any
    const asDefiner = 'you are signed in as {email}. ' + LEAVE;
    const ours = (names: string[]) => names.filter((name) => name.startsWith(data.name('markup')));
    await openPage(fx, '/');
    await agent.act(CREATE_FIELDS_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await thenRemove(async () => {
      await agent.act(GIVE_ROLE_UNTIL, { params: { email: unique(definer.email), role: unique(role), date: unique(shortDate(daysFromNow(1))) } });
      await app.clearState();
      await signIn(fx, definer.email);
      const inputs = await defineWithFreeText(agent, asDefiner + 'open "User attributes" from the left navigation and start defining one text field named {field}, exactly as given: optional, and filled in by admins only (people may not edit it). Do not save yet: stop with its form filled in and open', {
        email: unique(definer.email), field: unique(field),
      }, text);
      // Then, where it was made: every other text written into the definition shows as those exact characters
      const { texts: written, ran: ranOnField } = await freeTextShown(agent, field, data.name('markup-text'));
      expect({ written, ran: ranOnField }, `the other texts of the definition (${inputs.join(', ') || 'none in the form'}), character for character, and nothing ran`).toEqual({ written: inputs.map(() => text), ran: false });

      // Then, for the admin: the label on the list and on a person's profile is those exact characters, and nothing ran
      await adminSignIn(fx);
      await agent.act(LEAVE + 'open "User attributes" from the left navigation and stop when its list has loaded; change nothing');
      const listed = ours(await namesShown(agent, 'the name of every field the User attributes list now shown lists, each exactly as written, character for character'));
      const ranOnList = (await agent.extract(NOTHING_RAN, { schema: RAN })).ran;
      await agent.act(LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email, and stop when the profile is shown with their details; change nothing', { params: { email: unique(person.email) } });
      const onPerson = ours(await namesShown(agent, 'the name of every user field (custom field) the details now shown have for this person, each exactly as written, character for character'));
      const ranOnPerson = (await agent.extract(NOTHING_RAN, { schema: RAN })).ran;
      expect({ listed, onPerson, ran: ranOnList || ranOnPerson }, 'the label, character for character, and nothing ran').toEqual({ listed: [field], onPerson: [field], ran: false });
    }, async () => {
      await app.clearState();
      await signIn(fx, definer.email);
      await agent.act(asDefiner + 'open "User attributes" from the left navigation; delete the field {field} if it is listed, and no other, confirming once and typing the word a dialog asks for if it asks for one; stop when the list of fields is shown', { params: { email: unique(definer.email), field: unique(field) } });
      await adminSignIn(fx);
      await agent.act(REVOKE_ALL_ROLES, { params: { email: unique(definer.email) } });
      expect(await roleCount(agent, definer.email), 'the definer holds no role any more').toBe(0);
    });
  });
});
