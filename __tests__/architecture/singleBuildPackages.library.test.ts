// Probe for `scripts/lib/singleBuildPackages.js`: runs Metro's resolver with
// the app's defaults (metro-resolver 0.87.3).
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type {
  CustomResolver,
  Resolution,
  ResolutionContext,
} from 'metro-resolver';

const ROOT = path.resolve(__dirname, '../..');
const nodeRequire = createRequire(__filename);
// The resolver the app's Metro loads, whatever copy a dedupe hoists.
const metroConfigEntry = nodeRequire.resolve('@react-native/metro-config');
const metroRequire = createRequire(
  nodeRequire.resolve('metro/package.json', {
    paths: [path.dirname(metroConfigEntry)],
  }),
);
const { resolve } = metroRequire('metro-resolver') as {
  resolve: (
    context: ResolutionContext,
    specifier: string,
    platform: string | null,
  ) => Resolution;
};
const { getDefaultConfig } = nodeRequire(metroConfigEntry) as {
  getDefaultConfig: (projectRoot: string) => {
    resolver: {
      assetExts: ReadonlyArray<string>;
      resolverMainFields: ReadonlyArray<string>;
      sourceExts: ReadonlyArray<string>;
      unstable_conditionNames: ReadonlyArray<string>;
      unstable_conditionsByPlatform: Readonly<
        Record<string, ReadonlyArray<string>>
      >;
      unstable_enablePackageExports: boolean;
    };
  };
};
const { SINGLE_BUILD_PACKAGES, resolveSingleBuild } = nodeRequire(
  '../../scripts/lib/singleBuildPackages.js',
) as {
  SINGLE_BUILD_PACKAGES: ReadonlyArray<string>;
  resolveSingleBuild: CustomResolver;
};

const { resolver } = getDefaultConfig(ROOT);

type PackageJson = NonNullable<ReturnType<ResolutionContext['getPackage']>>;

const readPackage = (packageJsonPath: string): PackageJson =>
  JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as PackageJson;

// From the path itself, as Metro's lookup does: a package's own directory is
// inside that package.
function packageRootOf(filePath: string): string {
  let dir = filePath;
  while (!fs.existsSync(path.join(dir, 'package.json'))) {
    dir = path.dirname(dir);
  }
  return dir;
}

function contextFor(
  isESMImport: boolean,
  resolveRequest: CustomResolver | null,
): ResolutionContext {
  return {
    allowHaste: false,
    assetExts: new Set(resolver.assetExts),
    customResolverOptions: {},
    dev: false,
    disableHierarchicalLookup: false,
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- ResolutionContext still requires it (metro-resolver 0.87.3)
    doesFileExist: filePath =>
      fs.statSync(filePath, { throwIfNoEntry: false })?.isFile() ?? false,
    extraNodeModules: null,
    fileSystemLookup: filePath => {
      const stat = fs.statSync(filePath, { throwIfNoEntry: false });
      return stat
        ? {
            exists: true,
            type: stat.isDirectory() ? 'd' : 'f',
            realPath: fs.realpathSync(filePath),
          }
        : { exists: false };
    },
    getPackage: readPackage,
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- ResolutionContext requires it and the resolver reads it (metro-resolver 0.87.3)
    getPackageForModule: modulePath => {
      const rootPath = packageRootOf(modulePath);
      return {
        packageJson: readPackage(path.join(rootPath, 'package.json')),
        rootPath,
        packageRelativePath: path.relative(rootPath, modulePath),
      };
    },
    isESMImport,
    mainFields: resolver.resolverMainFields,
    nodeModulesPaths: [],
    originModulePath: path.join(ROOT, 'index.js'),
    preferNativePlatform: true,
    redirectModulePath: modulePath => modulePath,
    resolveAsset: () => null,
    resolveHasteModule: () => null,
    resolveHastePackage: () => null,
    resolveRequest,
    sourceExts: resolver.sourceExts,
    unstable_applyBrowserSpecAfterExports: false,
    unstable_conditionNames: resolver.unstable_conditionNames,
    unstable_conditionsByPlatform: resolver.unstable_conditionsByPlatform,
    unstable_enablePackageExports: resolver.unstable_enablePackageExports,
    unstable_incrementalResolution: false,
    unstable_logWarning: () => {},
    unstable_resolveExportsFromPackageRoot: false,
  };
}

function filePathOf(
  specifier: string,
  isESMImport: boolean,
  resolveRequest: CustomResolver | null,
): string {
  const resolution = resolve(
    contextFor(isESMImport, resolveRequest),
    specifier,
    'android',
  );
  if (resolution.type !== 'sourceFile') {
    throw new Error(`${specifier} resolved to ${resolution.type}`);
  }
  return resolution.filePath;
}

// A package root and a subpath, as `@apollo/persisted-query-lists` requires it.
const SPECIFIERS = [...SINGLE_BUILD_PACKAGES, '@apollo/client/core'];

describe.each(SPECIFIERS)('Metro resolving %s', specifier => {
  it('gives a require() and an import different builds', () => {
    expect(filePathOf(specifier, false, null)).not.toBe(
      filePathOf(specifier, true, null),
    );
  });

  it('gives a require() the import build through resolveSingleBuild', () => {
    expect(filePathOf(specifier, false, resolveSingleBuild)).toBe(
      filePathOf(specifier, true, null),
    );
  });
});
