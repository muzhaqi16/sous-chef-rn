import { alertService } from '#services/alertService';
import type { AlertButton } from '#platform/presenters';
import { errorService } from '#services/errorService';
import type { Seen } from '#domain/seen';
import { isTranslationKey, translateIn } from '#i18n';
import {
  formatAmountWithUnit,
  formatQuantityWithUnit,
  resolveQuantityNotation,
  unitLabel,
} from '#utils/formatQuantity';
import {
  unitChangeMode,
  type ChangeOutcome,
  type PreviewOutcome,
  type PreviewUnit,
  type UnitChangePreview,
  type UnitChangeRequest,
} from '#features/pantry/domain/unitChange';

const t = translateIn('pantry');

/** The form fields a unit change reports on. */
export type UnitChangeField = 'unit' | 'quantityInput' | 'netWeight';

type PackageSize = NonNullable<UnitChangeRequest['packageSize']>;

export interface UnitChangeDeps {
  /** Previews moving this stack as asked. */
  preview: (request: UnitChangeRequest) => Promise<PreviewOutcome>;
  /** Makes a change confirmed from a preview, locked on what that preview read. */
  change: (
    request: UnitChangeRequest,
    seen: Seen,
    preview: UnitChangePreview,
  ) => Promise<ChangeOutcome>;
  reportFieldError: (field: UnitChangeField, message: string) => void;
}

export interface UnitChangeTarget {
  unitId: string;
  /** What the person says there is in the new unit; none converts the stock. */
  amount?: number;
  /** The form's net weight: one package, for a measure becoming a count. */
  packageSize?: PackageSize;
  /** The stack as it reads now ("1 doz"); else its quantity in its own unit. */
  shownBefore?: string;
}

/** A request, what the server says it would do, and the stack as it read. */
interface Option {
  request: UnitChangeRequest;
  preview: UnitChangePreview;
  seen: Seen;
}

const amountText = (quantity: number | null | undefined, unit: PreviewUnit) =>
  formatQuantityWithUnit(quantity, unit, {
    notation: resolveQuantityNotation(unit.isDisplayedAsFraction),
  });

/**
 * The stack as it will read, in the server's figures, so no dozen is worked
 * out here: a fraction where the server shows one, else a number, written as
 * every quantity is ("1 1/4"), and the short form agreeing with it.
 */
const shownAfter = (preview: UnitChangePreview) => {
  const after = preview.displayAmountAfter;
  if (!after) return amountText(preview.quantityAfter, preview.toUnit);
  return formatAmountWithUnit(after);
};

const beforeAfter = (
  before: number | null | undefined,
  after: number | null | undefined,
  preview: UnitChangePreview,
) =>
  t('unitChange.beforeAfter', {
    before: amountText(before, preview.fromUnit),
    after: amountText(after, preview.toUnit),
  });

/** What the change leaves behind, one line each. */
function consequences(preview: UnitChangePreview): string[] {
  const lines: string[] = [];
  if (preview.batches.length > 1) {
    lines.push(
      t('unitChange.batches'),
      ...preview.batches.map(batch =>
        beforeAfter(batch.quantityBefore, batch.quantityAfter, preview),
      ),
    );
  }
  if (preview.willDropNetWeight) lines.push(t('unitChange.dropsNetWeight'));
  if (preview.willDropPortions) lines.push(t('unitChange.dropsPortions'));
  if (preview.willDropThresholds) {
    lines.push(t('unitChange.dropsThresholds'));
  } else if (preview.minQuantityAfter != null) {
    lines.push(
      t('unitChange.alertBelowAfter', {
        amount: amountText(preview.minQuantityAfter, preview.toUnit),
      }),
    );
  }
  return lines;
}

function summaryMessage(
  preview: UnitChangePreview,
  shownBefore: string | undefined,
): string {
  const lines = [
    t('unitChange.beforeAfter', {
      before:
        shownBefore ?? amountText(preview.quantityBefore, preview.fromUnit),
      after: shownAfter(preview),
    }),
  ];
  if (preview.method === 'RECOUNT') {
    lines.push(t('unitChange.recountNote'));
  } else if (preview.isExact !== null) {
    lines.push(t(preview.isExact ? 'unitChange.exact' : 'unitChange.estimate'));
  }
  return [...lines, ...consequences(preview)].join('\n');
}

