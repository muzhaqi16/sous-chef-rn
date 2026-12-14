import { testRule } from '#/test-utils/eslintRuleTester';

// `importedStore` refuses the store where it is imported, so a renamed or
// destructured store cannot pass.
const options = [{ importedStore: true }];

testRule('store-access', {
  valid: [
    "import { useCurrentUser } from '#store/useAppStore';\nconst user = useCurrentUser();",
    "import { currentUser } from '#store';\nconst user = currentUser();",
    'this.setState({ open: true });',
    'queueStore.subscribe(listener);',
    // Off until the config sets `importedStore`.
    "import { useAppStore as useS } from '#store/useAppStore';",
    ...[
      "import { useCurrentUser, isOnline } from '#store/useAppStore';",
      "import type { RootState } from '#store';",
      "import { useStore } from '@tanstack/react-store';",
      "import { useStorePicker } from '#features/catalog/hooks/useStorePicker';",
    ].map(code => ({ code, options })),
  ],
  invalid: [
    { code: "import { create } from 'zustand';", errors: ['zustand'] },
    {
      code: "import { useShallow } from 'zustand/react/shallow';",
      errors: ['zustand'],
    },
    {
      code: 'const user = useAppStore(state => state.user);',
      errors: ['useAppStore'],
    },
    {
      code: 'const user = useStore(state => state.user);',
      errors: ['useAppStore'],
    },
    { code: 'const { user } = useAppStore.getState();', errors: ['storeApi'] },
    { code: 'useStore.getState().setUser(null);', errors: ['storeApi'] },
    { code: 'storeApi.getState().isOnline;', errors: ['storeApi'] },
    {
      code: 'useReceiptDraftStore.setState({ lines: [] });',
      errors: ['storeApi'],
    },
    {
      code: 'useStore.subscribe(state => state.user, listener);',
      errors: ['storeApi'],
    },
    { code: 'const read = useStore.getState;', errors: ['storeApi'] },
    ...[
      "import { useAppStore as useS } from '#store/useAppStore';\nconst user = useS(s => s.user);",
      "import { useAppStore } from '#store/useAppStore';\nconst { getState } = useAppStore;",
      "import { useStore } from '#store';",
      "import { useAppStore } from './src/store/useAppStore';",
      "import { useReceiptDraftStore } from '#features/receipts/store/receiptDraftStore';",
      "import * as store from '#store/useAppStore';",
      "const m = import('#store/useAppStore');",
    ].map(code => ({ code, options, errors: ['importedStore'] })),
    // The import and each use are reported, so a new call raises the count.
    {
      code: "import { useAppStore } from '#store/useAppStore';\nconst user = useAppStore(state => state.user);",
      options,
      errors: ['importedStore', 'useAppStore'],
    },
    {
      code: "import { useAppStore } from '#store/useAppStore';\nuseAppStore.getState().signOut();",
      options,
      errors: ['importedStore', 'storeApi'],
    },
    {
      code: "import { useBarcodeScannerStore } from '#features/barcode/store/barcodeScannerStore';\nconst scanning = useBarcodeScannerStore(s => s.isScanning);",
      options,
      errors: ['importedStore'],
    },
    // A store that arrives some other way keeps the call's own finding.
    {
      code: 'declare const useStore: () => void;\nuseStore();',
      options,
      errors: ['useAppStore'],
    },
  ],
});
