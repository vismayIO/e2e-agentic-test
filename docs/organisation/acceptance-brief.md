# Organization Management and Identity (SSO, SCIM) — Scenario Brief

**Updated** 2026-11-25 · **Owner** Organization Management PM, Om Vekariya · **Readers** engineering, leadership, other module PMs

## How to read this

This brief describes how Organization Management (OM) and the sign-in and provisioning parts of Identity & Email
Integration (IEI) are expected to work for real customers. It sits before engineering's test cases and supports them;
it is not a list of test steps.

It covers all of OM, and from IEI: SSO connections, JIT, Require SSO, break-glass accounts and SCIM setup. Directory
sync (LDAP), scheduled SSO sync, email integration and setup from an identity provider's marketplace app are not
covered here.

- **Situations (part 1)** are real ways customers use these modules, end to end. They are representative examples,
  not a full list. Engineering works from the full product documentation and covers what lies beyond these stories.
- **Expected behaviours (part 2)** apply across every situation, including ones not written here. Each has a
  priority: **P0** a failure would go unnoticed, would cross from one customer to another, or could not be undone;
  **P1** a failure is visible and can be put right; **P2** polish, where nobody loses access or data.
- **Examples (part 3)** show selected behaviours as one concrete case each.
- **Points to note (part 4)** are specific behaviours and edge cases worth keeping in mind.
- **Configurations (part 5)** are the customer set-ups the situations run under.

Test cases can cite the brief's IDs (`SIT-OM-08`, `BEH-IEI-04`, `EX-OM-15.1`, `CFG-OM-B`) to trace back to the
business need. IDs keep their module code, OM or IEI. Numbering has gaps; IDs do not change.

## Words used here

- **Client organization**, or **client.** One of an MSP's customers. **My Organization** is the MSP's own. A
  **direct organization** belongs to a customer with no MSP.
- **Client admin** and **direct admin.** A client's or a direct customer's own admin, working in their own
  organization.
- **An admin allowed to …** Access is written as permissions, as the OM and IEI permission catalog lists them, for
  example "an MSP admin allowed to offboard organizations". Roles are named only when a customer builds them.
- **Essentials.** The first step of Create organization: name, contact email and portal slug. **Skip setup &
  create** makes the client from Essentials alone; **Save & create organization** makes it after every step.
- **Portal slug.** A client's address under its MSP, as in northbridge.motadata.com/gamma-solutions. **Custom URL.**
  An organization's own domain.
- **Missing details.** The mark on a live client whose system fields (website, address, industry, employee range)
  or required attributes are not all filled.
- **Attributes.** Fields the MSP defines for its clients, or a direct admin for their organization. Each is kept for
  the MSP, shared to view or shared to edit. An organization holds its own **attribute values**.
- **MSP note** and **tags.** The MSP's own note and labels on a client. The client never sees them.
- **Primary contact.** A client's main contact, made from the Essentials email. Contacts have no platform access.
- **Suspend**, **Reactivate** and **Offboard** are the lifecycle actions on a client. A **scheduled** suspension waits
  for its chosen time.
- **Hold** and **purge.** The hold is the 7 days between offboarding and the purge, which deletes the client's data.
- **Configuration health** and **Needs attention.** Cards on a client's Overview: how much of its setup is done, and
  what needs an admin now.
- **Connection.** One SSO link to an identity provider. **Live** means members see its button.
- **Require SSO.** SSO is the only way in for members.
- **Break-glass account.** A member who can still sign in with an email code when SSO is required.
- **JIT.** A member is made on their first SSO sign-in.
- **SCIM.** The identity provider pushes joiners and leavers. **Failing** means its pushes are refused.
- **OneOps** is the product as customers see it.
- Steps owned by other modules end with **(TM)** Tenant Management or **(IAM)** Identity and Access.

---

## 1. Situations (14)

People and organizations come from the mock's seed data, so a story can be run against the mock as written.

### SIT-OM-01 — "We signed a new client this morning. Get them set up before lunch."

**Who:** Hardik Vala and Om Vekariya, MSP admins allowed to create and edit organizations  ·  Where: CFG-OM-B, CFG-OM-F  ·  Journeys: OM-01, OM-05

**The story:**

1. Hardik opens Create organization and types Gamma Solutions and its contact email. The slug fills in as gamma-solutions; finserve-bank is refused as taken.
2. He fills the other steps: business details, security policy, an allowed domain, a first site as headquarters, a theme color, tags and the required Account Manager.
3. He presses Save & create organization. The client exists, with its portal at northbridge.motadata.com/gamma-solutions.
4. A colleague who cancels halfway through leaves nothing behind.
5. For the next client Om fills only Essentials and presses Skip setup & create. It is Active at once and shows Missing details.
6. A week later Hardik fills Edit details, and the mark goes.

**Success looks like:** One save and the client is ready. Nobody finds a half-made organization later.

**Watch for:** anything left after Cancel; two clients with one slug; a slug edited after create; Skip setup & create refusing while a required attribute is empty; the mark clearing too early or never.

**Related behaviours:** BEH-OM-03, BEH-OM-04, BEH-OM-18, BEH-OM-19, BEH-OM-20, BEH-OM-25.

**Depends on:** TM: the MSP tenant exists (JOURNEY-TM-01). IAM: both hold the permission to create organizations (JOURNEY-IAM-09).

### SIT-OM-03 — "We signed up directly. Our organization should just be there."

**Who:** Pratik Patel, Lighthouse Analytics' tenant owner, with the admin permissions  ·  Where: CFG-OM-A  ·  Journeys: OM-10, OM-03, OM-05, IEI-01

**The story:**

1. Lighthouse Analytics finishes its signup (TM). Pratik lands on My Organization, already Active, with its portal at lighthouse.motadata.com.
2. He sees no client list, no Suspend or Offboard, no contacts, no tags and no setup wizard.
3. He sets the security policy, adds an allowed domain and two sites, and defines an attribute with no scope to choose.
4. He adds an SSO connection for Microsoft Entra and enters its Issuer URL, Client ID and secret.
5. Test & activate passes, and "Continue with Microsoft Entra ID" is on the sign-in screen.
6. A signup that fails partway leaves neither a tenant nor an organization (TM).

**Success looks like:** Pratik runs his own organization and its sign-in from the first day, and sees nothing only an MSP needs.

**Watch for:** a lifecycle action reachable by link or API; a tenant with no organization, or the reverse; an attribute screen asking for a scope; the secret shown again.

