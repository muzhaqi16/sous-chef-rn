import { skipToken, useQuery } from '@apollo/client/react';
import {
  NetWeightKind,
  ReceiptMatchConfidence,
  ReceiptParser,
} from '#graphql/generated/schemaTypes';
import { type CatalogNameOf, useCatalogName } from '#hooks/data/useCatalogName';
import { usePreservedValue } from '#hooks/utils/usePreservedValue';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { formatNetWeightDisplay } from '#utils/formatQuantity';
import {
  ReceiptResolutionDocument,
  type ReceiptResolutionQuery,
} from './useReceiptMatches.generated';
import type { PrintedStore } from '../store/receiptDraftStore';
import type {
  PrintedStoreChoice,
  ProposedStore,
  ReceiptCandidate,
  ReceiptLineMatch,
  ReceiptMatchState,
  ReceiptStore,
} from '../domain/receiptMatch';
import { merchantInputOf } from '../utils/merchantInput';
import {
  type ChainIndex,
  useChainIndex,
} from '#entities/storeChain/storeChainData';
import {
  type UnitIndex,
  unitOfAmount,
  useUnitIndex,
} from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { getDeviceLocale } from '#utils/deviceLocale';

export interface ReceiptMatchLine {
  index: number;
  /** The product words as printed. */
  text: string;
  /** The same in plain words, which the API searches by in place of `text`. */
  name?: string;
  code?: string;
}

// The API's cap per call.
const MAX_LINES = 100;

const SURE = new Set<ReceiptMatchConfidence>([
  ReceiptMatchConfidence.High,
  ReceiptMatchConfidence.Medium,
]);

type Resolved = ReceiptResolutionQuery['receiptResolution'];
type ResolvedCandidate = Resolved['lines'][number]['candidates'][number];

const storeOf = (
  store: { id: string; name: string } | null,
): ReceiptStore | null => store && { id: store.id, name: store.name };

const proposedOf = (
  store: Resolved['proposedStore'],
  chains: ChainIndex,
): ProposedStore | null =>
  store && {
    name: store.name,
    address: store.address,
    storeNumber: store.storeNumber,
    chain: heldEntry(chains, store.chain),
  };

const candidateDetail = (
  { item }: ResolvedCandidate,
  units: UnitIndex,
): string | null => {
  const [onlyBrand, ...otherBrands] = item.brands;
  if (onlyBrand && otherBrands.length === 0) return onlyBrand.brand.name;
  return item.netWeightKind === NetWeightKind.Package
    ? formatNetWeightDisplay(
        item.netWeight?.value,
        unitOfAmount(units, item.netWeight),
      )
    : null;
};

const toCandidate = (
  candidate: ResolvedCandidate,
  among: readonly ResolvedCandidate[],
  units: UnitIndex,
  nameOf: CatalogNameOf,
): ReceiptCandidate => {
  const { id } = candidate.item;
  const name = nameOf(candidate.item);
  const sharesItsName = among.some(
    other => other.item.id !== id && nameOf(other.item) === name,
  );
  return {
    itemId: id,
    itemName: name,
    detail: sharesItsName ? candidateDetail(candidate, units) : null,
    method: candidate.method,
  };
};

/** One choice per text the sheet shows: the first such item in the API's order. */
const distinctChoices = (
  candidates: ReceiptCandidate[],
): ReceiptCandidate[] => {
  const shown = new Set<string>();
  return candidates.filter(({ itemName, detail }) => {
    const label = `${itemName}\n${detail ?? ''}`;
    if (shown.has(label)) return false;
    shown.add(label);
    return true;
  });
};

/**
 * The catalog items the API proposes for a receipt's lines, and the step that
 * confirms them, so the same printed line at the same store resolves to them
 * next time. A store the user picked beats the receipt's, for both.
 */
