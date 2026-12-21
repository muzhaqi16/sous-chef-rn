import { deviceRegionCurrency } from '#domain/regionCurrency';
import { deviceRegionUnitSystem } from '#domain/regionUnitSystem';
import {
  MIRRORED_SETTINGS,
  UNMIRRORED_SETTING_DEFAULTS,
} from '#domain/serverSettings';
import { UnitSystem } from '#graphql/generated/schemaTypes';
import { heldReplicaWrites } from '#replica/heldReplica';
import { getDeviceTimezone } from '#utils/deviceLocale';
import { heldAccountRow } from './accountRow';
import { ACCOUNT_DEFAULTS, ACCOUNT_TABLE } from './accountRows.generated';

/**
 * Makes the account row a server would have made, for the person using the app
 * without an account: the settings a new account gets, in the phone's region's
 * money and units. Its parts are set, since a settings write changes a part
 * the row holds. Nothing where the row is there already.
 */
export function landDeviceAccount(person: {
  id: string;
  createdAt?: string;
}): void {
  if (heldAccountRow(person.id)) return;
  const { fields, records } = ACCOUNT_DEFAULTS;
  heldReplicaWrites()?.applyServer({
    rows: [
      {
        table: ACCOUNT_TABLE.name,
        row: {
          ...fields,
          id: person.id,
          createdAt: person.createdAt ?? new Date().toISOString(),
          profile: { ...records.profile, id: person.id },
          dietaryProfile: { ...records.dietaryProfile, id: person.id },
          settings: {
            ...records.settings,
            ...MIRRORED_SETTINGS,
            isShoppingListItemImagesEnabled:
              UNMIRRORED_SETTING_DEFAULTS.isShoppingListItemImagesEnabled,
            id: person.id,
            timezone: getDeviceTimezone() ?? 'UTC',
            deviceUnitSystem:
              deviceRegionUnitSystem() === 'IMPERIAL'
                ? UnitSystem.Imperial
                : UnitSystem.Metric,
            preferredCurrency:
              deviceRegionCurrency() ?? MIRRORED_SETTINGS.preferredCurrency,
          },
        },
      },
    ],
  });
}
