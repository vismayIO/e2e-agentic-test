// Shared by tests/iam/ and tests/organisation/: instructions for roles, access profiles, the organization switcher, and a client's sign-in link.

/**
 * Before every move through the left navigation. A created or opened profile or role stays in a drawer that covers
 * the navigation and closes with its "Close" button; on 27 Nov 2026 steps started there judged the page out of
 * reach, or opened "/motadata/roles" by its address. The conditional "only at the start, if a drawer is already open"
 * of runs 3 to 7 was read as a condition the step did not meet, and steps ended without acting (run 7).
 */
export const LEAVE = 'close any drawer, menu or dialog that is open, without changing anything in it; never open a page by typing its address. Then ';

/** A list in a form is closed by Escape only while it is open: on the form itself Escape closes the whole form (run 7). */
export const ESCAPE = 'Close an open list with Escape only while that list is open: Escape on the form itself closes the form';

/**
 * The builder's steps as the traces showed them: "Create role", name and "Description", "Next", the permission
 * "Read User", "Save role". Ticking "Read User" opens its scope panel; in run 4 the agent took that for an unticked
 * box and kept toggling it, so it is ticked once and its scope is left as offered.
 */
export const CREATE_ROLE = LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step tick the checkbox "Read User" once and tick nothing else; a panel with its scope opens when it is ticked: leave that scope as it is and do not tap "Read User" again. Then press "Save role" once and stop when the role has been saved';

/**
 * A role given directly to one person, with no end date: the direct customer's way (a single organisation uses role
 * assignments, brief "Points to note"). The form's words are those of 1 Dec 2026: the person's "Roles" tab, "Add
 * role", a list of roles with a search, "Next", the "Expiry" step with "Set an expiry" (off: "Off means permanent
 * access"), "Assign 1 role", and the notice "1 role assigned". The tab's row did not show the role's name that day, so
 * the step ends on the notice, not on the row.
 */
export const GIVE_ROLE = LEAVE + 'open "Users" from the left navigation, empty its "Search users" box, type exactly {email} into it, open the profile of the person with that email and its "Roles" tab, and press "Add role". Search the roles for {role}, tick {role} and no other role, and press "Next". Leave "Set an expiry" off, so that there is no end date, press "Assign 1 role" once, and stop when the app says the role was assigned and the person\'s "Roles" tab is shown again';

/** A role with every permission the builder offers: the brief's "full admin permissions" (one custom role). */
export const CREATE_FULL_ROLE = LEAVE + 'open "Roles" from the left navigation, press "Create role", name the role {role} and type {description} as its "Description", and press "Next". On the permissions step give the role every permission it offers: if the step has a choice that selects them all, use it once; otherwise tick each permission once. A panel with its scope opens when one is ticked: leave each scope as it is and do not tap a ticked checkbox again. Then press "Save role" once and stop when the role has been saved';

/** An access profile carrying {role} over the one organisation {organisation}, "Access to all organizations" off. */
export const CREATE_PROFILE_OVER = LEAVE + `open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for the one organization {organisation}. In the form, choose {role} in the list of roles and close that list; leave the switch "Access to all organizations" off; open "Select organizations", choose {organisation} and close that list too; then create the profile once. ${ESCAPE}. Stop when the profile has been created`;

/** An access profile carrying {role} with "Access to all organizations" on. */
export const CREATE_ALL_ORGS_PROFILE = LEAVE + `open "Access profiles" from the left navigation and create an access profile named {profile} that carries the role {role} for all organizations, not for a list of named ones. In the form, choose {role} in the list of roles and close that list before you choose the organizations; turn on the switch "Access to all organizations", then create the profile once. ${ESCAPE}. Stop when the profile has been created`;

/**
 * Gives the profile whose drawer is open to one person, ending on {date} (tomorrow): a test person given powers holds
 * them for a day at most, even when a check fails before the test revokes them.
 */
export const GIVE_UNTIL = 'in the drawer of the access profile {profile} now open, open its "People" tab and press "Add people"; do not press "Edit". Type {email} in "Search people", tick {person} and nobody else, and press "Next". Turn on "Set an expiry" and set the end date to {date}, tomorrow, choosing a custom date if none of the offered lengths ends then; then press "Assign 1 person" once. Stop when the "People" tab lists {person} under "Assigned directly"';

/** Opens a profile's holders, and revokes one person's row there. */
export const REVOKE_HOLDER = LEAVE + 'open "Access profiles" from the left navigation, type {profile} in "Search access profiles", replacing whatever it holds, open that access profile and its "People" tab, revoke the row of {person} on it only, confirm it, and stop when the people who hold the profile are shown again';

/** The switcher, searched for one organisation: it lists every client (52 on 1 Dec 2026). Nothing is chosen. */
export const SWITCHER = 'press "Organization switcher and account" in the navigation, type {client} in its "Search organizations", and stop when the organizations it then offers are shown; choose none of them';
export const SWITCHER_NAMES = 'the name of every organization the open organization switcher offers';

/**
 * A client's sign-in link, as the brief has it: its MSP's address followed by its slug (organisation brief, "Portal
 * slug": "a client's address under its MSP, as in northbridge.motadata.com/gamma-solutions"). On 1 Dec 2026 a client's
 * Branding tab showed "<slug>.motadata.com" instead (the organisation module's known bug); no run has yet opened
 * either address signed out. Relative to the tenant's address (APP_URL_MSP).
 */
export const clientLink = (slug: string) => `/${slug}`;
