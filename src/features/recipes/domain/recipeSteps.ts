import { firstNonBlank } from '#domain/firstNonBlank';

/**
 * The heading the step at `index` opens, or null where it falls under the one
 * above it, or under none.
 */
export function headingAt(
  steps: readonly { readonly section: string | null }[],
  index: number,
): string | null {
  const heading = firstNonBlank(steps[index]?.section) ?? null;
  const above = firstNonBlank(steps[index - 1]?.section) ?? null;
  return heading === above ? null : heading;
}
