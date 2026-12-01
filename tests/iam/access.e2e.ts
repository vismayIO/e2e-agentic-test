import { expect, unique } from 'e2e';
import type { TestFixtures } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { z } from 'zod';
import { knownBug, onlyOn } from '../../lib/suites.ts';
import { namesShown } from '../app/agent.ts';
import { daysFromNow, openPage, shortDate } from '../app/ui.ts';
import { adminSignIn, signIn } from '../app/auth.ts';
import { IAM_CONTEXT, IAM_PREFIX, IAM_SESSION, IAM_TEAM, iamNames, poolUser } from './iam.ts';

/**
 * Authorisation and reach: access profiles and roles, in the MSP organisation.
 * Brief: SIT-IAM-02 · SIT-IAM-08 (extending one holder) · SIT-IAM-11 · BEH-IAM-19 · BEH-IAM-20 · "Points to note":
 * "A custom role needs a description and can be cloned.", "Deleting an access profile nobody holds needs no dialog."
 *
 * Every role and profile here is the test's own (`iam-e2e-…`, made in this file's scope, new for every attempt);
 * the setup's sweep removes them in a later run. Holders are pool users only. The setup's profile (role
 * "Approver", held directly by 'sa-owner', 'shared' and 'sa-leaver') is never opened or changed here. "Approver" and "MSP owner
 * organization" are the role and organisation the setup's own profile is made with.
 */
type Agent = TestFixtures['agent'];

const data = iamNames();

const ROLE = 'Approver';
const ORGANISATION = 'MSP owner organization';
const DESCRIPTION = 'Made by the IAM end-to-end tests';

/**
 * Before every move through the left navigation. A created or opened profile or role stays in a drawer that covers
 * the navigation and closes with its "Close" button; on 27 Nov 2026 steps started there judged the page out of
 * reach, or opened "/motadata/roles" by its address. The wording is the plain one of service-accounts.e2e.ts: the
 * conditional "only at the start, if a drawer is already open" of runs 3 to 7 was read as a condition the step did
 * not meet, and steps ended without acting (run 7).
 */
const LEAVE = 'close any drawer, menu or dialog that is open, without changing anything in it; never open a page by typing its address. Then ';

/** A list in a form is closed by Escape only while it is open: on the form itself Escape closes the whole form (run 7). */
const ESCAPE = 'Close an open list with Escape only while that list is open: Escape on the form itself closes the form';

/** The setup's wording for this form: on 27 Nov 2026 an open list covered the form and the create button was pressed while disabled. */
const CREATE_PROFILE = LEAVE + `open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for the {organisation}. In the form, choose {role} in the list of roles and close that list before you choose the organization; choose {organisation} and close that list too, then create the profile once. ${ESCAPE}. Stop when the profile has been created`;
const createProfile = (agent: Agent, profile: string, role = ROLE) =>
  agent.act(CREATE_PROFILE, { params: { profile: unique(profile), role, organisation: ORGANISATION } });

/** The words of the add-holder form (runs 2 to 7). Left vague, the step pressed "Edit" instead (run 7). */
const GIVE_TO_PERSON = 'in the drawer of the access profile {profile} now open, open its "People" tab and press "Add people"; do not press "Edit". Type {email} in "Search people", tick {person} and nobody else, and press "Next". Leave "Set an expiry" off, so that there is no end date, and press "Assign 1 person" once. Stop when the "People" tab lists {person} under "Assigned directly"';
const giveTo = (agent: Agent, profile: string, person: { name: string; email: string }) =>
  agent.act(GIVE_TO_PERSON, { params: { profile: unique(profile), person: unique(person.name), email: unique(person.email) } });

const OPEN_PROFILE_HOLDERS = LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open that access profile, show who holds it, and stop when the people who hold it are shown';
const OPEN_PROFILE_DETAILS = LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open that access profile and its "Details" tab, and stop when its roles and organizations are shown';
const SEARCH_PROFILES = LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds and stop when the list shows the result of that search';
const SEARCH_ROLES = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds and stop when the list shows the result of that search';
const OPEN_PERSON_PROFILES = LEAVE + 'open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email and its Access profiles tab, and stop when that tab is shown';

/**
 * The builder's steps as the traces showed them: "Create role", name and "Description", "Next", the permission
 * "Read User", "Save role". Ticking "Read User" opens its scope panel; in run 4 the agent took that for an unticked
 * box and kept toggling it, so it is ticked once and its scope is left as offered.
 */
const CREATE_ROLE = LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step tick the checkbox "Read User" once and tick nothing else; a panel with its scope opens when it is ticked: leave that scope as it is and do not tap "Read User" again. Then press "Save role" once and stop when the role has been saved';

const profilesListed = (agent: Agent) => namesShown(agent, 'the name of every access profile in the Access profiles list');
const rolesListed = (agent: Agent) => namesShown(agent, 'the name of every role in the Roles list');
const directHolders = (agent: Agent) => namesShown(agent, 'the name of every person who holds this access profile directly');

const CONTENTS = z.object({ roles: z.array(z.string()), organisations: z.array(z.string()) });
const readContents = (agent: Agent, what: string) =>
  agent.extract(`${what}: the name of every role and of every organization, each exactly as written`, { schema: CONTENTS });
