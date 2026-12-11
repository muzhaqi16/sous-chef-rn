import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aMealTemplate } from '#/test-utils/builders/mealPlan';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { useMealTemplates } from '../useMealTemplates';

const signedIn = anAccount({ id: 'user-1' });

const renderTemplates = (...seed: Seed[]) =>
  renderHookOnDevice(() => useMealTemplates(), { seed: [signedIn, ...seed] });

const names = (templates: readonly { name: string }[]) =>
  templates.map(template => template.name);

describe('useMealTemplates', () => {
  it('is loading while the feed has not brought every template', () => {
    const { result } = renderTemplates();

    expect(result.current.loading).toBe(true);
    expect(result.current.hasResult).toBe(false);
  });

  it('lists the held templates, narrowed to a category and a search, on the device', () => {
    const { result } = renderTemplates(
      aMealTemplate({ id: 't-1', name: 'Pasta week', category: 'WEEKLY' }),
      aMealTemplate({ id: 't-2', name: 'Pasta party', category: 'CUSTOM' }),
      aMealTemplate({ id: 't-3', name: 'Soups', category: 'WEEKLY' }),
    );

    expect(result.current.hasResult).toBe(true);
    expect(names(result.current.templates)).toEqual([
      'Pasta party',
      'Pasta week',
      'Soups',
    ]);

    act(() => result.current.setSelectedCategory('WEEKLY'));
    expect(names(result.current.templates)).toEqual(['Pasta week', 'Soups']);

    act(() => result.current.setSearchQuery('pasta'));
    expect(names(result.current.templates)).toEqual(['Pasta week']);
  });
});
