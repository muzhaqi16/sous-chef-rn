import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { DetailTemplate } from '../DetailTemplate';
import type { IconName } from '#components/atoms/Icon';
import { t } from '#i18n';

describe('DetailTemplate', () => {
  const defaultProps = {
    title: 'Item details',
    onBack: jest.fn(),
    sections: [
      { title: 'Info', content: <Text>Item info here</Text> },
      { content: <Text>Section without title</Text> },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the header with title', () => {
    render(<DetailTemplate {...defaultProps} />);
    expect(screen.getByText('Item details')).toBeTruthy();
  });

  it('renders section titles', () => {
    render(<DetailTemplate {...defaultProps} />);
    expect(screen.getByText('Info')).toBeTruthy();
  });

  it('renders section content', () => {
    render(<DetailTemplate {...defaultProps} />);
    expect(screen.getByText('Item info here')).toBeTruthy();
    expect(screen.getByText('Section without title')).toBeTruthy();
  });

  it('calls onBack when back is pressed', async () => {
    const user = userEvent.setup();
    render(<DetailTemplate {...defaultProps} />);
    await user.press(screen.getByRole('button', { name: t('labels.goBack') }));
    expect(defaultProps.onBack).toHaveBeenCalledTimes(1);
  });

  it('renders primary action button when provided', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(
      <DetailTemplate
        {...defaultProps}
        primaryAction={{ label: 'Save', onPress }}
      />,
    );
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not render primary action when not provided', () => {
    render(<DetailTemplate {...defaultProps} />);
    expect(screen.getAllByRole('button')).toEqual([
      screen.getByRole('button', { name: t('labels.goBack') }),
    ]);
  });

  it('renders header actions', async () => {
    const user = userEvent.setup();
    const headerAction = {
      icon: 'edit' as IconName,
      accessibilityLabel: 'Edit',
      onPress: jest.fn(),
    };
    render(<DetailTemplate {...defaultProps} headerActions={[headerAction]} />);
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    expect(headerAction.onPress).toHaveBeenCalledTimes(1);
  });
});