export function useReceiptMatches(
  lines: readonly ReceiptMatchLine[],
  merchantHeader: string | undefined,
  parsedBy: 'device' | 'server' | undefined,
  pickedStoreId: string | undefined,
  printedStore: PrintedStore | undefined,
) {
  const { pantry, currentHome } = useCurrentPantry();
  const units = useUnitIndex();
  const chains = useChainIndex();
  const nameOf = useCatalogName();
  const sent = lines.slice(0, MAX_LINES);
  // Asked once the pantry is known (or known to be none), never twice.
  const pantryKnown = !!pantry || !!currentHome;
  const merchant = merchantInputOf(printedStore);

  const { data, loading, error, refetch } = useQuery(
    ReceiptResolutionDocument,
    sent.length > 0 && pantryKnown
      ? {
          variables: {
            input: {
              merchantHeader,
              ...(merchant ? { merchant } : {}),
              ...(pickedStoreId ? { storeId: pickedStoreId } : {}),
              pantryId: pantry?.id,
              // Corrections are remembered per language, so both calls state it.
              language: getDeviceLocale() ?? undefined,
              parsedBy:
                parsedBy === 'server'
                  ? ReceiptParser.Server
                  : ReceiptParser.Device,
              lines: sent.map(line => ({
                clientId: String(line.index),
                text: line.text,
                ...(line.name ? { name: line.name } : {}),
                articleCode: line.code,
              })),
            },
          },
          // A lookup for one receipt: nothing to resync, and a return to the
          // review reads the answer it already has.
          refetchOn: false,
          fetchPolicy: 'cache-first',
        }
      : skipToken,
  );
  // A picked store asks again for the same lines: the last answer stands until
  // the new one lands, so the proposals stay on screen.
  const answer = usePreservedValue(data, undefined, JSON.stringify(sent));
  const resolved = answer?.receiptResolution;

  const matches = new Map<number, ReceiptLineMatch>();
  for (const line of resolved?.lines ?? []) {
    const best = line.best
      ? toCandidate(line.best, line.candidates, units, nameOf)
      : undefined;
    const sure = SURE.has(line.matchConfidence);
    matches.set(Number(line.clientId), {
      ...(best && sure ? { preselect: best } : {}),
      ...(best && !sure ? { guess: best } : {}),
      candidates: distinctChoices(
        line.candidates.map(candidate =>
          toCandidate(candidate, line.candidates, units, nameOf),
        ),
      ),
    });
  }

  const answered = sent.length === 0 || !!answer;
  const matchState: ReceiptMatchState = answered
    ? 'done'
    : error && !loading
    ? 'failed'
    : 'matching';

  return {
    matchFor: (index: number) => matches.get(index),
    matchState,
    /** Asks again after a lookup that failed. */
    retryMatching: () => {
      void refetch().catch(() => undefined);
    },
    /**
     * The store the API resolved from the receipt's header, when it knows it.
     * Never the picked one, which the API echoes as the receipt's store.
     */
    resolvedStore: pickedStoreId ? null : storeOf(resolved?.store ?? null),
    /** The store the receipt names that is not on file, to add on confirm. */
    proposedStore: pickedStoreId
      ? null
      : proposedOf(resolved?.proposedStore ?? null, chains),
    /**
     * The household's unlocated store of the proposed name, which a check-in
     * with the receipt's parse locates: offered, never placed. None once a
     * store is picked or the receipt names one.
     */
    completableStore:
      pickedStoreId || resolved?.store
        ? null
        : storeOf(resolved?.completableStore ?? null),
    /**
     * The places the receipt's printed address could be, when the search could
     * not settle on one, also beside a placed store that has no address:
     * asked, never placed. None once the user picked a store.
     */
    storeChoices: pickedStoreId
      ? []
      : (resolved?.storeChoices ?? []).map(
          (choice): PrintedStoreChoice => ({
            placeId: choice.placeId,
            name: choice.name,
            address: choice.address,
            credit: choice.credit,
            chainId: choice.chain?.id ?? null,
            storeNumber: choice.storeNumber ?? null,
          }),
        ),
  };
}
