import filecmp, hashlib, json, os, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMMITTED = os.path.join(ROOT, 'assets')
A = tempfile.mkdtemp(prefix='wl2-convert-')
MANIFEST = os.path.join(A, 'manifest.json')

def _committed_hashes():
    files = [os.path.join(COMMITTED, 'manifest.json')]
    d = os.path.join(COMMITTED, 'data')
    files += [os.path.join(d, f) for f in sorted(os.listdir(d)) if f.endswith('.json')]
    return {f: hashlib.sha256(open(f, 'rb').read()).hexdigest() for f in files}

_before = None

def setup_module(_):
    global _before
    _before = _committed_hashes()
    # convert.py shares manifest.json with fonts.py: plant a foreign key to check it survives
    json.dump({'fonts': ['__probe__']}, open(MANIFEST, 'w'))
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'convert.py'), '--out', A], check=True, cwd=ROOT)

def test_writes_only_into_out_dir():
    assert os.path.exists(os.path.join(A, 'data', 'pltt1000.json'))
    assert _committed_hashes() == _before   # the committed assets were not touched

def test_output_equals_committed_assets():
    """A converter change must not silently alter the committed assets: regenerate with
    `npm run assets` and commit both together."""
    for f in ('pltt1000', 'strings', 'dat1000', 'views', 'txst', 'scenarios', 'menus'):
        assert open(os.path.join(A, 'data', f'{f}.json'), 'rb').read() == \
               open(os.path.join(COMMITTED, 'data', f'{f}.json'), 'rb').read(), f
    ours, theirs = json.load(open(MANIFEST)), json.load(open(os.path.join(COMMITTED, 'manifest.json')))
    for k in ('pict', 'cicn', 'icon'):
        assert ours[k] == theirs[k], k
    for d, k in (('pict', 'pict'), ('cicn', 'cicn')):
        for i in ours[k]:
            assert filecmp.cmp(os.path.join(A, d, f'{i}.png'), os.path.join(COMMITTED, d, f'{i}.png'), shallow=False), f'{d} {i}'
    for k in ('bin', 'scenarioDirs', 'cursors'):
        assert ours[k] == theirs[k], k
    for rel in ours['bin']:
        assert filecmp.cmp(os.path.join(A, rel), os.path.join(COMMITTED, rel), shallow=False), rel
    for i in ours['cursors']:
        assert filecmp.cmp(os.path.join(A, 'cursors', f'{i}.png'), os.path.join(COMMITTED, 'cursors', f'{i}.png'), shallow=False), f'cursor {i}'
    assert open(os.path.join(A, 'data', 'cursors.json'), 'rb').read() == \
           open(os.path.join(COMMITTED, 'data', 'cursors.json'), 'rb').read()

def test_manifest_keeps_foreign_keys():
    m = json.load(open(MANIFEST))
    assert m['fonts'] == ['__probe__'] and 3000 in m['pict'] and 1001 in m['pict']

def test_palette_has_256_entries_and_known_greys():
    pal = json.load(open(os.path.join(A, 'data', 'pltt1000.json')))
    assert len(pal) == 256
    assert [0xBB, 0xBB, 0xBB] in pal and [0x55, 0x55, 0x55] in pal and [0, 0, 0] in pal

def test_picker_and_marble_picts_have_expected_sizes():
    from PIL import Image
    assert Image.open(os.path.join(A, 'pict', '3000.png')).size == (480, 360)
    assert Image.open(os.path.join(A, 'pict', '1001.png')).size == (512, 364)

def test_view_3024_has_the_begin_button():
    views = json.load(open(os.path.join(A, 'data', 'views.json')))
    go = [r for r in views['3024'] if r['id'] == 'go  '][0]
    assert (go['v'], go['h'], go['height'], go['width']) == (248, 204, 29, 140)

def test_strings_3000_button_titles():
    s = json.load(open(os.path.join(A, 'data', 'strings.json')))
    assert s['3000'][1] == 'Use Selected Scenario'
    assert s['3000'][2].startswith('Use Random Map')

def test_scenarios_listed_in_picker_order():
    sc = json.load(open(os.path.join(A, 'data', 'scenarios.json')))
    assert [x['name'] for x in sc][-1] == 'Tutoria'
    isles = [x for x in sc if x['name'] == 'Isles of Sorcery'][0]
    assert (isles['cities'], isles['ruins'], isles['players']) == (20, 16, 4)

def test_txst_1011_is_illuria_17_teal():
    t = json.load(open(os.path.join(A, 'data', 'txst.json')))
    assert t['1011'] == {'font': 'Illuria', 'size': 17, 'face': 0, 'color': [0x12, 0x88, 0xD0]}
    assert t['1002']['font'] == 'Chicago'

