import { testTypedRule } from '#/test-utils/eslintRuleTester';

const PRELUDE = `
import type { ApolloClient, ErrorLike, NetworkStatus } from '@apollo/client';
import type { ReactNode } from 'react';
declare const read: { error?: ErrorLike; networkStatus: NetworkStatus };
declare const refetch: () => Promise<ApolloClient.QueryResult<{ id: string }>>;
`;

const code = (body: string) => `${PRELUDE}${body}\n`;

testTypedRule('hook-returns-no-library-type', {
  valid: [
    // Plain values and callbacks.
    code(
      'export const useThing = (): { failed: boolean; retry: () => Promise<{ error?: unknown }> } => ({ failed: !!read.error, retry: refetch });',
    ),
    // The app's own type of the same name.
    code(
      'interface ApolloError { message: string }\nexport const useThing = (): { error: ApolloError | null } => ({ error: null });',
    ),
    // Another library's type.
    code(
      'export const useThing = (): { icon: ReactNode } => ({ icon: null });',
    ),
    // Not a hook: the name decides.
    code('export const buildThing = () => ({ error: read.error });'),
    // Not exported, so no screen can reach it.
    code(
      'const useInternal = () => read;\nexport const useThing = () => useInternal().error?.message;',
    ),
  ],
  invalid: [
    // Inferred, as most hooks are.
    'export const useThing = () => ({ error: read.error });',
    'export function useThing() {\n  return { status: read.networkStatus };\n}',
    'export const useThing = (): ErrorLike | undefined => read.error;',
    // What a callback resolves to is handed back too.
    'export const useThing = () => ({ retry: async () => refetch() });',
    'export const useThing = (): { onFailed: (error: ErrorLike) => void } => ({ onFailed: () => {} });',
    'export const useThing = () => ({ reads: [read] });',
    // Two steps down, the type that holds it also met a step deeper before.
    'interface Held { error: ErrorLike }\nexport const useThing = (): { list: { held: Held } | null; held: Held } | null => null;',
  ].map(body => ({ code: code(body), errors: ['libraryType'] })),
});
