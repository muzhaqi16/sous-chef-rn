import { testRule } from '#/test-utils/eslintRuleTester';

const pantry = 'src/features/pantry/hooks/useStockCheck.ts';
const kit = 'src/components/molecules/Loading.tsx';

testRule('copy-from-own-namespace', {
  valid: [
    { filename: pantry, code: "const { t } = useTranslation('pantry');" },
    { filename: pantry, code: "const t = translateIn('common');" },
    { filename: pantry, code: "let key: KeyUnder<'recipes', 'pantry'>;" },
    { filename: pantry, code: "isTranslationKey('recipes', 'pantry');" },
    { filename: pantry, code: 'const { t } = useTranslation(namespace);' },
    { filename: kit, code: "const { t } = useTranslation('common');" },
    { filename: kit, code: 'let key: TranslationKey;' },
  ],
  invalid: [
    {
      filename: pantry,
      code: "const { t: tRecipes } = useTranslation('recipes');",
      errors: ['foreign'],
    },
    {
      filename: pantry,
      code: "const tRecipes = translateIn('recipes');",
      errors: ['foreign'],
    },
    {
      filename: pantry,
      code: "isTranslationKey(key, 'recipes');",
      errors: ['foreign'],
    },
    {
      filename: pantry,
      code: "let key: TranslationKey<'recipes'>; let t: TranslateFn<'recipes'>; let u: Translate<'recipes'>;",
      errors: ['foreign', 'foreign', 'foreign'],
    },
    {
      filename: pantry,
      code: "let key: KeyUnder<'labels', 'recipes'>;",
      errors: ['foreign'],
    },
    {
      filename: kit,
      code: "const { t } = useTranslation('pantry');",
      errors: ['shared'],
    },
  ],
});
