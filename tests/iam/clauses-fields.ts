import type { ClauseMap } from '../../lib/brief.ts';

/** CLAUSES of user fields (custom-fields.msp.e2e.ts, custom-fields.direct.e2e.ts). Merged into CLAUSES by coverage.ts. */

const PUSHED = 'two fields the MSP organisation makes for its clients appear at once in each, and a client\'s own admin can neither change them nor add one with either label';
const OWED = 'a new person owes only the field they may edit, is not stopped by it, and is flagged incomplete for admins until the admin-owned field is filled';
const REACH = 'a client taken off a field gets its values back when added again, switching the field off and on keeps them, and deleting it needs delete and names the counts';
const MARKUP = 'a field label written as markup shows as those exact characters in a client';
const MARKUP_DIRECT = 'a field label written as markup shows as those exact characters, on the list and on a person';
const CLASH = 'a field the MSP makes with the label of a client\'s own field leaves the client\'s field as it was, and the clash is in the client\'s audit log';
/**
 * `alone` (custom-fields.msp.e2e.ts): fields for all clients, deleted again at the end. They exist for the whole test
 * (about 20 minutes plus about 40 seconds for each client no test made): the client made before them, every client on the
 * switcher that no test made (acme among them), and a client made after them are read.
 */
const ALL_CLIENTS = 'two fields the MSP organisation makes for all clients appear at once in a client made before them, then in every client of the tenant no test made, and in a client made after them';
const MARKUP_ALL = 'a field label written as markup, for all clients, shows as those exact characters on a person a client\'s admin opens';
const DIRECTORY = 'needs an LDAP connection whose run the test can start and an identity provider whose SCIM mapping the test can set (IEI)';

export const CLAUSES: ClauseMap = {
  'BEH-IAM-27': {
    'Text an admin writes into a field definition always shows as plain text, never as markup, in every organisation it reaches.': {
      // "every organisation it reaches": the MSP organisation where the field is made, a client of the test's own it applies
      // to (named, and for all clients), and a direct customer's one organisation
      // "Text an admin writes": the label everywhere; every other input of the field form into which an admin types words
      // (read from the form, which no trace has shown yet; the run prints them) gets the same markup and is read back on
      // the field's page, in the MSP organisation and the named client (MARKUP) and on the direct tenant (MARKUP_DIRECT)
      tests: [MARKUP, MARKUP_ALL, MARKUP_DIRECT],
    },
  },
  'EX-IAM-27.1': {
    'the label shows as those exact characters, and nothing runs.': { test: MARKUP_ALL },
  },
  'BEH-IAM-28': {
    'Fields an MSP pushes are read-only to its clients, reach every new client automatically, and a label clash is logged rather than overwritten.': {
      tests: [PUSHED, CLASH, ALL_CLIENTS],
    },
  },
  'SIT-IAM-13': {
    'Natasha creates two user fields in the MSP organisation for all clients: Employee ID, required and admin-owned, and Emergency contact, required and member-editable.': { tests: [ALL_CLIENTS, PUSHED] },
    'Both appear at once in every client. At Acme Healthcare Marcus sees them read-only and cannot add his own field with either label.': {
      tests: [ALL_CLIENTS, PUSHED],
      gap: '"every client": the client made before the fields, every client the switcher lists (read whole) that no test made, acme among them, and a client made after them are opened. Clients earlier test runs made (names holding "-e2e-", about 50 on 1 Dec 2026) are not opened one by one: each takes about 40 seconds, and the user allows fields for all clients to exist "for a few minutes" (2 Dec 2026), not the hour that would take; they are clients made before the fields, as the first one opened is. Marcus\'s read-only view is checked on fields pushed to named clients (PUSHED)',
    },
    "Acme's LDAP run fills Employee ID under that connection's mapping (IEI); for the SSO client, the IdP admin maps the published SCIM attribute (IEI).": { gap: DIRECTORY },
    'People owe only Emergency contact. It is asked on the details pages or in one dismissible line, and never stops anyone signing in.': { test: OWED },
    'People whose Employee ID is still empty are flagged as incomplete for their admins.': { test: OWED },
    'A client onboarded next month gets both fields by itself.': { test: ALL_CLIENTS },
    "Natasha removes Beta Innovations from Employee ID. Beta's values are hidden but kept and come back if she adds Beta again; deleting the field needs `delete` and names the counts.": { tests: [REACH], gap: 'open question for the brief\'s author: which counts the delete names (the organisations the field applies to, the people holding a value, or both); until answered the test requires at least one, and each it names must match what the test made' },
    'one definition, made once, filled in every client by whichever path knows the value, and nobody is blocked.': { tests: [ALL_CLIENTS, PUSHED, OWED, REACH], gap: `of the paths that know a value, the admin's (Employee ID) and the person's own (Emergency contact) are checked, the directory's ${DIRECTORY}` },
    'a required field blocks a sign-in or a save': { test: OWED },
    'a client admin can edit an MSP field': { test: PUSHED },
    'a person is asked for a value their directory writes': { gap: `needs a person whose directory writes a field: ${DIRECTORY}; that a person is not asked for a field only admins fill is checked by "${OWED}"` },
    'values vanish on archive or on a reach change': { tests: [REACH], gap: 'open question for the brief\'s author: "archive" appears nowhere else in the brief; the test reads it both ways BEH-IAM-12 allows ("Switching something off (a person, team, service account or field)"): the field archived and switched on again, and the person who holds the value disabled and enabled again. Whether it also means archiving (suspending or offboarding) a client organisation is not tried' },
    "a field's text renders as markup in a client": { test: MARKUP },
  },
};
