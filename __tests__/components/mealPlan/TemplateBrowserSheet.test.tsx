import React from 'react';
import { screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aMealTemplate, noMealTemplates } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { TemplateBrowserSheet } from '#features/mealPlan/components/TemplateBrowserSheet';
import { MealTemplateUsageDocument } from '#features/mealPlan/hooks/useMealTemplateUsage.generated';
import { translateIn } from '#i18n';

const t = translateIn('mealPlan');

const openBrowser = (seed: Seed[], server = new EdgeServer()) =>
  renderOnDevice(
    <TemplateBrowserSheet
      visible
      onClose={jest.fn()}
      onSelectTemplate={jest.fn()}
    />,
    { seed: [anAccount({ id: 'user-1' }), ...seed], link: server.link },
  );

describe('TemplateBrowserSheet', () => {
  it('lists the templates the device holds, under its title and search', () => {
    openBrowser([aMealTemplate({ id: 't1', name: 'Weeknights' })]);

    expect(screen.getByText('Browse templates')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search templates...')).toBeTruthy();
    expect(screen.getByText('Weeknights')).toBeTruthy();
  });

  it('shows how many plans were made from each, asking once for them all', async () => {
    const server = new EdgeServer().answers(MealTemplateUsageDocument, {
      mealTemplatesConnection: {
        edges: [
          { node: { id: 't1', usageCount: 3 } },
          { node: { id: 't2', usageCount: 5 } },
        ],
      },
    });
    openBrowser(
      [
        aMealTemplate({ id: 't1', name: 'Weeknights' }),
        aMealTemplate({ id: 't2', name: 'Batch cooking' }),
      ],
      server,
    );

    await server.answered(MealTemplateUsageDocument);

    for (const count of [3, 5]) {
      expect(
        screen.getByText(t('templateCard.usedTimes', { count })),
      ).toBeVisible();
    }
    expect(server.requestsFor(MealTemplateUsageDocument)).toHaveLength(1);
  });

  it('says there are none once every template is held', () => {
    openBrowser([noMealTemplates]);

    expect(screen.getByText(t('templateBrowser.noTemplates'))).toBeTruthy();
  });
});
