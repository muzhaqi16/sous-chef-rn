import { useState } from 'react';
import type { MealTemplateRow } from '#entities/mealPlan/mealTemplateRows.generated';
import type { TemplateCategory } from '#graphql/generated/schemaTypes';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useIsLoggedOut } from '#hooks/auth/useIsLoggedOut';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useRowMealTemplates } from '#features/mealPlan/offline/useRowMealPlans';

const NO_TEMPLATES: MealTemplateRow[] = [];

/** The person's meal templates from the device, by name, narrowed by a search and a category. */
export function useMealTemplates() {
  const offline = useIsApiUnavailable();
  const isLoggedOut = useIsLoggedOut();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<
    TemplateCategory | undefined
  >(undefined);
  const { templates, loading, refetch } = useRowMealTemplates({
    active: !isLoggedOut,
    offline,
  });
  const held = templates ?? NO_TEMPLATES;
  const inCategory = selectedCategory
    ? held.filter(template => template.category === selectedCategory)
    : held;
  const matching = useLocalSearch(inCategory, searchQuery, [
    'name',
    'description',
  ]);

  return {
    templates: matching,
    /** Not every template the person reaches is held yet, and the server can be asked. */
    loading,
    /** Every template the person reaches is held: none matching is an answer. */
    hasResult: templates !== undefined,
    searchQuery,
    selectedCategory,
    setSearchQuery,
    setSelectedCategory,
    refetch,
  };
}
