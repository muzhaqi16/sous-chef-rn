import { imageUrl, type ImageRendition, type ImageSet } from '#domain/image';

const NONE: ImageSet = { entryImage: null, renditions: [], originalUrl: null };

const THUMB: ImageRendition = {
  kind: 'THUMBNAIL',
  url: 'https://cdn.example.com/thumb.jpg',
};
const SIZED: ImageRendition = {
  kind: 'SIZE_512',
  url: 'https://cdn.example.com/512.jpg',
};
const MAIN: ImageRendition = {
  kind: 'MAIN',
  url: 'https://cdn.example.com/main.jpg',
};

describe('imageUrl', () => {
  it('shows nothing for an entry with no photo', () => {
    expect(imageUrl(NONE)).toBeNull();
  });

  it("leads with the household's own photo over the item's", () => {
    const ours = 'https://example.com/ours.jpg';
    expect(
      imageUrl({
        ...NONE,
        entryImage: { url: ours, source: 'HOUSEHOLD' },
        renditions: [THUMB],
      }),
    ).toBe(ours);
  });

  // A catalog-sourced image is the item's photo, served better sized.
  it('shows the sized rendition when the entry shows the catalog photo', () => {
    expect(
      imageUrl({
        ...NONE,
        entryImage: {
          url: 'https://example.com/original.jpg',
          source: 'CATALOG',
        },
        renditions: [THUMB],
      }),
    ).toBe(THUMB.url);
  });

  it.each([
    ['thumbnail', THUMB.url],
    ['small', THUMB.url],
    ['medium', SIZED.url],
    ['large', SIZED.url],
  ] as const)('picks the rendition a %s image shows', (size, url) => {
    expect(imageUrl({ ...NONE, renditions: [MAIN, THUMB, SIZED] }, size)).toBe(
      url,
    );
  });

  it('falls back to the MAIN rendition when the size is missing', () => {
    expect(imageUrl({ ...NONE, renditions: [MAIN, SIZED] }, 'small')).toBe(
      MAIN.url,
    );
  });

  // No rendition is an xlarge one, so it is the original upload.
  it('shows the original for an xlarge image', () => {
    const original = 'https://cdn.example.com/original.jpg';
    expect(
      imageUrl(
        { ...NONE, renditions: [MAIN], originalUrl: original },
        'xlarge',
      ),
    ).toBe(original);
  });

  it('shows the original when there is no rendition', () => {
    const original = 'https://cdn.example.com/item.jpg';
    expect(imageUrl({ ...NONE, originalUrl: original })).toBe(original);
  });

  it('never shows an original that is not a URL', () => {
    expect(
      imageUrl({ ...NONE, originalUrl: 'just-a-filename.jpg' }),
    ).toBeNull();
  });

  // The viewer's pending upload is in none of the item's fields.
  it("ends on the viewer's own pending photo", () => {
    const pending = 'https://cdn.example.com/pending.jpg';
    expect(
      imageUrl({ ...NONE, entryImage: { url: pending, source: 'PENDING' } }),
    ).toBe(pending);
  });
});
