import { hkdfSha256 } from '../hkdf';

// RFC 5869, test case 3 (SHA-256, no salt, no info), its first 32 bytes.
it('derives the RFC 5869 known answer', () => {
  const ikm = String.fromCharCode(0x0b).repeat(22);

  expect(hkdfSha256(ikm, '')).toBe(
    '8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d',
  );
});

it('draws a different key for each purpose', () => {
  expect(hkdfSha256('device-key', 'row-database')).not.toBe(
    hkdfSha256('device-key', 'another-purpose'),
  );
});
