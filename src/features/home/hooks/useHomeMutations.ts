/** Creating a home. Renaming and deleting live in the detail screen's hooks. */

import { t } from '#i18n';
import { useCreateHome } from '#features/home/hooks/useCreateHome';
import { useCreatePantry } from '#features/pantry/hooks/useCreatePantry';
import { homeRows } from '#entities/home/homeRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { alertService } from '#services/alertService';
import { useHomeState, useHasUnverifiedEmail } from '#store/useAppStore';
import { rowDefaultPantryId } from '../offline/useRowHomes';

interface UseHomeMutationsOptions {
  setSelectedPantryId: (pantryId: string | null) => void;
}

/** Home create mutation. */
export function useHomeMutations({
  setSelectedPantryId,
}: UseHomeMutationsOptions) {
  const hasUnverifiedEmail = useHasUnverifiedEmail();
  const { setSelectedHomeId } = useHomeState();

  // One home create, wherever it is made — the local-first one, which writes
  // the home and the creator's membership before it fires.
  const { createHome: createHomeWrite, creating } = useCreateHome();
  // `createDefaultPantry` is forced off so no pantry carries a server-minted
  // id, which makes minting the home's first pantry this caller's job.
  const { createPantry, creating: creatingPantry } = useCreatePantry();

  /**
   * Writes, then adopts the new home and its default pantry. Adoption is keyed
   * off the MINTED id, so it happens whether the server answered or the create
   * is queued.
   */
  const createHome = async (
    nameOrInput:
      | string
      | {
          name: string;
          allowJoinCode?: boolean;
        },
  ) => {
    const input =
      typeof nameOrInput === 'string'
        ? { name: nameOrInput, allowJoinCode: true }
        : nameOrInput;

    const outcome = await createHomeWrite({
      name: input.name.trim(),
      // The server refuses `createHome` outright when `allowJoinCode` is true
      // and the caller's email is unverified, so asking for one here would fail
      // the whole creation. Create the home without one instead; it can be
      // enabled later through `enableHomeJoinLink` once the address is verified.
      allowJoinCode: hasUnverifiedEmail ? false : input.allowJoinCode ?? true,
    });

    if (outcome.status === 'rejected') {
      alertService.alert(outcome.failure.title, outcome.failure.body);
      return false;
    }

    // The pantry is in the cache before its request leaves (the create writes
    // it first), so adoption needs nothing from the round trip. The return DOES
    // wait for it: the form closes and its button re-enables on this promise.
    const pantrySettled = createDefaultPantry(outcome.id);
    adoptNewHome(outcome.id);
    await pantrySettled;
    return true;
  };

  /**
   * Every home needs a pantry, and it is minted here so a pantry write made
   * before reconnect has a parent it can name. A refusal leaves the home
   * standing: the pantry can be added from the home's own settings.
   */
  async function createDefaultPantry(homeId: string) {
    const outcome = await createPantry({
      homeId,
      name: t('onBoarding.defaultPantryName'),
      isDefault: true,
    });
    if (outcome.status === 'rejected') {
      alertService.alert(
        outcome.failure?.title ?? t('labels.error'),
        outcome.failure?.body ?? t('errors.createPantryFailed'),
      );
    }
  }

  /**
   * A first home becomes the selection. Read from the ROWS rather than a
   * payload: a queued create has none, and its local write already holds the
   * home. No `MarkHomeAsDefault`: `createHome` makes a first home the account
   * default on the server.
   */
  function adoptNewHome(homeId: string) {
    const store = heldReplica();
    if (!store) return;
    const held = rowDb(store)
      .select({ id: homeRows.id })
      .from(homeRows)
      .limit(2)
      .all();
    const [only] = held;
    if (held.length !== 1 || only?.id !== homeId) return;

    setSelectedHomeId(homeId);

    // Adopt the new home's default pantry ONLY when we also switched to that
    // home. Unconditionally, creating a SECOND home points `selectedPantryId`
    // at a pantry in a home `selectedHomeId` does not name, and every pantry
    // watcher fires across homes until `useCurrentPantry` reconciles a render
    // later.
    const defaultPantry = rowDefaultPantryId(store, homeId);
    if (defaultPantry) setSelectedPantryId(defaultPantry);
  }

  return {
    createHome,
    // The default pantry's round trip is part of creating a home: the submit
    // control stays disabled until both have settled.
    creating: creating || creatingPantry,
  };
}
