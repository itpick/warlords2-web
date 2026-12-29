// A page left open (or a home screen app resumed) keeps running its old build: compare the build
// this page runs with the one the site serves now, and offer a reload.

/** The build a page loads: its hashed bundle (null for a dev page). */
export const bundleOf = (html: string): string | null => /src="([^"]*\/bundle\/[^"]+\.js)"/.exec(html)?.[1] ?? null;

import { versionOf } from './version';

type Fetch = (url: string, init?: RequestInit) => Promise<{ ok: boolean; text(): Promise<string> }>;

/** The site serves another build than `mine`: its version, or '' if it names none. Null when
 *  it is the same, offline or an odd answer. */
export async function newerBuild(mine: string, get: Fetch = fetch): Promise<string | null> {
  try {
    const r = await get('/', { cache: 'no-store' });
    if (!r.ok) return null;
    const html = await r.text(), theirs = bundleOf(html);
    return theirs !== null && theirs !== mine ? versionOf(html) ?? '' : null;
  } catch {
    return null;
  }
}

/** How often an open page asks; it also asks on coming back to the front. */
export const CHECK_MS = 5 * 60 * 1000;

/** Shows the bar once a newer build is served. `beforeReload` keeps the game and says whether it did. */
export function watchForUpdate(beforeReload: () => Promise<boolean>): void {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/bundle/"]')?.getAttribute('src');
  if (!mine) return;
  let shown = false;
  const check = async () => {
    if (shown || document.hidden) return;
    const newer = await newerBuild(mine);
    if (newer === null || shown) return;
    shown = true;
    const bar = document.createElement('div');
    bar.id = 'update';
    const text = document.createElement('span');
    text.textContent = newer ? `Version ${newer} is available.` : 'A newer version of the game is available.';
    const reload = document.createElement('button'), later = document.createElement('button');
    reload.type = later.type = 'button';
    reload.textContent = 'Reload';
    later.textContent = 'Later';
    reload.addEventListener('click', () => {
      reload.disabled = true;
      void beforeReload().then(saved => {
        if (saved || window.confirm('This game could not be saved just now. Reload anyway?')) location.reload();
        else reload.disabled = false;
      });
    });
    // asked again at the next check
    later.addEventListener('click', () => { bar.remove(); shown = false; });
    bar.append(text, reload, later);
    document.body.appendChild(bar);
  };
  setInterval(() => void check(), CHECK_MS);
  document.addEventListener('visibilitychange', () => void check());
}
