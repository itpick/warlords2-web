"""Lift a rect of an original screenshot into a TS table of pltt 1000 indices.
usage: liftart.py SHOT.png NAME left top right bottom [--key R,G,B]
Each screen colour is mapped back through the display gamma (0.69) to the nearest pltt 1000
entry; pixels equal to --key (the background around the art) become -1 (not drawn)."""
import json, os, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
pal = json.load(open(os.path.join(ROOT, 'assets', 'data', 'pltt1000.json')))
g = lambda v: round(255 * (v / 255) ** 0.69)
shown = [tuple(g(c) for c in e) for e in pal]
def nearest(rgb):
    return min(range(256), key=lambda i: sum((a - b) ** 2 for a, b in zip(shown[i], rgb)))
def main():
    shot, name, l, t, r, b = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:7])
    key = tuple(map(int, sys.argv[8].split(','))) if len(sys.argv) > 8 and sys.argv[7] == '--key' else None
    im = Image.open(shot).convert('RGB')
    rows = [[-1 if key and im.getpixel((x, y)) == key else nearest(im.getpixel((x, y))) for x in range(l, r)] for y in range(t, b)]
    print(f'/** Lifted from {os.path.basename(shot)} ({l},{t})-({r},{b}) by tools/liftart.py. */')
    print(f'export const {name}: number[][] = {json.dumps(rows)};')
if __name__ == '__main__':
    main()
