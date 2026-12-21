import { useNavigationUtils, useAccountUser } from '#store/useAppStore';

export const useAuthPreferences = () => {
  const user = useAccountUser();
  const { setUserNavigationState } = useNavigationUtils();

  const markBiometricDeclined = (userId?: string) => {
    const targetUserId = userId ?? user?.id;
    if (!targetUserId) return;

    setUserNavigationState(targetUserId, {
      biometricDeclinedPermanently: true,
    });
  };

  const markBiometricEnabled = (userId?: string) => {
    const targetUserId = userId ?? user?.id;
    if (!targetUserId) return;

    setUserNavigationState(targetUserId, {
      biometricDeclinedPermanently: false,
    });
  };

  const markCredentialPromptDeclined = (userId?: string) => {
    const targetUserId = userId ?? user?.id;
    if (!targetUserId) return;

    setUserNavigationState(targetUserId, {
      credentialPromptDeclined: true,
    });
  };

  return {
    markBiometricDeclined,
    markBiometricEnabled,
    markCredentialPromptDeclined,
  };
};