def test_manifest_has_every_pict_and_cicn_in_the_source_forks():
    sys.path.insert(0, ROOT)
    from tools.convert import APP, TERRAIN, read_fork
    picts, cicns = set(), set()
    for f in (APP, TERRAIN):
        for (t, rid) in read_fork(f):
            if t == 'PICT': picts.add(rid)
            elif t == 'cicn': cicns.add(rid)
    m = json.load(open(MANIFEST))
    assert m['pict'] == sorted(picts) and m['cicn'] == sorted(cicns)
    for d, ids in (('pict', picts), ('cicn', cicns)):
        assert all(os.path.exists(os.path.join(A, d, f'{i}.png')) for i in ids)

def test_menus_follow_mbar_128_without_the_apple_menu():
    menus = json.load(open(os.path.join(A, 'data', 'menus.json')))
    assert [m['title'] for m in menus] == ['File', 'Edit', 'Orders', 'Reports', 'Heroes', 'View', 'History', 'Game']
    assert [m['id'] for m in menus] == list(range(2, 10))
    f = menus[0]['items']
    assert f[0] == {'text': 'New', 'key': '', 'enabled': False, 'command': 10, 'mark': 0, 'style': 0}
    assert (f[1]['text'], f[1]['key'], f[1]['command']) == ('Open…', 'O', 20)
    assert [i['text'] for i in f][-1] == 'Quit' and f[-1]['command'] == 36
    assert menus[2]['items'][1]['style'] == 64          # Ungroup (same key G as Group Stack): raw style byte kept

def test_scenario_document_icon_is_ics8_with_mask():
    from PIL import Image
    from tools.mac.icondec import system_clut8
    clut = system_clut8()
    assert clut[0] == (255, 255, 255) and clut[214] == (0, 0, 0x33) and clut[215] == (0xee, 0, 0) and clut[255] == (0, 0, 0)
    m = json.load(open(MANIFEST))
    assert 133 in m['icon']
    im = Image.open(os.path.join(A, 'icons', '133.png'))
    assert im.size == (16, 16) and im.mode == 'RGBA'
    alphas = {im.getpixel((x, y))[3] for y in range(16) for x in range(16)}
    assert alphas == {0, 255}                       # the ics# mask leaves transparent pixels

def test_erythea_binaries_and_terrain_set():
    m = json.load(open(MANIFEST))
    d = m['scenarioDirs']['Erythea Campaign']
    assert d == 'scenarios/erythea-campaign'
    sizes = {f: os.path.getsize(os.path.join(A, d, f'{f}.bin')) for f in ('SCN', 'MAP', 'RD')}
    assert sizes == {'SCN': 12001, 'MAP': 34944, 'RD': 17472}
    for i in [30000, 30020] + list(range(30010, 30018)):
        assert f'terrain/Grasslands/DAT{i}.bin' in m['bin']
    assert os.path.getsize(os.path.join(A, 'terrain', 'Grasslands', 'DAT30000.bin')) == 1798
    assert os.path.getsize(os.path.join(A, 'terrain', 'Grasslands', 'DAT30020.bin')) == 1200

def test_every_scenario_has_a_dir():
    m = json.load(open(MANIFEST))
    sc = json.load(open(os.path.join(A, 'data', 'scenarios.json')))
    assert sorted(m['scenarioDirs']) == sorted(x['file'] for x in sc)
    for d in m['scenarioDirs'].values():
        for f in ('SCN', 'MAP', 'RD'):
            assert f'{d}/{f}.bin' in m['bin']

def test_every_scenario_carries_its_ai_table_and_overview():
    # 'AI  ' 10000 (100 x 6 neighbour indices, then 100 x 6 distances: PPC FUN_1001db60) and
    # PICT 10001 as one pltt 1000 index per pixel of the 224x312 overview (FUN_1002869c)
    m = json.load(open(MANIFEST))
    for d in m['scenarioDirs'].values():
        for f, size in (('AI', 1200), ('OV', 224 * 312)):
            assert f'{d}/{f}.bin' in m['bin']
            assert os.path.getsize(os.path.join(A, d, f'{f}.bin')) == size

def test_cursors_have_hotspots():
    from PIL import Image
    m = json.load(open(MANIFEST))
    assert m['cursors'] == list(range(1000, 1013))
    c = json.load(open(os.path.join(A, 'data', 'cursors.json')))
    for i in m['cursors']:
        im = Image.open(os.path.join(A, 'cursors', f'{i}.png'))
        assert im.size == (16, 16) and im.mode == 'RGBA'
        assert 0 <= c[str(i)]['hotX'] < 16 and 0 <= c[str(i)]['hotY'] < 16
