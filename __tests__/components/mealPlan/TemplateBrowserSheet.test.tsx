import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderWithApollo } from '#/test-utils/apolloMockProvider';
import {
  landTemplates,
  templateRow,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { TemplateBrowserSheet } from '#features/mealPlan/components/TemplateBrowserSheet';
import { useStore } from '#store';
import { t } from '#i18n';

jest.mock('#features/mealPlan/components/TemplateCard', () => ({
  TemplateCard: ({ template }: { template: { name: string } }) => {
    const { Text } = require('react-native');
    return require('react').createElement(Text, null, template.name);
  },
}));

const openBrowser = () =>
  renderWithApollo(
    <TemplateBrowserSheet
      visible
      onClose={jest.fn()}
      onSelectTemplate={jest.fn()}
    />,
  );

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'a@b.c',
      displayName: 'Cook',
      emailVerified: true,
      onBoarded: true,
    },
  });
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null });
});

describe('TemplateBrowserSheet', () => {
  it('lists the templates the device holds, under its title and search', () => {
    landTemplates([templateRow({ name: 'Weeknights' })]);

    openBrowser();

    expect(screen.getByText('Browse Templates')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search templates...')).toBeTruthy();
    expect(screen.getByText('Weeknights')).toBeTruthy();
  });

  it('says there are none once every template is held', () => {
    landTemplates([]);

    openBrowser();

    expect(screen.getByText(t('templateBrowser.noTemplates'))).toBeTruthy();
  });
});
