import type { ReadingSystem } from '#domain/measure';
import { deviceRegion } from '#domain/regionCurrency';

/** Where weights and volumes are read in US customary units, as the API has it. */
const IMPERIAL_REGIONS: ReadonlySet<string> = new Set(['US', 'LR', 'MM']);

/** What SYSTEM means on this device: its region's units, else metric. */
export function deviceRegionUnitSystem(): ReadingSystem {
  const region = deviceRegion();
  return region && IMPERIAL_REGIONS.has(region) ? 'IMPERIAL' : 'METRIC';
}
