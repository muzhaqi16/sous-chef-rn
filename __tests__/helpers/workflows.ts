import { readFileSync } from 'fs';
import path from 'path';
import { runInNewContext } from 'vm';

const ROOT = path.join(__dirname, '..', '..');

export const readRepoFile = (...parts: string[]): string =>
  readFileSync(path.join(ROOT, ...parts), 'utf8');

/** A job key at two spaces, a trailing comment allowed. */
const jobKey = (name: string) =>
  new RegExp(`^ {2}${name}:[ \\t]*(?:#.*)?$`, 'm');

/** One job's text: from its key to the next job's. */
export const jobOf = (workflow: string, name: string): string => {
  const [, rest = ''] = workflow.split(jobKey(name));
  const [job = ''] = rest.split(jobKey('[a-zA-Z0-9_-]+'));
  return job;
};

/** A job's `if:`, written on its line or as a `|` block. */
export const conditionOf = (job: string): string => {
  const [, line] = /^ {4}if: ([^|\n].*)$/m.exec(job) ?? [];
  if (line) return line;
  const [, block = ''] = job.split(/^ {4}if: \|\n/m);
  const [condition = ''] = block.split(/^ {4}\S/m);
  return condition;
};

/**
 * GitHub's expression over these operands reads the same as JavaScript. A
 * hyphenated name (`needs.version-code`) does not, so it is matched as text.
 */
export const evaluate = (
  expression: string,
  context: Record<string, unknown>,
): unknown =>
  runInNewContext(expression, {
    startsWith: (text: string, prefix: string) => text.startsWith(prefix),
    ...context,
  });
