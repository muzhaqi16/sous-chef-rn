import { translateIn } from '#i18n';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { formatCountryName } from '#utils/formatters/region';
import { ProductOriginDocument } from '../useProductOrigin.generated';
import { useProductOrigin } from '../useProductOrigin';

const t = translateIn('barcode');

const country = (code: string) => formatCountryName(code, t);

/** The origin of `item-1` for a product scanned under `brandParentName`. */
const originOf = async (server: EdgeServer, brandParentName?: string) => {
  const rendered = renderHookOnDevice(
    () => useProductOrigin('item-1', brandParentName),
    { link: server.link },
  );
  await server.answered(ProductOriginDocument);
  return rendered.result;
};

const stating = (item: {
  origin?: {
    madeIn?: { countryCode: string; source: 'OPENFOODFACTS' | 'KROGER' }[];
    countryOfOrigin?: { countryCode: string; source: 'KROGER' }[];
  } | null;
  brandOwner?: { name: string; source: 'USDA' } | null;
}) =>
  new EdgeServer().answers(ProductOriginDocument, {
    item: {
      id: 'item-1',
      origin: item.origin
        ? {
            madeIn: item.origin.madeIn ?? [],
            ingredientsFrom: [],
            countryOfOrigin: item.origin.countryOfOrigin ?? [],
          }
        : null,
      brandOwner: item.brandOwner ?? null,
    },
  });

describe("a scanned product's origin", () => {
  it('states each fact the records give, with the source that states it', async () => {
    const server = stating({
      origin: {
        madeIn: [{ countryCode: 'CA', source: 'OPENFOODFACTS' }],
        countryOfOrigin: [
          { countryCode: 'MX', source: 'KROGER' },
          { countryCode: 'US', source: 'KROGER' },
        ],
      },
      brandOwner: { name: 'The J.M. Smucker Co.', source: 'USDA' },
    });

    const result = await originOf(server, 'Smucker Holdings');

    expect(server.requestsFor(ProductOriginDocument)).toEqual([
      { itemId: 'item-1' },
    ]);
    expect(result.current.lines).toEqual([
      {
        key: 'barcode.origin.madeIn',
        text: t('barcode.origin.madeIn', { countries: country('CA') }),
        source: t('labels.sources.openFoodFacts'),
      },
      {
        key: 'barcode.origin.countryOfOrigin',
        text: t('barcode.origin.countryOfOrigin', {
          countries: `${country('MX')}, ${country('US')}`,
        }),
        source: t('barcode.origin.source.kroger'),
      },
      {
        key: 'owner',
        text: t('barcode.origin.ownedByPartOf', {
          owner: 'The J.M. Smucker Co.',
          parent: 'Smucker Holdings',
        }),
        source: t('labels.sources.usdaFoodDataCentral'),
      },
    ]);
  });

  // Nothing comes from the barcode: a 729 code states no origin.
  it('shows nothing when no record states an origin', async () => {
    const result = await originOf(stating({}));

    expect(result.current.lines).toEqual([]);
  });

  it.each([
    [
      'names an owner once when its parent is itself',
      { name: 'General Mills', source: 'USDA' } as const,
      {
        key: 'owner',
        text: t('barcode.origin.ownedBy', { owner: 'General Mills' }),
        source: t('labels.sources.usdaFoodDataCentral'),
      },
    ],
    [
      'names a parent alone, with no source, when no owner is stated',
      null,
      {
        key: 'owner',
        text: t('barcode.origin.partOf', { parent: 'General Mills' }),
        source: null,
      },
    ],
  ])('%s', async (_name, brandOwner, line) => {
    const result = await originOf(stating({ brandOwner }), 'General Mills');

    expect(result.current.lines).toEqual([line]);
  });
});
