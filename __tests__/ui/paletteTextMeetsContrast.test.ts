import chroma from 'chroma-js';
import { colors } from '#theme/foundations/colors';

const AA_NORMAL = 4.5;

/**
 * Pairs below AA that stand by decision, each with why; a new pair below AA
 * fails until it is fixed or listed here.
 */
const CONTRAST_EXEMPT: Record<string, string> = {};

/** Each palette group's `*Bg` fill with the `*Text` named for it. */
const palettePairs = Object.entries(colors).flatMap(([group, value]) => {
  if (typeof value !== 'object' || value === null) return [];
  const entries = Object.entries(value as Record<string, unknown>);

  return entries.flatMap(([key, fill]) => {
    if (typeof fill !== 'string' || !/Bg$/.test(key)) return [];
    const textKey = key.replace(/Bg$/, 'Text');
    const text = (value as Record<string, unknown>)[textKey];
    if (typeof text !== 'string') return [];
    if (!chroma.valid(fill) || !chroma.valid(text)) return [];

    return [
      {
        pair: `colors.${group}.${key} + .${textKey}`,
        ratio: Number(chroma.contrast(fill, text).toFixed(2)),
      },
    ];
  });
});

describe('palette groups pairing a fill with its own text', () => {
  it('finds the pairs it exists to check', () => {
    expect(palettePairs.length).toBeGreaterThan(0);
  });

  it('meets AA for normal text', () => {
    const failing = palettePairs
      .filter(p => p.ratio < AA_NORMAL)
      .filter(p => !(p.pair in CONTRAST_EXEMPT));

    expect(failing).toEqual([]);
  });

  it('keeps the exemption list honest', () => {
    const below = new Set(
      palettePairs.filter(p => p.ratio < AA_NORMAL).map(p => p.pair),
    );
    const stale = Object.keys(CONTRAST_EXEMPT).filter(k => !below.has(k));

    expect(stale).toEqual([]);
  });
});
