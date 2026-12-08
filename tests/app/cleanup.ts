import { createdAt } from '../../lib/names.ts';
import type { ListPage } from './ui.ts';

/** Data younger than this may belong to a run in progress (the nightly, someone's local run, an explorer) — leave it alone. */
const IN_USE_MS = 3 * 60 * 60 * 1000;

/**
 * Housekeeping for a module setup: search `list` by `prefix` and remove every item of finished runs one by
 * one with `remove`. The list is settled and read again each time (rows shift after a removal, and the next
 * page moves up).
 *
 * Skip an item that cannot be removed and remove the rest, then fail at the end naming them all — old test
 * data must not pile up silently. (Names are new for every attempt, so leftover data does not break new
 * tests; the failure only says that the cleanup or the app's delete is broken somewhere.)
 */
export async function sweep(what: string, list: ListPage, open: () => Promise<void>, prefix: string, remove: (key: string) => Promise<void | string>): Promise<void> {
  // `remove` returns a reason instead when the app refuses the removal for a reason the cleanup may not act on
  // (an old user who still owns a service account outside the prefix): that item is kept and logged, not failed.
  // A name without a time (not from freshNames) cannot belong to a run in progress — remove it too.
  const finished = (key: string) => (createdAt(key, prefix) ?? 0) < Date.now() - IN_USE_MS;
  const failed = new Map<string, string>();
  const kept = new Map<string, string>();
  const started = Date.now();
  let removed = 0;
  await open();
  for (;;) {
    // Settle the list before every reading: after a removal it reloads, and a table read in the middle of that
    // is empty — the sweep then ended early and silently (26 Nov 2026: 5 of 143 old users removed; that is how
    // they had piled up).
    await list.search(prefix);
    const key = (await list.keys(prefix)).find((k) => finished(k) && !failed.has(k) && !kept.has(k));
    if (!key) break;
    try {
      const why = await remove(key);
      if (why) kept.set(key, why);
      else removed++;
    } catch (err) {
      failed.set(key, (err as Error).message.split('\n')[0]);
      await open(); // a dialog / drawer may be left half open
    }
  }
  console.log(`[cleanup] ${what}: ${removed} removed in ${Math.round((Date.now() - started) / 1000)}s`);
  for (const [k, why] of kept) console.log(`[cleanup] ${what}: kept ${k}: ${why}`);
  if (failed.size) {
    throw new Error(`cleanup: ${failed.size} old ${what} could not be removed:\n${[...failed].map(([k, e]) => `  ${k}: ${e}`).join('\n')}`);
  }
}

/**
 * Run `check`, then always `removal` (a test's own named records, deleted by their names). The check's own error is
 * the test's error: a removal that also fails is printed after it, and never replaces it. A removal that fails after
 * a passing check fails the test, since it leaves data behind.
 */
export async function thenRemove(check: () => Promise<void>, removal: () => Promise<unknown>): Promise<void> {
  let passed = false;
  try {
    await check();
    passed = true;
  } finally {
    await removal().catch((error: unknown) => {
      if (passed) throw error;
      console.error(`[cleanup] removing the test's own records also failed, after the check failed: ${String(error)}`);
    });
  }
}
