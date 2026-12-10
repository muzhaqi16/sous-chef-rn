import type { CodegenConfig } from '@graphql-codegen/cli';
import { execSync } from 'child_process';
import { existsSync } from 'fs';

// The schema the app is built against is one API build's: the installed
// `@muzhaqi16/api-schema`, whose `offline-classes.json` the offline-class gate
// reads. `API_URL` introspects a server instead, for an API change not yet published.
const PACKAGE_SCHEMA = 'node_modules/@muzhaqi16/api-schema/schema.graphql';
const API_URL = process.env.API_URL;

function isApiAvailable(url: string): boolean {
  try {
    execSync(
      `curl -sf -o /dev/null -m 3 -X POST -H "Content-Type: application/json" -d '{"query":"{__typename}"}' "${url}"`,
      { stdio: 'ignore' },
    );
    return true;
  } catch {
    return false;
  }
}

if (API_URL !== undefined && !isApiAvailable(API_URL)) {
  console.error(`✗ API_URL is set, but nothing answers at ${API_URL}`);
  process.exit(1);
}
if (API_URL === undefined && !existsSync(PACKAGE_SCHEMA)) {
  console.error(`✗ ${PACKAGE_SCHEMA} is missing: run npm ci`);
  process.exit(1);
}

console.log(`✓ Taking the schema from ${API_URL ?? PACKAGE_SCHEMA}`);

const config: CodegenConfig = {
  overwrite: true,
  schema: API_URL ?? PACKAGE_SCHEMA,
  // Root `config` reaches the URL loader's introspection query. graphql-js leaves
  // `isOneOf` out unless asked, and without `@oneOf` the generated `*RefInput`
  // types allow zero or two keys — both refused before any resolver runs. A
  // deprecated input field and `repeatable` are left out the same way.
  config: {
    oneOf: true,
    specifiedByUrl: true,
    inputValueDeprecation: true,
    directiveIsRepeatable: true,
  },
  generates: {
    'src/graphql/generated/schema.graphql': {
      plugins: ['schema-ast'],
      config: {
        includeDirectives: true,
        includeIntrospectionTypes: false,
      },
    },
  },
};

export default config;
