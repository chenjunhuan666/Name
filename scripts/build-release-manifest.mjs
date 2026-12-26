import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = 'docs/releases/v3-artifact-manifest.json';
const extraPaths = [
  'pnpm-lock.yaml',
  'public/runtime/recommended-characters.json',
  'src/config/namingStyles.json',
  'src/config/version.ts',
  'src/data/bazi/rules.json',
];

export async function collectReleaseArtifacts(base) {
  async function walk(relative) {
    const entries = await readdir(path.join(base, relative), { withFileTypes: true });
    const paths = await Promise.all(entries.map((entry) => {
      const next = `${relative}/${entry.name}`;
      return entry.isDirectory() ? walk(next) : entry.name.endsWith('.json') ? [next] : [];
    }));
    return paths.flat();
  }
  const paths = [...await walk('public/data'), ...extraPaths].sort();
  return Promise.all(paths.map(async (relative) => {
    const bytes = await readFile(path.join(base, relative));
    return { path: relative, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  }));
}

export function compareReleaseArtifacts(expected, actual) {
  const before = new Map(expected.map((entry) => [entry.path, entry]));
  const after = new Map(actual.map((entry) => [entry.path, entry]));
  return [...new Set([...before.keys(), ...after.keys()])].sort().filter((file) =>
    before.get(file)?.sha256 !== after.get(file)?.sha256 ||
    before.get(file)?.bytes !== after.get(file)?.bytes);
}

async function main() {
  const artifacts = await collectReleaseArtifacts(root);
  const versionsText = await readFile(path.join(root, 'src/config/version.ts'), 'utf8');
  const versions = Object.fromEntries([...versionsText.matchAll(/export const (\w+) = (?:'([^']+)'|(\d+));/g)]
    .map(([, key, value, number]) => [key, value ?? Number(number)]));
  if (process.argv.includes('--check')) {
    const existing = JSON.parse(await readFile(path.join(root, output), 'utf8'));
    const changed = compareReleaseArtifacts(existing.artifacts, artifacts);
    if (existing.schemaVersion !== 1 || existing.artifactCount !== artifacts.length ||
        JSON.stringify(existing.versions) !== JSON.stringify(versions) || changed.length) {
      throw new Error(`Current release manifest drift: ${changed.join(', ') || 'schema/count/versions'}`);
    }
    console.log(`Current V3 manifest verified: ${artifacts.length} artifacts (all published data JSON included).`);
    return;
  }
  const manifest = {
    schemaVersion: 1,
    sourceCommitAtGeneration: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    provenance: 'Commit identifies the checkout base, not a claim that working-tree changes are committed. Artifact hashes identify the release data. Check does not require HEAD equality.',
    versions,
    artifactCount: artifacts.length,
    artifacts,
  };
  await writeFile(path.join(root, output), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`Current V3 manifest written: ${artifacts.length} artifacts.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
