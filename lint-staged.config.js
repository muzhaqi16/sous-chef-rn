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
    'jest --bail --findRelatedTests --passWithNoTests',
  ],
  'e2e/**/*.ts': [ESLINT, 'prettier --write'],
  '*.{js,mjs,cjs}': [ESLINT, 'prettier --write'],
  '*.graphql': [ESLINT],
  '*.json': ['prettier --write'],
  '{eslint-suppressions.json,package.json}': [
    'jest __tests__/lint/noBulkSuppressions.test.ts',
  ],
};
