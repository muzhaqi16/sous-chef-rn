import { useState } from 'react';
import type { TemplateCategory } from '#entities/mealPlan/domain/mealPlan';
import type { MealTemplate } from '#entities/mealPlan/domain/mealTemplate';
import { useHeldMealTemplates } from '#entities/mealPlan/mealTemplateData';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useIsLoggedOut } from '#hooks/auth/useIsLoggedOut';
import { useLocalSearch } from '#hooks/search/useLocalSearch';

const NO_TEMPLATES: readonly MealTemplate[] = [];

/** The person's meal templates from the device, by name, narrowed by a search and a category. */
export function useMealTemplates() {
  const offline = useIsApiUnavailable();
  const isLoggedOut = useIsLoggedOut();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<
    TemplateCategory | undefined
  >(undefined);
  const { templates, loading, refetch } = useHeldMealTemplates({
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