**Related behaviours:** BEH-OM-03, BEH-OM-08, BEH-OM-18, BEH-OM-24, BEH-IEI-01, BEH-IEI-02.

**Depends on:** TM: the direct tenant and its subdomain exist (JOURNEY-TM-01). IAM: Pratik holds the admin permissions (JOURNEY-IAM-12, JOURNEY-IAM-09).

### SIT-OM-04 — "Tighten Finserve's sign-in, and let only their own people join."

**Who:** Om Vekariya, an MSP admin allowed to change security policy and allowed domains  ·  Where: CFG-OM-B  ·  Journeys: OM-03

**The story:**

1. Finserve Bank's auditors ask for shorter sessions and fewer sessions per person.
2. Om lowers the session timeout and the session limit. The section shows two unsaved changes.
3. He saves. People above the new limit lose their oldest sessions (IAM). He is not shown a count first.
4. He adds partners.finserve.com. Pinecrest Insurance already lists finserve.com, and both stand.
5. A new Pinecrest hire with a finserve.com address is invited by hand, not placed by domain (IAM).

**Success looks like:** Finserve signs in under the stricter policy the same day. No other client changes.

**Watch for:** a value saved outside the range; an unsaved draft applying; a domain refused because another client uses it; a person placed by their email domain.

**Related behaviours:** BEH-OM-18, BEH-OM-19, BEH-OM-01, BEH-OM-25.

**Depends on:** IAM: sign-in, sessions and invitations enforce what OM stores (JOURNEY-IAM-01, JOURNEY-IAM-03, JOURNEY-IAM-04).

### SIT-OM-05 — "Acme wants its portals on its own domain, in its own colors."

**Who:** Sahil Thadani, Acme Healthcare's client admin  ·  Where: CFG-OM-C, CFG-OM-D  ·  Journeys: OM-04

**The story:**

1. Sahil picks a theme color, uploads Acme's logos and presses Apply. Acme is on Enterprise, so he hides the Powered by footer.
2. He sets support.acmehealth.org as Acme's Custom URL, copies the CNAME record and presses Verify.
3. The portals keep their default addresses until the certificate is issued.
4. Partner Portal's own domain fails verification. Customer Support keeps working.
5. He makes Customer Support the primary portal. The old primary can now be deleted; the new one cannot.

**Success looks like:** Acme's customers see Acme, at Acme's address, with no help from the MSP.

**Watch for:** a portal answering on a custom domain before its certificate exists; one portal's failure taking another down; a hostname another customer uses being accepted; the primary portal being deletable.

**Related behaviours:** BEH-OM-02, BEH-OM-22, BEH-OM-23.

**Depends on:** IAM: Sahil holds the client admin's permissions in Acme only (JOURNEY-IAM-09).

### SIT-OM-06 — "Voltaic has not paid. Lock them out on the first, and bring them back the day they pay."

**Who:** Om Vekariya, an MSP admin allowed to suspend and reactivate; Kevin Parashar, a technician  ·  Where: CFG-OM-B  ·  Journeys: OM-06

**The story:**

1. Om schedules Voltaic Energy's suspension for the 1st at 09:00, for non-payment. The primary contact will be told.
2. Voltaic's row shows a clock. Until the 1st it works as normal.
3. At 09:00 every Voltaic session ends and sign-in is refused by every method, break-glass included (IAM).
4. Kevin no longer reaches Voltaic. Its settings and SSO setup can be read but not changed, and its portals show a paused page.
5. Every other client carries on. A person removed in Voltaic's Okta meanwhile is still switched off (IAM).
6. The invoice is paid and Om reactivates. People, teams, settings, portals, slug and SSO are as they were.

**Success looks like:** The cut happens on the agreed minute and hits only Voltaic. One press brings it back.

**Watch for:** the suspension firing early or never; a live session after 09:00; another client affected; settings still editable; the suspension lifting by itself; a check blocking reactivation; a leaver coming back with access.

**Related behaviours:** BEH-OM-11, BEH-OM-12, BEH-OM-13, BEH-OM-10, BEH-IEI-06.

**Depends on:** IAM: sessions end, sign-in is refused and staff access is withdrawn and restored for one organization (JOURNEY-IAM-03, JOURNEY-IAM-01, JOURNEY-IAM-08).

### SIT-OM-08 — "Beacon Legal has left us. Close them down for good, and only them."

**Who:** Om Vekariya, an MSP admin allowed to offboard; Hardik Vala, not allowed  ·  Where: CFG-OM-B  ·  Journeys: OM-07

**The story:**

1. Om means to offboard Beacon Legal LLP but opens Finserve Bank. The summary names Finserve, and he cancels. Finserve is untouched.
2. Hardik finds no Offboard on any row, and a direct call is refused.
3. On Beacon, step 1 shows open tickets will close and SSO and SCIM will be cut. Om picks a reason and switches on the export.
4. He mistypes the code five times, and the step locks for 15 minutes. Later he ticks the consent and enters a fresh code.
5. Beacon's people are deactivated, its portals go offline and its connections stop (IAM). A link to the export is emailed to him. Other clients keep working.
6. On day 4 the primary contact is told of the purge. On day 7 Beacon's data is gone for good.

**Success looks like:** The one action that cannot be undone needs the right person, the right client and a real code, and the data goes on the date promised.

**Watch for:** anything changing after Cancel; a used or expired code working; the lock cleared by reopening; Offboard reachable without the permission; an offboarding that runs twice; another client touched; data left after day 7.

**Related behaviours:** BEH-OM-15, BEH-OM-17, BEH-OM-08, BEH-OM-10, BEH-OM-04.

**Depends on:** IAM: every member is deactivated and Om's email is verified for the code (JOURNEY-IAM-06, JOURNEY-IAM-08).

### SIT-OM-11 — "Two hundred clients. Show me the ones that need me today."

**Who:** Hardik Vala, an MSP admin  ·  Where: CFG-OM-B, CFG-OM-E  ·  Journeys: OM-08, OM-09

**The story:**

1. Hardik filters Client organizations to Suspended, then to clients tagged Renewal Q3.
2. He searches "finserve" and finds the client by its domain. Northbridge's own organization is never in this list.
3. He opens Finserve Bank. Its header and facts appear at once.
4. Needs attention shows that Finserve's SCIM is Failing, and opens that section.
5. The members source is slow today. That card shows a retry, and the rest of the page works (IAM).
6. He adds an MSP note. Finserve's own admin never sees it.

**Success looks like:** Hardik finds today's work in seconds, and one slow source never blocks him.

