import {
  buildInitialDataFromSnapshot,
  buildItemChanges,
  withScannedPack,
  type EditableItemSnapshot,
  type ItemChanges,
} from '../suggestItemChanges';
import type { AddItemFormData } from '../createItemMapping';

const snapshot = (
  overrides: Partial<EditableItemSnapshot> = {},
): EditableItemSnapshot => ({
  id: 'item-1',
  seen: { kind: 'Seen' },
  canEdit: false,
  canSuggest: true,
  name: 'Whole Milk',
  description: 'One gallon of whole milk',
  type: 'FOOD',
  brandId: 'brand-1',
  brandName: 'Acme',
  storageState: 'AMBIENT',
  tags: ['organic', 'dairy'],
  primaryUpc: '012345678905',
  shelfLifeDays: 14,
  shelfLifeOpenedDays: 7,
  netWeight: 500,
  displayUnitId: 'unit-g',
  displayUnitName: 'gram',
  baseDimension: 'MASS',
  imageUrl: 'https://example.com/milk.png',
  ...overrides,
});

/** A submission that matches the snapshot exactly — the "user changed nothing" baseline. */
const unchangedForm = (
  overrides: Partial<AddItemFormData> = {},
): AddItemFormData => ({
  name: 'Whole Milk',
  description: 'One gallon of whole milk',
  type: 'FOOD',
  brandId: 'brand-1',
  brandName: 'Acme',
  storageState: 'AMBIENT',
  tags: ['organic', 'dairy'],
  primaryUpc: '012345678905',
  shelfLifeDays: 14,
  shelfLifeOpenedDays: 7,
  baseDimension: 'MASS',
  netWeights: [{ value: 500, unitName: 'gram', unitId: 'unit-g' }],
  ...overrides,
});

/** The edit as a suggestion, which states no removal. */
const suggested = (original: EditableItemSnapshot, form: AddItemFormData) =>
  buildItemChanges(original, form, { mayClear: false });

