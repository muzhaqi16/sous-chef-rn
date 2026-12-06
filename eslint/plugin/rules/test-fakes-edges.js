const { importBanRule } = require('../importBanRule');

module.exports = importBanRule({
  name: 'test-fakes-edges',
  description:
    'Outside the data layer a test fakes only the device and network, never Apollo.',
  bans: [
    {
      messageId: 'apolloMock',
      target:
        /^__tests__\/helpers\/(?:apolloMockProvider|registeredClient)(?:\.tsx?)?$|^@apollo\/client\/testing(?:\/|$)/,
      message:
        'Outside the data layer a test checks behaviour over the in-memory replica and a fake server (`docs/development.md` § Testing), never an Apollo mock: what the person sees, what a hook returns, or what the server received.',
    },
  ],
});
