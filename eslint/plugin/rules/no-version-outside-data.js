const { selectorRule } = require('../selectorRule');

const message =
  "A component or hook never reads or passes `version`: a write takes ids and values and the data layer reads the lock when it sends; a write that must catch a change made while the person looked takes the token from the data module's `see(id)`.";

module.exports = selectorRule({
  name: 'no-version-outside-data',
  description:
    'A component or hook never reads or passes the version lock; the data layer holds it.',
  checks: [
    {
      messageId: 'version',
      selector: 'MemberExpression[computed=false][property.name="version"]',
      message,
    },
    {
      messageId: 'version',
      selector: 'Property[key.name="version"]',
      message,
    },
    {
      messageId: 'version',
      selector: 'TSPropertySignature[key.name="version"]',
      message,
    },
  ],
});
