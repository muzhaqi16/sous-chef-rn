import { useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { MealTemplateUsageDocument } from './useMealTemplateUsage.generated';

/** How many plans were made from the template; null until the server answers. */
export function useMealTemplateUsage(templateId: string): number | null {
  const { data, error } = useQuery(MealTemplateUsageDocument, {
    variables: { id: templateId },
    fetchPolicy: 'cache-and-network',
    refetchOn: false,
  });
  useApolloErrorLogger(MealTemplateUsageDocument, error);
  return data?.mealTemplate?.usageCount ?? null;
}
