import React from 'react';
import { useTranslation } from '#i18n';
import { QuickAddButton } from '#components/atoms/QuickAddButton';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ListItem } from '#components/molecules/ListItem';

interface RecipePickerRowProps {
  title: string;
  subtitle?: string;
  imageUrl?: string | null;
  /** The row's press: shows the recipe, so it is judged before it is planned. */
  onOpen: () => void;
  /** The trailing +: plans the recipe as it is. */
  onAdd: () => void;
  /** The add is in flight, as a catalog recipe's open is. */
  adding?: boolean;
}

/** A recipe in the add-meal sheet: the row opens it, its + plans it. */
export const RecipePickerRow: React.FC<RecipePickerRowProps> = ({
  title,
  subtitle,
  imageUrl,
  onOpen,
  onAdd,
  adding = false,
}) => {
  const { t } = useTranslation('mealPlan');
  return (
    <RowCard>
      <ListItem
        title={title}
        subtitle={subtitle}
        leftElement={<RowThumbnail uri={imageUrl} />}
        onPress={onOpen}
        trailingActions={
          <QuickAddButton
            onPress={onAdd}
            loading={adding}
            accessibilityLabel={t('a11y.quickAdd', { name: title })}
          />
        }
      />
    </RowCard>
  );
};
