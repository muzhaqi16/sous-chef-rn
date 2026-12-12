import React from 'react';
import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Link } from '#components/atoms/Link';
import { Text } from '#components/atoms/Text';

const openURL = jest.spyOn(Linking, 'openURL');

beforeEach(() => {
  openURL.mockReset();
  openURL.mockResolvedValue(undefined);
});

describe('Link', () => {
  it('opens its web address', () => {
    render(<Link href="https://world.openfoodfacts.org">Visit</Link>);

    fireEvent.press(screen.getByRole('link', { name: 'Visit' }));

    expect(openURL).toHaveBeenCalledWith('https://world.openfoodfacts.org');
  });

  it('opens nothing for an address that is not a web one', () => {
    render(<Link href="tel:5551234">Call</Link>);

    fireEvent.press(screen.getByRole('link', { name: 'Call' }));

    expect(openURL).not.toHaveBeenCalled();
  });

  it('runs its handler when it names no address', () => {
    const onPress = jest.fn();
    render(<Link onPress={onPress}>Resend</Link>);

    fireEvent.press(screen.getByRole('link', { name: 'Resend' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // Android makes a focusable view a clickable node; pressable text is neither.
  it('on its own line is one focusable, clickable link', () => {
    render(<Link onPress={jest.fn()}>Forgot password?</Link>);

    const link = screen.getByRole('link', { name: 'Forgot password?' });
    expect(link.type).toBe('View');
    expect(link).toHaveProp('accessible', true);
    expect(link).toHaveProp('focusable', true);
  });

  it('says when it is off, and does nothing', () => {
    const onPress = jest.fn();
    render(
      <Link onPress={onPress} disabled>
        Resend
      </Link>,
    );

    const link = screen.getByRole('link', { name: 'Resend' });
    fireEvent.press(link);

    expect(link).toBeDisabled();
    expect(onPress).not.toHaveBeenCalled();
  });

  it('inside a sentence stays text on the line', () => {
    render(
      <Text>
        Read the{' '}
        <Link inline href="https://example.com/terms">
          Terms
        </Link>
        .
      </Text>,
    );

    const link = screen.getByRole('link', { name: 'Terms' });
    expect(link.type).toBe('Text');
    fireEvent.press(link);

    expect(openURL).toHaveBeenCalledWith('https://example.com/terms');
  });
});
