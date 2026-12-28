import { Telemetry } from '#services/telemetry';
import type { ProductEvent } from '#services/telemetry/productEvents';

/** What `event` was counted with, once for each time it was. */
export const counted = (event: ProductEvent) =>
  jest
    .mocked(Telemetry.trackEvent)
    .mock.calls.flatMap(([name, properties]) =>
      name === event ? [properties] : [],
    );
