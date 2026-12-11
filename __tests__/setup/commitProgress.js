'use strict';
/**
 * Shows a commit's related tests as each file finishes. lint-staged prints a
 * task's output only when the task ends, so `.husky/pre-commit` tails the
 * file COMMIT_PROGRESS_FILE names; with no such file this does nothing.
 */
const fs = require('node:fs');
const path = require('node:path');

class CommitProgress {
  constructor(globalConfig) {
    this.file = process.env.COMMIT_PROGRESS_FILE;
    this.rootDir = globalConfig.rootDir;
    this.done = 0;
    this.total = 0;
  }

  write(line) {
    if (this.file) fs.appendFileSync(this.file, `${line}\n`);
  }

  onRunStart(results) {
    this.total = results.numTotalTestSuites;
    this.write(
      `  jest: ${this.total} test ${
        this.total === 1 ? 'file' : 'files'
      } related to the staged files`,
    );
  }

  onTestResult(test, result) {
    this.done += 1;
    const failed = result.numFailingTests > 0 || Boolean(result.testExecError);
    const { start, end } = result.perfStats;
    const seconds = ((end - start) / 1000).toFixed(1);
    const file = path.relative(this.rootDir, test.path);
    this.write(
      `    ${failed ? 'FAIL' : 'PASS'} ${file} ${seconds} s (${this.done}/${
        this.total
      })`,
    );
  }
}

module.exports = CommitProgress;
