import { FeatureFlagName } from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useReceiptReading } from '#features/receipts/hooks/useReceiptReading';

const ME = 'user-1';

/** A server that reads receipts for this user. */
const readingServer = () =>
  new EdgeServer().answers(MyFeatureFlagsDocument, {
    me: {
      id: ME,
      featureFlags: [{ flag: FeatureFlagName.ReceiptParsing, isEnabled: true }],
    },
  });

it.each([
  [{}, { serverParsing: true, deviceReading: true, deviceModel: false }],
  [
    { receiptParsing: false },
    { serverParsing: false, deviceReading: true, deviceModel: false },
  ],
  [
    { deviceReceiptReading: false },
    { serverParsing: true, deviceReading: false, deviceModel: false },
  ],
  [
    { deviceReceiptModel: true },
    { serverParsing: true, deviceReading: true, deviceModel: true },
  ],
])(
  'reads a receipt with the readers the build allows: %o',
  async (buildFlags, reading) => {
    const server = readingServer();
    const { result } = renderHookOnDevice(() => useReceiptReading(), {
      seed: [anAccount({ id: ME })],
      link: server.link,
      buildFlags,
    });
    await server.answered(MyFeatureFlagsDocument);

    expect(result.current).toEqual(reading);
  },
);