**Watch for:** a filter returning the wrong rows; My Organization suspendable by any path; the page blocking on one slow source; a missing figure reading as zero; the MSP note visible to the client.

**Related behaviours:** BEH-OM-07, BEH-OM-08, BEH-OM-02, BEH-IEI-05.

**Depends on:** IAM: member lists and counts per organization (JOURNEY-IAM-06).

### SIT-OM-12 — "Load our 300 sites and the whole department tree from a spreadsheet."

**Who:** Ajay Thakkar, Finserve Bank's client admin  ·  Where: CFG-OM-D  ·  Journeys: OM-02

**The story:**

1. Ajay uploads 300 branches. The import runs while he keeps working.
2. A notice says 296 were imported. Import history gives a reason beside each of the four bad rows, and he loads them again.
3. His departments file names a parent that does not exist. That row and its children are skipped.
4. He makes London HQ the headquarters. The old HQ loses the mark at once.
5. He deletes a department. Its sub-departments go with it, and people records show "Deleted department" (IAM).

**Success looks like:** Finserve's real structure is in place in an afternoon, and every row is accounted for.

**Watch for:** a row dropped without a reason; a child with no parent; two HQs at once; a file over 1,000 rows or 2 MB accepted.

**Related behaviours:** BEH-OM-20, BEH-OM-02.

**Depends on:** IAM: people records reference sites and departments (JOURNEY-IAM-06).

### SIT-OM-13 — "Every client must carry an account manager and its contract details."

**Who:** Om Vekariya, an MSP admin allowed to manage organization attributes; Sahil Thadani  ·  Where: CFG-OM-B, CFG-OM-D  ·  Journeys: OM-05

**The story:**

1. Om adds Account Manager, required and kept for the MSP, and Compliance frameworks, which clients can edit.
2. Account Manager has no default, so each of the 50 clients shows Missing details until it is filled. The optional Compliance frameworks never causes the mark.
3. Sahil opens Acme's details. He edits Compliance frameworks, but never sees Account Manager.
4. Om tries to change an attribute's type. It is locked.
5. He deletes an old attribute. Its values leave every page and filter.

**Success looks like:** The MSP holds the facts it needs on every client, and clients see only what was shared.

**Watch for:** an MSP-only attribute visible to a client; a type change getting through; an existing value overwritten; a deleted attribute still usable as a filter.

**Related behaviours:** BEH-OM-24, BEH-OM-03, BEH-OM-02.

**Depends on:** IAM: Sahil holds the client admin's permissions in Acme only (JOURNEY-IAM-09).

### SIT-OM-14 — "Acme runs its own side, and never sees another client."

**Who:** Sahil Thadani, Acme Healthcare's client admin, given the permissions to manage its sign-in and its security policy; Kevin Parashar, an MSP technician without it  ·  Where: CFG-OM-D  ·  Journeys: OM-09, IEI-01

**The story:**

1. Sahil signs in and lands on Acme's page, not on a list (IAM).
2. He edits Acme's details and replaces the primary contact. Removing it is not offered.
3. He has no Suspend, Offboard, MSP note or tags. He shortens Acme's session timeout, and opens View audit log.
4. He adds a "Contractor Okta" connection for Acme, with JIT off.
5. Kevin can read Acme's Authentication section but has no Add, switch or menu. A direct call is refused and audited.
6. Sahil pastes a link to Finserve Bank's page. He is refused and sees nothing of Finserve.

**Success looks like:** The MSP and the client each run their own part, and no client reaches another's.

**Watch for:** another client's record or connections reachable by link, search or API; a lifecycle action reachable; a security policy or sign-in change without its permission; the primary contact removable.

**Related behaviours:** BEH-OM-01, BEH-OM-02, BEH-OM-08, BEH-OM-10.

**Depends on:** IAM: Sahil's account lives in Acme and reaches only it; roles carry the permissions (JOURNEY-IAM-01, JOURNEY-IAM-09).

### SIT-OM-16 — "SOC 2 and GDPR review: prove who closed Beacon Legal, and that its data is gone."

**Who:** Om Vekariya; Northbridge's external auditor  ·  Where: CFG-OM-B  ·  Journeys: OM-07

**The story:**

1. The auditor asks how Beacon Legal LLP was closed.
2. Om shows the trail: who offboarded it, when, the reason, the consent and the verified code.
3. During the hold Beacon was read-only, and only Northbridge's admins could reach its data.
4. On day 7 the purge ran. Only the offboard and purge events remain, with names hashed.
5. The auditor asks whether anyone could have delayed or hurried the purge. Nobody could.

**Success looks like:** A clean answer from the trail alone, with nothing kept that should have gone.

**Watch for:** a lifecycle change with no actor or reason; personal data in the events that remain; a Beacon record readable after the purge; an action that moves the purge date.

**Related behaviours:** BEH-OM-25, BEH-OM-17, BEH-OM-15.

**Depends on:** TM: the audit trail can be browsed and exported (JOURNEY-TM-04). IAM: deactivated members' personal data is erased (JOURNEY-IAM-14).

### SIT-IEI-01 — "Acme's people should sign in with their own Okta from Monday."

**Who:** Om Vekariya, an MSP admin allowed to manage a client's sign-in  ·  Where: CFG-OM-C  ·  Journeys: IEI-01

**The story:**

1. Om adds a connection in Acme Healthcare's Authentication section and picks Okta and SAML.
2. He copies OneOps's two values into Acme's Okta app, then uploads Okta's metadata file and checks the values it filled in.
3. He labels it "Acme Corp SSO" and turns JIT on. Test & activate passes.
4. The sign-in screen shows "Continue with Acme Corp SSO" above "Email me a sign-in code".
5. A nurse signs in through Okta for the first time, enters her name and gets an account with the default role (IAM).
6. Months later Okta changes its signing certificate. Om uploads the new file and picks the wrong certificate. The re-test fails and the live setup stays. He picks the other one and it passes.

**Success looks like:** Acme's staff sign in with the Okta account they already have, and a bad edit never breaks sign-in.

**Watch for:** a button before a test passed; copied values that OneOps later changes; JIT giving more than the default role; an untested certificate going live.

**Related behaviours:** BEH-IEI-01, BEH-IEI-02, BEH-IEI-03.

**Depends on:** OM: Acme exists (JOURNEY-OM-01). IAM: the sign-in screen shows live connections and JIT makes the member (JOURNEY-IAM-01, JOURNEY-IAM-05).

