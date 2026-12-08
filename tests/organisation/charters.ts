import { type ModuleCharters, explorerNames } from '../../lib/charters.ts';
import { ADMIN_SESSION } from '../app/auth.ts';
import { ORGANISATION_PREFIX } from './organisation.ts';

/**
 * The organisation module's exploratory charters and the create forms for monkey (docs/testing.md → "Exploratory,
 * ad-hoc, monkey"). Brief: docs/organisation/acceptance-brief.md.
 *
 * lib/charters.ts appends the shared tenant's rule to every goal (every saved name starts with
 * `organisation-e2e-x-<id>-`; what the explorer did not create is opened only to read it). Explorers run on the
 * console's own context, not this module's, so each goal here also carries the module's rules: never offboard
 * anything, suspend only what the explorer created, never click a summary card it is not told to, and never
 * reload the page (the console is a single-page app; the user's rule).
 *
 * Routes: "/organizations" opened the client list (27 Nov 2026, it forwards to the tenant's own path), and the
 * attributes page was at ".../organization-attributes". My Organization has no route of its own (its address
 * carries the organization's id), so no charter starts there.
 */
const run = explorerNames(ORGANISATION_PREFIX);
const X = run.name('');
const contact = run.address('contact');
const SPA = 'Never reload the page or open an address yourself; move only through the navigation and the page\'s own controls. Never offboard any organization.';

export default {
  session: ADMIN_SESSION,
  prefix: ORGANISATION_PREFIX,
  monkey: [
    { route: '/organizations', form: 'the "Create organization" form', tenant: 'msp' },
    // Not "Create attribute": a fuzzer there can save a required attribute for all clients, which puts every client of
    // the tenant into Missing details (coverage.ts). The `attribute-inputs` charter covers that form under its rules.
  ],
  charters: [
    {
      id: 'create-journey',
      tenant: 'msp',
      persona: 'explorer',
      goal: `Starting at /organizations, create a client organization named "${X}gamma" with the contact email ${contact} through every step of "Create organization" like a first-time admin, then open it and check that every tab shows what you entered; then start another one named "${X}half", cancel it halfway, and check that nothing of it is left in the list. ${SPA} Report anything confusing, broken or inconsistent.`,
    },
    {
      id: 'lifecycle-journey',
      tenant: 'msp',
      persona: 'explorer',
      goal: `Starting at /organizations, create a client organization named "${X}voltaic" with the contact email ${contact} using "Skip setup & create", then from its row schedule its suspension for tomorrow, then choose "Suspend now", then reactivate it, reading after each step its row's status, clock and menu, and its page and audit log. Suspend or reactivate no other organization. ${SPA} Report anything confusing, broken or inconsistent.`,
    },
    {
      id: 'client-list-numbers',
      tenant: 'msp',
      persona: 'skeptic',
      goal: `Starting at /organizations, without changing anything, without opening any organization and without clicking the summary cards, compare the numbers on the summary cards with the status filter results, the pagination total and the rows of the table, and check that every row under a status filter carries that status; report every count or status that disagrees. ${SPA}`,
    },
    {
      id: 'client-page-facts',
      tenant: 'msp',
      persona: 'skeptic',
      goal: `Starting at /organizations, without changing anything, open one client organization whose name starts with "${ORGANISATION_PREFIX}-" and compare the facts in its header and the cards on its Overview with what its Details, Settings, Sites & Departments and Contacts tabs show; report every count, status or value that disagrees, and every figure that reads 0 or a dash where the tab shows something. ${SPA}`,
    },
    {
      id: 'essentials-inputs',
      tenant: 'msp',
      persona: 'fuzzer',
      goal: `Starting at /organizations, open "Create organization" and run this matrix on the Essentials step, judging each entry before the next: first, typed only and never saved, an empty name, a 1-character portal slug, a 41-character portal slug, a slug with capital letters, a slug with an underscore, an invalid contact email and the name of an organization already in the list; then, each saved with "Skip setup & create" and the contact email ${contact}, the name "${X}" followed by unicode and emoji, by <b>x</b>, by trailing spaces, and by padding to 200 characters; report validation that is missing or wrong and any saved name or slug that the list shows differently from what was typed. ${SPA}`,
    },
    {
      id: 'attribute-inputs',
      // Its goal keeps the attribute "for the MSP" and applied to no client: an MSP's form (a direct customer's has no scope).
      tenant: 'msp',
      persona: 'fuzzer',
      goal: `Starting at /organization-attributes, open "Create attribute" and run this matrix on the attribute name, judging each entry before the next: first, typed only and never saved, an empty name and the name of an attribute already in the list; then, each saved as an optional Text attribute kept for the MSP and applied to no client organization, "${X}" followed by unicode and emoji, by <b>x</b>, by trailing spaces, and by padding to 200 characters; never make an attribute required and never apply one to all client organizations; report validation that is missing or wrong and any saved name that the list shows differently from what was typed. ${SPA}`,
    },
  ],
} satisfies ModuleCharters;
