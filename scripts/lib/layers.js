/**
 * The core: every file `tsconfig.core.json` includes, the one list that also
 * type-checks it with no host's types. Every other production file in `src/`
 * is mobile, so no file is in neither layer or in both.
 *
 * `core` runs without React Native; `mobile` is the React Native app. Lint,
 * Jest and scripts read this list; a file that mixes layers moves, the list
 * grows no exception. CommonJS because the ESLint and Jest configs load it
 * before any transform runs.
 */
const { include } = require('../../tsconfig.core.json');

/** The core's globs as micromatch and ESLint read them, tsconfig's trailing `/*` dropped. */
const CORE_PATTERNS = include.map(glob => glob.replace(/\/\*\*\/\*$/, '/**'));

const escapeRegExp = text => text.replace(/[.+^$()|[\]\\]/g, '\\$&');

/** `*`, `**` and `{a,b}` to an anchored RegExp over a `/`-separated path. */
function globToRegExp(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (glob.startsWith('**/', i)) {
      out += '(?:.*/)?';
      i += 2;
    } else if (glob.startsWith('**', i)) {
      out += '.*';
      i += 1;
    } else if (char === '*') {
      out += '[^/]*';
    } else if (char === '{') {
      const end = glob.indexOf('}', i);
      const options = glob
        .slice(i + 1, end)
        .split(',')
        .map(escapeRegExp);
      out += `(?:${options.join('|')})`;
      i = end;
    } else {
      out += escapeRegExp(char);
    }
  }
  return new RegExp(`^${out}$`);
}

// What the core may import from node_modules: modules that run without React
// Native. Lint holds the core to it, and the core-portability project makes
// every other dependency throw when loaded.
const CORE_EXTERNALS = [
  'react',
  '@apollo/client',
  '@apollo/persisted-query-lists',
  'rxjs',
  'graphql',
  'graphql-ws',
  'zustand',
  'immer',
  'i18next',
  'react-i18next',
  'yup',
  'react-hook-form',
  '@hookform/resolvers',
  'date-fns',
  'fraction.js',
  '@paralleldrive/cuid2',
  'uuid',
  'jwt-decode',
  'js-sha256',
  'chroma-js',
  '@muzhaqi16/receipt-rules',
  'drizzle-orm',
];

/** The dependencies the core may not load: every one outside CORE_EXTERNALS. */
const dependenciesOutsideCore = dependencies =>
  Object.keys(dependencies).filter(name => !CORE_EXTERNALS.includes(name));

/** Test and mock files, and docs, belong to no layer. */
const isProductionFile = file =>
  !/(^|\/)(__tests__|__mocks__)\//.test(file) &&
  !/\.(test|spec)\.[jt]sx?$/.test(file) &&
  !file.endsWith('.md');

const CORE_REGEXPS = CORE_PATTERNS.map(globToRegExp);

/** `core` or `mobile` for a production file, a repo-relative `/` path. */
const layerOf = file =>
  CORE_REGEXPS.some(pattern => pattern.test(file)) ? 'core' : 'mobile';

module.exports = {
  CORE_EXTERNALS,
  CORE_PATTERNS,
  dependenciesOutsideCore,
  isProductionFile,
  layerOf,
};