/** The lead lines, then what each choice leaves behind: once when they agree. */
function choiceMessage(
  lead: string[],
  converted: UnitChangePreview | null,
  set: Option,
  amount: string,
): string {
  const afterSet = consequences(set.preview);
  const afterConvert = converted ? consequences(converted) : [];
  if (!converted || afterSet.join() === afterConvert.join()) {
    return [...lead, ...afterSet].join('\n');
  }
  return [
    ...lead,
    ...(afterSet.length
      ? [t('unitChange.ifSet', { amount }), ...afterSet]
      : []),
    ...(afterConvert.length
      ? [t('unitChange.ifConverted'), ...afterConvert]
      : []),
  ].join('\n');
}

function refusalText(preview: UnitChangePreview): string {
  if (preview.conflictingPantryItemId) {
    return t('unitChange.conflicting', { unit: unitLabel(preview.toUnit) });
  }
  const field = preview.refusal?.field;
  const fieldKey = `errors.field.${field ?? ''}`;
  if (field && isTranslationKey(fieldKey, 'pantry')) return t(fieldKey);
  return errorService.getUserFriendlyMessage(
    preview.refusal?.code ?? '',
    t('unitChange.failed'),
  );
}

/** The form field a refusal of `field` belongs on. */
function formFieldOf(field: string | null): UnitChangeField {
  if (field === 'quantity') return 'quantityInput';
  if (field === 'packageSize') return 'netWeight';
  return 'unit';
}

/**
 * The app's alert, resolving with the chosen value, or null on Cancel. Cancel
 * leads a row of two and closes a stack of three.
 */
function ask<T>(
  message: string,
  choices: ReadonlyArray<{ label: string; value: T }>,
): Promise<T | null> {
  return new Promise(resolve => {
    const cancel: AlertButton = {
      text: t('labels.cancel'),
      style: 'cancel',
      onPress: () => resolve(null),
    };
    const buttons = choices.map(
      (choice): AlertButton => ({
        text: choice.label,
        onPress: () => resolve(choice.value),
      }),
    );
    alertService.alert(
      t('unitChange.title'),
      message,
      buttons.length > 1 ? [...buttons, cancel] : [cancel, ...buttons],
    );
  });
}

/**
 * What the user picks: converting the stock (`convert`), or setting it to the
 * form's amount (`set`, absent when the server would not take it). Null when
 * there is nothing to send; anything to supply is reported on its field.
 */
async function decide(
  deps: UnitChangeDeps,
  convert: Option,
  set: Option | null,
  target: UnitChangeTarget,
  notice: string | null,
): Promise<Option | null> {
  const { preview } = convert;
  const { fromUnit, toUnit } = preview;
  // What the stack reads as once set to the form's amount: "1 doz", not 12 pc.
  const amount = set ? shownAfter(set.preview) : '';
  const withNotice = (message: string) =>
    notice ? `${notice}\n\n${message}` : message;
  const setChoice = set && {
    label: t('unitChange.setTo', { amount }),
    value: set,
  };
  const askHowMuch = () => {
    deps.reportFieldError(
      'quantityInput',
      t('unitChange.noRoute', {
        from: unitLabel(fromUnit),
        to: unitLabel(toUnit),
      }),
    );
    return null;
  };
  const setOrConvert = t('unitChange.setOrConvert', {
    amount,
    before: target.shownBefore ?? amountText(preview.quantityBefore, fromUnit),
  });

  switch (unitChangeMode(preview)) {
    case 'refused':
      deps.reportFieldError('unit', refusalText(preview));
      return null;
    case 'packageSize': {
      // Nothing said yet: the amount is asked for on the page the unit is on.
      if (target.amount === undefined) return askHowMuch();
      const packageSizeNeeded = t('unitChange.packageSizeNeeded', {
        unit: unitLabel(toUnit),
      });
      if (!setChoice) {
        deps.reportFieldError('netWeight', packageSizeNeeded);
        return null;
      }
      const picked = await ask<Option | 'packageSize'>(
        withNotice(
          choiceMessage(
            [
              t('unitChange.packageSizeOrSet', {
                unit: unitLabel(toUnit),
                amount,
              }),
            ],
            null,
            setChoice.value,
            amount,
          ),
        ),
        [
          setChoice,
          { label: t('unitChange.enterPackageSize'), value: 'packageSize' },
        ],
      );
      if (picked !== 'packageSize') return picked;
      deps.reportFieldError('netWeight', packageSizeNeeded);
      return null;
    }
    case 'recount':
      if (!setChoice) return askHowMuch();
      return ask(
        withNotice(summaryMessage(setChoice.value.preview, target.shownBefore)),
        [{ label: t('unitChange.title'), value: setChoice.value }],
      );
    case 'estimate': {
      const converting: Option = {
        ...convert,
        request: { ...convert.request, resolution: 'CONVERT' },
      };
      const estimate = {
        label: t('unitChange.convertToAbout', { amount: shownAfter(preview) }),
        value: converting,
      };
      const lead = [
        t('unitChange.estimateChoice', {
          from: unitLabel(fromUnit),
          to: unitLabel(toUnit),
        }),
      ];
      if (!setChoice) {
        return ask(withNotice([...lead, ...consequences(preview)].join('\n')), [
          estimate,
        ]);
      }
      return ask(
        withNotice(
          choiceMessage(
            [...lead, setOrConvert],
            preview,
            setChoice.value,
            amount,
          ),
        ),
        [setChoice, estimate],
      );
    }
    case 'summary': {
      const sameAmount =
        setChoice !== null &&
        shownAfter(setChoice.value.preview) === shownAfter(preview);
      if (!setChoice || sameAmount) {
        // Both read the same, and setting holds exactly the field's amount: a
        // converted 0.999996 doz is 11.99995 pc, not the 12 shown.
        const exactly =
          setChoice &&
          consequences(setChoice.value.preview).join() ===
            consequences(preview).join()
            ? setChoice.value
            : convert;
        return ask(withNotice(summaryMessage(preview, target.shownBefore)), [
          { label: t('unitChange.title'), value: exactly },
        ]);
      }
      // A count multiple (a dozen) on a stack of pieces changes only how it
      // reads: the count stays, so there is nothing to convert.
      const countStays = preview.fromUnit.id === preview.toUnit.id;
      const kept = shownAfter(preview);
      return ask(
        withNotice(
          choiceMessage(
            [
              countStays
                ? t('unitChange.setOrKeep', { amount, kept })
                : setOrConvert,
            ],
            preview,
            setChoice.value,
            amount,
          ),
        ),
        [
          setChoice,
          {
            label: countStays
              ? t('unitChange.keep', { amount: kept })
              : t('unitChange.convertTo', { amount: kept }),
            value: convert,
          },
        ],
      );
    }
  }
}

