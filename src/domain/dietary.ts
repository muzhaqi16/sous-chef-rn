import type { Translate, TranslationKey } from '#i18n/types';
import type { Diet, Intolerance } from '#domain/diet';
import type { MembershipRole } from '#entities/home/domain/home';
import type { ReligiousDiet } from '#entities/account/domain/account';
import type {
  HealthGoal,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import { getMemberDisplayName } from '#entities/home/domain/memberName';

/**
 * Stackable dietary constraints: they layer on any diet. One source for the
 * dietary profile, the onboarding step and the recipe filters.
 */
export const CONSTRAINT_DIETS: ReadonlySet<Diet> = new Set([
  'GLUTEN_FREE',
  'LOW_FODMAP',
]);

/** Ways of eating that sit beside an animal-food diet, as in vegetarian keto. */
const EATING_STYLE_DIETS: ReadonlySet<Diet> = new Set([
  'KETO',
  'PALEO',
  'PRIMAL',
  'WHOLE30',
]);

/**
 * The group a diet is chosen in. A person holds one animal-food diet (they
 * nest: vegan sits inside vegetarian) and one eating style; constraints stack.
 */
export type DietGroup = 'animalFood' | 'eatingStyle' | 'constraint';

export const dietGroup = (diet: Diet): DietGroup =>
  CONSTRAINT_DIETS.has(diet)
    ? 'constraint'
    : EATING_STYLE_DIETS.has(diet)
    ? 'eatingStyle'
    : 'animalFood';

/** True for a diet held one per group (vegan, keto, …), not a constraint. */
export const isLifestyleDiet = (diet: Diet): boolean =>
  dietGroup(diet) !== 'constraint';

/** `diets` with `picked` added, replacing the diet of its group it rules out. */
export function withDietPicked(diets: readonly Diet[], picked: Diet): Diet[] {
  const group = dietGroup(picked);
  return [
    ...diets.filter(
      diet =>
        diet !== picked &&
        (group === 'constraint' || dietGroup(diet) !== group),
    ),
    picked,
  ];
}

/** `diets` with `diet` picked, or taken back when it is there already. */
export const withDietToggled = (diets: readonly Diet[], diet: Diet): Diet[] =>
  diets.includes(diet)
    ? diets.filter(held => held !== diet)
    : withDietPicked(diets, diet);

/** `diets` with at most one of each group, the first held kept. */
export const oneDietPerGroup = (diets: readonly Diet[]): Diet[] =>
  diets.reduce<Diet[]>(
    (kept, diet) =>
      kept.includes(diet) ||
      (isLifestyleDiet(diet) &&
        kept.some(held => dietGroup(held) === dietGroup(diet)))
        ? kept
        : [...kept, diet],
    [],
  );

export const DIETARY_LIMITS = {
  cookTime: { min: 1, max: 480 },
  calories: { min: 0, max: 10000 },
  protein: { min: 0, max: 500 },
  carbs: { min: 0, max: 1000 },
  fat: { min: 0, max: 500 },
};

/** A restriction value and the copy key that names it, in the pickers' order. */
export interface DietaryOption<T extends string> {
  labelKey: TranslationKey<'common'>;
  value: T;
}

// Lifestyle dietary choices. Labels are i18n keys resolved via `t()` at render —
// the enum value stays the stable identity used for selection and persistence.
export const DIET_OPTIONS: readonly DietaryOption<Diet>[] = [
  { labelKey: 'labels.vegetarian', value: 'VEGETARIAN' },
  { labelKey: 'labels.vegan', value: 'VEGAN' },
  { labelKey: 'recipes.diet.GLUTEN_FREE', value: 'GLUTEN_FREE' },
  { labelKey: 'recipes.diet.KETO', value: 'KETO' },
  { labelKey: 'recipes.diet.PALEO', value: 'PALEO' },
  { labelKey: 'dietaryProfile.diets.pescetarian', value: 'PESCETARIAN' },
  {
    labelKey: 'dietaryProfile.diets.lactoVegetarian',
    value: 'LACTO_VEGETARIAN',
  },
  { labelKey: 'dietaryProfile.diets.ovoVegetarian', value: 'OVO_VEGETARIAN' },
  { labelKey: 'dietaryProfile.diets.primal', value: 'PRIMAL' },
  { labelKey: 'labels.lowFodmap', value: 'LOW_FODMAP' },
  { labelKey: 'recipes.diet.WHOLE30', value: 'WHOLE30' },
];

/** The diets held one per group. */
export const LIFESTYLE_DIET_OPTIONS = DIET_OPTIONS.filter(({ value }) =>
  isLifestyleDiet(value),
);

/** The diets that stack on any other. */
export const CONSTRAINT_DIET_OPTIONS = DIET_OPTIONS.filter(
  ({ value }) => !isLifestyleDiet(value),
);

// Allergies and intolerances
export const INTOLERANCE_OPTIONS: readonly DietaryOption<Intolerance>[] = [
  { labelKey: 'recipes.intolerance.DAIRY', value: 'DAIRY' },
  { labelKey: 'dietaryProfile.intolerances.egg', value: 'EGG' },
  { labelKey: 'recipes.intolerance.GLUTEN', value: 'GLUTEN' },
  { labelKey: 'recipes.intolerance.GRAIN', value: 'GRAIN' },
  { labelKey: 'recipes.intolerance.PEANUT', value: 'PEANUT' },
  {
    labelKey: 'recipes.intolerance.SEAFOOD',
    value: 'SEAFOOD',
  },
  { labelKey: 'recipes.intolerance.SESAME', value: 'SESAME' },
  {
    labelKey: 'recipes.intolerance.SHELLFISH',
    value: 'SHELLFISH',
  },
  { labelKey: 'recipes.intolerance.SOY', value: 'SOY' },
  {
    labelKey: 'labels.sulfite',
    value: 'SULFITE',
  },
  {
    labelKey: 'recipes.intolerance.TREE_NUT',
    value: 'TREE_NUT',
  },
  { labelKey: 'recipes.intolerance.WHEAT', value: 'WHEAT' },
  { labelKey: 'recipes.intolerance.FISH', value: 'FISH' },
];

/** The nine major US food allergens, in the order an allergy picker leads with. */
const MAJOR_US_ALLERGENS: readonly Intolerance[] = [
  'DAIRY',
  'EGG',
  'FISH',
  'SHELLFISH',
  'TREE_NUT',
  'PEANUT',
  'WHEAT',
  'SOY',
  'SESAME',
];

/** Every allergy and intolerance option, the nine major US allergens first. */
export const INTOLERANCE_OPTIONS_MAJOR_FIRST: readonly DietaryOption<Intolerance>[] =
  [
    ...MAJOR_US_ALLERGENS.flatMap(value =>
      INTOLERANCE_OPTIONS.filter(option => option.value === value),
    ),
    ...INTOLERANCE_OPTIONS.filter(
      option => !MAJOR_US_ALLERGENS.includes(option.value),
    ),
  ];

// Nutritional objectives
export const HEALTH_GOAL_OPTIONS: readonly DietaryOption<HealthGoal>[] = [
  { labelKey: 'recipes.healthGoal.LOW_CARB', value: 'LOW_CARB' },
  {
    labelKey: 'recipes.healthGoal.HIGH_PROTEIN',
    value: 'HIGH_PROTEIN',
  },
  { labelKey: 'recipes.healthGoal.LOW_SODIUM', value: 'LOW_SODIUM' },
  { labelKey: 'recipes.healthGoal.SUGAR_FREE', value: 'SUGAR_FREE' },
  {
    labelKey: 'recipes.healthGoal.DIABETIC_FRIENDLY',
    value: 'DIABETIC_FRIENDLY',
  },
  {
    labelKey: 'recipes.healthGoal.HEART_HEALTHY',
    value: 'HEART_HEALTHY',
  },
];

/** A religious diet's food rules: private to the user, at most one held. */
export const RELIGIOUS_DIET_OPTIONS: readonly DietaryOption<ReligiousDiet>[] = [
  { labelKey: 'recipes.religiousDiet.HALAL', value: 'HALAL' },
  { labelKey: 'recipes.religiousDiet.KOSHER', value: 'KOSHER' },
];

/**
 * The copy key naming what a restriction restricts. A value this build's enum
 * does not list yet reads as unknown, never raw.
 */
export function restrictionLabelKey(restriction: {
  diet?: Diet | null;
  intolerance?: Intolerance | null;
  healthGoal?: HealthGoal | null;
  religiousDiet?: ReligiousDiet | null;
}): TranslationKey<'common'> {
  const { diet, intolerance, healthGoal, religiousDiet } = restriction;
  const match = diet
    ? DIET_OPTIONS.find(option => option.value === diet)
    : intolerance
    ? INTOLERANCE_OPTIONS.find(option => option.value === intolerance)
    : healthGoal
    ? HEALTH_GOAL_OPTIONS.find(option => option.value === healthGoal)
    : religiousDiet
    ? RELIGIOUS_DIET_OPTIONS.find(option => option.value === religiousDiet)
    : undefined;
  return match ? match.labelKey : 'labels.unknown';
}

/** How a restriction reads: an avoided item by its catalog name, else its label. */
export function restrictionLabel(
  restriction: Parameters<typeof restrictionLabelKey>[0] & {
    item?: { name: string } | null;
  },
  t: (key: TranslationKey<'common'>) => string,
): string {
  return restriction.item?.name ?? t(restrictionLabelKey(restriction));
}

/** What the evidence says of a product: it holds what a restriction avoids, or may. */
export type DietaryAlertState = 'CONTAINS' | 'MAY_CONTAIN';

/** One member restriction a product or ingredient meets, worded to show. */
export interface HouseholdAlert {
  /** The restriction's id: one alert per restriction. */
  id: string;
  /** The member's name in the home; "You" for the user. */
  memberName: string;
  /** What the restriction restricts, as the user's language words it. */
  what: string;
  state: DietaryAlertState;
  severity: RestrictionSeverity;
  /** A diet reads "not vegan", where the others read "contains peanut". */
  isDiet: boolean;
}

/** An alert as the API answers it, less what the app never shows. */
interface AlertFromServer {
  state: DietaryAlertState;
  membership: { id: string };
  restriction: Parameters<typeof restrictionLabel>[0] & {
    id: string;
    severity: RestrictionSeverity;
  };
}

/** A member of the home, as its rows hold them. */
export interface AlertMember {
  id: string;
  userId: string;
  role: MembershipRole;
  displayName: string | null;
}

/**
 * Words an alert from its restriction, never from the server's `matched`
 * evidence, which is English or an enum; the member it names is read from the
 * home's rows, "unknown" until they are held.
 */
export function toHouseholdAlert(
  { state, membership, restriction }: AlertFromServer,
  members: ReadonlyMap<string, AlertMember>,
  t: Translate<'common'>,
  currentUserId: string | undefined,
): HouseholdAlert {
  const member = members.get(membership.id);
  return {
    id: restriction.id,
    memberName: member
      ? getMemberDisplayName(
          {
            id: member.id,
            role: member.role,
            displayName: member.displayName,
            user: { id: member.userId },
          },
          t,
          currentUserId,
        )
      : t('labels.unknown'),
    what: restrictionLabel(restriction, t),
    state,
    severity: restriction.severity,
    isDiet: !!restriction.diet || !!restriction.religiousDiet,
  };
}

interface Restricting {
  diet?: Diet | null;
  intolerance?: Intolerance | null;
  item?: { id: string } | null;
  religiousDiet?: ReligiousDiet | null;
}

/** Whether a restriction screens what is suggested: a health goal never does. */
export const canScreen = (restriction: Restricting): boolean =>
  !!restriction.diet ||
  !!restriction.intolerance ||
  !!restriction.item ||
  !!restriction.religiousDiet;

/** Diets no ingredient rules out: only a recipe's tag says it suits them. */
const DIETS_BY_TAG: ReadonlySet<Diet> = new Set([
  ...EATING_STYLE_DIETS,
  'LOW_FODMAP',
]);

/** Whether a restriction can flag a product or recipe. */
export const canAlert = (restriction: Restricting): boolean =>
  canScreen(
    restriction.diet && DIETS_BY_TAG.has(restriction.diet)
      ? { ...restriction, diet: null }
      : restriction,
  );

/** An allergy or intolerance reads as a warning; a preference or goal, a note. */
export const isStrictSeverity = (severity: RestrictionSeverity): boolean =>
  severity === 'ALLERGY' || severity === 'INTOLERANCE';

/** Why an alert applies, "contains peanut" or for a diet "not vegan", under the member's name. */
export function householdAlertReasonKey(
  alert: HouseholdAlert,
): TranslationKey<'common'> {
  const contains = alert.state === 'CONTAINS';
  if (alert.isDiet) {
    return contains
      ? 'dietaryAlerts.reason.notDiet'
      : 'dietaryAlerts.reason.mayNotDiet';
  }
  return contains
    ? 'dietaryAlerts.reason.contains'
    : 'dietaryAlerts.reason.mayContain';
}

/** The word a severity goes by, as the profile's avoid picker offers it; a goal has none. */
export const SEVERITY_LABEL_KEYS: Partial<
  Record<RestrictionSeverity, TranslationKey<'common'>>
> = {
  PREFERENCE: 'dietaryProfile.avoidSeverity.preference',
  INTOLERANCE: 'dietaryProfile.avoidSeverity.intolerance',
  ALLERGY: 'dietaryProfile.avoidSeverity.allergy',
};

/** The severity word an alert shows; a diet's reason ("not vegan") says it alone. */
export const alertSeverityLabelKey = (
  alert: HouseholdAlert,
): TranslationKey<'common'> | undefined =>
  alert.isDiet ? undefined : SEVERITY_LABEL_KEYS[alert.severity];

// Partial: the wire can carry a severity this build's enum predates.
const SEVERITY_RANK: Partial<Record<RestrictionSeverity, number>> = {
  ALLERGY: 0,
  INTOLERANCE: 1,
  PREFERENCE: 2,
  GOAL: 3,
};
const UNRANKED = 4;

const severityRank = (severity: RestrictionSeverity): number =>
  SEVERITY_RANK[severity] ?? UNRANKED;

/** Whether a food avoided for `severity` is flagged less strictly than for `than`. */
export const isMilderSeverity = (
  severity: RestrictionSeverity,
  than: RestrictionSeverity,
): boolean => severityRank(severity) > severityRank(than);

const rankOf = (alert: HouseholdAlert): number =>
  severityRank(alert.severity) * 2 + (alert.state === 'CONTAINS' ? 0 : 1);

/** Most serious first: an allergy before an avoided food, "contains" before "may contain". */
export const strictestFirst = (
  alerts: readonly HouseholdAlert[],
): HouseholdAlert[] => [...alerts].sort((a, b) => rankOf(a) - rankOf(b));

/** One reason, "contains peanut", with every member it concerns. */
export interface HouseholdAlertGroup {
  key: string;
  /** Most serious first; the first speaks for the group. */
  alerts: [HouseholdAlert, ...HouseholdAlert[]];
}

/** Alerts by what they are about, so four people and one nut are one entry. */
export function groupHouseholdAlerts(
  alerts: readonly HouseholdAlert[],
): HouseholdAlertGroup[] {
  const groups = new Map<string, HouseholdAlertGroup>();
  for (const alert of strictestFirst(alerts)) {
    const key = [alert.state, alert.isDiet, alert.what].join(':');
    const group = groups.get(key);
    if (group) group.alerts.push(alert);
    else groups.set(key, { key, alerts: [alert] });
  }
  return [...groups.values()];
}

/**
 * The few words a row or tile has room for: "Allergy", or "Allergy +2" with two
 * more behind it. The most serious leads, by the word its profile picked.
 */
export function householdAlertSummary(
  alerts: readonly HouseholdAlert[],
  t: Translate<'common'>,
): string | null {
  const [lead, ...others] = strictestFirst(alerts);
  if (!lead) return null;
  const severityKey = alertSeverityLabelKey(lead);
  const label = severityKey
    ? t(severityKey)
    : t(householdAlertReasonKey(lead), { what: lead.what });
  return others.length > 0
    ? t('dietaryAlerts.andMore', { label, count: others.length })
    : label;
}

/**
 * - `checked`: showing the server's answer, its refresh not failed.
 * - `stale`: showing an earlier answer, offline or after a failed refresh.
 * - `unchecked`: offline with no earlier answer; never shown as "nothing found".
 * - `failed`: online, but the server gave no answer; never "nothing found".
 * - `loading`: the first answer is on its way.
 * - `none`: no home to check against.
 */
export type HouseholdCheck =
  | 'checked'
  | 'stale'
  | 'unchecked'
  | 'failed'
  | 'loading'
  | 'none';

export function householdCheckOf({
  hasHome,
  answered,
  offline,
  failed,
  loading,
}: {
  hasHome: boolean;
  answered: boolean;
  offline: boolean;
  failed: boolean;
  loading: boolean;
}): HouseholdCheck {
  if (!hasHome) return 'none';
  if (answered) return offline || failed ? 'stale' : 'checked';
  if (offline) return 'unchecked';
  if (loading && !failed) return 'loading';
  return 'failed';
}
