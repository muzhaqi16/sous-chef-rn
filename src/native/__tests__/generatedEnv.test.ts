import { presentValues } from '../generatedEnv';

describe('the generated env', () => {
  const present = presentValues({
    API_URL: '',
    WEB_SOCKET_URL: 'ws://localhost:4000/graphql',
    BUILD_ID: undefined,
  });

  it('reads a blank `KEY=` line as unset, so a consumer falls back', () => {
    expect(present.API_URL).toBeUndefined();
    expect('API_URL' in present).toBe(false);
  });

  it('keeps every value that has text', () => {
    expect(present.WEB_SOCKET_URL).toBe('ws://localhost:4000/graphql');
  });
});
