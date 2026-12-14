import { Environment } from '#utils/environment';
import { getHealthUrl, probeApiHealth } from '../apiHealthProbe';

const mockedGetApiConfig = Environment.getApiConfig as jest.Mock;

describe('getHealthUrl', () => {
  it.each([
    ['https://api.souschef.dev/graphql', 'https://api.souschef.dev/health'],
    ['https://api.souschef.dev/graphql/', 'https://api.souschef.dev/health'],
    ['http://localhost:4000/graphql', 'http://localhost:4000/health'],
    [
      'https://staging-api.souschef.dev/graphql',
      'https://staging-api.souschef.dev/health',
    ],
  ])('derives %s → %s', (baseUrl, expected) => {
    mockedGetApiConfig.mockReturnValue({ baseUrl });
    expect(getHealthUrl()).toBe(expected);
  });
});

describe('probeApiHealth', () => {
  it('asks /health with no credentials, so it runs with no session', async () => {
    mockedGetApiConfig.mockReturnValue({
      baseUrl: 'https://api.souschef.dev/graphql',
    });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(null, { status: 200 }));

    await expect(probeApiHealth()).resolves.toBe(true);

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.souschef.dev/health',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    fetchSpy.mockRestore();
  });
});
