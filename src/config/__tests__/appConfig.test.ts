import { appConfig } from '../appConfig';

describe('appConfig', () => {
  it('exposes a deep-link scheme without trailing separators', () => {
    expect(appConfig.identity.deepLink.scheme).not.toContain(':');
    expect(appConfig.identity.deepLink.scheme).not.toContain('/');
  });

  it('exposes deep-link hosts without protocol', () => {
    for (const host of appConfig.identity.deepLink.hosts) {
      expect(host).not.toMatch(/^https?:\/\//);
    }
  });

  it('primaryColor is a hex value', () => {
    expect(appConfig.branding.primaryColor).toMatch(/^#[0-9a-fA-F]{3,8}$/);
  });
});
