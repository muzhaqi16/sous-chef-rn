const fs = require('node:fs');
const path = require('node:path');

const TEST_FILE = /\.test\.tsx?$/;

/** A test runs itself; any other file, the tests named for it beside it. */
const ownTestsOf = file => {
  if (TEST_FILE.test(file)) return [file];
  const folder = path.join(path.dirname(file), '__tests__');
  const [name] = path.basename(file).split('.');
  return fs.existsSync(folder)
    ? fs
        .readdirSync(folder)
        .filter(test => TEST_FILE.test(test) && test.split('.')[0] === name)
        .map(test => path.join(folder, test))
    : [];
};

/** Never the tests that only reach a file through imports: CI runs those. */
const runOwnTests = files => {
  const tests = [...new Set(files.flatMap(ownTestsOf))];
  return tests.length > 0
    ? `jest --bail --runTestsByPath ${tests.map(t => `"${t}"`).join(' ')}`
    : [];
};

// Every staged file `npm run lint` covers is linted. A file sits in one group
// whose tasks rewrite it: lint-staged runs groups concurrently, so two groups
// fixing the same file race.
// The heap flag opts ESLint out of the pre-commit NODE_OPTIONS cap: type-aware
// linting of many files at once needs several GB (`.husky/pre-commit`).
const ESLINT =
  'node --max-old-space-size=6144 node_modules/eslint/bin/eslint.js --fix --cache --max-warnings 0 --no-warn-ignored';

module.exports = {
  '{App.tsx,*.ts,src/**/!(*.generated).{ts,tsx},__tests__/**/*.{ts,tsx}}': [
    ESLINT,
    'prettier --write',
    runOwnTests,
  ],
  'e2e/**/*.ts': [ESLINT, 'prettier --write'],
  '*.{js,mjs,cjs}': [ESLINT, 'prettier --write'],
  '*.graphql': [ESLINT],
  '*.json': ['prettier --write'],
};
