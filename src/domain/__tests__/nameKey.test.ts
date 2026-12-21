import { nameKey } from '../nameKey';

describe('nameKey', () => {
  // The API's own pairs (sous-chef-api `storeMatchKey.ts`): one shop each.
  it.each([
    ['Giant Eagle', 'GIANT EAGLE'],
    ['East End Food Co-Op', 'east end food coop'],
    ['Café Ñandú', 'CAFE NANDU'],
    ['Smørrebrød Haus', 'smorrebrod haus'],
    ['Straße Markt', 'strasse markt'],
    ['Aldi #27', 'ALDI 27'],
  ])('keys %p as %p does', (name, other) => {
    expect(nameKey(name)).toBe(nameKey(other));
  });

  it('keeps only letters and digits, accents and case folded', () => {
    expect(nameKey('  Trader Joe’s — #552 ')).toBe('traderjoes552');
    expect(nameKey('Tańska Żabka')).toBe('tanskazabka');
  });

  it('keeps letters that are not Latin', () => {
    expect(nameKey('Ελληνικό Παντοπωλείο')).toBe(
      nameKey('ΕΛΛΗΝΙΚΟ ΠΑΝΤΟΠΩΛΕΙΟ'),
    );
    expect(nameKey('Ελληνικό Παντοπωλείο')).not.toBe('');
  });

  it('is empty for a name with no letter or digit', () => {
    expect(nameKey('— · —')).toBe('');
  });

  it('tells two shops apart', () => {
    expect(nameKey('Giant Eagle')).not.toBe(
      nameKey('Giant Eagle Market District'),
    );
  });
});
