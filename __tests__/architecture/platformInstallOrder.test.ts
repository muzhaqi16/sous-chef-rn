// Kept rule test (launch): docs/rules/README.md § Kept rule tests.
import * as path from 'node:path';

/**
 * The native install precedes everything that runs the core. `index.js` imports
 * it right after the startup clock, the startup profiler and the crypto
 * polyfill, an order the `entryImportOrder` lint entry pins; this holds that
 * what precedes it can load before it.
 */
const ROOT = path.join(__dirname, '..', '..');
const BEFORE_INSTALL = [
  './src/services/performance/startupClock',
  './src/services/performance/armStartupProfiling',
];

// Jest evaluates every import eagerly, which Metro's inline requires do not,
// so this is the stricter of the two: nothing on the path reads a service.
it('loads what precedes the install without reading a platform service', () => {
  const INSTALLED = Symbol.for('sous-chef.platform');
  const registry = globalThis as { [INSTALLED]?: unknown };
  const installed = registry[INSTALLED];
  delete registry[INSTALLED];
  let thrown: unknown;
  jest.isolateModules(() => {
    try {
      for (const specifier of BEFORE_INSTALL) {
        require(path.join(ROOT, specifier));
      }
    } catch (error) {
      thrown = error;
    }
  });
  registry[INSTALLED] = installed;

  expect(thrown).toBeUndefined();
});