### SIT-IEI-02 — "Require SSO for Acme, but make sure someone can still get in if Okta goes down."

**Who:** Sahil Thadani, Acme's client admin, allowed to manage its sign-in; Dana Whitfield, an Acme admin  ·  Where: CFG-OM-D  ·  Journeys: IEI-01

**The story:**

1. Sahil switches Require SSO on. A dialog says Acme has no break-glass account yet.
2. He closes it and adds Dana Whitfield and himself from Acme's active members.
3. He switches Require SSO on. Members now see only the Okta button.
4. He removes his own account. Dana's is the last, and it cannot be removed while SSO is required.
5. Okta goes down for an hour. Dana opens the break-glass link and signs in with an email code (IAM).
6. Later Sahil switches off Acme's last live connection. Require SSO turns off by itself, and the admins are told.

**Success looks like:** Acme signs in through Okta only, and an Okta outage never locks Acme out.

**Watch for:** Require SSO on with no live connection; the last account removable; a fourth account; a guest offered; Require SSO coming back on by itself.

**Related behaviours:** BEH-IEI-04, BEH-IEI-02, BEH-OM-08.

**Depends on:** IAM: the sign-in screen enforces Require SSO and the break-glass sign-in (JOURNEY-IAM-01, JOURNEY-IAM-02).

### SIT-IEI-03 — "Finserve's HR runs joiners and leavers in Okta. Connect it once."

**Who:** Ajay Thakkar, Finserve Bank's client admin, allowed to manage its provisioning  ·  Where: CFG-OM-D  ·  Journeys: IEI-02, IEI-06

**The story:**

1. Ajay opens SCIM provisioning, picks Okta, copies the Base URL and the credential, shown once, and presses Finish. SCIM is Active and says "No push yet".
2. A new hire is added in Okta and arrives in OneOps. A leaver is removed in Okta and is switched off (IAM).
3. Ajay rotates the credential but forgets to paste it into Okta. The old one stops at once.
4. Okta's next push is refused. The card turns Failing with the reason, and Finserve's admins are told once.
5. He pastes the new credential into Okta. The next push succeeds, and the card is Active again by itself.
6. A year later Finserve moves to Entra and Ajay revokes SCIM. People already provisioned stay, and the page says how many are no longer removed automatically.

**Success looks like:** People come and go in OneOps as they do in Okta, and a break shows where the admin already looks.

**Watch for:** the credential shown twice; an old credential working after rotation; a push for another organization accepted; people removed by the revoke; a notice on every retry; Failing that never clears.

**Related behaviours:** BEH-IEI-05, BEH-IEI-06, BEH-OM-01.

**Depends on:** IAM: the SCIM endpoint makes and switches off members (JOURNEY-IAM-05, JOURNEY-IAM-06). OM: the Overview reads SCIM state (JOURNEY-OM-09).

---

## 2. Expected behaviours (25)

### Boundaries and permissions

| id        | expected behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | priority | why it matters                                                                                 |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| BEH-OM-01 | Everything an organization holds is its own: record, settings, sites, departments, contacts, attribute values, portals, audit entries, SSO connections, break-glass list and SCIM credential. No client of an MSP can see or change another's, by screen, link, search or API. A SCIM credential works only for its own organization.                                                                                                                                                                                                                                                              | P0       | The other client, whose records or sign-in setup would reach the wrong customer.               |
| BEH-OM-02 | A client's own admin works only in their own organization. They change its details, sites, departments, contacts, branding, portals, custom domains and the attribute values shared for editing. They can always change its security policy, which the MSP cannot block, and its allowed domains when the MSP has given them that permission. They can open the audit log link. They never see the MSP note, the tags or MSP-only attributes.                                                                                                                                                                                       | P1       | The MSP, if its private notes reach the client; the client, if it cannot keep its own details. |
| BEH-OM-08 | Sensitive actions need their own permission, and the server refuses and audits what a screen hides. Only an admin allowed to suspend runs Suspend and Reactivate, and only an admin allowed to offboard runs Offboard, in each case only on a client organization; My Organization and a direct organization can never be suspended or offboarded. Only an admin allowed to manage an organization's sign-in or provisioning changes its SSO, Require SSO, break-glass list or SCIM; anyone else at most reads. A client's Require SSO never affects MSP staff, who have no account in the client. | P0       | A client offboarded by the wrong person, or a rogue connection that makes accounts unnoticed.  |

### Creating and finding clients

| id        | expected behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | priority | why it matters                                                                                  |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| BEH-OM-03 | A client organization exists only once the admin presses Save & create organization or Skip setup & create. It is written in one go, and Cancel leaves nothing. The name is unique in the tenant. Skip setup & create works once Essentials is filled, even with required attributes empty. A live client shows Missing details until its system fields and required attributes are filled, and stays Active. A required attribute added later with no default puts older clients into Missing details too. A direct customer's organization is made with its tenant: both exist or neither. | P1       | An MSP left with half-made clients, or one that loses track of which clients owe it details.    |
| BEH-OM-04 | A portal slug is 2 to 40 lowercase letters, digits or hyphens. It is refused when another organization in the tenant holds it or it is a reserved word; of two admins racing, one wins. It never changes after create. Suspension never frees it; offboarding frees it at the purge, 7 days later. A returning client is a new organization and may then take the old name and slug.                                                                                                                                                                                                         | P0       | A client whose portal answers at another client's address.                                      |
| BEH-OM-07 | The MSP's list holds client organizations only, in every status until the admin picks one. Search and filters run over all clients, not only the page loaded, and every attribute and tag can be a filter. A client's page opens without waiting on another module: a slow source shows its own retry, and a missing figure never reads as zero. Configuration health counts allowed domains, SSO, SCIM and security policy; SSO counts with one live connection, and SCIM while it is on.                                                                                                   | P1       | An MSP with 200 clients who cannot find one, or who believes a client is set up when it is not. |
| BEH-OM-10 | Contacts exist on client organizations only, with no platform access. Each client has one primary contact, made from the Essentials email; it can be replaced but never removed, and replacing it changes who gets the notices. Suspend, reactivate and offboard always tell the primary contact, plus any contacts the admin ticks.                                                                                                                                                                                                                                                         | P1       | A client cut off with no warning.                                                               |

### Suspension and offboarding

