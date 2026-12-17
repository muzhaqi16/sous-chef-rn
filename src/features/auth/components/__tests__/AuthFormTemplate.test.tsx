import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';
import { AuthFormTemplate } from '../AuthFormTemplate';
import type { FieldDef } from '#components/molecules/DynamicFormFields';
import { EmailInput } from '#components/molecules/EmailInput';
import { PasswordInput } from '#components/molecules/PasswordInput';

type AuthFormValues = { email: string; password: string };

// Helper wrapper to provide react-hook-form control
interface WrapperProps {
  children?: React.ReactNode;
  title?: string;
  subtitle?: string | React.ReactNode;
  footerText?: string;
  footerLinkText?: string;
  footerLinkTestID?: string;
  onFooterLinkPress?: () => void;
  onLinkPress?: () => void;
  linkText?: string;
  linkTestID?: string;
}

function Wrapper({ children: _children, ...overrides }: WrapperProps) {
  const {
    control,
    formState: { errors },
    handleSubmit,
  } = useForm<AuthFormValues>({
    defaultValues: { email: '', password: '' },
  });

  const fields: FieldDef<AuthFormValues>[] = [
    {
      name: 'email',
      label: 'Email',
      placeholder: 'Enter email',
      component: EmailInput,
    },
    {
      name: 'password',
      label: 'Password',
      placeholder: 'Enter password',
      component: PasswordInput,
    },
  ];

  return (
    <AuthFormTemplate
      title="Sign In"
      fields={fields}
      control={control}
      errors={errors}
      submitText="Log In"
      onSubmit={handleSubmit(() => {})}
      {...overrides}
    />
  );
}

describe('AuthFormTemplate', () => {
  it('renders the title', () => {
    render(<Wrapper />);
    expect(screen.getByText('Sign In')).toBeTruthy();
  });

  it('renders subtitle when provided', () => {
    render(<Wrapper subtitle="Welcome back" />);
    expect(screen.getByText('Welcome back')).toBeTruthy();
  });

  it('does not render subtitle when not provided', () => {
    render(<Wrapper />);
    expect(screen.queryByText('Welcome back')).toBeNull();
  });

  it('renders submit button with correct text', () => {
    render(<Wrapper />);
    expect(screen.getByText('Log In')).toBeTruthy();
  });

  it('renders form fields', () => {
    render(<Wrapper />);
    expect(screen.getByPlaceholderText('Enter email')).toBeVisible();
    expect(screen.getByPlaceholderText('Enter password')).toBeVisible();
    expect(screen.getByText('Email')).toBeVisible();
    expect(screen.getByText('Password')).toBeVisible();
  });

  it('carries no back control — the screen header owns it', () => {
    render(<Wrapper />);
    expect(screen.queryByLabelText('Go Back')).toBeNull();
  });

  it('renders footer link when all footer props provided', () => {
    const onFooterLinkPress = jest.fn();
    render(
      <Wrapper
        footerText="Don't have an account?"
        footerLinkText="Sign Up"
        onFooterLinkPress={onFooterLinkPress}
        footerLinkTestID="footer-link"
      />,
    );
    expect(screen.getByText(/Don't have an account/)).toBeTruthy();
    expect(screen.getByText('Sign Up')).toBeTruthy();
  });

  it('makes the footer one button, with no link nested in it', async () => {
    const onFooterLinkPress = jest.fn();
    render(
      <Wrapper
        footerText="Don't have an account?"
        footerLinkText="Sign Up"
        onFooterLinkPress={onFooterLinkPress}
        footerLinkTestID="footer-link"
      />,
    );

    expect(
      screen.getByRole('button', { name: /Don't have an account\?/ }),
    ).toBe(screen.getByTestId('footer-link'));
    expect(screen.queryByRole('link')).toBeNull();

    await userEvent.setup().press(screen.getByText('Sign Up'));
    expect(onFooterLinkPress).toHaveBeenCalledTimes(1);
  });

  it('renders link when linkText and onLinkPress provided', async () => {
    const user = userEvent.setup();
    const onLinkPress = jest.fn();
    render(
      <Wrapper
        linkText="Forgot Password?"
        onLinkPress={onLinkPress}
        linkTestID="link"
      />,
    );
    expect(screen.getByText('Forgot Password?')).toBeTruthy();
    await user.press(screen.getByTestId('link'));
    expect(onLinkPress).toHaveBeenCalledTimes(1);
  });
});
