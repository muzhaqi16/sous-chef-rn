import { skipToken, useQuery } from '@apollo/client/react';
import { useDataState } from '#hooks/app/useDataState';
import { ShareLinkPreviewDocument } from '#operations/home/home.generated';
import { shareLinkPreview } from '#features/home/domain/shareLink';

/**
 * Identify what a `join/:code` link points at. `shareLinkPreview` is
 * `@optionalAuth`, so this works while logged out.
 */
export function useResolveShareLink(code: string) {
  const { data, loading, error, refetch } = useQuery(
    ShareLinkPreviewDocument,
    code ? { variables: { code }, refetchOn: false } : skipToken,
  );
  // A null link is the server's "no match"; a failed read is `undefined`.
  const link = shareLinkPreview(data?.shareLinkPreview);
  const state = useDataState({
    loading,
    error,
    hasResult: data !== undefined,
    isEmpty: !link,
    skipped: !code,
  });

  return {
    link,
    loading,
    state,
    refetch: async () => {
      await refetch();
    },
  };
}
