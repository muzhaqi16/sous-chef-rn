import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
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
  it('lists the templates the device holds, all of them or one category', async () => {
    openBrowser([
      aMealTemplate({ id: 't1', name: 'Weeknights', category: 'WEEKLY' }),
    ]);

    expect(screen.getByText('Browse templates')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search templates...')).toBeTruthy();
    const all = screen.getByRole('button', {
      name: t('templateBrowser.categoryAll'),
    });
    const monthly = screen.getByRole('button', { name: t('labels.monthly') });
    expect(all).toBeSelected();
    expect(screen.getByText('Weeknights')).toBeTruthy();

    await userEvent.press(monthly);
    expect(monthly).toBeSelected();
    expect(all).not.toBeSelected();
    expect(screen.queryByText('Weeknights')).toBeNull();

    await userEvent.press(all);
    expect(screen.getByText('Weeknights')).toBeTruthy();
  });

  it('shows how many plans were made from each, asking once for them all', async () => {
    const server = new EdgeServer().answers(MealTemplateUsageDocument, {
      mealTemplatesConnection: {
        edges: [
          { node: { id: 't1', usageCount: 3 } },
          { node: { id: 't2', usageCount: 5 } },
        ],
        pageInfo: { hasNextPage: false },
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

  it('shows the use of a template past the first page the server answers', async () => {
    const server = new EdgeServer().answersFrom(
      MealTemplateUsageDocument,
      ({ after }) => ({
        mealTemplatesConnection: after
          ? {
              edges: [{ node: { id: 't2', usageCount: 5 } }],
              pageInfo: { hasNextPage: false, endCursor: 'end' },
            }
          : {
              edges: [{ node: { id: 't1', usageCount: 3 } }],
              pageInfo: { hasNextPage: true, endCursor: 'page-1' },
            },
      }),
    );
    openBrowser(
      [
        aMealTemplate({ id: 't1', name: 'Weeknights' }),
        aMealTemplate({ id: 't2', name: 'Batch cooking' }),
      ],
      server,
    );

    await server.answered(MealTemplateUsageDocument, 2);

    for (const count of [3, 5]) {
      expect(
        screen.getByText(t('templateCard.usedTimes', { count })),
      ).toBeVisible();
    }
    expect(
      server.requestsFor(MealTemplateUsageDocument).map(({ after }) => after),
    ).toEqual([undefined, 'page-1']);
  });

  it('says there are none once every template is held', () => {
    openBrowser([noMealTemplates]);

    expect(screen.getByText(t('templateBrowser.noTemplates'))).toBeTruthy();
  });
});
