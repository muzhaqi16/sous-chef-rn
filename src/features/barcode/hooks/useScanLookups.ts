import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useScanList } from '#features/pantry/hooks/useScanList';
import { useIsApiUnavailable } from '#store/useAppStore';
import { countScan, useAskForProduct } from './useProductLookup';

// A code nobody knows can take the server seconds, and the next one need not
// wait for it.
const AT_ONCE = 3;

/**
 * Looks up what a pantry's scan list still waits for, a few codes at a time
 * and each once, however often it was scanned. With no connection they go on
 * waiting; one that got no answer is asked for again on `retry`, or once the
 * connection is back.
 */
export function useScanLookups(
  pantryId: string | undefined,
  onUnknown?: (code: string) => void,
) {
  const { rows, answer } = useScanList(pantryId);
  const ask = useAskForProduct({ pantryId });
  const offline = useIsApiUnavailable();
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [wasOffline, setWasOffline] = useState(offline);
  if (wasOffline !== offline) {
    setWasOffline(offline);
    if (!offline) setFailed(new Set());
  }
  const asked = useRef(new Set<string>());

  const lookUp = useEffectEvent((code: string, format: string) => {
    asked.current.add(code);
    ask(code, format, 'network-only').then(
      product => {
        asked.current.delete(code);
        const isWaited = answer(
          code,
          product
            ? {
                itemId: product.id,
                variationId: product.variationId ?? null,
              }
            : 'unknown',
        );
        if (!isWaited) return;
        countScan('pantry', product ? 'matched' : 'unmatched');
        if (!product) onUnknown?.(code);
      },
      () => {
        asked.current.delete(code);
        countScan('pantry', 'failed');
        setFailed(codes => new Set([...codes, code]));
      },
    );
  });

  useEffect(() => {
    if (offline) return;
    rows
      .flatMap(row => row.barcodes)
      .filter(({ value, answer: known }) => !known && !failed.has(value))
      .filter(({ value }) => !asked.current.has(value))
      .slice(0, Math.max(0, AT_ONCE - asked.current.size))
      .forEach(({ value, format }) => lookUp(value, format));
  }, [rows, failed, offline]);

  return {
    failed,
    retry: (codes: readonly string[]) =>
      setFailed(
        current => new Set([...current].filter(code => !codes.includes(code))),
      ),
  };
}
