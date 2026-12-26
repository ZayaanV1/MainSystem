import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The desktop downloads are named in three places that never import each other:
 * the welcome page, the workflow that builds them and the script that publishes
 * them. A name changed in one of them is a dead download button.
 */

const read = (path: string) => readFileSync(path, 'utf8');

const links = [
  ...read('src/routes/SignIn.tsx').matchAll(
    /https:\/\/github\.com\/([\w-]+\/[\w-]+)\/releases\/download\/([\w-]+)\/([\w.-]+)/g,
  ),
].map(([, repo, tag, file]) => ({ repo, tag, file }));

const script = read('scripts/publish-desktop.sh');
const workflow = read('.github/workflows/desktop.yml');

describe('desktop downloads', () => {
  it('offers one file for Mac and one for Windows', () => {
    expect(links.map((link) => link.file.split('.').pop())).toEqual(['dmg', 'msi']);
  });

  it('links to the release the publish script fills', () => {
    for (const link of links) {
      expect(script).toContain(`PUBLIC="${link.repo}"`);
      expect(script).toContain(`TAG="${link.tag}"`);
    }
  });

  it('uses the names the workflow builds and the script copies', () => {
    const built = [...workflow.matchAll(/asset: (\S+)/g)].map(([, file]) => file);
    const copied = script.match(/FILES=\(([^)]*)\)/)?.[1].split(' ');
    const linked = links.map((link) => link.file);
    expect(built).toEqual(linked);
    expect(copied).toEqual(linked);
  });
});
