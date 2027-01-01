import { t } from '#i18n';
import { refusedNames } from '../refusedNames';

const NAMES = ['Milk', 'Peas', 'Rice', 'Oats', null];
const GONE = { body: 'It is gone.' };
const TAKEN = { body: 'It is taken.' };

const said = (names: string, why: string) =>
  t('errors.refusedNamed', { names, why });

it.each<[string, Parameters<typeof refusedNames>[0], string]>([
  ['its name and why', [[1, GONE]], said('Peas', GONE.body)],
  [
    'the names a reason is shared by, once each reason',
    [
      [0, GONE],
      [1, TAKEN],
      [2, GONE],
    ],
    `${said('Milk, Rice', GONE.body)} ${said('Peas', TAKEN.body)}`,
  ],
  [
    'the first names and how many more',
    [0, 1, 2, 3].map(at => [at, GONE] as const),
    said(
      t('dietaryAlerts.andMore', { label: 'Milk, Peas, Rice', count: 1 }),
      GONE.body,
    ),
  ],
  ['why alone for a row nothing names', [[4, GONE]], GONE.body],
  ['nothing with none refused', [], ''],
])('says %s', (_, refused, text) => {
  expect(refusedNames(refused, at => NAMES[at])).toBe(text);
});
