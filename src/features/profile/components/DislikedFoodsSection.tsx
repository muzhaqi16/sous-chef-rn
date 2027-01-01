import React from 'react';
import { useTranslation } from '#i18n';
import type { useFoodDislikes } from '#features/profile/hooks/useFoodDislikes';
import { DislikeFoodSheet } from '#features/profile/ui/DislikeFoodSheet';
import type { ActiveSheet } from '#hooks/ui/useActiveSheet';
import { alertService } from '#services/alertService';
import type { DietaryProfileSheet } from './DietaryRestrictionSelector';
import {
  RestrictionSection,
  type RestrictionSectionItem,
} from './RestrictionSection/RestrictionSection';

interface DislikedFoodsSectionProps {
  dislikes: ReturnType<typeof useFoodDislikes>;
  /** The screen's one open sheet, this section's among them. */
  sheets: ActiveSheet<DietaryProfileSheet>;
}

/** The foods whose recipes come later in the person's suggestions, never left out. */
export const DislikedFoodsSection: React.FC<DislikedFoodsSectionProps> = ({
  dislikes: { foods, unread, fullReason, room, addAll, takeOff },
  sheets,
}) => {
  const { t } = useTranslation('profile');

  const confirmTakeOff = ({ id, label }: RestrictionSectionItem) => {
    alertService.alert(
      t('labels.removeNamed', { name: label }),
      t('dislikedFoods.removeConfirm'),
      [
        {
          text: t('labels.remove'),
          style: 'destructive',
          onPress: () => {
            void takeOff({ id, name: label });
          },
        },
        { text: t('labels.cancel'), style: 'cancel' },
      ],
    );
  };

  return (
    <>
      <RestrictionSection
        title={t('dislikedFoods.title')}
        note={t('dislikedFoods.note', {
          list: t('dietaryProfile.avoidListTitle'),
        })}
        existingItems={foods.map(({ id, name }) => ({ id, label: name }))}
        onRemove={confirmTakeOff}
        onAddPress={() => sheets.open({ type: 'dislike' })}
        addDisabledReason={fullReason ?? undefined}
        unread={unread ?? undefined}
      />
      <DislikeFoodSheet
        visible={sheets.active?.type === 'dislike'}
        onDismiss={() => sheets.close('dislike')}
        room={room}
        onDone={picked => {
          void addAll(picked);
        }}
      />
    </>
  );
};
