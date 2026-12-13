import * as fs from 'node:fs';
import * as path from 'node:path';

const { isProductionFile, layerOf } =
  require('../../scripts/lib/layers.js') as {
    isProductionFile: (file: string) => boolean;
    layerOf: (file: string) => 'core' | 'mobile';
  };

export const ROOT = path.join(__dirname, '..', '..');

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

/** Every production core file, repo-relative. */
export const coreModules = filesUnder(path.join(ROOT, 'src'))
  .map(file => path.relative(ROOT, file).split(path.sep).join('/'))
  .filter(isProductionFile)
  .filter(file => /\.tsx?$/.test(file) && !file.endsWith('.d.ts'))
  .filter(file => layerOf(file) === 'core');
