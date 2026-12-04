import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  landTemplates,
  templateRow,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { TemplateCategory } from '#graphql/generated/schemaTypes';
import { useMealTemplates } from '../useMealTemplates';

jest.mock('#hooks/auth/useIsLoggedOut', () => ({
  useIsLoggedOut: () => false,
}));

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

const names = (templates: readonly { name: string }[]) =>
  templates.map(template => template.name);

describe('useMealTemplates', () => {
  it('is loading while the feed has not brought every template', () => {
    const { result } = renderHookWithApollo(() => useMealTemplates());

    expect(result.current.loading).toBe(true);
    expect(result.current.hasResult).toBe(false);
  });

  it('lists the held templates by name', () => {
    landTemplates([
      templateRow({ id: 't-2', name: 'Weeknights' }),
      templateRow({ id: 't-1', name: 'Batch cooking' }),
    ]);
    const { result } = renderHookWithApollo(() => useMealTemplates());

    expect(result.current.hasResult).toBe(true);
    expect(names(result.current.templates)).toEqual([
      'Batch cooking',
      'Weeknights',
    ]);
  });

  it('narrows to a category and a search, on the device', () => {
    landTemplates([
      templateRow({
        id: 't-1',
        name: 'Pasta week',
        category: TemplateCategory.Weekly,
      }),
      templateRow({
        id: 't-2',
        name: 'Pasta party',
        category: TemplateCategory.Custom,
      }),
      templateRow({
        id: 't-3',
        name: 'Soups',
        category: TemplateCategory.Weekly,
      }),
    ]);
    const { result } = renderHookWithApollo(() => useMealTemplates());

    act(() => result.current.setSelectedCategory(TemplateCategory.Weekly));
    expect(names(result.current.templates)).toEqual(['Pasta week', 'Soups']);

    act(() => result.current.setSearchQuery('pasta'));
    expect(names(result.current.templates)).toEqual(['Pasta week']);
  });
});
