import { z } from 'zod';

/**
 * The emergency sign-in's audit entries and link, for emergency.msp.e2e.ts (a client of the test's own) and
 * emergency.direct.e2e.ts (the direct customer's own organization).
 */
export const lower = (name: string) => name.trim().toLowerCase();

export const ENTRY = z.object({ who: z.string(), what: z.string(), kind: z.enum(['emergency', 'lockout', 'sign-in', 'other']) });
export type Entry = z.infer<typeof ENTRY>;
/** What the agent reads of an open audit log: who and what as written, and the kind code looks for. */
export const READ_ENTRIES = 'every entry of this audit log, in the order the log lists them: who did it and what was done, each exactly as written; and its kind: "emergency" when it records a sign-in through the emergency (break-glass) sign-in, "lockout" when it records sign-in being locked or rate-limited after too many tries, "sign-in" when it records any other sign-in, "other" for anything else';
export const ENTRIES = z.object({ entries: z.array(ENTRY) });

/** The entries of `after` that `before` does not have, counted, so equal entries before and after are the same ones. */
export function newEntries(before: readonly Entry[], after: readonly Entry[]): Entry[] {
  const left = new Map<string, number>();
  for (const e of before) left.set(JSON.stringify(e), (left.get(JSON.stringify(e)) ?? 0) + 1);
  return after.filter((e) => {
    const n = left.get(JSON.stringify(e)) ?? 0;
    if (n > 0) left.set(JSON.stringify(e), n - 1);
    return n === 0;
  });
}

export interface Member { email: string; name: string }
/** The entries of the kind `kind` among `added` that name `person`, by email or by name, as who did it or what was done. */
export const naming = (added: readonly Entry[], kind: Entry['kind'], person: Member) => {
  const found = added.filter((e) => e.kind === kind && (lower(`${e.who} ${e.what}`).includes(person.email) || `${e.who} ${e.what}`.includes(person.name)));
  if (found.length === 0) console.log(`[emergency] new entries: ${added.map((e) => `${e.who}: ${e.what} (${e.kind})`).join(' | ')}`);
  return found;
};
export const usesBy = (added: readonly Entry[], person: Member) => naming(added, 'emergency', person);

/** The emergency link as the section shows it: an address with no scheme is the console's own host name. */
export const opened = (shown: string) => (/^https?:\/\//.test(shown) || shown.startsWith('/') ? shown : `https://${shown}`);
