import type { TypeOptions } from 'i18next';
import type {
  CopyNamespace,
  TranslateFn,
  TranslationKey as CopyKey,
} from './index';

/** A key the English copy declares, for code that may not load i18next. */
export type TranslationKey<
  Ns extends CopyNamespace = TypeOptions['defaultNS'],
> = CopyKey<Ns>;

/**
 * The canonical type for a translate function — use it wherever a `t` crosses a
 * function boundary rather than hand-writing a signature. A loose
 * `Record<string, unknown>` options type accepts a null `count`, from which
 * i18next picks the plural form. It does not validate keys.
 */
export type Translate<Ns extends CopyNamespace = TypeOptions['defaultNS']> =
  TranslateFn<Ns>;
