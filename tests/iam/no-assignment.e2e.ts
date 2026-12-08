import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { namesShown } from '../app/agent.ts';
import { signIn } from '../app/auth.ts';
import { IAM_CONTEXT, IAM_SESSION, poolUser } from './iam.ts';

/**
 * A person with no assignment.
 * Brief: BEH-IAM-17 ("a person with no assignment can do only what everyone in the organisation can").
 * What everyone may do is not listed in the brief; what needs a permission is: inviting people (SIT-IAM-01, below), and
 * building roles, access profiles and service accounts ("An admin with the permission to …", "Words used here").
 *
 * Inviting and managing people is not something everyone may do: SIT-IAM-01 has the Tenant Owner give Ananya
 * "a role that lets her invite and manage people" before she invites anyone. So a person with no assignment
 * must find no way to invite people. 'no-access' holds no access profile and no role and is in no team: the
 * setup invites it and signs it in, and gives it nothing.
 *
 * On 27 Nov 2026 a pool user with no access profile ('own-sessions') saw "Account" / "My sessions" in the
 * navigation and "Organizations could not be listed" on the first page.
 * Changes nothing: the person only looks.
 */
const ACCOUNT = z.object({ email: z.string() });

/**
 * What a person needs a permission for, page by page: the page's address (those the kit's cleanup opens) and the button
 * that creates there, in the console's words (Users: "Invite users", 1 Dec 2026; the others: the create forms of
 * access*.e2e.ts and service-accounts*.e2e.ts). The label is only the instruction's example: every control of the page
 * that would create, invite, import or add something and can be pressed is read, whatever it is called or wherever it
 * sits (a menu included), and code expects none. Each page is opened by its address, whether the navigation offers it or
 * not: an app that hides a page from the menu but serves it by address must not pass. "Access profiles" is the MSP's
 * only; on a direct customer its address shows no way to create one either, which is what the brief asks there too.
 */
const CREATES = [
  { route: '/roles', button: 'Create role' },
  { route: '/service-accounts', button: 'Create service account' },
  { route: '/access-profiles', button: 'Create access profile' },
  { route: '/users', button: 'Invite users' },
] as const;

describe('IAM no assignment', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // Time limit: a sign-in by email code (the kit tries up to 3 times) and a menu and a reading on each of four pages.
  test('a person with no assignment finds no way to invite people, or to create roles, service accounts or access profiles', {
    tags: ['BEH-IAM-17', 'P1'],
    timeout: 10 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const person = poolUser('no-access');
    await app.clearState();
    await signIn({ app, browser, screen }, person.email);
    await agent.waitFor('the console has finished loading: its navigation is shown, with the account menu that names the account signed in');
    // Whose console this is: the person's (otherwise the checks below would be about someone else)
    const { email } = await agent.extract('the email of the account this browser is signed in to, exactly as the screen shows it (for example in the account menu of the navigation)', { schema: ACCOUNT });
    expect(email).toBe(person.email);

    // Then: on every page that creates something only a permission allows, opened by its address, nothing that
    // creates, invites, imports or adds can be pressed. Opening the address is the check of "can do only what everyone can" (someone typing
    // the address of the page), not a way to move.
    for (const { route, button } of CREATES) {
      await app.open(route);
      await agent.waitFor('the page has finished loading');
      await agent.act('if this page has a menu of actions for the whole page (a "…", "More" or arrow button beside its title or its main buttons), open it and stop with it open; otherwise stop. Choose nothing and change nothing');
      const creates = await namesShown(agent, `the label of every button, link or menu item on this page, the items of an open menu included, that would start creating, inviting, importing or adding something (such as "${button}", "New …" or "+ Add"), and that can be pressed now; leave out one that is greyed out or disabled, and one that only shows or lists things (such as a list of earlier invitations and imports)`);
      expect(creates, `nothing at ${route} creates, invites, imports or adds`).toEqual([]);
      await agent.act('close any menu that is open, choosing nothing, and stop');
    }

    // Then, on the Users page, the last opened: nothing invites
    // On 1 Dec 2026 this page showed "Invite users" disabled and "You do not have access to users", and an enabled
    // "Invitations & imports" whose contents the judge could not see: so that button is opened, and what it shows is read.
    await agent.act('press "Invitations & imports" if it can be pressed, and stop at whatever the screen shows next; send nothing, upload nothing and change nothing');
    const { sends } = await agent.extract('the label of every button or control now shown that would send an invitation, start an invitation or import people, and can be pressed: an empty list when there is none, or each one is disabled', {
      schema: z.object({ sends: z.array(z.string()) }),
    });
    expect(sends, 'nothing here invites or imports').toEqual([]);
  });
});
