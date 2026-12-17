// Probe for `scripts/lib/singleBuildPackages.js`: records what Metro's own
// resolver gives an import and a require() in a `runBuild` on React Native's
// default config (metro 0.87.3).
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { getDefaultConfig, mergeConfig } from '@react-native/metro-config';
import type * as MetroApi from 'metro';
import type { CustomResolver } from 'metro-resolver';

const ROOT = path.resolve(__dirname, '../..');
const nodeRequire = createRequire(__filename);
// The Metro the app's config loads, whatever copy a dedupe hoists.
const metro: typeof MetroApi = createRequire(
  nodeRequire.resolve('@react-native/metro-config'),
)('metro');
const { SINGLE_BUILD_PACKAGES, resolveSingleBuild } = nodeRequire(
  '../../scripts/lib/singleBuildPackages.js',
) as {
  SINGLE_BUILD_PACKAGES: ReadonlyArray<string>;
  resolveSingleBuild: CustomResolver;
};

// A package root and a subpath, as `@apollo/persisted-query-lists` requires it.
const SPECIFIERS = [...SINGLE_BUILD_PACKAGES, '@apollo/client/core'];

// Every binding is read: inline requires drop one that is not.
const ENTRY_SOURCE = [
  ...SPECIFIERS.map((name, i) => `import * as i${i} from '${name}';`),
  ...SPECIFIERS.map((name, i) => `const r${i} = require('${name}');`),
  `globalThis.read = [${SPECIFIERS.map((_, i) => `i${i}, r${i}`).join(', ')}];`,
].join('\n');

let entry = '';

type Resolved = { specifier: string; isESMImport: boolean; filePath: string };

/** What Metro resolved each of the entry's requests to, through `resolveRequest`. */
async function resolvedFromEntry(
  resolveRequest: CustomResolver | null,
): Promise<Resolved[]> {
  const resolved: Resolved[] = [];
  // Metro's documented chaining: a custom resolver falls back to
  // `context.resolveRequest`, the default resolver.
  const recording: CustomResolver = (context, specifier, platform) => {
    const resolution = (resolveRequest ?? context.resolveRequest)(
      context,
      specifier,
      platform,
    );
    if (
      context.originModulePath === entry &&
      resolution.type === 'sourceFile'
    ) {
      resolved.push({
        specifier,
        isESMImport: context.isESMImport ?? false,
        filePath: resolution.filePath,
      });
    }
    return resolution;
  };
  await metro.runBuild(
    mergeConfig(getDefaultConfig(ROOT), {
      reporter: { update: () => undefined },
      resolver: {
        // The entry sits outside the project, above no `node_modules`.
        nodeModulesPaths: [path.join(ROOT, 'node_modules')],
        resolveRequest: recording,
      },
      // `Metro.loadConfig` adds the project root; React Native's defaults do not.
      watchFolders: [ROOT, path.dirname(entry)],
    }),
    { entry, platform: 'android', dev: false, minify: false },
  );
  return resolved;
}

function buildsOf(resolved: ReadonlyArray<Resolved>, specifier: string) {
  const fileFor = (isESMImport: boolean) => {
    const found = resolved.find(
      r => r.specifier === specifier && r.isESMImport === isESMImport,
    );
    if (!found) throw new Error(`Metro never resolved ${specifier}`);
    return found.filePath;
  };
  return { imported: fileFor(true), required: fileFor(false) };
}

const resolved = { byDefault: [] as Resolved[], singleBuild: [] as Resolved[] };

beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'single-build-'));
  entry = path.join(dir, 'index.js');
  fs.writeFileSync(entry, ENTRY_SOURCE);
  resolved.byDefault = await resolvedFromEntry(null);
  resolved.singleBuild = await resolvedFromEntry(resolveSingleBuild);
});

afterAll(() =>
  fs.rmSync(path.dirname(entry), { recursive: true, force: true }),
);

describe.each(SPECIFIERS)('Metro resolving %s', specifier => {
  it('gives a require() and an import different builds', () => {
    const { imported, required } = buildsOf(resolved.byDefault, specifier);
    expect(required).not.toBe(imported);
  });

  it('gives a require() the import build through resolveSingleBuild', () => {
    expect(buildsOf(resolved.singleBuild, specifier).required).toBe(
      buildsOf(resolved.byDefault, specifier).imported,
    );
  });
});
