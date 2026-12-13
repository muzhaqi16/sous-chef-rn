// Kept rule test (release): docs/rules/README.md § Kept rule tests.
import { readFileSync } from 'fs';
import path from 'path';
import { runInNewContext } from 'vm';

/**
 * Only main reaches Play, and Play access stays off the build runners. Each
 * job's condition runs here as an expression, as `releaseIsHeldToProduction`
 * runs the release check's.
 */

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts: string[]): string =>
  readFileSync(path.join(ROOT, ...parts), 'utf8');

const build = read('.github', 'workflows', 'build-android.yml');
const promote = read('.github', 'workflows', 'promote-android.yml');
const fastfile = read('fastlane', 'Fastfile');

/** A job key at two spaces, a trailing comment allowed. */
const JOB_KEY = (name: string) =>
  new RegExp(`^ {2}${name}:[ \\t]*(?:#.*)?$`, 'm');

/** One job's text: from its key to the next job's, whatever that key carries. */
const jobOf = (workflow: string, name: string): string => {
  const [, rest = ''] = workflow.split(JOB_KEY(name));
  const [job = ''] = rest.split(JOB_KEY('[a-zA-Z0-9_-]+'));
  return job;
};

const lineIf = (job: string): string => {
  const [, condition = ''] = /^ {4}if: (.+)$/m.exec(job) ?? [];
  return condition;
};

interface Run {
  event: 'push' | 'workflow_dispatch';
  ref: string;
  buildType?: string;
  environment?: string;
}

/** GitHub's expression over these operands reads the same as JavaScript. */
const evaluate = (
  expression: string,
  { event, ref, buildType, environment }: Run,
): unknown =>
  runInNewContext(expression, {
    github: { event_name: event, ref, run_id: '42' },
    inputs: { build_type: buildType, environment },
  });

/** Any version: what reads a tag judges its shape, never its number. */
const VERSION = '1.2.3';

const MAIN = 'refs/heads/main';

describe('the workflow reader', () => {
  it('keeps each job to its own text, comments and all', () => {
    const planted = [
      'jobs:',
      '  upload: # waits on nothing',
      '    runs-on: ubuntu-latest',
      '  version-code: # asks Play',
      "    if: github.ref == 'refs/heads/main'",
      '',
    ].join('\n');

    expect(jobOf(planted, 'upload')).not.toContain('refs/heads/main');
    expect(lineIf(jobOf(planted, 'version-code'))).toBe(
      "github.ref == 'refs/heads/main'",
    );
  });
});

describe('a version code is asked of Play', () => {
  const condition = lineIf(jobOf(build, 'version-code'));

  it.each<[string, Run, boolean]>([
    ['a merge to main', { event: 'push', ref: MAIN }, true],
    [
      'a prod Play dispatch on main',
      {
        event: 'workflow_dispatch',
        ref: MAIN,
        buildType: 'playstore',
        environment: 'prod',
      },
      true,
    ],
    [
      'a dev Play dispatch on main',
      {
        event: 'workflow_dispatch',
        ref: MAIN,
        buildType: 'playstore',
        environment: 'dev',
      },
      false,
    ],
    [
      'an APK dispatch on main',
      {
        event: 'workflow_dispatch',
        ref: MAIN,
        buildType: 'apk',
        environment: 'prod',
      },
      false,
    ],
    [
      'a Play dispatch on a feature branch',
      {
        event: 'workflow_dispatch',
        ref: 'refs/heads/feature',
        buildType: 'playstore',
        environment: 'prod',
      },
      false,
    ],
    ['a prod tag', { event: 'push', ref: `refs/tags/prod-v${VERSION}` }, false],
  ])('for %s: %s', (_, run, asks) => {
    expect(evaluate(condition, run)).toBe(asks);
  });

  it('and those runs, alone, go one at a time', () => {
    const [, group = ''] =
      /^ {2}group: \$\{\{ (.+) \}\}$/m.exec(build.split(/^jobs:$/m)[0] ?? '') ??
      [];

    expect(evaluate(group, { event: 'push', ref: MAIN })).toBe('play-main');
    expect(
      evaluate(group, { event: 'push', ref: `refs/tags/dev-v${VERSION}` }),
    ).toBe('42');
    expect(build).toMatch(/^ {2}cancel-in-progress: false$/m);
  });
});

describe('a store tag pushed by hand', () => {
  const [, push = ''] = /^on:\n {2}push:\n([\s\S]*?)^ {2}\S/m.exec(build) ?? [];
  const tagGlobs = [...push.matchAll(/^ {6}- '([^']+)'$/gm)].map(
    ([, glob = '']) => glob,
  );
  const starts = (glob: string, tag: string): boolean =>
    new RegExp(`^${glob.replace(/\*/g, '.*')}$`).test(tag);

  it('is read from the push trigger', () => {
    expect(tagGlobs).toContain('prod-v*');
  });

  it('starts no build: only a promotion writes it', () => {
    expect(
      tagGlobs.filter(glob => starts(glob, `playstore-v${VERSION}`)),
    ).toEqual([]);
  });
});

describe('an upload', () => {
  const job = jobOf(build, 'upload-internal');

  it('waits on a version code from Play, so only main uploads', () => {
    expect(job).toContain("needs.version-code.result == 'success'");
  });
});

describe('a promotion', () => {
  it.each([
    [MAIN, true],
    ['refs/heads/feature', false],
    [`refs/tags/playstore-v${VERSION}`, false],
  ])('dispatched on %s runs: %s', (ref, runs) => {
    expect(
      evaluate(lineIf(jobOf(promote, 'promote')), {
        event: 'workflow_dispatch',
        ref,
      }),
    ).toBe(runs);
  });

  it('waits for the release owner', () => {
    expect(jobOf(promote, 'promote')).toMatch(
      /^ {4}environment: play-production$/m,
    );
  });
});

describe('Play access', () => {
  it.each(['build-self-hosted', 'build-github-hosted'])(
    'never reaches %s',
    name => {
      const job = jobOf(build, name);

      expect(job).not.toContain('setup-fastlane');
      expect(job).not.toContain('id-token');
    },
  );

  it('is granted to no workflow as a whole', () => {
    for (const workflow of [build, promote]) {
      expect(workflow.split(/^jobs:$/m)[0]).not.toContain('id-token');
    }
  });

  it('is asked for only by the jobs that talk to Play', () => {
    const asking = [...`${build}\n${promote}`.matchAll(/^ {2}([a-z-]+):$/gm)]
      .map(([, name = '']) => name)
      .filter(name =>
        jobOf(build, name).concat(jobOf(promote, name)).includes('id-token'),
      );

    expect(asking.sort()).toEqual([
      'promote',
      'upload-internal',
      'version-code',
    ]);
  });
});

describe('every call that writes to Play', () => {
  const calls = fastfile.split('upload_to_play_store(').slice(1);

  it('is found', () => {
    expect(calls).toHaveLength(2);
  });

  it.each(calls.map(call => [call.slice(0, call.indexOf('\n    )'))]))(
    'never writes listing text and never hides a refusal',
    call => {
      expect(call).toContain('skip_upload_metadata: true');
      expect(call).toContain('skip_upload_images: true');
      expect(call).toContain('skip_upload_screenshots: true');
      expect(call).toContain('rescue_changes_not_sent_for_review: false');
    },
  );
});
