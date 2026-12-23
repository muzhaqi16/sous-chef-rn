import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { Loading, LoadingBranded } from '../Loading';

describe('Loading', () => {
  it.each(['fill', 'inline'] as const)(
    'says it is loading when it has no message, laid out %s',
    layout => {
      render(<Loading layout={layout} />);

      expect(
        screen.getByRole('progressbar', { name: t('labels.loading') }),
      ).toBeTruthy();
    },
  );

  it('lets its message speak, with no second name for the spinner', () => {
    render(<Loading message="Loading items..." />);

    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  // Android reads what appears in it, without moving focus there.
  it('is read out as it appears', () => {
    render(<Loading message="Loading items..." testID="loading" />);

    expect(screen.getByTestId('loading')).toHaveProp(
      'accessibilityLiveRegion',
      'polite',
    );
  });

  it('renders message text when provided', () => {
    render(<Loading message="Loading items..." />);
    expect(screen.getByText('Loading items...')).toBeTruthy();
  });

  it('renders submessage text when provided', () => {
    render(<Loading message="Loading" submessage="Please wait" />);
    expect(screen.getByText('Please wait')).toBeTruthy();
  });
});

describe('LoadingBranded', () => {
  // The brand loader draws the message in its own banner, letter by letter and
  // read out as one label, so the component must not also render it beneath.
  it('hands the message to the brand banner and does not repeat it', () => {
    render(<LoadingBranded message="Fetching data" />);
    expect(screen.getByLabelText('Fetching data')).toBeTruthy();
    expect(screen.queryByText('Fetching data')).toBeNull();
  });

  it('renders a submessage under the brand loader', () => {
    render(<LoadingBranded message="Searching" submessage="Barcode: 123" />);
    expect(screen.getByText('Barcode: 123')).toBeTruthy();
  });
});
