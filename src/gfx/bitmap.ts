export interface Bitmap { width: number; height: number; rgba: Uint8ClampedArray }
export type Rect = { left: number; top: number; right: number; bottom: number };
export const rect = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });
export const insetRect = (r: Rect, dx: number, dy: number): Rect => rect(r.left + dx, r.top + dy, r.right - dx, r.bottom - dy);
export const offsetRect = (r: Rect, dx: number, dy: number): Rect => rect(r.left + dx, r.top + dy, r.right + dx, r.bottom + dy);
