// Kept rule test (security): docs/rules/README.md § Kept rule tests.
import { readFileSync } from 'fs';
import { join } from 'path';
import { BACKED_UP_STORAGE_ID } from '#native/storage/backedUpStore';

/**
 * Android's backup reads these rules, not the app, so nothing at runtime
 * notices a rule that names another file: a typo backs up nothing, and an
 * extra include sends the session or the replica to the cloud.
 */
const MAIN = join(__dirname, '..', 'android', 'app', 'src', 'main');

const read = (...parts: string[]) => readFileSync(join(MAIN, ...parts), 'utf8');

const includes = (xml: string) =>
  [...xml.matchAll(/<include\s+domain="([^"]+)"\s+path="([^"]+)"/g)].map(
    ([, domain, path]) => `${domain}:${path}`,
  );

const DISPLAY_FILE = [
  `file:mmkv/${BACKED_UP_STORAGE_ID}`,
  `file:mmkv/${BACKED_UP_STORAGE_ID}.crc`,
];

it('backs up the display store and nothing else on Android 12 and later', () => {
  const rules = read('res', 'xml', 'data_extraction_rules.xml');
  const [cloud = '', transfer = ''] = ['cloud-backup', 'device-transfer'].map(
    section =>
      new RegExp(`<${section}>([\\s\\S]*?)</${section}>`).exec(rules)?.[1],
  );

  expect(includes(cloud)).toEqual(DISPLAY_FILE);
  expect(includes(transfer)).toEqual(DISPLAY_FILE);
  expect(includes(rules)).toHaveLength(DISPLAY_FILE.length * 2);
});

it('backs up the display store and nothing else on Android 11 and earlier', () => {
  expect(includes(read('res', 'xml', 'full_backup_content.xml'))).toEqual(
    DISPLAY_FILE,
  );
});

it('hands Android both rule files', () => {
  const manifest = read('AndroidManifest.xml');

  expect(manifest).toContain(
    'android:dataExtractionRules="@xml/data_extraction_rules"',
  );
  expect(manifest).toContain(
    'android:fullBackupContent="@xml/full_backup_content"',
  );
});
