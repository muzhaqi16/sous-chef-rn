/**
 * A record as the person looked at it, handed out beside the value read from
 * it. A write judged from what they saw takes it; only the data layer makes
 * or opens one.
 */
export interface Seen {
  readonly kind: 'Seen';
}
