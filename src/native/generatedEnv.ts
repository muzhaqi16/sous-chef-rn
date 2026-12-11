import type { Env } from '#platform/ports';
import { RAW_ENV } from '#config/env.generated';

/**
 * @internal `raw` without the values a `KEY=` line generates as `''`, which
 * mean unset, so a consumer falls back to its default.
 */
export const presentValues = (raw: Env): Env =>
  Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ''));

/** The build's configuration as `scripts/generate-env.js` wrote it. */
export const generatedEnv: Env = presentValues(RAW_ENV);
