import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectReleaseArtifacts, compareReleaseArtifacts } from './build-release-manifest.mjs';

describe('current release manifest', () => {
  it('detects changed, added and removed JSON including nested rule files; rebuild is stable', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'name-manifest-'));
    try {
      for (const dir of ['public/data/bazi', 'public/runtime', 'src/config', 'src/data/bazi']) await mkdir(path.join(root, dir), { recursive: true });
      for (const file of [
        'public/data/bazi/rules.json',
        'public/runtime/recommended-characters.json',
        'src/config/namingStyles.json',
        'src/data/bazi/rules.json',
        'src/config/version.ts',
        'pnpm-lock.yaml',
      ]) {
        await writeFile(path.join(root, file), '{}');
      }
      const original = await collectReleaseArtifacts(root);
      expect(await collectReleaseArtifacts(root)).toEqual(original);
      await writeFile(path.join(root, 'public/data/bazi/rules.json'), '{"newRule":true}');
      await writeFile(path.join(root, 'public/data/new.json'), '[]');
      const changed = await collectReleaseArtifacts(root);
      expect(compareReleaseArtifacts(original, changed)).toEqual(['public/data/bazi/rules.json', 'public/data/new.json']);
      expect(compareReleaseArtifacts(changed, original)).toEqual(['public/data/bazi/rules.json', 'public/data/new.json']);
    } finally {
      const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(root));
      if (!relative.startsWith('name-manifest-') || relative.includes(path.sep)) {
        throw new Error('Refusing cleanup outside the dedicated temporary test directory');
      }
      await rm(root, { recursive: true, force: true });
    }
  });
});
