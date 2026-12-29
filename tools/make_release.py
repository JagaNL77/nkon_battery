"""Makes the files for a GitHub release from a package built with idrive7-apps.

    python tools/make_release.py <idrive7-apps>/dist/nkon_battery@<version>.tgz [output folder]

The built package holds BMW's oap-sdk, which may not be published. This copies everything else (the head unit
adds its own SDK when the MGU Store installs the app) and stops if anything of the SDK is left.
"""
import hashlib, json, os, re, shutil, sys, tarfile

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, '..', 'apps', 'nkon_battery')
SDK = 'package/node_modules'


def main():
    if len(sys.argv) < 2: raise SystemExit(__doc__)
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, '..', 'release')
    spec = json.load(open(os.path.join(APP, 'app.json'), encoding='utf-8'))
    name = '%s@%s.tgz' % (spec['id'], spec['version'])
    if os.path.basename(src) != name: raise SystemExit('expected %s (the version in app.json), got %s' % (name, os.path.basename(src)))
    os.makedirs(out, exist_ok=True)
    dst = os.path.join(out, name)
    if os.path.exists(dst) and os.path.samefile(src, dst): raise SystemExit('the output is the input')
    with tarfile.open(src) as a, tarfile.open(dst, 'w:gz') as b:
        for m in a.getmembers():
            if m.name == SDK or m.name.startswith(SDK + '/'): continue
            b.addfile(m, a.extractfile(m) if m.isfile() else None)
    with tarfile.open(dst) as t:
        names = t.getnames()
        bad = [n for n in names if 'oap-sdk' in n or 'node_modules' in n or 'x_call' in n]
        need = [n for n in ('package/package.json', 'package/javascript/app.js', 'package/javascript/LICENSE', 'package/javascript/NOTICE') if n not in names]
        pkg = json.load(t.extractfile('package/package.json'))
    if bad or need or (pkg['name'], pkg['version']) != (spec['id'], spec['version']):
        os.remove(dst); raise SystemExit('not made: left over %s, missing %s' % (bad, need))
    icon = spec['id'] + '.png'
    shutil.copyfile(os.path.join(APP, 'icon.png'), os.path.join(out, icon))
    sha = hashlib.sha256(open(os.path.join(out, icon), 'rb').read()).hexdigest()
    listing = {'apps': {spec['id']: {'title': spec['title'], 'description': spec['description'], 'icon': icon, 'iconSha256': sha}}}
    json.dump(listing, open(os.path.join(out, 'mgu-store.json'), 'w', encoding='utf-8', newline='\n'), indent=2)
    print('Ready to attach to a release:'); [print(' ', os.path.join(out, f)) for f in (name, 'mgu-store.json', icon)]


main()