async function previewed(
  deps: UnitChangeDeps,
  request: UnitChangeRequest,
): Promise<Option | PreviewOutcome['status']> {
  const outcome = await deps.preview(request);
  return outcome.status === 'ready'
    ? { request, preview: outcome.preview, seen: outcome.seen }
    : outcome.status;
}

/** Retries a stack that moved on since its preview, then gives up. */
const MAX_PREVIEWS = 3;

/**
 * Previews moving the stack onto `target.unitId` converted, and set to the
 * form's amount where it states one, asks the user in the app's alert, and makes the
 * change. Anything the user has to supply is reported on the form field that
 * takes it. Resolves true once changed.
 */
export async function runUnitChange(
  deps: UnitChangeDeps,
  target: UnitChangeTarget,
): Promise<boolean> {
  const setRequest: UnitChangeRequest | null =
    target.amount === undefined
      ? null
      : {
          unitId: target.unitId,
          resolution: 'RECOUNT',
          quantity: target.amount,
        };

  const attempt = async (
    notice: string | null,
    previews: number,
  ): Promise<boolean> => {
    const [first, setPreview] = await Promise.all([
      previewed(deps, { unitId: target.unitId }),
      setRequest && previewed(deps, setRequest),
    ]);
    let convert = first;
    // One package's size is the form's net weight, sent only when asked for.
    if (
      typeof convert !== 'string' &&
      unitChangeMode(convert.preview) === 'packageSize' &&
      target.packageSize
    ) {
      convert = await previewed(deps, {
        unitId: target.unitId,
        packageSize: target.packageSize,
      });
    }
    if (typeof convert === 'string') {
      deps.reportFieldError(
        'unit',
        t(
          convert === 'offline'
            ? 'unitChange.needsConnection'
            : 'unitChange.previewFailed',
        ),
      );
      return false;
    }
    // An empty stack takes no amount: the server ignores it.
    const set =
      setPreview &&
      typeof setPreview !== 'string' &&
      unitChangeMode(setPreview.preview) === 'summary' &&
      !setPreview.preview.willIgnoreQuantity
        ? setPreview
        : null;

    const chosen = await decide(deps, convert, set, target, notice);
    if (!chosen) return false;

    const result = await deps.change(
      chosen.request,
      chosen.seen,
      chosen.preview,
    );
    if (result.status === 'changed') return true;
    if (result.status === 'failed') {
      deps.reportFieldError(formFieldOf(result.field), result.message);
      return false;
    }
    if (previews >= MAX_PREVIEWS) {
      deps.reportFieldError('unit', t('unitChange.failed'));
      return false;
    }
    return attempt(t('unitChange.changedMeanwhile'), previews + 1);
  };

  return attempt(null, 1);
}
