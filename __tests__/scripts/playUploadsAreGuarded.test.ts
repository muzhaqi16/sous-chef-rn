// Kept rule test (release): docs/rules/README.md § Kept rule tests.
import {
  conditionOf,
  evaluate,
  jobOf,
  readRepoFile,
} from '#/test-utils/workflows';

/**
 * What reaches Play that no repository setting holds. The `play-internal`
 * environment admits main and the store tags; which run on main asks Play for
 * a version code, that an upload waits on it, that those runs queue, and what
 * each Fastlane call writes are read here.
 */

const build = readRepoFile('.github', 'workflows', 'build-android.yml');
const fastfile = readRepoFile('fastlane', 'Fastfile');

const MAIN = 'refs/heads/main';

/** Any version: what reads a tag judges its shape, never its number. */
const VERSION = '1.2.3';

interface Run {
  event: 'push' | 'workflow_dispatch';
  ref: string;
  buildType?: string;
  environment?: string;
}

const contextOf = ({ event, ref, buildType, environment }: Run) => ({
  github: { event_name: event, ref, run_id: '42' },
  inputs: { build_type: buildType, environment },
});

const PROD_PLAY_ON_MAIN: Run = {
  event: 'workflow_dispatch',
  ref: MAIN,
  buildType: 'playstore',
  environment: 'prod',
};

describe('a version code is asked of Play', () => {
  const condition = conditionOf(jobOf(build, 'version-code'));

  it.each<[string, Run, boolean]>([
    ['a merge to main', { event: 'push', ref: MAIN }, true],
    ['a prod Play dispatch on main', PROD_PLAY_ON_MAIN, true],
    [
      'a dev Play dispatch on main',
      { ...PROD_PLAY_ON_MAIN, environment: 'dev' },
      false,
    ],
    [
      'an APK dispatch on main',
      { ...PROD_PLAY_ON_MAIN, buildType: 'apk' },
      false,
    ],
    [
      'a Play dispatch on a feature branch',
      { ...PROD_PLAY_ON_MAIN, ref: 'refs/heads/feature' },
      false,
    ],
    ['a prod tag', { event: 'push', ref: `refs/tags/prod-v${VERSION}` }, false],
  ])('for %s: %s', (_run, run, asks) => {
    expect(evaluate(condition, contextOf(run))).toBe(asks);
  });

  it('by those runs one at a time, every other run in a group of its own', () => {
    const [header = ''] = build.split(/^jobs:$/m);
    const [, group = ''] = /^ {2}group: \$\{\{ (.+) \}\}$/m.exec(header) ?? [];

    expect(evaluate(group, contextOf({ event: 'push', ref: MAIN }))).toBe(
      'play-main',
    );
    expect(evaluate(group, contextOf(PROD_PLAY_ON_MAIN))).toBe('play-main');
    expect(
      evaluate(
        group,
        contextOf({ event: 'push', ref: `refs/tags/dev-v${VERSION}` }),
      ),
    ).toBe('42');
    expect(header).toMatch(/^ {2}cancel-in-progress: false$/m);
  });
});

it('an upload waits on the version code, so only those runs upload', () => {
  const job = jobOf(build, 'upload-internal');

  expect(job).toMatch(/^ {4}needs: \[[^\]\n]*\bversion-code\b[^\]\n]*\]$/m);
  expect(conditionOf(job)).toContain("needs.version-code.result == 'success'");
});

describe('every Fastlane call that writes to Play', () => {
  const calls = fastfile
    .split('upload_to_play_store(')
    .slice(1)
    .map(call => call.slice(0, call.search(/^\s*\)$/m)));

  it('is read', () => {
    expect(calls).toHaveLength(2);
  });

  it.each(calls.map(call => [call]))(
    'never writes listing text and never hides a refusal (call %#)',
    call => {
      expect(call).toContain('skip_upload_metadata: true');
      expect(call).toContain('skip_upload_images: true');
      expect(call).toContain('skip_upload_screenshots: true');
      expect(call).toContain('rescue_changes_not_sent_for_review: false');
    },
  );
});
