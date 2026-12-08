import { env } from './lib/env.ts';
import type { NightlyConfig } from './lib/types.ts';

/**
 * What runs at night and how much — change this file. Pipeline: docs/testing.md → "Nightly pipeline".
 * The nightly always runs on all modules; for one module or one suite use `npm run suite -- …`.
 *
 * 1. smoke      : tests tagged `smoke`. If it fails the other stages do not run.
 * 2. regression : all tests in one run but the `alone` ones; known bugs (knownBug) are shown apart under "Known bugs".
 * 2b. alone     : the tests tagged `alone`, one at a time; reported with the regression.
 * 3. explore    : some of the written charters (tests/<module>/charters.ts), then random monkey charters.
 *
 * Charters are not written here — they come from the modules. Here only what runs and the budget.
 * Cost: every explore step makes model calls. (charters × maxSteps) + (monkey.count × monkey.maxSteps) = the night's
 * budget — it does not grow with more modules; the seed (today's date) picks different charters every night.
 */
const config: NightlyConfig = {
  appName: env('APP_NAME') ?? 'Motadata console',

  // Time limit of each stage (minutes), on each tenant. Their sum + install must stay under the CI job's timeout.
  // 4 Dec 2026, estimates until the first full run is timed: the regression holds a 38-person team test (~150 min)
  // running beside the others; the alone stage runs one at a time a direct ownership handover (~90 min),
  // custom-fields.msp (~50), audit.msp (~45), sessions.direct (~45), the owner sign-ins and the other alone tests.
  // (10 + 180 + 240) × 2 tenants + 4 charters × 8 = 892 min — far over one 6-hour CI job: retune after timing.
  smoke: { enabled: true, maxMinutes: 10 },

  regression: { enabled: true, maxMinutes: 180 },

  // The `alone` tests (lib/suites.ts), after the regression, one at a time
  alone: { enabled: true, maxMinutes: 240 },

  explore: {
    enabled: env('NIGHTLY_EXPLORE') !== 'off', // NIGHTLY_EXPLORE=off: no charters tonight (npm run regression:all)
    // This many written charters every night, from all modules
    charters: 4,
    // Steps of one charter, when the charter does not give its own maxSteps
    maxSteps: 8,
    // Time limit of one charter
    charterMinutes: 8,
    // The fuzzer on this many random create forms every night (0 = off), and the steps of each
    monkey: { count: 2, maxSteps: 6 },
  },

  verdict: {
    // An explore "issue" of this severity or higher → RED. (5 critical, 4 high, 3 medium, 2 low, 1 trivial)
    failOnIssueSeverity: 4,
  },

  // When the pipeline fails: 'red' (default) | 'never' (env NIGHTLY_FAIL_ON=never)
  failPipelineOn: env('NIGHTLY_FAIL_ON') === 'never' ? 'never' : 'red',

  historyLimit: 30,
};

export default config;
