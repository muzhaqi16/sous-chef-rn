import { testRule } from '#/test-utils/eslintRuleTester';

testRule('no-module-level-t', {
  valid: [
    'import { t as tGlobal } from "#i18n";',
    'import { useTranslation } from "#i18n";',
    'const tGlobal = translateIn("pantry");',
  ],
  invalid: [
    { code: 'import { t } from "#i18n";', errors: ['moduleLevelT'] },
    {
      code: 'const t = translateIn("pantry");',
      errors: ['moduleLevelTranslateIn'],
    },
    {
      code: 'const title = () => translateIn("pantry")("moveToPantry.title");',
      errors: ['moduleLevelTranslateIn'],
    },
  ],
});
