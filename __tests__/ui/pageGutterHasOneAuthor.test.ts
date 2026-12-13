import { readFileSync } from 'fs';
import { sync as glob } from 'glob';

/**
 * A `view`, `form` or `action` sheet takes the page gutter from `Sheet`; its
 * host pads only the content's top and bottom. The rest of the gutter's rules
 * are `no-restricted-syntax` entries (`pageGutterRead` and its neighbours in
 * `eslint/restrictedSyntax.js`); this one joins a JSX reference to a StyleSheet
 * key by name, which no selector can bind.
 */
const sources = glob('src/**/*.tsx', {
  ignore: ['**/__tests__/**'],
});

/** The hand insets a source's sheets give their content's sides. */
const sheetSideInsets = (src: string): string[] =>
  [...src.matchAll(/<Sheet\b([\s\S]*?)>/g)].flatMap(([, tag = '']) => {
    const mode = /mode="(\w+)"/.exec(tag)?.[1] ?? 'view';
    if (mode === 'list' || /gutter="none"/.test(tag)) return [];
    const style = /contentContainerStyle=\{([^}]*)\}/.exec(tag)?.[1] ?? '';
    return [...style.matchAll(/styles\.(\w+)/g)].flatMap(([, name]) => {
      const block = new RegExp(`\n  ${name}: \\{([\\s\\S]*?)\n  \\}`).exec(
        src,
      )?.[1];
      return block && /\bpadding(Horizontal|Left|Right)?:/.test(block)
        ? [name ?? '']
        : [];
    });
  });

it('catches a host padding its sides by hand', () => {
  const planted = [
    '<Sheet mode="form" contentContainerStyle={styles.content}>',
    'const styles = StyleSheet.create(theme => ({',
    '  content: {',
    '    paddingHorizontal: theme.spacing.md,',
    '  },',
    '}));',
  ].join('\n');

  expect(sheetSideInsets(planted)).toEqual(['content']);
});

it('leaves the sides to the sheet in every host', () => {
  const padded = sources
    .filter(f => sheetSideInsets(readFileSync(f, 'utf8')).length > 0)
    .sort();

  expect(padded).toEqual([]);
});
