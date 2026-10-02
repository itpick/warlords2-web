"""Mac resource fork reader."""
import os, struct

def parse_fork(d: bytes) -> dict:
    """Mac resource fork bytes -> {(type, id): (name, data)}."""
    if len(d) < 16:
        return {}
    doff, moff, _dlen, mlen = struct.unpack('>IIII', d[:16])
    m = d[moff:moff + mlen]
    tl_off, nl_off = struct.unpack('>HH', m[24:28])
    tl = m[tl_off:]
    out = {}
    for i in range(struct.unpack('>H', tl[:2])[0] + 1):
        t, cnt, ref = struct.unpack('>4sHH', tl[2 + i * 8:10 + i * 8])
        for j in range(cnt + 1):
            rid, no, ao = struct.unpack('>hHI', tl[ref + j * 12:ref + j * 12 + 8])
            off = doff + (ao & 0xFFFFFF)
            ln = struct.unpack('>I', d[off:off + 4])[0]
            name = '' if no == 0xFFFF else m[nl_off + no + 1:nl_off + no + 1 + m[nl_off + no]].decode('mac_roman')
            out[(t.decode('mac_roman'), rid)] = (name, d[off + 4:off + 4 + ln])
    return out

def read_fork(path: str) -> dict:
    """A file's resource fork: macOS named fork first, else the file itself (a raw .rsrc dump)."""
    nf = path + '/..namedfork/rsrc'
    if os.path.exists(nf) and os.path.getsize(nf) > 0:
        return parse_fork(open(nf, 'rb').read())
    return parse_fork(open(path, 'rb').read())