const COUNT = z.object({ people: z.number().nullable() });
const HOLDER_ENDS = z.object({ holders: z.array(z.object({ name: z.string(), ends: z.string() })) });
const PERSON_ROWS = z.object({ rows: z.array(z.object({ profile: z.string(), team: z.string() })) });

describe('IAM access profiles and roles', { session: IAM_SESSION, agentContext: IAM_CONTEXT }, () => {
  // Time limit: a profile made and given, a person's tab and its row actions: about eight agent steps.
  test('an admin gives a person an access profile, and on the person only that row can be changed', onlyOn('msp', {
    tags: ['sanity', 'SIT-IAM-02', 'SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 6 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared');
    const profile = data.name('person');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);

    // Watch for (SIT-IAM-02): "Natasha must pick organisations again for each person"
    // From the profile's own People tab: in run 3 this step went to Users and gave it from the person's page.
    await agent.act('in the drawer of the access profile {profile} now open, open its "People" tab and press "Add people"; choose {person} (email {email}), press "Next", and stop when the form shows everything it asks for before the profile is given; give nothing yet', {
      params: { profile: unique(profile), person: unique(holder.name), email: unique(holder.email) },
    });
    await agent.assert('the form that gives this access profile to a person does not ask to choose any organization');
    // In run 5 this step ended on the "Add people" form without giving anything: it names the button and where to stop.
    await agent.act('leave "Set an expiry" off, so that there is no end date, and press "Assign 1 person" once; stop when the access profile\'s "People" tab lists {person} under "Assigned directly"', { params: { person: unique(holder.name) } });

    // Then: one person was given it, and only that person
    expect(await directHolders(agent)).toEqual([holder.name]);

    await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(holder.email) } });
    expect(await namesShown(agent, 'the name of every access profile listed on this Access profiles tab')).toContain(profile);

    // SIT-IAM-11: "On one person's Access profiles tab she can only change that person's expiry or revoke that person's row."
    await agent.act('open the actions offered on the row of the access profile {profile} on this tab and stop when they are shown; choose none of them', { params: { profile: unique(profile) } });
    // Each item is read as what it does, then compared in code: exactly the two things the brief allows on one
    // person's row (run 4 showed "Change expiry" and "Revoke"), whatever their labels.
    const { items } = await agent.extract('every item of the actions menu now open for this row: its label as written, and what it does: "expiry" when it changes the end date or expiry of this one assignment, "revoke" when it revokes this one assignment, "other" for anything else', {
      schema: z.object({ items: z.array(z.object({ label: z.string(), kind: z.enum(['expiry', 'revoke', 'other']) })) }),
    });
    expect(items.map((item) => item.kind).sort(), items.map((item) => item.label).join(', ')).toEqual(['expiry', 'revoke']);
  });

  test('an access profile is not saved with no roles or no organisations', onlyOn('msp', { tags: ['SIT-IAM-02', 'P1'], timeout: 5 * 60_000 }), async ({ app, browser, screen, agent }) => {
    const cases = [
      { profile: data.name('no-org'), choose: `the role "${ROLE}" and no organization` },
      { profile: data.name('no-role'), choose: `the organization "${ORGANISATION}" and no role` },
    ];
    await openPage({ app, browser, screen }, '/');
    for (const { profile, choose } of cases) {
      // A disabled "Create access profile" button was pressed on 27 Nov 2026 and the step failed: press it only if it can be pressed.
      // In run 3, attempt 1, the second case only cleared the list's search and ended: the stop names the open form.
      // In run 7, attempt 1, Escape was pressed on the form after the roles list had closed, and the form closed.
      await agent.act(LEAVE + `open "Access profiles" from the left navigation, press "Create access profile", name the profile {profile}, choose {choose}, then press the form's "Create access profile" button once if it can be pressed, and press nothing if it is disabled. ${ESCAPE}. Stop only once the "Create access profile" form is open with that name and those choices, and its button has been pressed or found disabled`, {
        params: { profile: unique(profile), choose },
      });
      // The brief: "a profile saves with no roles or no organisations" must not happen. It does not ask for a message.
      await agent.assert('the access profile was not created: the "Create access profile" form is still open');
      await agent.act('press "Cancel" in the "Create access profile" form, discarding unsaved changes if asked, and stop when the form has closed');
      await agent.act(SEARCH_PROFILES, { params: { profile: unique(profile) } });
      expect(await profilesListed(agent), `saved with ${choose}`).not.toContain(profile);
    }
  });

  test('a team\'s access profile shows read-only on a member\'s Access profiles tab', onlyOn('msp', {
    tags: ['SIT-IAM-02', 'BEH-IAM-19', 'P1'],
    skip: !IAM_TEAM && 'IAM_TEAM / IAM_TEAM_MEMBER_EMAIL is not set',
    timeout: 6 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const team = IAM_TEAM!;
    const profile = data.name('team');
    await openPage({ app, browser, screen }, '/');
    // The holder is a real team whose members are real people, so the profile carries "Vendor", the least access,
    // never "Approver": if a check fails before the removal at the end, the team keeps this profile until a sweep
    // removes it 3 or more hours later. Run 2 (27 Nov 2026) left two Approver profiles on the team that way.
    await createProfile(agent, profile, 'Vendor');
    await agent.act('give the access profile {profile} to the team {team}, with no end date. Give it to no other team and to no person, and stop when the team {team} is listed among the holders of the profile', {
      params: { profile: unique(profile), team: team.name },
    });
    expect(await namesShown(agent, 'the name of every team that holds this access profile')).toEqual([team.name]);

    // Watch for (SIT-IAM-11): "a profile's contents change from a role page or a team"
    // Each row has an "Actions for …" menu (run 3): it is opened before anything is judged.
    await agent.act(LEAVE + 'open "Teams" from the left navigation, open the team {team} and its "Access profiles" tab, open the actions menu of the row of {profile}, and stop when the items of that menu are shown; choose none of them and change nothing', { params: { team: team.name, profile: unique(profile) } });
    await agent.assert('the team lists {profile} among its access profiles, and neither that row, its open actions menu nor anything else here changes the roles or organizations of that access profile', { params: { profile: unique(profile) } });

    // Then: the member has it through the team, read-only (Watch for: "a team's row can be edited on the person")
    await agent.act(OPEN_PERSON_PROFILES, { params: { email: team.member } });
    // In run 7, attempt 1, the tab was read while it still showed "Loading access profiles".
    await agent.waitFor('this Access profiles tab has finished loading and lists the access profiles of this person');
    const { rows } = await agent.extract('every access profile listed on this Access profiles tab: its name exactly as written, and the name of the team it comes through, or an empty text when it is given to the person directly', { schema: PERSON_ROWS });
    expect(rows.find((row) => row.profile === profile)).toEqual({ profile, team: team.name });
    await agent.act('open the actions menu of the row of {profile} on this tab if that row has one, and stop when its items are shown or when it is clear that the row has none; choose nothing', { params: { profile: unique(profile) } });
    await agent.assert('the row of {profile} shows that it comes through the team {team}, and nothing offered for it changes its end date or revokes it on this person', { params: { profile: unique(profile), team: team.name } });

    // The team's members hold this test profile only while the test runs: the test deletes the profile it made.
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, and delete that access profile, which this test made: remove it without a replacement, confirm it, typing the word the dialog asks for if it asks for one, and stop when the Access profiles list is shown again', { params: { profile: unique(profile) } });
    await agent.act(SEARCH_PROFILES, { params: { profile: unique(profile) } });
    expect(await profilesListed(agent)).not.toContain(profile);
  });

  // EX-IAM-19.1's "Then" needs a client onboarded during the run; this test checks only BEH-IAM-19's "and says so".
  test('a profile over "All organisations" says it includes organisations onboarded later', onlyOn('msp', { tags: ['BEH-IAM-19', 'P1'] }), async ({ app, browser, screen, agent }) => {
    const profile = data.name('all-orgs');
    await openPage({ app, browser, screen }, '/');
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for all organizations, not for a list of named ones. In the form, choose {role} in the list of roles and close that list before you choose the organizations; choose the option that gives access to all organizations, then create the profile once. ' + ESCAPE + '. Stop when the profile has been created', {
      params: { profile: unique(profile), role: ROLE },
    });
    await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
    await agent.assert('the access profile {profile} covers all organizations, and the screen says that this includes organizations onboarded later', { params: { profile: unique(profile) } });
  });

  // After "Save changes" the profile's drawer comes back on its People tab (27 Nov 2026); roles and organizations are on "Details".
  const SAVE_AND_SHOW_DETAILS = 'press "Save changes" in this dialog to confirm the change, then, in the access profile\'s drawer that comes back, open its "Details" tab and stop when its roles and organizations are shown';

  // Time limit: a profile made and given, two edits with their impact dialogs and two readings of the holder.
  test('a change to a held profile shows how many people it affects before saving and reaches the holder at once', onlyOn('msp', {
    tags: ['SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 8 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const holder = poolUser('profile-edit'); // its profile's roles and organisations change
    const profile = data.name('edit');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);
    await giveTo(agent, profile, holder);
    expect(await directHolders(agent)).toEqual([holder.name]);
    // The organisation as the "Details" tab names it: the form's "MSP owner organization" is "motadata" there (run 3).
    await agent.act('in the drawer of the access profile {profile} now open, open its "Details" tab and stop when its roles and organizations are shown', { params: { profile: unique(profile) } });
    const first = await readContents(agent, 'the roles and organizations this access profile carries');
    expect(first.roles).toEqual([ROLE]);
    expect(first.organisations).toHaveLength(1);

    // When: one more organisation and one more role. The count comes before anything is saved.
    // In run 5 the agent switched "Access to all organizations" on and off, which cleared the chosen organization: the
    // dialog then said "Organizations removed: …". The switch is left alone and what is chosen is kept.
    await agent.act(`press "Edit" on the access profile {profile}. Do not touch the switch "Access to all organizations" and keep every role and organization already chosen. Open "Select organizations" and add "acme" to the organization already chosen, then close that list; open the list of roles and add the role "Vendor", the one with the least access, then close that list. ${ESCAPE}. Press "Save changes" once and stop at what appears before the change is saved; confirm nothing`, {
      params: { profile: unique(profile) },
    });
    expect(await agent.extract('the number of people this dialog says the change affects or gives access to, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 1 });
    await agent.act(SAVE_AND_SHOW_DETAILS);
    const grown = await readContents(agent, 'the roles and organizations this access profile now carries');
    expect(grown.roles.sort()).toEqual([ROLE, 'Vendor'].sort());
    expect(grown.organisations.sort()).toEqual([...first.organisations, 'acme'].sort());

    // Then, at once: the holder has the new access. The person's row shows only "at user level", not the
    // organisations (run 4), so the new reach is established from the profile: its Details tab (read above) carries
    // acme, its People tab still lists the holder directly, and the person's tab still lists the profile.
    await agent.act('in the drawer of the access profile {profile} now open, open its "People" tab and stop when the people who hold it are shown', { params: { profile: unique(profile) } });
    expect(await directHolders(agent), 'the holder still holds the grown profile').toEqual([holder.name]);
    await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(holder.email) } });
    expect(await namesShown(agent, 'the name of every access profile listed on this Access profiles tab')).toContain(profile);

    // When: acme is taken away again. The dialog counts who loses it.
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open it and press "Edit". Do not touch the switch "Access to all organizations"; remove only the organization "acme" and keep every other role and organization. Press "Save changes" once and stop at what appears before the change is saved; confirm nothing', {
      params: { profile: unique(profile) },
    });
    expect(await agent.extract('the number of people this dialog says lose access through this change, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 1 });
    await agent.act(SAVE_AND_SHOW_DETAILS);
    const narrowed = await readContents(agent, 'the roles and organizations this access profile now carries');
    expect(narrowed.organisations).toEqual(first.organisations);
  });

  // Time limit: a profile made and given to two people, two readings, an extension and a revocation.
  test('extending or revoking one holder\'s row leaves the other holder alone', onlyOn('msp', {
    tags: ['SIT-IAM-08', 'SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 8 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const extended = poolUser('profile-extend'); // its row is extended, then revoked
    const other = poolUser('shared'); // holds the profile and is never changed
    const profile = data.name('two-holders');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);
    // Both in one step: one person per step had the second step take the first holder for a mistake (setup, 27 Nov 2026).
    await agent.act('give the access profile {profile} directly to exactly these two people, each with an end date 7 days from today: {first} (email {firstEmail}) and {second} (email {secondEmail}). Give it to nobody else, and stop when both of them are listed among the people who hold the profile', {
      params: { profile: unique(profile), first: unique(extended.name), firstEmail: unique(extended.email), second: unique(other.name), secondEmail: unique(other.email) },
    });
    const readEnds = async () => (await agent.extract('every person who holds this access profile directly: their name and when their row ends, each exactly as written', { schema: HOLDER_ENDS })).holders;
    const before = await readEnds();
    expect(before.map((h) => h.name).sort()).toEqual([extended.name, other.name].sort());

    // When: one row is extended by a month: a month after its current end. On 27 Nov 2026 "by one month" was read as
    // the "30 days" choice of "Change expiry", which counts from today (Ends 4 Dec 2026 became Ends 27 Dec 2026).
    const firstEnd = daysFromNow(7);
    const extendedEnd = new Date(firstEnd);
    extendedEnd.setMonth(extendedEnd.getMonth() + 1);
    expect(before.find((h) => h.name === extended.name)?.ends, 'the row ends 7 days from today').toContain(shortDate(firstEnd));
    await agent.act('choose "Change expiry" in the actions of the row of {person} on this access profile, set its end to the date {date}, one month after its current end, and save it; change no other row, and stop when the people who hold the profile are shown again', {
      params: { person: unique(extended.name), date: unique(shortDate(extendedEnd)) },
    });
    const after = await readEnds();
    expect(after.find((h) => h.name === other.name), 'the other holder\'s row is unchanged').toEqual(before.find((h) => h.name === other.name));
    expect(after.find((h) => h.name === extended.name)?.ends, 'extended by one month').toContain(shortDate(extendedEnd));

    // When: that row is revoked (Watch for, SIT-IAM-11: "revoking one holder touches another")
    await agent.act('revoke the row of {person} on this access profile only, confirm it, and stop when the people who hold the profile are shown again', { params: { person: unique(extended.name) } });
    expect(await readEnds()).toEqual([before.find((h) => h.name === other.name)]);
  });

  // Time limit: a profile made and given, the delete dialog twice, a replacement form cancelled and one saved.
  test('deleting a held profile shows who is affected, and a new replacement takes over only once it saves', onlyOn('msp', {
    tags: ['BEH-IAM-20', 'SIT-IAM-11', 'P1'],
    timeout: 10 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // holds the profile, then its replacement; the person is not changed
    const profile = data.name('replace-me');
    const replacement = data.name('replacement');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);
    await giveTo(agent, profile, holder);

    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, start deleting that access profile and stop when the delete dialog is shown; delete nothing', { params: { profile: unique(profile) } });
    await agent.waitFor('the delete dialog shows who is affected by deleting this access profile');
    expect(await agent.extract('the number of people this dialog says hold this access profile or are affected by deleting it, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 1 });
    await agent.assert('the dialog lets the admin choose between replacing the access profile with an existing one, replacing it with a new one, and removing it without a replacement');

    // When: replaced with a new one that is never saved
    await agent.act('choose to replace it with a new access profile and go on to the form of the new profile; stop when that form is shown, and do not fill it in or save it');
    await agent.act('cancel the form of the new access profile without saving it, discarding unsaved changes if asked, and stop when the form has closed');
    await agent.act(SEARCH_PROFILES, { params: { profile: unique(profile) } });
    expect(await profilesListed(agent), 'the old profile stays until the new one saves').toContain(profile);
    await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(profile) } });
    expect(await directHolders(agent)).toEqual([holder.name]);

    // When: replaced with a new one that saves
    // The dialog's words and the form that follows ("Clone access profile", named "Copy of …") are those of 27 Nov 2026.
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, start deleting it, choose "Replace with a new access profile", type delete where the dialog asks for it and press "Delete & build replacement". In the form that opens for the new profile, replace its name with {replacement}, keep the roles and the organization it starts with, and create it once. Stop when the new access profile has been created', {
      params: { profile: unique(profile), replacement: unique(replacement) },
    });
    // In run 4 the replacement saved, and the next step stopped on the drawer showing it, taking the deletion it had
    // just done for "an unexpected state": this step says what the screen is expected to show.
    await agent.act(LEAVE + 'the access profile {profile} has just been deleted and replaced by {replacement}, whose drawer may still be open with messages saying so; that is expected. Open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds and stop when the list shows the result of that search', {
      params: { profile: unique(profile), replacement: unique(replacement) },
    });
    expect(await profilesListed(agent), 'the old profile is gone once the new one saved').not.toContain(profile);
    await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(replacement) } });
    expect(await directHolders(agent), 'the replacement has the old profile\'s holder').toEqual([holder.name]);
  });

  const OPEN_ROLE_DELETE = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, choose "Delete role" in that role\'s row actions, and stop as soon as the delete dialog is shown, whatever choices it offers or disables: later steps judge those. Choose nothing, type nothing and delete nothing';

  // Time limit: a role, a profile carrying it given to a person, a service account with it, and the delete dialog.
  // The counts are their own test, so that the known bug below measures only the disabled replacement.
  test('deleting a role shows how many people and service accounts it reaches', {
    tags: ['SIT-IAM-11', 'BEH-IAM-20', 'P1'],
    timeout: 9 * 60_000,
  }, async ({ app, browser, screen, agent }) => {
    // 'shared' holds the profile and owns the service account; the person is not changed. The owner list offers
    // only people with a direct access profile (setup, 23 Nov 2026), which 'shared' has.
    const holder = poolUser('shared');
    const role = data.name('counted-role');
    const profile = data.name('counted-holder');
    const account = data.name('counted-account');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    await giveTo(agent, profile, holder);
    // A service account with the role. A service account's roles are set on the account itself (Points to note).
    // The form's words are those of service-accounts.e2e.ts (27 Nov 2026).
    await agent.act(LEAVE + 'open "Service accounts" from the left navigation and press "Create service account". In the form: type {account} as the service account name. Open the owner list ("Select an owner"), type {owner} in "Search members" and tap {owner} exactly once: tapping it a second time takes the choice away again; then close the owner list with Escape. Open the roles list ("You can select more than one…"), tap {role} exactly once and close that list with Escape. Leave the organization as it is. Press "Create service account" once and only once, and stop as soon as the form has closed', {
      params: { account: unique(account), owner: unique(holder.name), role: unique(role) },
    });

    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');
    // Both are held, so both counts must be stated: no `?? 0`. The team count is not read: no team the tests may
    // change can hold the role (coverage: a gap).
    const reach = await agent.extract('the number of people and the number of service accounts this dialog says the role reaches, each as a number; null for one it states no number for', {
      schema: z.object({ people: z.number().nullable(), serviceAccounts: z.number().nullable() }),
    });
    expect(reach).toEqual({ people: 1, serviceAccounts: 1 });
    await agent.act('close this delete dialog without deleting anything, and stop when it has closed');
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent), 'nothing was deleted').toContain(role);
  });

  // Time limit: a role, a profile carrying it given to a person, the delete dialog and two readings.
  test('deleting a role carried by a held profile can replace it with an existing role', onlyOn('msp', {
    ...knownBug('27 Nov 2026: in the "Delete role" dialog of a role carried by a held access profile ("1 access profile references only this role — revoked entirely; 1 member loses what it conferred."), "Replace with an existing role" is disabled: "Not available yet — moving the holders to another role is not built on this screen. Remove, or move them on each access profile first."', 'BEH-IAM-20', 'SIT-IAM-11', 'P1'),
    timeout: 8 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // holds the profile; the person is not changed
    const role = data.name('role');
    const profile = data.name('role-holder');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    await giveTo(agent, profile, holder);
    await agent.act(OPEN_ROLE_DELETE, { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');

    // When: replaced with an existing role. The assert judges first whether that choice can be made, so that a
    // disabled choice fails here and not as a blocked step.
    await agent.assert('in this delete dialog the choice "Replace with an existing role" can be selected: it is not disabled');
    await agent.act('choose "Replace with an existing role", pick the role {replacement}, type delete where the dialog asks for it, press "Delete role" once, and stop when the Roles list is shown again', { params: { replacement: ROLE } });
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent)).not.toContain(role);
    await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
    expect((await readContents(agent, 'the roles and organizations this access profile carries')).roles).toEqual([ROLE]);
  });

  // Watch for (SIT-IAM-11): "a profile's contents change from a role page or a team". Points to note: "The holder
  // list on a role is read-only." Seen in "deleting a role carried by a held profile …", where this check was first.
  test('a role\'s holders are shown read-only on the role', knownBug(
    '27 Nov 2026: the role\'s "Access profiles" tab has an enabled "Add access" button, and each access profile listed has an "Actions for <profile>" menu',
    'SIT-IAM-11', 'P1',
  ), async ({ app, browser, screen, agent }) => {
    const role = data.name('read-only-role');
    const profile = data.name('read-only-holder');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role and its "Access profiles" tab, and stop when the access profiles that hold it are shown; change nothing', { params: { role: unique(role) } });
    expect(await namesShown(agent, 'the name of every access profile listed on this role\'s "Access profiles" tab')).toEqual([profile]);
    await agent.assert('the role shows who holds it, read-only: there is no way here to add or remove a holder, or to change the roles or organizations of an access profile');
  });

  // Time limit: a role, a profile carrying it given to a person, the delete dialog with a new role built in it, and two readings.
  // A holder is needed: with a profile that nobody holds, the dialog said "Nothing holds this role today" (run 4).
  test('deleting a role carried by a held profile can replace it with a new role', onlyOn('msp', {
    ...knownBug('27 Nov 2026: in the "Delete role" dialog of a role an access profile carries, "Replace with a new role" is disabled: "Not available yet — moving the holders to another role is not built on this screen. Remove, or move them on each access profile first."', 'BEH-IAM-20', 'P1'),
    timeout: 9 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // holds the profile; the person is not changed
    const role = data.name('old-role');
    const replacement = data.name('new-role');
    const profile = data.name('new-role-holder');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    await giveTo(agent, profile, holder);

    await agent.act(LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, choose "Delete role" in that role\'s row actions, and stop as soon as the delete dialog is shown, whatever choices it offers or disables: later steps judge those. Choose nothing, type nothing and delete nothing', { params: { role: unique(role) } });
    await agent.waitFor('the delete dialog shows what this role reaches');
    // The assert judges whether the choice can be made, so that a disabled choice fails here and not as a blocked step.
    await agent.assert('in this delete dialog the choice "Replace with a new role" can be selected: it is not disabled');
    await agent.act('choose "Replace with a new role" and go on; stop when the form of the new role is shown, and do not fill it in or save it');
    await agent.act('in the form of the new role, name it {replacement} with the description {description}, tick the permission "Read User" once and tick nothing else, leaving the scope panel it opens as it is, and save it once, confirming the delete if asked, typing the word the dialog asks for if it asks for one. Stop when the new role has been saved', {
      params: { replacement: unique(replacement), description: DESCRIPTION },
    });
    await agent.act(SEARCH_ROLES, { params: { role: unique(role) } });
    expect(await rolesListed(agent), 'the old role is gone once the new one saved').not.toContain(role);
    await agent.act(OPEN_PROFILE_DETAILS, { params: { profile: unique(profile) } });
    expect((await readContents(agent, 'the roles and organizations this access profile carries')).roles).toEqual([replacement]);
  });

  // Time limit: a role, three profiles, a holder, two readings as the admin, a sign-in by email code, three readings
  // as the second admin, and the admin's sign-in back: more than twenty steps.
  test('an admin who reaches one organisation sees and is offered only the access profiles inside it', onlyOn('msp', {
    tags: ['BEH-IAM-18', 'EX-IAM-18.1', 'BEH-IAM-16', 'SIT-IAM-11', 'P0'],
    timeout: 16 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const fx = { app, browser, screen };
    const admin = poolUser('reach-admin'); // made a second admin, over the MSP organisation only
    const person = poolUser('shared'); // only the form that would give it a profile is opened; nothing is given
    const reachRole = data.name('reach-role');
    const reachProfile = data.name('reach-admin');
    const inside = data.name('reach-in');
    const outside = data.name('reach-out');
    const prefix = `${IAM_PREFIX}-${data.id}-reach-`; // finds this attempt's three profiles and nothing else
    await openPage(fx, '/');

    // Given: a role that lets its holder see and give access profiles, over the MSP organisation only. The
    // permission labels are those of the role builder (runs 2 to 7).
    await agent.act(LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step tick each of these checkboxes once: "Read Access Profile", "Assign Access Profile", "Read User" and "Read Assignment", and tick nothing else; a panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved', {
      params: { role: unique(reachRole), description: DESCRIPTION },
    });
    await createProfile(agent, reachProfile, reachRole);
    // The grant ends tomorrow, so that this test account loses "Assign Access Profile" within a day even if a check
    // fails before the revocation at the end. The words are those of the add-holder form and "Ends 4 Dec 2026" (runs 2 to 7).
    const tomorrow = shortDate(daysFromNow(1));
    await agent.act('in the drawer of the access profile {profile} now open, open its "People" tab and press "Add people"; do not press "Edit". Type {email} in "Search people", tick {person} and nobody else, and press "Next". Turn on "Set an expiry" and set the end date to {date}, tomorrow, choosing a custom date if none of the offered lengths ends then; then press "Assign 1 person" once. Stop when the "People" tab lists {person} under "Assigned directly"', {
      params: { profile: unique(reachProfile), email: unique(admin.email), person: unique(admin.name), date: unique(tomorrow) },
    });
    const grant = (await agent.extract('every person who holds this access profile directly: their name and when their row ends, each exactly as written', { schema: HOLDER_ENDS })).holders;
    expect(grant.map((h) => h.name)).toEqual([admin.name]);
    expect(grant[0]?.ends, 'the grant ends tomorrow').toContain(tomorrow);
    // Two profiles with the least access: one inside that reach, one that also names the client organisation "acme".
    await createProfile(agent, inside, 'Vendor');
    await agent.act(LEAVE + `open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role "Vendor" for two organizations: the {organisation} and "acme". In the form, choose "Vendor" in the list of roles and close that list; leave the switch "Access to all organizations" off; open "Select organizations", choose {organisation} and "acme", and close that list too; then create the profile once. ${ESCAPE}. Stop when the profile has been created`, {
      params: { profile: unique(outside), organisation: ORGANISATION },
    });
    const listed = () => namesShown(agent, 'the name of every access profile in the Access profiles list');
    // Seen by the admin, who reaches every organisation: both are listed
    await agent.act(SEARCH_PROFILES, { params: { profile: unique(prefix) } });
    expect(await listed(), 'the admin sees both').toEqual(expect.arrayContaining([inside, outside]));
    // The switcher is the control at the top of the left navigation that shows the current organization ("MSP Wide
    // View") and the signed-in email (every trace); its name is not written on it, so it is described.
    const SWITCHER = 'open the organization switcher, the control at the top of the left navigation that shows the current organization ("MSP Wide View") and the signed-in email, and stop when the organizations it offers are shown; choose none of them';
    const switcherNames = () => namesShown(agent, 'the name of every organization the open organization switcher offers');
    await agent.act(LEAVE + SWITCHER);
    expect((await switcherNames()).map((org) => org.toLowerCase()), 'the admin reaches acme').toContain('acme');

    // When: the second admin signs in
    await app.clearState();
    await signIn(fx, admin.email);
    await agent.act('you are signed in as {email}. ' + LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, and stop when the list shows the result of that search', {
      params: { email: unique(admin.email), profile: unique(prefix) },
    });
    // Then: a profile over an organisation outside the reach is not listed (EX-IAM-18.1: "neither listed nor assignable,
    // and she cannot edit it either": what is not listed cannot be opened to edit)
    const seen = await listed();
    expect(seen, 'the profile inside the reach is listed').toContain(inside);
    expect(seen, 'the profile that also names acme is not listed').not.toContain(outside);

    // Then: and it is not offered when giving a person a profile. The form is closed without giving anything.
    await agent.act(LEAVE + 'open "Users" from the left navigation, search the list for {email}, open the profile of the person with that email and its "Access profiles" tab, press "Add access", type {profile} in its search box, and stop when the access profiles it offers are shown; tick nothing and give nothing', {
      params: { email: unique(person.email), profile: unique(prefix) },
    });
    const offered = await namesShown(agent, 'the name of every access profile this form offers to give');
    expect(offered, 'the profile inside the reach is offered').toContain(inside);
    expect(offered, 'the profile that also names acme is not offered').not.toContain(outside);
    await agent.act('close this form without giving anything, discarding unsaved changes if asked, and stop when it has closed');

    // BEH-IAM-16: an organisation outside the reach is invisible, not refused: the switcher does not offer it
    await agent.act(LEAVE + SWITCHER);
    expect((await switcherNames()).map((org) => org.toLowerCase()), 'acme is not offered to the second admin').not.toContain('acme');

    // Last: back as the admin, the second admin's grant is revoked, and code checks that nobody holds it any more.
    await adminSignIn(fx);
    await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(reachProfile) } });
    await agent.act('revoke the row of {person} on this access profile only, confirm it, and stop when the people who hold the profile are shown again', { params: { person: unique(admin.name) } });
    expect(await directHolders(agent), 'the second admin holds the profile no longer').toEqual([]);
  });

  // Time limit: a role, a profile carrying it given to a person, two edits of the role with their dialogs.
  test('editing a role carried by a held profile shows how many people it affects before saving', onlyOn('msp', {
    tags: ['SIT-IAM-11', 'BEH-IAM-19', 'P1'],
    timeout: 9 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const holder = poolUser('role-edit'); // its access grows by one permission, then narrows again
    const role = data.name('edited-role');
    const profile = data.name('edited-role-holder');
    await openPage({ app, browser, screen }, '/');
    await agent.act(CREATE_ROLE, { params: { role: unique(role), description: DESCRIPTION } });
    await createProfile(agent, profile, role);
    await giveTo(agent, profile, holder);

    // "Edit permissions" is in the role's actions menu (run 7); the role's summary shows "Permissions" and a count.
    const EDIT_PERMISSIONS = LEAVE + 'open "Roles" from the left navigation, type {role} in "Search roles", replacing whatever it holds, open that role, open its actions menu and choose "Edit permissions". {change} the checkbox "Read Team" once, leave every other checkbox and any scope panel as it is, press the button that saves the role once, and stop at what appears before the change is saved; confirm nothing';
    const permissionCount = async () => (await agent.extract('the number shown next to "Permissions" in the summary of the role now open, as a number', { schema: z.object({ permissions: z.number() }) })).permissions;

    // When: the role grows by one permission. The count of people comes before anything is saved.
    await agent.act(EDIT_PERMISSIONS, { params: { role: unique(role), change: 'Tick' } });
    expect(await agent.extract('the number of people this dialog says the change to the role affects, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 1 });
    await agent.act('confirm the change once and stop when the role is shown again with the change saved');
    expect(await permissionCount()).toBe(2);

    // When: it narrows again (SIT-IAM-11: "She narrows the role"): counted first as well
    await agent.act(EDIT_PERMISSIONS, { params: { role: unique(role), change: 'Untick' } });
    expect(await agent.extract('the number of people this dialog says the change to the role affects, as a number; null when it states no number', { schema: COUNT })).toEqual({ people: 1 });
    await agent.act('confirm the change once and stop when the role is shown again with the change saved');
    expect(await permissionCount()).toBe(1);
  });

  // Time limit: two profiles, a holder, two delete dialogs and four readings.
  test('deleting a held profile can replace it with an existing one, and removing a profile takes it from its holder', onlyOn('msp', {
    tags: ['BEH-IAM-20', 'P1'],
    timeout: 10 * 60_000,
  }), async ({ app, browser, screen, agent }) => {
    const holder = poolUser('shared'); // holds one test profile, then the other, then none of them; the person is not changed
    const old = data.name('replaced');
    const target = data.name('existing');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, old);
    await giveTo(agent, old, holder);
    await createProfile(agent, target);

    // When: replaced with an existing profile. The dialog's words are those of run 2 ("Replace with an existing access
    // profile": "Every holder moves to the chosen profile with the end date they have today.").
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, choose "Delete access profile" in that profile\'s row actions, and stop as soon as the delete dialog is shown; choose nothing, type nothing and delete nothing', { params: { profile: unique(old) } });
    await agent.waitFor('the delete dialog shows who is affected by deleting this access profile');
    await agent.act('in this delete dialog choose "Replace with an existing access profile", pick {target} as the access profile its holders move to, type delete where the dialog asks for it, and press the dialog\'s delete button once. Stop when the dialog has closed', { params: { target: unique(target) } });
    await agent.act(SEARCH_PROFILES, { params: { profile: unique(old) } });
    expect(await profilesListed(agent), 'the replaced profile is gone').not.toContain(old);
    await agent.act(OPEN_PROFILE_HOLDERS, { params: { profile: unique(target) } });
    expect(await directHolders(agent), 'the holder moved to the existing profile').toEqual([holder.name]);

    // When: that profile is removed without a replacement ("Remove without replacement", run 2)
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, choose "Delete access profile" in that profile\'s row actions, choose "Remove without replacement", type delete where the dialog asks for it, and press the dialog\'s delete button once. Stop when the dialog has closed', { params: { profile: unique(target) } });
    await agent.act(SEARCH_PROFILES, { params: { profile: unique(target) } });
    expect(await profilesListed(agent), 'the removed profile is gone').not.toContain(target);
    // Then: the holder holds neither of them any more
    await agent.act(OPEN_PERSON_PROFILES, { params: { email: unique(holder.email) } });
    await agent.waitFor('this Access profiles tab has finished loading and lists the access profiles of this person');
    const held = await namesShown(agent, 'the name of every access profile listed on this Access profiles tab');
    expect(held).not.toContain(old);
    expect(held).not.toContain(target);
  });

  // "Points to note" has no brief id: these three carry a priority only.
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

  test('an access profile nobody holds is deleted without a dialog', onlyOn('msp', knownBug('27 Nov 2026: "Delete access profile" on a profile nobody holds opens a confirmation "Delete <name>?" ("No one holds it, so no one loses access.") with "Cancel" and "Delete access profile"', 'P2')), async ({ app, browser, screen, agent }) => {
    const profile = data.name('unheld');
    await openPage({ app, browser, screen }, '/');
    await createProfile(agent, profile);
    // Whatever follows the choice is what the test checks: the step itself must not judge it.
    await agent.act(LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, choose "Delete access profile" in that profile\'s row actions once, and stop at whatever the screen shows next, whether or not it asks anything; confirm nothing and type nothing', { params: { profile: unique(profile) } });
    await agent.assert('no dialog or confirmation is open');
    await agent.act(SEARCH_PROFILES, { params: { profile: unique(profile) } });
    expect(await profilesListed(agent)).not.toContain(profile);
  });
});
