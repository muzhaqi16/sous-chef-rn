import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import ts from 'typescript';

const ROOT = path.join(__dirname, '..', '..');

/** Starts the line that carries the results, so a module's own logging is passed over. */
const RESULTS = 'zoned-results:';

/** The app's import aliases, `#domain/*` → `./src/domain/*`, as tsconfig states them. */
function aliases(): Record<string, string> {
  const { config } = ts.readConfigFile(
    path.join(ROOT, 'tsconfig.json'),
    ts.sys.readFile,
  ) as { config: { compilerOptions: { paths: Record<string, string[]> } } };
  return Object.fromEntries(
    Object.entries(config.compilerOptions.paths).flatMap(([alias, [target]]) =>
      target ? [[alias, path.join(ROOT, target)]] : [],
    ),
  );
}

/**
 * Loads a source module as the app imports it: an alias, or a relative path
 * with no extension, resolves to its `.ts` or `index.ts`. Node strips the
 * types itself and compiles nothing, so no enum, namespace or JSX loads.
 */
const resolveHook = (paths: Record<string, string>) => `
  import { registerHooks } from 'node:module';
  import { existsSync, statSync } from 'node:fs';
  import * as path from 'node:path';
  import { fileURLToPath, pathToFileURL } from 'node:url';
  const paths = ${JSON.stringify(paths)};
  const aliased = specifier => {
    for (const [alias, target] of Object.entries(paths)) {
      if (alias.endsWith('/*') && specifier.startsWith(alias.slice(0, -1))) {
        return path.join(target.slice(0, -1), specifier.slice(alias.length - 1));
      }
      if (alias === specifier) return target;
    }
    return null;
  };
  const source = base =>
    [base, base + '.ts', path.join(base, 'index.ts')].find(
      file => existsSync(file) && statSync(file).isFile(),
    );
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const base =
        aliased(specifier) ??
        (specifier.startsWith('.') && context.parentURL?.startsWith('file:')
          ? path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
          : null);
      const file = base && source(base);
      return nextResolve(file ? pathToFileURL(file).href : specifier, context);
    },
  });
`;

/**
 * The real modules at `files`, run under a named time zone. Jest's sandboxed
 * `process.env` never reaches the zone the runtime reads, so they run in a
 * Node process, which follows `process.env.TZ` as it changes; one process
 * serves every zone. Declare each case while the suite is collected
 * (`inZone`), call `run` in a `beforeAll`, and read each result in its test.
 */
export function zonedModules(files: readonly string[]) {
  const cases: { timeZone: string; body: string }[] = [];
  let results: unknown[] = [];
  return {
    /**
     * `body` is the source of a function taking every module's exports, merged;
     * this returns a reader of its JSON-able result.
     */
    inZone<T>(timeZone: string, body: string): () => T {
      const index = cases.push({ timeZone, body }) - 1;
      return () => results[index] as T;
    },
    run(): void {
      const imports = files.map(
        file => `...(await import(${JSON.stringify(file)}))`,
      );
      const read = cases.map(
        ({ timeZone, body }) => `[${JSON.stringify(timeZone)}, ${body}]`,
      );
      const script = `${resolveHook(aliases())}
        const modules = { ${imports.join(', ')} };
        const results = [${read.join(',')}].map(([timeZone, read]) => {
          process.env.TZ = timeZone;
          return read(modules);
        });
        console.log(${JSON.stringify(RESULTS)} + JSON.stringify(results));`;
      const ran = spawnSync(
        process.execPath,
        ['--no-warnings', '--input-type=module', '-e', script],
        { cwd: ROOT, encoding: 'utf8' },
      );
      if (ran.status !== 0) {
        throw new Error(`The zoned run failed: ${ran.stderr.slice(-2000)}`);
      }
      const line = ran.stdout
        .split('\n')
        .find(printed => printed.startsWith(RESULTS));
      if (!line) {
        throw new Error(`The zoned run printed no results: ${ran.stdout}`);
      }
      results = JSON.parse(line.slice(RESULTS.length)) as unknown[];
    },
  };
}
