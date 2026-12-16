// Kept rule test (lint config): docs/rules/README.md § Kept rule tests.
/**
 * The toolchain follows the React Native release it describes.
 *
 * `@react-native/eslint-config` supplies the base config, the parser wiring and
 * eight plugins for one React Native minor; a preset from another minor carries
 * a different plugin set than the runtime it is meant to describe. Which ESLint
 * major the preset supports is held by npm: `.npmrc` sets `strict-peer-deps`,
 * so an install outside its peer range fails with ERESOLVE;
 * `@react-native/eslint-config` declares no peer on `react-native`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as semver from 'semver';

const ROOT = join(__dirname, '..', '..');

const installedVersion = (name: string): string =>
  (
    JSON.parse(
      readFileSync(join(ROOT, 'node_modules', name, 'package.json'), 'utf8'),
    ) as { version: string }
  ).version;

describe('the toolchain follows React Native', () => {
  it('keeps the preset on the same release train as react-native', () => {
    const preset = installedVersion('@react-native/eslint-config');
    const rn = installedVersion('react-native');
    expect(semver.major(preset)).toBe(semver.major(rn));
    expect(semver.minor(preset)).toBe(semver.minor(rn));
  });
});