| id        | expected behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                        | priority | why it matters                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| BEH-OM-11 | Suspending a client ends its members' sessions, refuses sign-in by every method, and removes MSP staff access. Its portals show a paused page, and its configuration can be read but not changed; the MSP can still change the MSP note, tags and contacts. Every other organization carries on. It applies fully or not at all.                                                                                                                          | P0       | The MSP, whose suspended client keeps working unnoticed; or every other client, if the whole MSP tenant stops. |
| BEH-OM-12 | A suspension can be set up to 365 days ahead, never in the past. Until then the client stays Active, with a clock in the list, and offers Suspend now and Cancel suspension. Any lifecycle change cancels the schedule. A lifecycle action on a client whose state changed since the screen loaded is refused, and nothing is applied twice.                                                                                                              | P1       | A client cut off at the wrong moment, or two admins acting at once.                                            |
| BEH-OM-13 | A suspension never lifts by itself. Reactivation is a person's action. It brings back exactly what was there, with nothing to re-enter, and no check ever blocks it.                                                                                                                                                                                                                                                                                      | P0       | The MSP, whose hold lifts unnoticed; or a client left suspended by a check.                                    |
| BEH-OM-15 | Offboarding runs only after the admin has seen the impact, ticked the consent and entered a six-digit emailed code. The code works once and lasts 10 minutes; resend stops after 3; five wrong codes in 15 minutes lock the step for 15 minutes. It then ends every member's access, takes portals offline, cuts SSO and SCIM and sets the client Offboarded, all together or not at all. Other clients keep running, and nothing brings the client back. | P0       | A client offboarded by mistake or half-closed.                                                                 |
| BEH-OM-17 | When the export is switched on, a link to a snapshot is emailed once the offboarding completes. The data is held for 7 days, read-only, for the MSP's admins only, who can still export it. The primary contact gets a purge notice on day 4. On day 7 everything is deleted for good, with no override. Only the offboard and purge audit events remain, with names hashed.                                                                              | P0       | A former client whose data stays, or goes early.                                                               |

### Settings, structure and portals

| id        | expected behaviour                                                                                                                                                                                                                                                                                                                                                                                                                    | priority | why it matters                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------- |
| BEH-OM-18 | Every organization sets its own session timeout and concurrent session limit within the platform's range; the MSP sets no limits of its own for its clients. Edits are a draft until saved. A value outside the range is refused, and of two saves at once the second is refused. Lowering the limit ends the oldest sessions of people above it. A shorter timeout applies from each session's next check.                           | P1       | A client whose sessions run longer than allowed, or members surprised by sign-outs. |
| BEH-OM-19 | Allowed domains belong to one organization, and one domain may sit on several. Zero domains is valid and means invite-only. No organization claims a person by domain (IAM), so a shared domain never puts anyone in either organization.                                                                                                                                                                                             | P1       | A client blocked from its own domain because another client has it.                 |
| BEH-OM-20 | Site and department names are unique within an organization. At most one site is the headquarters. Deleting a department deletes its branch, after a warning with the count. A deleted site or department reads "Deleted site" or "Deleted department" elsewhere, and a renamed one shows its new name. A CSV import takes the good rows and skips the bad, up to 1,000 rows and 2 MB, and its results file gives every row's reason. | P1       | Other modules that read "the HQ" and get two; an admin who misses refused rows.     |
| BEH-OM-22 | A Custom URL or a portal's own domain is proved by a CNAME record only. Until it is verified with a valid certificate, the portal keeps its default address over HTTPS. One portal's failed domain never affects another. Each organization has one primary portal, which cannot be deleted.                                                                                                                                          | P1       | A client whose portal stops answering.                                              |
| BEH-OM-23 | A hostname already used by any organization's Custom URL or portal on the platform is refused, and so is a Motadata host. The platform issues each certificate itself once a domain is verified; nobody uploads one.                                                                                                                                                                                                                  | P0       | The other customer, whose portal traffic could be claimed.                          |
| BEH-OM-24 | An attribute's type is picked first from twelve and never changes. Required and Default are separate. Edit details saves only once every required attribute that person may edit has a value, and changes only the fields they changed. Narrowing an attribute's scope, or deleting it, hides its values everywhere.                                                                                                                  | P1       | An MSP who loses client values.                                                     |

### Audit

| id        | expected behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                             | priority | why it matters                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ----------------------------------------------------------------------------- |
| BEH-OM-25 | Every create, edit, lifecycle change, setting change, attribute change, MSP note and tag change, and every sign-in or provisioning setup change, writes one lasting audit entry saying who, when and what. A lifecycle change also records from, to and reason. A refused action is recorded; viewing is not. A page's audit log shows only that organization's events. A client admin sees the View audit log link; the audit module's own permission decides what they read. | P0       | An auditor, or a client asking who changed its setup, with a gap nobody sees. |

### Sign-in and provisioning

| id         | expected behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | priority | why it matters                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| BEH-IEI-01 | A connection serves sign-ins only after a live test of its values passes. A new certificate, secret or URL on a live connection is tested first, and the old setup keeps serving until it passes. A connection switched back on is tested again. At most 10 tests per organization per hour.                                                                                                                                                                                                                                                                                                                                      | P0       | Every member, under Require SSO: a broken edit that goes live locks everyone out.                           |
| BEH-IEI-02 | The sign-in screen shows one labelled button per live connection, then "Email me a sign-in code" unless SSO is required. Nothing routes by email domain. A connection's protocol and the values the admin copies into the identity provider never change once set. Imported values are shown for review, and a saved secret is never shown again.                                                                                                                                                                                                                                                                                 | P1       | Members who cannot find their button; an admin whose provider was set up with values that later change.     |
| BEH-IEI-03 | JIT is per connection and off by default. When on, a first sign-in makes the member once, with the default role and the mapped email (IAM), and the member enters their own name. A JIT member is never taken over or removed by SCIM. A live connection must be switched off before it is deleted, and neither touches the members it made.                                                                                                                                                                                                                                                                                      | P1       | An admin who believes SCIM will remove JIT-made leavers.                                                    |
| BEH-IEI-04 | Require SSO never goes on without a live connection. With no break-glass account, the admin must acknowledge the risk; that is audited and a warning stays. An organization has up to three break-glass accounts, chosen from its own active members who are not guests. They sign in with an email code through the break-glass link (IAM). A break-glass member who is switched off cannot sign in; their place counts as empty and can be refilled. The last one cannot be removed while SSO is required. Switching off the last live connection turns Require SSO off and tells the admins; it never comes back on by itself. | P0       | The whole organization, locked out with nobody able to fix it.                                              |
| BEH-IEI-05 | Each organization has one SCIM connection. Its credential is issued on Finish and shown in full once, and SCIM is Active at once, with no test. Rotation stops the old credential at once, at most 5 times an hour. Revoking refuses every later push and leaves provisioned people as they are; the admin is told how many are no longer removed automatically. A refused push turns the card Failing; admins are told once, and it returns to Active on the next accepted push.                                                                                                                                                 | P0       | The organization, if a credential can be read later; leavers who keep access after a revoke, unnoticed.     |
| BEH-IEI-06 | While a client is suspended, its connections, Require SSO, break-glass list and SCIM stay as they are, read-only, and SCIM still applies pushes, so a person who leaves meanwhile stays switched off. Reactivation brings them back untested. Offboarding stops every connection and the SCIM credential at once, for good.                                                                                                                                                                                                                                                                                                       | P1       | A former client whose provider can still push or sign in; a leaver who returns with access at reactivation. |