describe('buildItemChanges', () => {
  it('reports no changes when the form matches the item', () => {
    const diff = suggested(snapshot(), unchangedForm());

    expect(diff.hasChanges).toBe(false);
    expect(diff.changes).toEqual({});
  });

  it('emits only the changed scalar, leaving siblings out', () => {
    const diff = suggested(snapshot(), unchangedForm({ name: 'Skim Milk' }));

    expect(diff.changes).toEqual({ name: 'Skim Milk' });
  });

  it('treats whitespace-only edits as unchanged', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({ name: '  Whole Milk  ' }),
    );

    expect(diff.hasChanges).toBe(false);
  });

  it('never emits an empty string over a real name', () => {
    const diff = suggested(snapshot(), unchangedForm({ name: '   ' }));

    expect(diff.changes.name).toBeUndefined();
  });

  it('states only the changed shelf life', () => {
    const diff = suggested(snapshot(), unchangedForm({ shelfLifeDays: 21 }));

    expect(diff.changes).toEqual({ shelfLifeDays: 21 });
  });

  it('replaces the tag set when tags change', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({ tags: ['organic', 'grass-fed'] }),
    );

    expect(diff.changes).toEqual({ tags: ['organic', 'grass-fed'] });
  });

  it('ignores tag reordering and duplicates', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({ tags: ['dairy', 'organic', 'dairy'] }),
    );

    expect(diff.hasChanges).toBe(false);
  });

  it('sends an empty tag set when the user clears every tag', () => {
    const diff = suggested(snapshot(), unchangedForm({ tags: undefined }));

    expect(diff.changes).toEqual({ tags: [] });
  });

  // Taking a brand never displaces the item's, so a swap names the old one —
  // otherwise the item approves with BOTH brands attached.
  it('pairs a brand swap with the brand it replaces', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({ brandId: 'brand-2', brandName: 'Globex' }),
    );

    expect(diff.changes).toEqual({
      brand: { id: 'brand-2' },
      replacesBrandId: 'brand-1',
    });
  });

  it('omits the removal when the item had no brand to displace', () => {
    const diff = suggested(
      snapshot({ brandId: undefined, brandName: undefined }),
      unchangedForm({ brandId: 'brand-2', brandName: 'Globex' }),
    );

    expect(diff.changes).toEqual({ brand: { id: 'brand-2' } });
  });

  // brandName is find-or-create server-side — the only way to name a brand the
  // catalog doesn't have yet, so a typed brand must not be dropped.
  it('sends a free-typed brand by name when it matched nothing', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({ brandId: undefined, brandName: 'Typed Brand' }),
    );

    expect(diff.changes).toEqual({
      brand: { name: 'Typed Brand' },
      replacesBrandId: 'brand-1',
    });
  });

  it('treats a re-typed identical brand name as unchanged', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({ brandId: undefined, brandName: 'Acme' }),
    );

    expect(diff.hasChanges).toBe(false);
  });

  it('diffs net weight and unit from the first entry', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({
        netWeights: [{ value: 750, unitName: 'gram', unitId: 'unit-g' }],
      }),
    );

    expect(diff.changes).toEqual({
      netWeight: { value: 750, unit: { id: 'unit-g' }, kind: 'PACKAGE' },
    });
  });

  it('refers to the unit by id, with the figure it travels with', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({
        netWeights: [{ value: 500, unitName: 'ounce', unitId: 'unit-oz' }],
      }),
    );

    expect(diff.changes).toEqual({
      netWeight: { value: 500, unit: { id: 'unit-oz' }, kind: 'PACKAGE' },
    });
  });

  it('does not treat a re-typed unit naming the same one as a change', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({
        netWeights: [{ value: 500, unitName: 'grams', unitId: 'unit-g' }],
      }),
    );

    expect(diff.hasChanges).toBe(false);
  });

  // Photos go live additively via confirmItemImageUpload without waiting for
  // review, so the diff has no reason to carry them.
  it('proposes no photo, even when an image is present', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({ name: 'Skim Milk', imageUrl: 'https://x/new.png' }),
    );

    expect(diff.changes).toEqual({ name: 'Skim Milk' });
  });

  // The form has no category editor to diff against.
  it('proposes no categories', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({ name: 'Skim Milk', categoryIds: ['cat-1'] }),
    );

    expect(diff.changes).toEqual({ name: 'Skim Milk' });
  });

  it.each<[string, Partial<EditableItemSnapshot>, ItemChanges]>([
    [
      'every field emptied',
      {},
      {
        description: null,
        primaryUpc: null,
        shelfLifeDays: null,
        shelfLifeOpenedDays: null,
        netWeight: null,
        baseDimension: null,
        replacesBrandId: 'brand-1',
      },
    ],
    // The form shows no serving, so an empty size field does not clear it.
    [
      'a serving size the form never showed',
      {
        description: undefined,
        primaryUpc: undefined,
        shelfLifeDays: undefined,
        shelfLifeOpenedDays: undefined,
        baseDimension: undefined,
        brandId: undefined,
        brandName: undefined,
        netWeightKind: 'SERVING',
      },
      {},
    ],
  ])(
    'clears on the person’s own item, and never by a suggestion: %s',
    (_, held, cleared) => {
      const emptied = unchangedForm({
        description: undefined,
        primaryUpc: undefined,
        shelfLifeDays: undefined,
        shelfLifeOpenedDays: undefined,
        netWeights: undefined,
        baseDimension: undefined,
        brandId: undefined,
        brandName: undefined,
      });

      expect(
        buildItemChanges(snapshot(held), emptied, { mayClear: true }).changes,
      ).toEqual(cleared);
      expect(suggested(snapshot(held), emptied).changes).toEqual({});
    },
  );

  it('collects several changes in one diff', () => {
    const diff = suggested(
      snapshot(),
      unchangedForm({
        name: 'Skim Milk',
        storageState: 'FROZEN',
        primaryUpc: '999999999999',
      }),
    );

    expect(diff.changes).toEqual({
      name: 'Skim Milk',
      storageState: 'FROZEN',
      primaryUpc: '999999999999',
    });
  });
});

describe('buildInitialDataFromSnapshot — what a net weight measures', () => {
  it('seeds a PACKAGE weight into the package-size field', () => {
    const initial = buildInitialDataFromSnapshot(
      snapshot({ netWeightKind: 'PACKAGE' }),
    );

    expect(initial.netWeights).toEqual([
      { value: 500, unitName: 'gram', unitId: 'unit-g' },
    ]);
  });

  it('treats an absent kind as a package size', () => {
    // What the field meant before the API distinguished the three.
    const initial = buildInitialDataFromSnapshot(snapshot());

    expect(initial.netWeights).toHaveLength(1);
  });

  for (const kind of ['SERVING', 'REFERENCE'] as const) {
    it(`does not present a ${kind} weight as a package size`, () => {
      // A serving size and a 100g nutrition basis are not package contents;
      // seeding either would show it as one and submit an edit as one.
      const initial = buildInitialDataFromSnapshot(
        snapshot({ netWeightKind: kind }),
      );

      expect(initial.netWeights).toBeUndefined();
    });
  }
});

describe('withScannedPack', () => {
  it("diffs against the scanned barcode's pack, not the item's", () => {
    const original = withScannedPack(
      snapshot({ netWeight: 1000, displayUnitId: 'unit-g', brandId: 'b-1' }),
      {
        netWeight: 30,
        netWeightKind: 'SERVING',
        displayUnit: { id: 'unit-g', name: 'g' },
        brandId: 'b-pack',
        brandName: 'Pack Brand',
      },
    );

    expect(original).toMatchObject({
      netWeight: 30,
      netWeightKind: 'SERVING',
      displayUnitId: 'unit-g',
      displayUnitName: 'g',
      brandId: 'b-pack',
      brandName: 'Pack Brand',
    });
  });
});
