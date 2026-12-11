/**
 * What a replay reads of a unit must also be captured when the write is
 * queued, or a unit the reference data renames or retires makes the replay
 * name an id the vocabulary repair may have retired.
 */
import { makeQueuedMutation } from '#/test-utils/queuedMutation';
import { theReference } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';
import { REPLAY_PREPARATIONS } from '#apollo/offlineQueue/preparationRegistry';
import { captureReplayInputs } from '#apollo/offlineQueue/prepareReplay';

describe('replay reads are captured when queued', () => {
  it.each(Object.keys(REPLAY_PREPARATIONS))(
    '%s captures the unit symbols its replay reads',
    operationName => {
      seedDevice(theReference({ units: [{ id: 'unit-1', symbol: 'tbsp' }] }));
      const mutation = makeQueuedMutation({
        operationName,
        variables: {
          input: {
            unit: { id: 'unit-1' },
            unitId: 'unit-1',
            items: [{ unit: { id: 'unit-1' } }],
          },
        },
      });

      expect(captureReplayInputs(mutation)).toEqual({
        'unit:unit-1': 'tbsp',
      });
    },
  );
});
