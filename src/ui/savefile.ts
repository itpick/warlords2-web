// Exporting and importing the save as a device file (plan ask 5, 10 Oct 2026): the File menu's
// Export Save File serialises the current game (Files.exportText, encodeSave) and hands the
// JSON to the platform — the Web Share API with a File where it takes files (the iOS / Android
// share sheet), else an anchor download named <name>.w2save. Import Save File reads a
// .w2save back through Files.importText (no store slot; the save slots are untouched).
// The DOM bits are injectable: the unit tests drive everything through the deps.

export type SaveFileDeps = {
  /** The save document (encodeSave of the current state). */
  exportText: () => string;
  /** Loads a .w2save document (with no store slot). */
  importText: (text: string) => Promise<void>;
  /** The current save slot's name, for the file name (<name>.w2save; 'game' without one). */
  saveName: () => string | null;
  /** navigator.canShare, overridden in tests. */
  canShareFiles?: (file: File) => boolean;
  /** navigator.share, overridden in tests. */
  share?: (data: ShareData) => Promise<void>;
  /** The anchor download, overridden in tests. */
  download?: (blob: Blob, name: string) => void;
};

const MEDIA_TYPE = 'application/json';

/** The exported file's name: the slot's name, made file-name safe, or 'game'. */
export function saveFileName(name: string | null): string {
  const base = (name ?? 'game').trim().replace(/[^\w.-]+/g, '_').replace(/^\.+/, '_');
  return `${base.length ? base : 'game'}.w2save`;
}

/** The exported save as a File (the share sheet and the tests both want it). */
export function saveFile(text: string, name: string | null): File {
  return new File([text], saveFileName(name), { type: MEDIA_TYPE });
}

/** The Web Share API takes files only where navigator.canShare says so (iOS 15+, Android);
 *  a plain share({ text }) is not a file save, so without files it falls to the download. */
function sharesFiles(d: SaveFileDeps, file: File): boolean {
  if (d.canShareFiles) return d.canShareFiles(file);
  const n = navigator as Navigator & { canShare?: (data?: ShareData) => boolean };
  try {
    return typeof n.share === 'function' && typeof n.canShare === 'function' && n.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** Export the current game: the share sheet where files are sharable, else the download. */
export async function exportSaveFile(d: SaveFileDeps): Promise<void> {
  const file = saveFile(d.exportText(), d.saveName());
  if (sharesFiles(d, file)) {
    try {
      await (d.share ?? ((data: ShareData) => navigator.share(data)))({ files: [file] });
      return;
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;   // the user closed the sheet
      // a failed share (quota, permission) still falls through to the download
    }
  }
  (d.download ?? ((blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }))(new Blob([d.exportText()], { type: MEDIA_TYPE }), file.name);
}
