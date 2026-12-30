import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { lightTheme } from '#theme/themes';
import { BaseInput } from '#components/molecules/BaseInput/BaseInput';
import { EmailInput } from '#components/molecules/EmailInput';
import {
  PasswordInput,
  type PasswordInputProps,
} from '#components/molecules/PasswordInput';

const PURPOSES: [PasswordInputProps['purpose'], string, string][] = [
  ['current', 'current-password', 'password'],
  ['new', 'new-password', 'newPassword'],
];

describe('a labelled text field', () => {
  it('is named by its visible label, not its placeholder', () => {
    render(
      <BaseInput
        label="Email address"
        placeholder="e.g. john@example.com"
        testID="field"
      />,
    );

    expect(screen.getByTestId('field').props.accessibilityLabel).toBe(
      'Email address',
    );
  });

  it('is named with the error it shows, and the one its form shows', () => {
    render(
      <>
        <BaseInput label="Email" errorMessage="Enter an email" testID="own" />
        <BaseInput label="Email" error="Enter an email" testID="form" />
      </>,
    );
    const name = 'Email, Error: Enter an email';

    expect(screen.getByTestId('own').props.accessibilityLabel).toBe(name);
    expect(screen.getByTestId('form').props.accessibilityLabel).toBe(name);
  });

  it("keeps a caller's own name for the field", () => {
    render(
      <BaseInput
        label="Email"
        accessibilityLabel="Work email"
        testID="field"
      />,
    );

    expect(screen.getByTestId('field').props.accessibilityLabel).toBe(
      'Work email',
    );
  });
});

/** The bordered box the input sits in: its nearest host view. */
const boxOf = (testID: string) => {
  let node = screen.getByTestId(testID).parent;
  while (node && typeof node.type !== 'string') node = node.parent;
  if (!node) throw new Error('no box around the input');
  return node;
};

describe('a field in error', () => {
  // `DynamicFormFields` writes the message itself and hands the input `error`.
  it.each([
    ['its form shows', { error: 'Enter an email' }],
    ['it shows', { errorMessage: 'Enter an email' }],
  ])('draws the error border for an error %s', (_, errorProps) => {
    render(<BaseInput label="Email" testID="email" {...errorProps} />);

    expect(boxOf('email')).toHaveStyle({
      borderColor: lightTheme.colors.error,
    });
  });

  it('keeps the error border while it has focus', () => {
    render(<BaseInput label="Email" error="Enter an email" testID="email" />);

    fireEvent(screen.getByTestId('email'), 'focus');

    expect(boxOf('email')).toHaveStyle({
      borderColor: lightTheme.colors.error,
    });
  });

  it('draws the neutral border without one, the brand colour while typed in', () => {
    render(<BaseInput label="Email" testID="email" />);
    const { controlBorder, primary } = lightTheme.colors;

    expect(boxOf('email')).toHaveStyle({ borderColor: controlBorder });
    fireEvent(screen.getByTestId('email'), 'focus');
    expect(boxOf('email')).toHaveStyle({ borderColor: primary });
    fireEvent(screen.getByTestId('email'), 'blur');
    expect(boxOf('email')).toHaveStyle({ borderColor: controlBorder });
  });

  it('reads its message out as it appears', () => {
    render(<BaseInput label="Email" errorMessage="Enter an email" />);

    expect(screen.getByText('Enter an email')).toHaveProp(
      'accessibilityLiveRegion',
      'polite',
    );
  });
});

describe('a required field', () => {
  it('says so with its name, and draws nothing for it', () => {
    render(<BaseInput label="Email" required testID="email" />);

    expect(screen.getByTestId('email').props.accessibilityLabel).toBe(
      t('a11y.requiredField', { label: 'Email' }),
    );
    expect(screen.getByText('Email')).toBeTruthy();
  });
});

describe('autofill', () => {
  it('offers saved emails on an email field', () => {
    render(<EmailInput testID="email" />);
    const input = screen.getByTestId('email');

    expect(input.props.autoComplete).toBe('email');
    expect(input.props.textContentType).toBe('emailAddress');
  });

  // Words, never dots: dots would read as a password already in it.
  it.each([
    ['current', 'auth.passwordPlaceholder'],
    ['new', 'auth.createPasswordPlaceholder'],
  ] as const)('hints an empty %s password field in words', (purpose, hint) => {
    render(<PasswordInput purpose={purpose} label="Password" testID="pw" />);

    expect(screen.getByTestId('pw').props.placeholder).toBe(t(hint));
  });

  it.each(PURPOSES)(
    'asks for the %s password',
    (purpose, autoComplete, textContentType) => {
      render(<PasswordInput purpose={purpose} testID="password" />);
      const input = screen.getByTestId('password');

      expect(input.props.autoComplete).toBe(autoComplete);
      expect(input.props.textContentType).toBe(textContentType);
    },
  );
});
