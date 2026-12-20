#!/usr/bin/env node
/**
 * Writes the units, categories, currencies and store chains a phone with no
 * account starts from, as the API's `REFERENCE` scope holds them. Read from
 * production, as each database gives its rows their own ids. The scope also
 * holds words product listings brought in, which serve only catalog products:
 * a unit is written where the app has a label for it, a category where the API
 * files it under a store department.
 *
 * Usage:  node scripts/generate-reference-snapshot.mjs [--url <graphql url>]
 *
 * The scope is read signed in: `SOUS_CHEF_TOKEN` in the environment, or
 * `SOUS_CHEF_EMAIL` and `SOUS_CHEF_PASSWORD`, whose session ends with the run.
 * Every request carries the app's API key, which a deployed API asks for:
 * `SOUS_CHEF_API_KEY`, else `API_KEY` from `.env.production`. None of them is
 * printed or written.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs, parseEnv } from 'node:util';
import { print, visit } from 'graphql';
import { format } from 'prettier';
import { loadDocuments } from './lib/graphqlDocuments.mjs';
import { fromRoot } from './lib/tooling.mjs';

const PRODUCTION = 'https://api.souschef.dev/graphql';
const REFERENCE_SCOPE = 'reference000000000000000000';
const OPERATION = 'ReferenceFeedSnapshot';
/** The least of each type a whole read holds: fewer is a read gone wrong. */
const EXPECTED = { Unit: 50, Category: 100, Currency: 5, StoreChain: 10 };

const { units: labels } = JSON.parse(
  readFileSync(fromRoot('src', 'i18n', 'locales', 'en.json'), 'utf8'),
);
const labelled = new Set(
  Object.keys(labels).map(key => key.replace(/_(one|other)$/, '')),
);
const isWritten = row => {
  switch (row.__typename) {
    case 'Unit':
      return labelled.has(row.symbol);
    case 'Category':
      return row.categoryType === 'GENERAL' && row.storeDepartment !== null;
    default:
      return row.__typename in EXPECTED;
  }
};
const OUT = fromRoot(
  'src',
  'features',
  'catalog',
  'offline',
  'shippedReferenceRows.json',
);

const { values } = parseArgs({
  options: { url: { type: 'string', default: PRODUCTION } },
});
const {
  SOUS_CHEF_TOKEN: givenToken,
  SOUS_CHEF_EMAIL: email,
  SOUS_CHEF_PASSWORD: password,
  SOUS_CHEF_API_KEY: givenApiKey,
} = process.env;
const productionEnv = fromRoot('.env.production');
const apiKey =
  givenApiKey ??
  (existsSync(productionEnv)
    ? parseEnv(readFileSync(productionEnv, 'utf8')).API_KEY
    : undefined);

const LOGIN = `mutation ReferenceSnapshotLogin($input: LoginInput!) {
  login(input: $input) {
    __typename
    ... on AuthPayload { session { accessToken refreshToken } }
    ... on Error { code }
  }
}`;

async function post(url, body, token) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'apollographql-client-name': 'reference-snapshot',
      ...(apiKey && { 'x-api-key': apiKey }),
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}

async function ask(query, variables, token) {
  const response = await post(values.url, { query, variables }, token);
  const { data, errors } = await response.json();
  if (errors?.length) {
    const [{ message, extensions }] = errors;
    throw new Error(`The API refused: ${extensions?.code ?? message}`);
  }
  return data;
}

async function signIn() {
  if (givenToken) return { accessToken: givenToken };
  if (!email || !password) {
    throw new Error(
      'Set SOUS_CHEF_TOKEN, or SOUS_CHEF_EMAIL and SOUS_CHEF_PASSWORD',
    );
  }
  const { login } = await ask(LOGIN, { input: { email, password } });
  if (!login.session) throw new Error(`Sign-in refused: ${login.code}`);
  return login.session;
}

/** The feed's own document, so each row holds what its table does. */
function snapshotDocument() {
  const { fragments, operations } = loadDocuments();
  const operation = operations.find(({ name }) => name === OPERATION);
  if (!operation) throw new Error(`No operation ${OPERATION}`);
  const spread = new Map();
  const collect = node =>
    visit(node, {
      FragmentSpread({ name }) {
        const fragment = fragments.get(name.value);
        if (!fragment || spread.has(name.value)) return;
        spread.set(name.value, fragment);
        collect(fragment);
      },
    });
  collect(operation.ast);
  return [operation.ast, ...spread.values()].map(print).join('\n');
}

async function readScope(token) {
  const query = snapshotDocument();
  const scopes = [{ kind: 'REFERENCE', id: REFERENCE_SCOPE }];
  const rows = [];
  let after = null;
  do {
    const { syncSnapshots: page } = await ask(
      query,
      { input: { scopes, after } },
      token,
    );
    const [scope] = page.scopes;
    if (scope?.status !== 'CURRENT') {
      throw new Error(`The scope is ${scope?.status ?? 'missing'}`);
    }
    rows.push(...scope.rows);
    after = page.hasMore ? page.endCursor : null;
  } while (after);
  return rows;
}

const session = await signIn();
let read;
try {
  read = await readScope(session.accessToken);
} finally {
  if (session.refreshToken) {
    await post(new URL('/revoke', values.url), {
      refreshToken: session.refreshToken,
    });
  }
}

const rows = read
  .filter(isWritten)
  .sort(
    (a, b) =>
      a.__typename.localeCompare(b.__typename) || a.id.localeCompare(b.id),
  );
for (const [typename, least] of Object.entries(EXPECTED)) {
  const count = rows.filter(row => row.__typename === typename).length;
  if (count < least) throw new Error(`Only ${count} ${typename} rows`);
  console.log(`${typename}: ${count}`);
}

const version = createHash('sha256')
  .update(JSON.stringify(rows))
  .digest('hex')
  .slice(0, 16);
writeFileSync(
  OUT,
  await format(JSON.stringify({ source: values.url, version, rows }), {
    parser: 'json',
  }),
);
console.log(`✓ wrote ${rows.length} rows, version ${version}`);
