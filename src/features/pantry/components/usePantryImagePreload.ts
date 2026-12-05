import { useEffect } from 'react';
import { IMAGE_PRELOAD_COUNT } from '#features/pantry/components/pantryDisplay/constants';
import type { PantryListNode } from '#features/pantry/components/pantryDisplay/renderItem';
import { requirePlatform } from '#platform/install';
import { resolveImageUrl } from '#utils/imageUtils';

/** Warm the image cache for the rows about to appear, once the list is idle. */
export function usePantryImagePreload(nodes: readonly PantryListNode[]) {
  useEffect(() => {
    if (nodes.length === 0) return;

    const handle = requestIdleCallback(() => {
      const urls = nodes
        .slice(0, IMAGE_PRELOAD_COUNT)
        .flatMap(node => resolveImageUrl(node) ?? []);
      if (urls.length > 0) {
        requirePlatform('imagePrefetch').prefetch(urls);
      }
    });
    return () => cancelIdleCallback(handle);
  }, [nodes]);
}
