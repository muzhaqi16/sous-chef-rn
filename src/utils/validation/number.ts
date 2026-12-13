import { number as yupNumber, setLocale } from 'yup';
import { t } from '#i18n';
import { formatDecimal } from '#utils/formatters/number';

// yup reads a rule's default message when the rule is built, and its own
// default names the field by its path, in English. Every number rule is built
// from here (`no-restricted-imports`), so one written without a message falls
// back to this copy, in the reader's language.
setLocale({
  number: {
    min: ({ min }) =>
      t('commonValidation.numberMin', { min: formatDecimal(min) }),
    max: ({ max }) =>
      t('commonValidation.numberMax', { max: formatDecimal(max) }),
    moreThan: ({ more }) =>
      t('commonValidation.numberMoreThan', { more: formatDecimal(more) }),
    lessThan: ({ less }) =>
      t('commonValidation.numberLessThan', { less: formatDecimal(less) }),
    positive: () => t('commonValidation.numberPositive'),
    negative: () => t('commonValidation.numberNegative'),
    integer: () => t('commonValidation.numberInteger'),
  },
});

/** yup's `number()`, its type error in the reader's language. */
export const number = () =>
  yupNumber().typeError(() => t('commonValidation.numberType'));
