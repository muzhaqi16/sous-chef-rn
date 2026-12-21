/** The person using the app without an account, whose rows only this phone holds. */
import { heldReplica } from '#replica/heldReplica';
import { useStore } from '#store';
import {
  forgetDeviceProfile,
  recordSignUpOnPhone,
  storeDeviceProfile,
} from '#store/deviceProfile';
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

/**
 * Signed in to `id` from a phone used without an account: its profile is still
 * stored and the phone still owns its rows, which the account doesn't hold yet.
 * The account was signed up on the phone unless said.
 */
export const signedInFromThePhone = ({
  id = 'user-1',
  phoneProfileId = 'device-1',
  account = 'new',
}: {
  id?: string;
  phoneProfileId?: string;
  account?: 'new' | 'existing';
} = {}): Seed => ({
  land() {
    storeDeviceProfile({
      id: phoneProfileId,
      email: null,
      isEmailVerified: null,
      isOnboarded: true,
    });
    if (account === 'new') recordSignUpOnPhone(id);
    useStore.getState().setDeviceProfile(null);
    useStore.setState({
      user: { id, email: null, isEmailVerified: true, isOnboarded: true },
    });
  },
});
