'use no memo';
// The library's own Jest mock (react-native-safe-area-context 5.9.1): real
// contexts, which a navigator reads with `use()`, at no insets.
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