---

## 3. Examples (20)

Selected expected behaviours, each shown as one case in plain words.

### EX-OM-01.1 — BEH-OM-01: a SCIM credential works only for its own organization

- **Given** Finserve Bank and Acme Healthcare each have SCIM, with their own credentials
- **When** a push sent with Finserve's credential tries to create or change a member of Acme
- **Then** it is refused (IAM), and nothing in Acme changes.

### EX-OM-02.1 — BEH-OM-02: a client admin sets their own security policy

- **Given** Sahil is Acme Healthcare's client admin
- **When** he lengthens Acme's session timeout to a value inside the platform's range
- **Then** it saves: nothing the MSP sets caps it, and Northbridge cannot prevent it. On the same page he can open View audit log, and he sees no MSP note, no tags and no MSP-only attribute.

### EX-OM-03.1 — BEH-OM-03: Skip setup & create, then Missing details

- **Given** Northbridge's attributes include Account Manager, required with no default
- **When** Om fills only Essentials for a new client and presses Skip setup & create
- **Then** the client is created Active and shows Missing details. The mark stays once website, address, industry and employee range are filled, and goes only when Account Manager has a value too.

### EX-OM-04.1 — BEH-OM-04: an offboarded client's slug comes free at the purge

- **Given** Beacon Legal LLP was offboarded three days ago, and Voltaic Energy is suspended
- **When** Hardik creates a new client and types Beacon's portal slug, then Voltaic's
- **Then** both are refused as taken. After Beacon's purge on day 7 its slug is free, and a returning Beacon, made as a new organization, may take its old name and slug. Old links to that address then reach the new organization.

### EX-OM-07.1 — BEH-OM-07: a missing figure never reads as zero

- **Given** the members source for Finserve Bank is not answering (IAM)
- **When** Hardik opens Finserve's page
- **Then** the rest of the page shows at once; the members card shows a retry, and no member figure reads as 0.

### EX-OM-08.1 — BEH-OM-08: My Organization cannot be suspended by any path

- **Given** Om may suspend and offboard client organizations
- **When** a direct request asks to suspend Northbridge IT Services' own organization
- **Then** it is refused and the refusal is in the audit log. My Organization is never in the client list, offers no Suspend, and stays Active.

### EX-OM-11.1 — BEH-OM-11: what stays open on a suspended client

- **Given** Voltaic Energy is suspended
- **When** an MSP admin with the matching permissions opens its page
- **Then** they can read it, open the audit log, export, reactivate or offboard, and change the MSP note, tags and contacts. Security policy, allowed domains, branding, portals, sites, departments, attribute values and Edit details are read-only, for them and for everyone else.

### EX-OM-12.1 — BEH-OM-12: a stale screen never acts twice

- **Given** Voltaic's suspension is scheduled for the 1st at 09:00, and two MSP admins allowed to suspend have its row open
- **When** one presses Suspend now, and the other then presses Cancel suspension on the screen loaded before
- **Then** the second action is refused. Voltaic stays suspended, and its schedule is gone, because Suspend now was a lifecycle change.

### EX-OM-13.1 — BEH-OM-13: reactivation is never blocked

- **Given** Voltaic Energy has been suspended for three months
- **When** Om presses Reactivate
- **Then** it goes through, and any readiness lines shown are information only. People, settings, portals, slug and SSO connections return as they were, and the connections serve sign-ins without a new test. Nothing lifted the suspension before Om did.

### EX-OM-15.1 — BEH-OM-15: five wrong codes lock the step

- **Given** Om is offboarding Beacon Legal LLP and has entered four wrong codes in the last few minutes
- **When** he enters a fifth wrong code
- **Then** the step locks for 15 minutes, and closing and reopening it does not clear the lock. Nothing about Beacon changes. After the lock, he can go on with a fresh code.

### EX-OM-17.1 — BEH-OM-17: the hold, from offboarding to purge

- **Given** Om offboarded Beacon Legal LLP with the export switched on
- **When** the offboarding completes, and the next 7 days pass
- **Then** Om is emailed a link to a snapshot. During the hold Northbridge's admins can open Beacon read-only and export it again. On day 4 Beacon's primary contact gets the purge notice. On day 7 everything is deleted, and nobody can move that date. Only the offboard and purge audit events remain, with names hashed.

### EX-OM-20.1 — BEH-OM-20: a missing parent skips its branch

- **Given** Ajay's departments file has a row whose parent, "Retail Banking", exists neither in the file nor in Finserve, and two rows below that row
- **When** he imports it
- **Then** the other rows are imported. That row and the two below it are skipped, and the results file in Import history gives each skipped row's reason.

### EX-OM-23.1 — BEH-OM-23: a hostname another customer uses is refused

- **Given** support.acmehealth.org is Acme Healthcare's verified Custom URL
- **When** an admin allowed to manage Pinecrest Insurance's portals enters support.acmehealth.org as a Pinecrest portal's domain, and then a motadata.com host
- **Then** both are refused. Pinecrest's portals keep their default addresses, and Acme's are untouched.

### EX-OM-24.1 — BEH-OM-24: a required attribute the admin cannot edit never blocks their save

- **Given** Account Manager is required and kept for the MSP and is empty on Acme, and Compliance frameworks is shared for clients to edit
- **When** Sahil edits Acme's Compliance frameworks and saves Edit details
- **Then** the save goes through and changes only Compliance frameworks. Acme still shows Missing details until an MSP admin fills Account Manager.

### EX-IEI-01.1 — BEH-IEI-01: a new secret is tested before it serves

- **Given** Lighthouse Analytics' Microsoft Entra ID connection is live
- **When** Pratik pastes a new client secret, and its test fails
- **Then** sign-in keeps using the old secret, and members see no change. The new secret serves only once a test passes.

