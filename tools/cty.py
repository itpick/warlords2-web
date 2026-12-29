"""CTY 10000 (city descriptions) -> assets/data/cty.json (tools/convert.py game_data's
companion: one-time, run after convert.py).

main.c LoadCityNames reads CTY 10000 of each scenario file: '#NNN|' records; the name is the
first segment's text before " is " / ", " (at most 15, the remake's MAX_CITY_NAME - 1); the
description joins the |-separated segments keeping the breaks (the city window's Info pane
shows them verbatim, one per line); trailing space / separators trimmed. This tool dumps each
scenario's records keyed by its record number so the web can read them by city index."""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault('WL2_DECOMPILE', os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '..', 'warlords2-decompile'))
from tools.mac.rsrc import read_fork

GAME = os.path.join(os.environ['WL2_DECOMPILE'], 'Warlords II')


def slug(name: str) -> str:
    return re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')


def scenarios() -> list:
    """tools/convert.py's scan without its dotenv import: files with SCN + MAP 10000."""
    out = []
    for fn in os.listdir(GAME):
        p = os.path.join(GAME, fn)
        if fn.startswith('.') or os.path.isdir(p):
            continue
        r = read_fork(p)
        if ('SCN ', 10000) in r and ('MAP ', 10000) in r:
            out.append({'file': fn})
    out.sort(key=lambda x: x['file'].upper())
    return out


def parse_cty(data: bytes):
    out: dict[str, str] = {}
    p, sz = 0, len(data)
    while p < sz:
        while p < sz and data[p:p + 1] != b'#':
            p += 1
        if p >= sz:
            break
        p += 1
        start = p
        while p < sz and 0x30 <= data[p] <= 0x39:
            p += 1
        idx = int(data[start:p] or b'-1')
        if p < sz and data[p:p + 1] == b'|':
            p += 1
        line_start = p
        desc = bytearray()
        di = 0
        while p < sz and data[p:p + 1] not in (b'\r', b'\n'):
            if data[p:p + 1] == b'|':
                if di > 0:
                    desc.append(0x7c)          # keep the break: the Info pane shows it as a line
                di += 1
                p += 1
            else:
                desc.append(data[p])
                di += 1
                p += 1
        while di > 0 and desc[di - 1] in (0x20, 0x7c):
            di -= 1
        out[str(idx)] = desc[:di].decode('mac-roman')
        while p < sz and data[p:p + 1] != b'\n':
            p += 1
        p += 1
    return out


def main():
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for kind, name in (('CTY ', 'cty'), ('SPC ', 'spc')):     # city / ruin-and-temple descriptions
        recs = {}
        for sc in scenarios():
            r = read_fork(os.path.join(GAME, sc['file']))
            if (kind, 10000) in r:
                recs[sc['file']] = parse_cty(r[(kind, 10000)][1])
        json.dump(recs, open(os.path.join(here, 'assets', 'data', name + '.json'), 'w'), ensure_ascii=False, indent=1)
        print(name + '.json:', ', '.join(f'{k}={len(v)}' for k, v in recs.items()))


if __name__ == '__main__':
    main()
