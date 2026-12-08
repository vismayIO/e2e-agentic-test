import { expect, unique } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { knownBug } from '../../lib/suites.ts';
import { openPage } from '../app/ui.ts';
import { IAM_CONTEXT, IAM_SESSION, iamNames } from './iam.ts';
import { DESCRIPTION, SEARCH_ROLES, rolesListed } from './roles.ts';
import { CREATE_ROLE, LEAVE } from '../app/access.ts';

/**
 * Custom roles, on every tenant: both have a role builder. Brief "Points to note": "A custom role needs a description
 * and can be cloned." What is given through access profiles is in access.msp.e2e.ts; roles given directly, in
 * access.direct.e2e.ts.
 *
 * Every role here is the test's own (`iam-e2e-…`, made in this file's scope, new for every attempt); the setup's sweep
 * removes them in a later run.
 */
const data = iamNames();

describe('IAM custom roles', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // "Points to note" has no brief id: these two carry a priority only.
  // The brief: "A custom role needs a description". What is checked is that such a role is never saved, not which
  // step of the builder stops it.
  test('a custom role is not saved without a description', {
    ...knownBug('27 Nov 2026: a role with an empty "Description" is saved: "Next" is enabled with only the name, "Save role" saves it (toast "Role … saved"), and the Roles list shows it with the description "-"', 'P2'),
    timeout: 4 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const role = data.name('no-description');
    await openPage({ app, browser, screen }, '/');
    await agent.act(LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and leave its "Description" empty. Press "Next" if it can be pressed; on the permissions step tick the checkbox "Read User" once, leave the scope panel it opens as it is, and press "Save role" once if it can be pressed. Press nothing that is disabled, and stop at whatever the screen shows after the last button you could press', { params: { role: unique(role) } });
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent), 'a role with no description is not saved').not.toContain(role);
  });

  // Reading of "A custom role needs a description and can be cloned." held open for the brief's author (27 Nov 2026).
  test('a custom role can be cloned', {
    ...knownBug('27 Nov 2026: "Clone role" is disabled in the "Role actions" menu of a custom role (beside "Rename", "Edit permissions", "Delete role")', 'P2'),
    timeout: 5 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    const role = data.name('to-clone');
    const copy = data.name('clone');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    // The step only opens the menu; the assert judges whether "Clone role" can be used (run 4: the step returned
    // "blocked" on the disabled item instead of the check failing).
    await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role\'s actions menu and stop when its items are shown; choose none of them', { params: { role: unique(role) } });
    await agent.assert('the open actions menu of this role offers "Clone role" and it can be chosen: it is not disabled');
    await agent.act('choose "Clone role", name the copy {copy}, keep everything else the copy starts with, and save it once. Stop when the copy has been saved', { params: { copy: unique(copy) } });
    await agent.act(SEARCH_ROLES, { params: { role: unique(copy) } });
    expect(await rolesListed(agent)).toContain(copy);
  });
});
