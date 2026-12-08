import { expect } from 'e2e';
import { tenant } from '../../lib/tenant.ts';
import { sweep } from './cleanup.ts';
import { type Ctx, ListPage, chooseAction, dialog, openPage, toast } from './ui.ts';

/**
 * Removal of IAM's own old test data, for `tests/iam/iam.setup.e2e.ts`: everything named `<prefix>-…` that a
 * finished run left behind (`sweep` in cleanup.ts leaves alone what is younger than 3 hours).
 *
 * This is code, with the console's test ids, like sign-in — and unlike the module's tests, which are agent-only.
 * Cleanup is destructive, repeats the same clicks for every record, and is not what any test is asking. Done by
 * the agent it cost about 30 seconds and 400k tokens per record, could not get through 145 old test users in one
 * setup, and in its first form deleted a record other than the one it was given (26 Nov 2026). Code picks the
 * row by its exact key and waits for the app's own confirmation.
 *
 * Order: service accounts (before the people who own them), access profiles (with their holders and role
 * references; on the MSP tenant only), roles, users. One by one: the bulk delete background job did not run on the deployed backend
 * (23 Nov 2026).
 */
export async function sweepIam(fx: Ctx, prefix: string): Promise<void> {
  const { screen } = fx;
  /** A list page of the console: its table, and the cells that hold only the record's name or email. */
  const list = (table: string, keyCell: RegExp | 'email', queryUrl?: string) =>
    new ListPage(fx, screen.getByTestId(table), {
      keyCell: (t) => (keyCell === 'email' ? t.getByRole('cell', /^[^\s:]+@[^\s]+$/) : t.getByTestId(keyCell)),
      queryUrl,
    });

  const accounts = list('service-accounts-table', /^sa-name-\d+$/);
  await sweep('service accounts', accounts, () => openPage(fx, '/service-accounts', 'Service accounts'), prefix, async (name) => {
    await chooseAction(screen, accounts.row(name), 'delete');
    const d = dialog(screen, 'sa-delete');
    await d.confirmWord.fill('delete');
    await d.confirm();
    await expect(accounts.row(name)).toHaveCount(0);
  });

  // Access profiles are the MSP's (lib/tenant.ts): a direct customer's console has no such page, and opening it
  // sends the browser to Roles (1 Dec 2026).
  if (tenant() === 'msp') {
    const profiles = list('access-profiles-table', /^ap-name-\d+$/);
    await sweep('access profiles', profiles, () => openPage(fx, '/access-profiles', 'Access profiles'), prefix, async (name) => {
      await chooseAction(screen, profiles.row(name), 'delete');
      const d = dialog(screen, 'delete-profile');
      await d.root.waitFor();
      await expect(d.root.getByRole('status', 'Loading')).toHaveCount(0, { timeout: 30_000 });
      // A profile somebody holds asks what replaces it and for the word; one nobody holds is confirmed directly.
      if (await d.confirmWord.isVisible()) {
        await d.root.getByTestId('outcome-remove').check();
        await d.confirmWord.fill('delete');
      }
      await d.confirm();
      await expect(profiles.row(name)).toHaveCount(0, { timeout: 15_000 });
    });
  }

  const roles = list('roles-table', /^role-name-\d+$/);
  await sweep('roles', roles, () => openPage(fx, '/roles', 'Roles'), prefix, async (name) => {
    await chooseAction(screen, roles.row(name), 'delete');
    const d = dialog(screen, 'delete-role');
    await d.root.getByTestId('delete-impact').waitFor({ timeout: 30_000 }); // "Reading what holds this role" first
    await d.root.getByTestId('delete-mode-remove').check();
    await d.confirmWord.fill('delete');
    await d.confirm();
    await expect(roles.row(name)).toHaveCount(0);
  });

  // The key is the email (search is server-side). An Invited row is an invitation to cancel; anyone else is deleted.
  const users = list('users-table', 'email', '**/v1/platform/membership/query');
  await sweep('users', users, () => openPage(fx, '/users', 'Users'), prefix, async (email) => {
    const row = users.row(email);
    if ((await row.getAttribute('data-status')) === 'invited') {
      await chooseAction(screen, row, 'cancel-invite');
      await dialog(screen, 'cancel-invite-confirm').confirm();
      await expect(toast(screen, 'Invitation cancelled')).toBeVisible();
      // The console then opens "Invitations & imports" over the list (26 Nov 2026). While it is open the table
      // is not on the screen, and a sweep that reads the list then finds nothing: this is how old invitations
      // piled up. Close it and see the row gone in the table itself.
      const drawer = screen.getByTestId('invitations-drawer');
      await expect
        .poll(async () => {
          if (await drawer.isVisible()) await drawer.getByRole('button', 'Close').tap();
          return (await drawer.isVisible()) || (await row.count()) > 0;
        }, { timeout: 15_000, message: `the invitation of ${email} is cancelled, the drawer is closed and the row is gone` })
        .toBe(false);
      return;
    }
    await chooseAction(screen, row, 'delete');
    // The app first checks the person ("Checking before deleting…", about 2 s). An owner of an active service
    // account is then refused with "Reassign service accounts first" (BEH-IAM-14). Old runs named those accounts
    // `e2e-sa-owner-…-bot`, outside the prefix, so the cleanup may not touch them: keep the person, say why
    // (27 Nov 2026). Otherwise, for an Active person the app shows "Disable and continue", then Delete.
    const blocked = screen.getByRole('heading', 'Reassign service accounts first');
    const disableFirst = dialog(screen, 'disable-confirm');
    const del = dialog(screen, 'delete-confirm');
    await expect(blocked.or(disableFirst.root).or(del.root)).toBeVisible({ timeout: 30_000 });
    if (await blocked.isVisible()) {
      await screen.getByRole('button', 'Got it').tap();
      return 'owns an active service account outside the prefix: disable or reassign it in Service accounts, then the next setup deletes this person';
    }
    if (await disableFirst.root.isVisible()) {
      await expect(disableFirst.submit).toHaveText('Disable and continue');
      await disableFirst.submit.tap();
    }
    await del.root.waitFor({ timeout: 30_000 });
    await del.confirmWord.fill('delete');
    await del.confirm();
    await expect(toast(screen, 'User deleted')).toBeVisible();
    await expect(row).toHaveCount(0);
  });
}