### EX-IEI-02.1 — BEH-IEI-02: one button per live connection, nothing by domain

- **Given** Acme has "Acme Corp SSO", live, and "Contractor Okta", which has not passed a test, and Require SSO is off
- **When** a member opens Acme's sign-in screen
- **Then** it shows Acme's logo, one button, "Continue with Acme Corp SSO", and then "Email me a sign-in code". Nothing picks a connection from the member's email domain.

### EX-IEI-02.2 — BEH-IEI-02: the values copied into the provider stay the same

- **Given** Om copied Acme Corp SSO's two values into Acme's Okta app when he set it up
- **When** months later he uploads Okta's new metadata file and changes the label
- **Then** the two values are unchanged, so nothing in the Okta app needs editing, and the connection is still SAML.

### EX-IEI-04.1 — BEH-IEI-04: Require SSO with no break-glass account

- **Given** a Northbridge client has one live connection and no break-glass account
- **When** an admin allowed to manage its sign-in switches Require SSO on and acknowledges the risk
- **Then** Require SSO goes on, the acknowledgement is in the audit log, and a warning stays on the Authentication section until a break-glass account is added.

### EX-IEI-04.2 — BEH-IEI-04: a switched-off break-glass member leaves an empty place

- **Given** Acme requires SSO, and its break-glass accounts are Dana Whitfield and two other Acme admins
- **When** one of the two is switched off (IAM)
- **Then** that person can no longer sign in through the break-glass link. Their place counts as empty, Require SSO stays on, and an admin allowed to manage Acme's sign-in can fill it with another active member who is not a guest.

### EX-IEI-05.1 — BEH-IEI-05: revoking SCIM leaves people in place

- **Given** Okta has provisioned Finserve Bank's people through SCIM
- **When** Ajay revokes SCIM
- **Then** every later push is refused, nobody is switched off or removed, and the page says how many people are no longer removed automatically. If SCIM is set up again later, it still owns the people it made before.

---

## 4. Points to note

**Who may do what**

- Permissions follow the OM and IEI permission catalog. On the organization they are: view, create, manage, annotate
  (the MSP note and tags), suspend (which also covers reactivate and scheduling), offboard and export. Each part has
  its own manage permission: sites, departments, contacts, allowed domains, security policy, branding, portals and
  attributes.
- Create, annotate, suspend, offboard and export exist only for the MSP.
- Sign-in and provisioning use the same permissions for MSP, client and direct organizations: view, manage and delete
  on SSO connections, and view and manage on the SCIM connection. Require SSO and the break-glass list come under
  managing SSO.
- A client admin can always set their own organization's security policy, and so can loosen their own sessions
  within the platform's range. The MSP cannot prevent that, not even by withholding a permission.
- The break-glass list is an OM capability at platform level. It is shown on the Authentication section. IEI holds
  connections, JIT, Require SSO and the SCIM credential. IAM runs sign-in, JIT creation, the SCIM endpoint and the
  break-glass sign-in.

**Creating and finding clients**

- Create organization has seven steps: Essentials, Profile, Security policy, Allowed domains, Sites, Branding &
  portal, and Tags & attributes.
- The name is unique in the tenant, and the contact email must be a valid address.
- Create's first site is the headquarters unless the admin unticks it. A site added later is not. An organization may
  have no headquarters.
- Contacts and tags exist on client organizations only. The primary contact is the contact with the Primary role.
- A returning client that takes back its old slug after the purge also receives the old links to that address.
- A row's menu in the client list offers Suspend when Active; Suspend now and Cancel suspension when Scheduled;
  Reactivate when Suspended. All three offer Offboard.
- Needs attention lists a failed connection test, no live connection, and a Failing SCIM.
- Export org data runs in the background and emails a link to the organization's data in this module.

**Suspension and offboarding**

- OM and IAM are one service. A suspension or an offboarding applies fully or not at all.
- While a client is suspended, nobody signs in to it, break-glass accounts included. The MSP can still read it,
  reactivate or offboard it, open its audit log and export it.
- A scheduled suspension that falls due on a client no longer Active is skipped, and the skip is recorded.
- Reactivate may show readiness lines, as information only.
- Lifecycle notices go to the primary contact always, and to other contacts the admin ticks. Offboarding also tells
  the MSP's admins.
- Offboarding's first step shows the impact, including open tickets that will close and SSO and SCIM being cut. The
  export switch is on step 2, off by default, and its link goes to the admin who ran the offboarding.
- Offboarding stops every connection, revokes the SCIM credential and erases the connection secrets at once.
- During the hold the MSP's admins can open the client read-only and run Export org data, and nothing else. After the
  purge the client leaves the list.
- The hold is 7 days for every client. Nobody can extend or shorten it.
- An MSP can offboard its last client. Its tenant and My Organization stay.

**Settings, portals and attributes**

- The security policy has two values: session timeout and concurrent session limit. The platform's range is the same
  for every organization.
- Lowering the session limit shows no count or warning before it is saved.
- An allowed-domain card shows the name, a switch, Edit and Delete. A switched-off domain counts as outside the list.
- Nothing places a person by domain, and JIT never reads allowed domains.
- Of two saves to the same setting at once, the second is refused.
- A domain serves only once it is verified and has a valid certificate, which the platform issues.
- Any portal can be primary. The primary portal cannot be deleted, and its slug is locked.
- A suspended client's portals show a paused page. An offboarded client's portals say they are no longer available.
- A theme color is one of five. Hiding the Powered by footer follows the organization's plan, or else the tenant's.
- A required attribute needs no default. Only Edit details' Save waits on a required value.
- An attribute scoped to "All client organizations" applies to clients only, not to My Organization. A direct admin
  defines attributes the same way, with no scope.
- An import is upload, map, then a background run. Import history holds each run's results file.

**Sign-in and provisioning**

- One press of Test & activate tests a connection, and a pass makes it live. A connection can be deleted only when it
  is not live.
- The sign-in page shows the organization's logo, one button per live connection, then the email code unless SSO is
  required. The break-glass sign-in has its own link.
- When a provider's signing certificate expires, the connection stays live and sign-in through it fails (IAM). Without
  Require SSO, members use the email code; with it, only break-glass accounts get in.
- JIT maps the email only. The new member enters their own name on their first sign-in.
- Admins are told when Require SSO changes and when SCIM starts Failing.
- SCIM is Active as soon as the admin presses Finish.
- SCIM applies every accepted push the same way, including one that switches off many people at once.
- SCIM set up again after a revoke still owns the people it made before.

