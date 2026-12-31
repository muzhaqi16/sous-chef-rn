import {
  PROFILE_VISIBILITIES,
  type ProfileChanges,
  type ProfileVisibility,
} from '#entities/account/domain/account';
import { useProfileData } from '#features/profile/hooks/useProfileData';
import { useUpdateProfile } from '#features/profile/hooks/useUpdateProfile';
import { useDataState } from '#hooks/app/useDataState';
import { extractDateString } from '#utils/dateUtils';

/** What a field shows, and how an edit to it is saved; no `onSave` is read only. */
interface ProfileField {
  value: string;
  onSave?: (value: string) => void;
}

const VISIBILITIES: ReadonlySet<string> = new Set(PROFILE_VISIBILITIES);

// A picker hands back a string; only a member the schema defines is sent.
const isProfileVisibility = (value: string): value is ProfileVisibility =>
  VISIBILITIES.has(value);

/** The person's own details, a field at a time. A refused edit is told here. */
export function useProfileFields() {
  const { email, profile, loading, refetch } = useProfileData();
  const { updateProfile } = useUpdateProfile(profile);
  // Every write needs the profile's id, so a screen without one would show
  // blank fields whose edits go nowhere.
  const state = useDataState({
    loading,
    hasResult: profile !== null,
    isEmpty: false,
  });

  const saved = (
    value: string | null | undefined,
    changesOf: (typed: string) => ProfileChanges | null,
  ): ProfileField => ({
    value: value ?? '',
    onSave: typed => {
      const changes = changesOf(typed);
      if (changes) void updateProfile(changes);
    },
  });

  const fieldOf = (key: string): ProfileField => {
    switch (key) {
      case 'email':
        return { value: email ?? '' };
      case 'firstName':
        return saved(profile?.firstName, firstName => ({ firstName }));
      case 'lastName':
        return saved(profile?.lastName, lastName => ({ lastName }));
      case 'displayName':
        return saved(profile?.displayName, displayName => ({ displayName }));
      case 'bio':
        return saved(profile?.bio, bio => ({ bio }));
      case 'phone':
        return saved(profile?.phone, phone => ({ phone }));
      case 'bornOn':
        // A calendar date, sent as the YYYY-MM-DD the field validates.
        return saved(extractDateString(profile?.bornOn), bornOn => ({
          bornOn: bornOn || null,
        }));
      case 'gender':
        return saved(profile?.gender, gender => ({ gender }));
      case 'profileVisibility':
        return saved(
          // What the server creates a profile with.
          profile?.profileVisibility ?? 'PRIVATE',
          visibility =>
            isProfileVisibility(visibility)
              ? { profileVisibility: visibility }
              : null,
        );
      default:
        return { value: '' };
    }
  };

  return { fieldOf, state, refetch };
}
