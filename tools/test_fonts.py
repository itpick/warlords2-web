import json, os, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = tempfile.mkdtemp(prefix='wl2-fonts-')
F = os.path.join(OUT, 'fonts')
REQUIRED = [('Chicago', 12), ('Geneva', 9), ('Geneva', 10), ('Geneva', 12), ('Illuria', 17), ('Illuria', 24), ('Illuria', 36)]

def setup_module(_):
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'fonts.py'), '--out', OUT], check=True, cwd=ROOT)

def test_output_equals_committed_fonts():
    for fam, size in REQUIRED:
        for ext in ('json', 'png'):
            assert open(os.path.join(F, f'{fam}-{size}.{ext}'), 'rb').read() == \
                   open(os.path.join(ROOT, 'assets', 'fonts', f'{fam}-{size}.{ext}'), 'rb').read(), f'{fam}-{size}.{ext}'
    assert json.load(open(os.path.join(OUT, 'manifest.json')))['fonts'] == sorted(f'{f}-{s}' for f, s in REQUIRED)

def test_required_fonts_exist_with_metrics():
    for fam, size in REQUIRED:
        m = json.load(open(os.path.join(F, f'{fam}-{size}.json')))
        assert m['size'] == size and m['ascent'] > 0 and '65' in m['glyphs']

def test_chicago_12_known_metrics():
    m = json.load(open(os.path.join(F, 'Chicago-12.json')))
    assert m['ascent'] == 12 and m['descent'] == 3
    assert m['glyphs']['32']['advance'] == 4      # space

def test_missing_size_fails_loudly():
    r = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'fonts.py'), '--out', OUT, '--require', 'Illuria:99'],
                       cwd=ROOT, capture_output=True, text=True)
    assert r.returncode != 0 and 'Illuria 99' in r.stderr
