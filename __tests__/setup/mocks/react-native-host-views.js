/**
 * React Native's preset gives a host view `measure` but not the synchronous
 * `getBoundingClientRect` the app reads. Jest lays nothing out, so every view
 * reads as an empty rect at the origin until a test states one (`measuresAt`).
 */
const emptyRect = () => ({
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  toJSON() {
    return {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    };
  },
});

// A plain method, not a `jest.fn`: Jest 29's `restoreAllMocks` empties every mock.
for (const host of ['View', 'TextInput', 'ScrollView']) {
  const { prototype } = jest.requireActual(
    `@react-native/jest-preset/jest/mocks/${host}`,
  ).default;
  prototype.getBoundingClientRect = function getBoundingClientRect() {
    return emptyRect();
  };
}

// A scroll view starts at its top, and Jest never moves it.
jest.requireActual(
  '@react-native/jest-preset/jest/mocks/ScrollView',
).default.prototype.scrollTop = 0;
