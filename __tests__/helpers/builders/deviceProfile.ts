/** The person using the app without an account, whose rows only this phone holds. */
import { heldReplica } from '#replica/heldReplica';
import { useStore } from '#store';
import { forgetDeviceProfile } from '#store/deviceProfile';
import type { Seed } from './seed';

/** They have finished onboarding unless said. */
export const aDeviceProfile = ({
  id = 'device-1',
  isOnboarded = true,
}: { id?: string; isOnboarded?: boolean } = {}): Seed => ({
  land() {
    useStore.setState({ user: null });
    useStore.getState().setDeviceProfile({
      id,
      email: null,
      isEmailVerified: null,
      isOnboarded,
    });
    heldReplica()?.setOwnsRows(true);
  },
});

afterEach(() => forgetDeviceProfile());
