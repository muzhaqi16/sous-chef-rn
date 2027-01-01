import { useFragment, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useRemainingPages } from '#hooks/utils/useRemainingPages';
import {
  MealTemplateUsageDocument,
  UseMealTemplateUsage_MealTemplateFragmentDoc,
} from './useMealTemplateUsage.generated';

/** Reads how often each template was used, for the cards that show it. */
export function useReadMealTemplateUsage(): void {
  const usage = useQuery(MealTemplateUsageDocument, {
    fetchPolicy: 'cache-and-network',
    refetchOn: false,
  });
  useApolloErrorLogger(MealTemplateUsageDocument, usage.error);
  useRemainingPages(usage, usage.data?.mealTemplatesConnection.pageInfo);
}

/** How many plans were made from the template; null until the server answers. */
export function useMealTemplateUsage(templateId: string): number | null {
  const { data, complete } = useFragment({
    fragment: UseMealTemplateUsage_MealTemplateFragmentDoc,
    from: { __typename: 'MealTemplate', id: templateId },
  });
  return complete ? data.usageCount : null;
}
