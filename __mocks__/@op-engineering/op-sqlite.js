/**
 * op-sqlite is native. Jest runs the row store on the memory platform's Node
 * SQLite host, so a test that reaches the device driver fails here; one that
 * means to drive it mocks it with a factory of its own.
 */
module.exports = {
  open: () => {
    throw new Error(
      "op-sqlite opens no database in Jest: the row store runs on the memory platform's Node host",
    );
  },
};
