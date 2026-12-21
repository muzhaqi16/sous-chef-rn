import { resolveNavTarget } from '../resolveNavTarget';

const NEW = { isEmailVerified: false, isOnboarded: false };
const VERIFIED = { isEmailVerified: true, isOnboarded: false };
const SET_UP = { isEmailVerified: true, isOnboarded: true };
const UNVERIFIED = { isEmailVerified: false, isOnboarded: true };
/** The person using the app without an account, who has no email. */
const ON_PHONE = { isEmailVerified: null, isOnboarded: false };

const wayIn = {
  user: SET_UP,
  verificationSkipped: false,
  withoutAccount: false,
  uploading: false,
};

it.each<[string, Partial<Parameters<typeof resolveNavTarget>[0]>, string]>([
  ['no one', { user: null }, 'auth'],
  ['no one, whatever else is held', { user: null, uploading: true }, 'auth'],
  ['an account set up', {}, 'main_app'],
  ['an account not set up', { user: VERIFIED }, 'onboarding'],
  ['an email not verified', { user: NEW }, 'verification'],
  ['an email not verified once set up', { user: UNVERIFIED }, 'verification'],
  [
    'an account whose verifying was put off',
    { user: UNVERIFIED, verificationSkipped: true },
    'main_app',
  ],
  [
    'a new account whose verifying was put off',
    { user: NEW, verificationSkipped: true },
    'onboarding',
  ],
  ['the phone’s rows on their way', { uploading: true }, 'device_upload'],
  [
    'the phone’s rows before an email to verify',
    { user: NEW, uploading: true },
    'device_upload',
  ],
  [
    'a person with no account, who has no email to verify',
    { user: ON_PHONE, withoutAccount: true },
    'onboarding',
  ],
  [
    'a person with no account, once set up',
    { user: { ...ON_PHONE, isOnboarded: true }, withoutAccount: true },
    'main_app',
  ],
])('takes %s on', (_who, held, stage) => {
  expect(resolveNavTarget({ ...wayIn, ...held })).toBe(stage);
});
