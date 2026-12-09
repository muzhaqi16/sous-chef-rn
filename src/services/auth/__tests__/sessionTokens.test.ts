import { pickFresherSessionTokens } from '../sessionTokens';

describe('pickFresherSessionTokens', () => {
  // Minimal unsigned JWT carrying only the claims jwt-decode reads.
  const jwt = (claims: Record<string, unknown>): string => {
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `header.${payload}.signature`;
  };
  const tokenWithIat = (iat: number): string => jwt({ iat });
  const pair = (iat: number) => ({
    accessToken: `access-${iat}`,
    refreshToken: tokenWithIat(iat),
  });

  it('returns primary when there is no fallback', () => {
    const primary = pair(100);
    expect(pickFresherSessionTokens(primary, null)).toBe(primary);
  });

  it('returns the fallback when its refresh token is newer', () => {
    const primary = pair(100);
    const fallback = pair(200);
    expect(pickFresherSessionTokens(primary, fallback)).toBe(fallback);
  });

  it('returns primary when the fallback refresh token is older', () => {
    const primary = pair(200);
    const fallback = pair(100);
    expect(pickFresherSessionTokens(primary, fallback)).toBe(primary);
  });

  it('favors primary on an equal issue time', () => {
    const primary = pair(100);
    const fallback = pair(100);
    expect(pickFresherSessionTokens(primary, fallback)).toBe(primary);
  });

  // An HTTP refresh and the socket's recovery refresh can rotate twice inside
  // one second; the keychain can keep the first successor while device storage
  // holds the second, and restoring the spent one revokes the session.
  it('orders two rotations inside one second by the access token iat_ms', () => {
    const minted = (iatMs: number) => ({
      accessToken: jwt({ iat: Math.floor(iatMs / 1000), iat_ms: iatMs }),
      refreshToken: jwt({ iat: Math.floor(iatMs / 1000), jti: `r-${iatMs}` }),
    });
    const spentInKeychain = minted(1_796_766_258_030);
    const currentInDeviceStorage = minted(1_796_766_258_852);

    expect(
      pickFresherSessionTokens(spentInKeychain, currentInDeviceStorage),
    ).toBe(currentInDeviceStorage);
    expect(
      pickFresherSessionTokens(currentInDeviceStorage, spentInKeychain),
    ).toBe(currentInDeviceStorage);
  });

  it('falls back to the refresh token iat when the access token has no iat_ms', () => {
    const primary = { accessToken: 'opaque', refreshToken: tokenWithIat(100) };
    const fallback = { accessToken: 'opaque', refreshToken: tokenWithIat(101) };
    expect(pickFresherSessionTokens(primary, fallback)).toBe(fallback);
  });

  it('favors primary when the fallback token is undecodable', () => {
    const primary = pair(100);
    const fallback = {
      accessToken: 'access-bad',
      refreshToken: 'not-a-jwt',
    };
    expect(pickFresherSessionTokens(primary, fallback)).toBe(primary);
  });
});
