/** The signed-in person's account, in the app's terms. */
import type { ReadingSystem } from '#domain/measure';
import { mirroredFrom } from '#domain/serverSettings';
import { useStore } from '#store';
import { writeUserSettings } from '../fixtures/userSettingsFixtures';
import type { Seed } from './seed';

export interface AccountSeed {
  /** The id the person is signed in under; unstated, the session stays. */
  id?: string;
  /** The system the person reads amounts in; metric unless stated. */
  readsIn?: ReadingSystem;
  /** Whether the person turned prices and budgets on; off unless stated. */
  pricesOn?: boolean;
  /** The profile the person cooks from; none unless stated. */
  dietaryProfile?: { id: string; cooksFor: number | null } | null;
}

type StoreState = ReturnType<typeof useStore.getState>;

let before:
  | (Pick<StoreState, 'user'> & {
      mirrored: ReturnType<typeof mirroredFrom>;
    })
  | null = null;

/**
 * The account's settings on its row, and in the mirror a session fills from
 * the row as it starts (`useSettingsMirror`); both go after the test.
 */
export const anAccount = ({
  id,
  readsIn = 'METRIC',
  pricesOn = false,
  dietaryProfile,
}: AccountSeed = {}): Seed => ({
  land() {
    const state = useStore.getState();
    before ??= { user: state.user, mirrored: mirroredFrom(state) };
    if (id) {
      useStore.setState({
        user: { id, email: null, emailVerified: true, onBoarded: true },
      });
    }
    const settings = {
      preferredUnitSystem: readsIn,
      deviceUnitSystem: readsIn,
      budgetAndPrices: pricesOn,
    };
    writeUserSettings(settings, {
      dietaryProfile: dietaryProfile && {
        __typename: 'DietaryProfile',
        ...dietaryProfile,
      },
    });
    useStore.getState().mirrorSettings(mirroredFrom(settings));
  },
});

afterEach(() => {
  if (!before) return;
  useStore.setState({ user: before.user });
  useStore.getState().mirrorSettings(before.mirrored);
  before = null;
});
