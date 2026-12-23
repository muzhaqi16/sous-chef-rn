import { pantryTestIDs } from '#features/pantry/testIDs';
import React from 'react';
import { View } from 'react-native';
import { measureRenders } from 'reassure';
import { BaseItemCard } from '#features/pantry/components/BaseItemCard/BaseItemCard';
import { Text } from '#components/atoms/Text';
import { translateIn } from '#i18n';
import { pantrySwipeActions } from '../../pantrySwipeActions';

/**
 * The pantry/shopping row shell, rendered as a list-sized batch.
 *
 * **Why `BaseItemCard` and not `PantryItemCard`:** the row's render cost lives
 * here — on device, `BaseItemCard` measures 12.7 ms inclusive per recycled row
 * against `PantryItemCard`'s own 0.7 ms self. `PantryItemCard` adds only
 * its row reads and context lookups on top, and opening a replica for this
 * scenario would measure its setup and read variance rather than the tree that
 * actually costs something.
 *
 * **What this guards:** the swipeable path. `hasSwipeActions` mounts
 * `SwipeableItem` (RNGH `ReanimatedSwipeable` + two gesture detectors), which is
 * the single most expensive part of a row, so the scenario passes actions —
 * a regression that only shows on swipeable rows would otherwise be invisible.
 *
 * **Sizing:** 40 rows, matching `TextCluster.perf-test.tsx`. Below ~1 ms a
 * scenario measures timer granularity, not code — see that file's note.
 *
 * NOTE: this guards RENDER cost only. It cannot see the frame cost that
 * dominates scrolling on device (GPU compositing — see
 * `docs/flashlist-performance-analysis.md` § Two different symptoms), so a green
 * run here is not evidence that scrolling is smooth.
 */
const ROWS = Array.from({ length: 40 }, (_, index) => index);

const noop = () => {};

const { left: LEFT_ACTIONS, right: RIGHT_ACTIONS } = pantrySwipeActions({
  onConsume: noop,
  onWaste: noop,
  onEdit: noop,
  onDelete: noop,
  t: translateIn('pantry'),
});

test('BaseItemCard x40 swipeable rows', async () => {
  await measureRenders(
    <View>
      {ROWS.map(index => (
        <BaseItemCard
          accessibilityLabel="Row"
          key={index}
          itemId={`item-${index}`}
          testID={pantryTestIDs.item(`item-${index}`)}
          onPress={noop}
          leftActions={LEFT_ACTIONS}
          rightActions={RIGHT_ACTIONS}
          leftElement={<View style={{ width: 48, height: 48 }} />}
          rightElement={
            <Text role="caption" tone="secondary">
              2 L
            </Text>
          }
        >
          <Text role="bodyStrong">{`Item ${index}`}</Text>
          <Text role="caption" tone="secondary">
            Fridge
          </Text>
        </BaseItemCard>
      ))}
    </View>,
  );
});
