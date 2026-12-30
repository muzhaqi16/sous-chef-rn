import { useState } from 'react';
import { readInDefaultPantryId } from '#entities/home/homeData';
import { useAnswerHomeInvite } from '#features/home/hooks/useAnswerHomeInvite';
import type { PendingInvite } from '#features/onboarding/domain/pendingInvite';
import { useSetOnboardingSetupStatus } from '#features/onboarding/store/onboardingProgressStore';
import { useVerifiedEmailGate } from '#hooks/auth/useEmailVerification';
import { useSetHomeAndPantry } from '#store/useAppStore';
import { presentFailure } from '#utils/errors/presentFailure';

interface AcceptInviteOptions {
  /** The person is in the invitation's home, and setup has nothing to create. */
  onJoined: () => void;
  /** The accept was refused: what is pending may differ from what is shown. */
  onRefused: () => void;
}

/**
 * Accepts one of onboarding's invitations by its id and opens the home it
 * joins, which needs no home, pantry or list made for it.
 */
export function useAcceptInvite({ onJoined, onRefused }: AcceptInviteOptions) {
  const { requireVerifiedEmail } = useVerifiedEmailGate();
  const { acceptHomeInvite } = useAnswerHomeInvite();
  const setHomeAndPantry = useSetHomeAndPantry();
  const setSetupStatus = useSetOnboardingSetupStatus();
  const [accepting, setAccepting] = useState<PendingInvite | null>(null);

  const accept = async (invite: PendingInvite): Promise<void> => {
    if (!requireVerifiedEmail()) return;
    setAccepting(invite);
    const answer = await acceptHomeInvite({ id: invite.id });
    if (answer.status === 'failed') {
      setAccepting(null);
      presentFailure(answer.failure);
      onRefused();
      return;
    }
    // Selected only once held: an unheld home reads as one the person left.
    // `useDefaultHome` selects it when it arrives after this.
    const { homeId } = answer;
    const pantryId = homeId ? await readInDefaultPantryId(homeId) : null;
    if (pantryId) setHomeAndPantry(homeId, pantryId);
    setSetupStatus({ kind: 'done' });
    onJoined();
  };

  return {
    accept,
    /** The invitation being accepted, and still once it is: the screen leaves. */
    accepting,
  };
}
