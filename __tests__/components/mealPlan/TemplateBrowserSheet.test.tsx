import React from 'react';
import { screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aMealTemplate, noMealTemplates } from '#/test-utils/builders/mealPlan';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { TemplateBrowserSheet } from '#features/mealPlan/components/TemplateBrowserSheet';
import { translateIn } from '#i18n';

const t = translateIn('mealPlan');

const openBrowser = (...seed: Seed[]) =>
  renderOnDevice(
    <TemplateBrowserSheet
      visible
      onClose={jest.fn()}
      onSelectTemplate={jest.fn()}
    />,
    { seed: [anAccount({ id: 'user-1' }), ...seed] },
  );

describe('TemplateBrowserSheet', () => {
  it('lists the templates the device holds, under its title and search', () => {
    openBrowser(aMealTemplate({ id: 't1', name: 'Weeknights' }));

    expect(screen.getByText('Browse templates')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search templates...')).toBeTruthy();
    expect(screen.getByText('Weeknights')).toBeTruthy();
  });

  it('says there are none once every template is held', () => {
    openBrowser(noMealTemplates);

    expect(screen.getByText(t('templateBrowser.noTemplates'))).toBeTruthy();
  });
});
