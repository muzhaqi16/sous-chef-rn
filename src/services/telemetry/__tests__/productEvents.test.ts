import {
  PRODUCT_EVENTS,
  declaredOnly,
  type EventProperties,
  type EventProperty,
  type ProductEvent,
} from '../productEvents';

/** Whether `trackEvent` takes these properties under this name. */
type Takes<Name, Properties> = Name extends ProductEvent
  ? [Properties] extends [EventProperties<Name>]
    ? true
    : false
  : false;

// Each value is the only one its type allows, so a catalog that took a name or
// a value it does not declare fails the type check here.
const taken: {
  declared: Takes<
    'recipe_suggestion_opened',
    { surface: 'today'; filtered: false }
  >;
  anotherName: Takes<'recipe_liked', object>;
  anotherValue: Takes<
    'recipe_suggestion_opened',
    { surface: 'fridge'; filtered: false }
  >;
  freeText: Takes<
    'recipe_suggestion_opened',
    { surface: string; filtered: false }
  >;
  missingValue: Takes<'recipe_suggestion_opened', { surface: 'today' }>;
} = {
  declared: true,
  anotherName: false,
  anotherValue: false,
  freeText: false,
  missingValue: false,
};

const events: [string, Record<string, EventProperty>][] =
  Object.entries(PRODUCT_EVENTS);

const labelsOf = (properties: Record<string, EventProperty>) =>
  Object.entries(properties).filter(([, property]) => !property.onRecord);

/** The labels a whole number is counted under, whatever its size. */
const countLabels = new Set(
  Array.from(
    { length: 1000 },
    (_, lines) => declaredOnly('receipt_review_left', { lines }).labels.lines,
  ),
);

/** How many values a label can take, with the absence of an optional one. */
const valuesOf = (property: EventProperty): number => {
  const absent = property.optional ? 1 : 0;
  switch (property.kind) {
    case 'oneOf':
      return property.values.length + absent;
    case 'flag':
      return 2 + absent;
    case 'count':
      return countLabels.size + absent;
    case 'id':
    case 'trace':
      return Number.POSITIVE_INFINITY;
  }
};

// Each combination is a series for every version, platform and device type.
const MAX_COMBINATIONS = 200;

const lastWord = (name: string) => name.split('_').at(-1);

/** What names a person, a thing or a place, by a property's last word. */
const DENIED_LABELS = ['id', 'ids', 'name', 'store', 'home', 'pantry', 'list'];
const DENIED_ANYWHERE = [
  'email',
  'phone',
  'price',
  'cost',
  'text',
  'note',
  'notes',
  'query',
  'barcode',
  'address',
  'location',
  'zip',
  'city',
];

describe('the event catalog', () => {
  it('takes only a declared name with its declared values', () => {
    expect(taken).toMatchObject({ declared: true, anotherName: false });
  });

  it('gives every count a bounded set of label values', () => {
    const over = events.flatMap(([event, properties]) => {
      const combinations = labelsOf(properties).reduce(
        (total, [, property]) => total * valuesOf(property),
        1,
      );
      return combinations > MAX_COMBINATIONS ? [[event, combinations]] : [];
    });

    expect(over).toEqual([]);
  });

  it('labels no count with an identifier or a name, and has no property for personal text', () => {
    const labels = events.flatMap(([event, properties]) =>
      labelsOf(properties)
        .filter(([, property]) => property.kind !== 'flag')
        .map(([name]) => [event, name] as const),
    );
    const properties = events.flatMap(([event, declared]) =>
      Object.keys(declared).map(name => [event, name] as const),
    );
    const ending = (words: readonly string[]) => (entry: readonly string[]) =>
      words.includes(lastWord(entry[1] ?? '') ?? '');

    expect(labels.filter(ending(DENIED_LABELS))).toEqual([]);
    expect(properties.filter(ending(DENIED_ANYWHERE))).toEqual([]);
  });
});
