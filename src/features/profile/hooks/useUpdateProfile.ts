import type { UpdateProfileInput } from '#graphql/generated/schemaTypes';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { updateUserProfileWrite } from '#apollo/pendingWrites/sharedWrites';
import { useUser } from '#store/useAppStore';

/**
 * The input as the account's profile shows it: the row holds no website or
 * cover image, and a null visibility leaves it as it is.
 */
function shownProfile({
  coverImage,
  website,
  profileVisibility,
  ...shown
}: UpdateProfileInput) {
  return profileVisibility ? { ...shown, profileVisibility } : shown;
}

/** Profile fields show at once and survive offline; a refusal is alerted. */
export function useUpdateProfile<T extends { id: string }>(
  profile: T | null | undefined,
) {
  const { t } = useTranslation();
  const userId = useUser()?.id;
  const updateProfileWrite = useLocalWrite(updateUserProfileWrite, {
    fallback: t('errors.updateProfileFailed'),
  });

  const updateProfile = async (input: UpdateProfileInput): Promise<void> => {
    if (!profile) return;

    await updateProfileWrite.send(
      { input },
      { userId, fields: shownProfile(input) },
    );
  };

  return { updateProfile };
}
