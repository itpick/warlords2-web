// A page that is left open is told when the site has a newer build.
import { describe, expect, test } from 'vitest';
import { bundleOf, newerBuild } from '../../src/ui/update';

const page = (hash: string) => `<!doctype html><head><meta name="version" content="12-29-26-${hash}"><script type="module" crossorigin src="/bundle/index-${hash}.js"></script></head>`;

describe('update check', () => {
  test('reads the build from the page', () => {
    expect(bundleOf(page('Ab_c-1'))).toBe('/bundle/index-Ab_c-1.js');
    expect(bundleOf('<script type="module" src="/src/main.ts"></script>')).toBeNull();
  });
  test('only a different build counts; an error or a page without one does not', async () => {
    const serving = (body: string, ok = true) => async () => ({ ok, text: async () => body });
    const mine = bundleOf(page('old'))!;
    expect(await newerBuild(mine, serving(page('old')))).toBeNull();
    expect(await newerBuild(mine, serving(page('new')))).toBe('12-29-26-new');
    expect(await newerBuild(mine, serving(page('new'), false))).toBeNull();
    expect(await newerBuild(mine, serving('<html>oops</html>'))).toBeNull();
    expect(await newerBuild(mine, async () => { throw new Error('offline'); })).toBeNull();
  });
});
