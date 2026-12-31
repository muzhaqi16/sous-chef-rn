import React from 'react';
import { useTranslation } from '#i18n';
import type { IconName } from '#components/atoms/Icon';
import { AlertBanner } from '#components/molecules/AlertBanner';
import { RecipeDetailSkeleton } from '#features/recipes/components/skeletons/RecipeDetailSkeleton';
import type { RecipeDetails } from '#features/recipes/domain/recipeContent';
import { detailsNotice } from '#features/recipes/utils/recipePageText';

const NOTICE_ICON: Readonly<
  Record<Exclude<RecipeDetails, 'complete' | 'opening'>, IconName>
> = {
  pending: 'hourglass-outline',
  unavailable: 'cloud-offline-outline',
  held: 'cloud-offline-outline',
};

/** What a catalog recipe still lacks, above the parts it would fill. */
export const RecipeDetailsNotice: React.FC<{
  details: RecipeDetails;
  saved: boolean;
}> = ({ details, saved }) => {
  const { t } = useTranslation('recipes');
  if (details === 'complete') return null;
  if (details === 'opening') return <RecipeDetailSkeleton />;
  const notice = detailsNotice(details, saved);
  return (
    <AlertBanner
      title={t(notice.title)}
      subtitle={t(notice.subtitle)}
      icon={NOTICE_ICON[details]}
      iconLibrary="Ionicons"
      variant={details === 'pending' ? 'info' : 'warning'}
    />
  );
};
