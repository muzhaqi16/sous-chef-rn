import type { CodegenConfig } from '@graphql-codegen/cli';
import { execSync } from 'child_process';
import { existsSync } from 'fs';

// The schema comes from the API at `API_URL` (the local API by default) when it
// answers, else from the installed `@muzhaqi16/api-schema`; CI always takes the
// package. Offline classes always come from the package, so a mutation only the
// local API has stays unclassed until the API publishes it. `.env`'s `API_URL`
// is the app's endpoint and is not read — docs/development.md § GraphQL codegen.
const PACKAGE_SCHEMA = 'node_modules/@muzhaqi16/api-schema/schema.graphql';
const LOCAL_API_URL = 'http://localhost:4000/graphql';

const inCi = !['', '0', 'false', undefined].includes(process.env.CI);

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

function chooseSchema(): string {
  if (inCi) return PACKAGE_SCHEMA;
  const url = process.env.API_URL ?? LOCAL_API_URL;
  if (isApiAvailable(url)) return url;
  console.warn(`⚠ Nothing answers at ${url}, so the installed package is used`);
  return PACKAGE_SCHEMA;
}

const schema = chooseSchema();
if (schema === PACKAGE_SCHEMA && !existsSync(PACKAGE_SCHEMA)) {
  console.error(`✗ ${PACKAGE_SCHEMA} is missing: run npm ci`);
  process.exit(1);
}

console.log(`✓ Taking the schema from ${schema}`);

const config: CodegenConfig = {
  overwrite: true,
  schema,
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
      plugins: ['./scripts/lib/clientSchemaPlugin.js'],
      config: {
        includeDirectives: true,
        includeIntrospectionTypes: false,
      },
    },
  },
};

export default config;
