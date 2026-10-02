"""Reassemble an InfiniteMac chunked disk image and read files from its HFS volume."""
import json, os, struct
import machfs

def assemble(infinite_mac: str, disk_name: str) -> bytes:
    man = json.load(open(os.path.join(infinite_mac, 'src', 'Data', f'{disk_name}.dsk.json')))
    size, cs = man['totalSize'], man['chunkSize']
    out = bytearray(size)
    for i, h in enumerate(man['chunks']):
        if h:  # '' = an all-zero chunk
            data = open(os.path.join(infinite_mac, 'Images', 'build', f'{h}.chunk'), 'rb').read()
            out[i * cs:i * cs + len(data)] = data
    return bytes(out)

def find_file(vol: 'machfs.Volume', path: list[str]):
    node = vol
    for part in path:
        node = node[part]
    return node  # machfs.File: .data, .rsrc

def hfs_slice(img: bytes) -> bytes:
    """The HFS volume inside a bare or Apple-Partition-Map image."""
    if img[1024:1026] == b'BD':                      # bare HFS: MDB signature at 1024
        return img
    if img[0:2] == b'ER':                            # driver descriptor -> partition map at block 1
        blk = 1
        while img[blk * 512:blk * 512 + 2] == b'PM':
            e = img[blk * 512:(blk + 1) * 512]
            start, count = struct.unpack('>II', e[8:16])
            ptype = e[48:80].split(b'\0')[0]
            if ptype == b'Apple_HFS':
                return img[start * 512:(start + count) * 512]
            blk += 1
    raise ValueError('no HFS volume found in image')

def open_volume(img: bytes) -> 'machfs.Volume':
    v = machfs.Volume()
    v.read(hfs_slice(img))
    return v
