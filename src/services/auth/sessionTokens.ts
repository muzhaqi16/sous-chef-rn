import { jwtDecode } from 'jwt-decode';
import type { SessionTokens } from '#platform/ports';

interface MintClaims {
  iat?: number;
  iat_ms?: number;
}

const decodeMintClaims = (token: string): MintClaims | null => {
  try {
    return jwtDecode<MintClaims>(token);
  } catch {
    return null;
  }
};

/**
 * When a pair was minted, in ms: the access token's `iat_ms`, else the refresh
 * token's whole-second `iat`. Two rotations land inside one second (an HTTP
 * refresh, then the socket's recovery), so `iat` alone cannot order them.
 */
const pairMintedAtMs = ({
  accessToken,
  refreshToken,
}: SessionTokens): number => {
  const accessMintedAtMs = decodeMintClaims(accessToken)?.iat_ms;
  if (typeof accessMintedAtMs === 'number') return accessMintedAtMs;
  const refreshIssuedAt = decodeMintClaims(refreshToken)?.iat;
  return typeof refreshIssuedAt === 'number' ? refreshIssuedAt * 1000 : 0;
};

/**
 * The fresher of two token pairs, by mint time. A failed or unfinished secure
 * store write can strand an already-rotated pair there while device storage
 * holds the newer one, and restoring the spent pair reads as refresh-token
 * reuse, which revokes the whole session. Ties favour `primary`.
 */
export const pickFresherSessionTokens = (
  primary: SessionTokens,
  fallback: SessionTokens | null,
): SessionTokens => {
  if (!fallback) return primary;
  return pairMintedAtMs(fallback) > pairMintedAtMs(primary)
    ? fallback
    : primary;
};