**Smaller points**

- A link to a tab the page does not have lands on Overview.

---

## 5. Configurations (6)

Each configuration is a type of customer. The table gives the overview; the sample setup under it lists what an
environment of that type holds so its situations can run, using the mock's seed names. Nothing differs by identity
provider; vendors are named as examples.

| id       | name                       | type and viewer            | size and lifecycle                                                                                                    | identity                                                              | addresses and plan                            | mock seed                                            |
| -------- | -------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------- |
| CFG-OM-A | Direct customer            | Direct; direct admin       | One organization, Active                                                                                              | One Entra connection, SCIM, Require SSO on, two break-glass accounts  | Default address; Enterprise                   | Lighthouse Analytics                                 |
| CFG-OM-B | MSP with many clients      | Client; MSP admin          | 50 clients: 43 active (5 of them scheduled for suspension), 3 suspended, 4 offboarded; eight attributes, one required | Mixed: none, SSO, SSO with SCIM; one suspended client on Require SSO  | Default addresses; Professional               | Northbridge IT Services and its clients              |
| CFG-OM-C | Whitelabelled client       | Client; MSP admin          | One client, five portals, Active                                                                                      | Five connections, one in each state; SCIM Active from Okta            | Custom URL and per-portal domains; Enterprise | Acme Healthcare                                      |
| CFG-OM-D | The client's own admin     | Client; client admin       | One client; attributes shared to view, to edit, and kept for the MSP                                                  | As CFG-OM-C; the admin holds the sign-in and provisioning permissions | As CFG-OM-C                                   | Acme Healthcare and Finserve Bank, client admin view |
| CFG-OM-E | The MSP's own organization | My Organization; MSP admin | One organization, never suspended or offboarded                                                                       | SSO and SCIM from Okta                                                | Default address; the tenant's plan            | Northbridge IT Services                              |
| CFG-OM-F | A client set up in a hurry | Client; MSP admin          | Made with Skip setup & create; details empty; Active with Missing details                                             | Nothing connected; Require SSO cannot be turned on                    | Default address; Professional                 | None; made in the session                            |

### CFG-OM-A — Direct customer

Sample setup:

- **Tenant and organization:** Lighthouse Analytics, a direct customer on Enterprise, Active from signup, with its
  portal at lighthouse.motadata.com.
- **People:** Pratik Patel, tenant owner, with the admin permissions.
- **Settings:** a security policy, an allowed domain, two sites, and an attribute with no scope.
- **Identity:** an OIDC connection, for example to Microsoft Entra ID, added in the story; SCIM; Require SSO on, with
  two break-glass accounts.
- **Conditions:** one signup run that fails partway (TM).
- Situations: SIT-OM-03.

### CFG-OM-B — MSP with many clients

Sample setup:

- **Tenant:** Northbridge IT Services, an MSP on Professional, with My Organization and 50 clients in every lifecycle
  state.
- **Clients:** Finserve Bank, found by its domain, with SCIM Failing and a slow members source; Pinecrest Insurance,
  which lists finserve.com; Voltaic Energy, Active, with SSO and SCIM from Okta, to be suspended; Beacon Legal LLP,
  Active, with open tickets, SSO and SCIM, to be offboarded; Acme Healthcare. Gamma Solutions is made in the story.
- **People:**
  - Om Vekariya, an MSP admin allowed to create and edit organizations, change security policy and allowed domains,
    suspend, offboard and manage attributes.
  - Hardik Vala, an MSP admin allowed to create and edit organizations, not to offboard.
  - Kevin Parashar, a technician who reaches Voltaic.
  - Each client's primary contact; Northbridge's external auditor.
- **Attributes:** Account Manager, required, kept for the MSP, with no default; Compliance frameworks, optional, which
  clients can edit; an old attribute to delete.
- **Tags:** Renewal Q3 on some clients.
- Situations: SIT-OM-01, 04, 06, 08, 11, 13, 16.

### CFG-OM-C — Whitelabelled client

Sample setup:

- **Organization:** Acme Healthcare, a Northbridge client on Enterprise, with five portals, among them Customer
  Support and Partner Portal.
- **Addresses:** support.acmehealth.org as the Custom URL; Partner Portal with its own domain, which fails
  verification.
- **People:** Sahil Thadani, client admin in Acme only; Om Vekariya, an MSP admin allowed to manage a client's
  sign-in; a nurse with no account yet.
- **Identity:** Acme's app in its identity provider, for example Okta; a SAML metadata file, and a later one with two
  signing certificates; SCIM Active.
- **Branding:** Acme's logos and a theme color.
- Situations: SIT-OM-05, SIT-IEI-01.

### CFG-OM-D — The client's own admin

Sample setup:

- **Organizations:** Acme Healthcare and Finserve Bank, seen by their own admins.
- **People:**
  - Sahil Thadani, Acme's client admin, allowed to manage its sign-in and its security policy.
  - Dana Whitfield, an Acme admin and active member.
  - Ajay Thakkar, Finserve's client admin, allowed to manage its provisioning.
  - Kevin Parashar, an MSP technician without the sign-in permissions.
- **Identity:** Acme's connections as in CFG-OM-C, with its Okta connection live; Finserve's joiners and leavers come
  from Okta over SCIM, and later Finserve moves to Entra.
- **Attributes:** shared to view, to edit, and kept for the MSP, with Account Manager among the last.
- **Files:** a sites file of 300 branches with four bad rows; a departments file with a parent that does not exist.
- **Structure:** a London HQ site, and a department with sub-departments.
- Situations: SIT-OM-05, 12, 13, 14, SIT-IEI-02, 03.

### CFG-OM-E — The MSP's own organization

Sample setup:

- **Organization:** Northbridge IT Services' My Organization, on the tenant's plan at its default address. It is never
  in the client list.
- **Identity:** SSO and SCIM from the MSP's own identity provider, for example Okta.
- **People:** Hardik Vala, an MSP admin.
- Situations: SIT-OM-11.

### CFG-OM-F — A client set up in a hurry

Sample setup:

- **Organization:** a Northbridge client on Professional, made in the session with Skip setup & create from Essentials
  alone. It is Active with Missing details.
- **Identity:** nothing connected, so Require SSO cannot be turned on.
- **People:** Om Vekariya, who creates it, and Hardik Vala, who fills Edit details a week later.
- Situations: SIT-OM-01.
