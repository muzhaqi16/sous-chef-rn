// Metro resolves a dual package's `require()` to its `require` build and an
// `import` to its `import` build, so a package reached both ways is bundled
// twice. graphql-js and Apollo break across two copies, so every request for
// these takes the `import` build. Probe:
// __tests__/architecture/singleBuildPackages.library.test.ts
const SINGLE_BUILD_PACKAGES = ['graphql', '@apollo/client'];

const isSingleBuild = moduleName =>
  SINGLE_BUILD_PACKAGES.some(
    name => moduleName === name || moduleName.startsWith(`${name}/`),
  );

/** Metro `resolver.resolveRequest`. */
function resolveSingleBuild(context, moduleName, platform) {
  return context.resolveRequest(
    isSingleBuild(moduleName) ? { ...context, isESMImport: true } : context,
    moduleName,
    platform,
  );
}

module.exports = { SINGLE_BUILD_PACKAGES, resolveSingleBuild };
