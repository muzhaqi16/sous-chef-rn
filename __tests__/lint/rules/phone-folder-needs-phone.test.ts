import path from 'node:path';
import { testRule } from '#/test-utils/eslintRuleTester';

// A relative import is read from where the file sits.
const filename = path.join(
  __dirname,
  '../../../src/features/pantry/components/useCase.ts',
);

testRule('phone-folder-needs-phone', {
  valid: [
    "import { Keyboard } from 'react-native';",
    // A kit hook that needs the phone, and the views beside the file.
    "import { useRefusedField } from '#hooks/ui/useRefusedField';",
    "import type { Props } from './PantryDetailInfo';",
    "export { BatchListItem } from './BatchListItem';",
    "export * from '../ui/StockCheckSheet';",
    // A registration file loads its screens lazily.
    "export const load = () => import('../screens/PantryAnalytics');",
    // One import of the phone's is enough.
    "import { useState } from 'react'; import { View } from 'react-native';",
  ].map(code => ({ code, filename })),
  invalid: [
    // A data hook.
    "import { useQuery } from '@apollo/client/react'; import { useMoney } from '#hooks/settings/useMoney';",
    "import type { Money } from '#domain/money';",
    // A folder's index, and a relative path into the core.
    "import { t } from '#i18n';",
    "import { unitText } from '../utils/batchText';",
    // Nothing imported at all.
    'export const ROWS = 3;',
  ].map(code => ({ code, filename, errors: ['core'] })),
});
