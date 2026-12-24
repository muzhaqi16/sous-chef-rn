import type { ProfileChanges } from '#entities/account/domain/account';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { updateUserProfileWrite } from '#apollo/pendingWrites/sharedWrites';
import { useUser } from '#store/useAppStore';

/** Profile fields show at once and survive offline; a refusal is alerted. */
export function useUpdateProfile(profile: object | null) {
  const { t } = useTranslation('profile');
  const userId = useUser()?.id;
  const updateProfileWrite = useLocalWrite(updateUserProfileWrite, {
    fallback: t('errors.updateProfileFailed'),
  });

  const updateProfile = async ({
    bornOn,
    ...same
  }: ProfileChanges): Promise<void> => {
    if (!profile) return;

    const changes = {
      ...same,
      ...(bornOn === undefined ? {} : { bornOn }),
    };
    await updateProfileWrite.send(
      { input: changes },
      { userId, fields: changes },
    );
  };

  return { updateProfile };
}
