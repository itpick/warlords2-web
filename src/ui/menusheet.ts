// The touch view's menus: the Mac menu bar's titles are a few px high on a phone, so the ⋯
// button opens the same menus full screen: a tile per menu; a tapped one expands into its items
// (the tiles become a row above them) and collapses when tapped again. Nothing scrolls: the
// buttons share out the screen.
import type { MenuDef } from '../data/assets';

export type SheetItem = { text: string; command: number; enabled: boolean };
export type SheetMenu = { title: string; enabled: boolean; items: SheetItem[] };
export type SheetSource = {
  saveName?: string | null;
  menuBar: { menuIds(): number[]; isEnabled(id: number): boolean; menu(id: number): MenuDef };
  commandEnabled(command: number): boolean;
};

/** Every menu that has commands, as it is now, separators left out. */
export function sheetMenus(src: SheetSource): SheetMenu[] {
  return src.menuBar.menuIds().map(id => {
    const m = src.menuBar.menu(id), on = src.menuBar.isEnabled(id);
    const items = m.items.flatMap(it => it.command === undefined ? [] : [{ text: it.text, command: it.command, enabled: on && src.commandEnabled(it.command) }]);
    return { title: m.title, enabled: items.some(it => it.enabled), items };
  }).filter(m => m.items.length > 0);
}

/** Opens the sheet. `extra` is the page's own tab: speed, zoom and screen settings. */
export function openMenuSheet(src: SheetSource & { command(c: number): void }, rotated: boolean, extra: { text: string; on?: boolean; run(): void }[]): void {
  const sheet = document.createElement('div');
  sheet.id = 'menus';
  if (rotated) sheet.classList.add('rotated');
  const tabs = document.createElement('nav'), grid = document.createElement('div');
  const button = (text: string, run: () => void, enabled = true) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.disabled = !enabled;
    b.addEventListener('click', run);
    return b;
  };
  const choose = (run: () => void) => () => { sheet.remove(); run(); };
  const menus = [
    ...sheetMenus(src).map(m => ({ title: m.title, enabled: m.enabled, buttons: () => m.items.map(it => button(it.text, choose(() => src.command(it.command)), it.enabled)) })),
    {
      title: 'Settings', enabled: true, buttons: () => extra.map(e => {
        const b = button(e.text, choose(e.run));
        if (e.on) b.className = 'on';
        return b;
      }),
    },
  ];
  /** The expanded menu; '' = collapsed to the tiles. */
  let open = '';
  const show = (title: string) => {
    open = title;
    sheet.classList.toggle('expanded', title !== '');
    for (const t of Array.from(tabs.children)) t.setAttribute('aria-pressed', String(t.textContent === title));
    const items = menus.find(m => m.title === title)?.buttons() ?? [];
    // near-square cells: more columns on the sheet's long side
    const wide = sheet.clientWidth || window.innerWidth, high = sheet.clientHeight || window.innerHeight;
    grid.style.gridTemplateColumns = `repeat(${Math.max(1, Math.min(items.length, Math.ceil(Math.sqrt(items.length * wide / high / 2))))}, minmax(0, 1fr))`;
    grid.replaceChildren(...items);
  };
  for (const m of menus) {
    const t = button(m.title, () => show(open === m.title ? '' : m.title));
    if (!m.enabled) t.className = 'idle';   // still opens, to see what it holds
    tabs.append(t);
  }
  const close = button('✕', () => sheet.remove());
  close.className = 'close';
  close.ariaLabel = 'Close';
  const head = document.createElement('header');
  head.append(tabs, close);
  const name = document.createElement('p');
  name.textContent = src.saveName ?? 'untitled';
  sheet.append(name, head, grid);
  document.body.append(sheet);
  show('');
}
