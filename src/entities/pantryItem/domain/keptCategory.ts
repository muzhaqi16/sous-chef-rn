import { categoryNamed } from '#entities/category/domain/category';

/**
 * What the phone keeps of a category typed on an add: the held one it names,
 * else none, and why. Making a new one is the server's.
 */
export type KeptCategory<TCategory> =
  | { readonly category: TCategory; readonly reason?: never }
  | { readonly category: null; readonly reason: 'untyped' | 'unknown' };

export function keptCategory<TCategory extends { readonly name: string }>(
  held: readonly TCategory[],
  typed: string | null | undefined,
): KeptCategory<TCategory> {
  if (!typed?.trim()) return { category: null, reason: 'untyped' };
  const category = categoryNamed(held, typed);
  return category ? { category } : { category: null, reason: 'unknown' };
}
