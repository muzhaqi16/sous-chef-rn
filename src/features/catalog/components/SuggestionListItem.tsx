import React from 'react';
import { useTranslation } from '#i18n';
import { IconButton } from '#components/atoms/IconButton';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ListItem } from '#components/molecules/ListItem';
import { QuickAddButton } from '#components/atoms/QuickAddButton';

export interface SuggestionListItemProps {
  imageUrl?: string | null;
  title: string;
  subtitle?: string | null;
  /** Adds the item; the whole row and its + both call it. */
  onQuickAdd: () => void;
  /** When provided, shows a muted ✕ control that dismisses this suggestion */
  onDismiss?: () => void;
  /** When false, the row shows no photo even when it has one */
  showImage?: boolean;
  /** Names the row's + for e2e. */
  quickAddTestID?: string;
}

/** A suggestion row: the whole row and its + add the item. */
export const SuggestionListItem = ({
  imageUrl,
  title,
  subtitle,
  onQuickAdd,
  onDismiss,
  showImage = true,
  quickAddTestID,
}: SuggestionListItemProps) => {
  const { t } = useTranslation('catalog');
  const addLabel = t('labels.addNamed', { name: title });

  return (
    <RowCard>
      <ListItem
        title={title}
        subtitle={subtitle}
        leftElement={showImage ? <RowThumbnail uri={imageUrl} /> : null}
        onPress={onQuickAdd}
        // The tap adds, so the label says so and no "view details" follows.
        accessibilityLabel={addLabel}
        accessibilityHint=""
        trailingActions={
          <>
            {!!onDismiss && (
              <IconButton
                name="close"
                size="sm"
                tone="iconTertiary"
                pulled="start"
                onPress={onDismiss}
                accessibilityLabel={t('labels.dismissNamed', {
                  name: title,
                })}
              />
            )}
            <QuickAddButton
              onPress={onQuickAdd}
              accessibilityLabel={addLabel}
              testID={quickAddTestID}
            />
          </>
        }
      />
    </RowCard>
  );
};
