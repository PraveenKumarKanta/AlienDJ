"""Build the three desktop launchers from a clean npm ci checkout."""
import hashlib
import shutil
import json
import os
import plistlib
import subprocess
import sys
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
os.chdir(root)
out = root / 'dist'
out.mkdir(exist_ok=True)
payload = Path('packaging/app.zip')

def make_payload():
    bundle = subprocess.check_output(['node', '-e', """
        const result = require('esbuild').buildSync({
          entryPoints:['src/app.js'], write:false, bundle:true, minify:true
        })
        process.stdout.write(result.outputFiles[0].contents)
    """])
    with zipfile.ZipFile(payload, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr('client.bundle.js', bundle)
        for f in [Path('server.js'), *Path('bridge').glob('*.js'), *Path('bridge').glob('*.py'),
                  *Path('public').glob('*')]:
            if f.is_file() and f.name not in ('app.js', 'player.js'):
                z.write(f)
        packages = json.loads(Path('package-lock.json').read_text())['packages']
        for folder,meta in packages.items():
            if not folder or meta.get('dev') or folder.startswith('node_modules/@esbuild/'):
                continue
            base=Path(folder)
            for f in base.rglob('*'):
                if not f.is_file() or 'node_modules' in f.relative_to(base).parts:
                    continue
                if folder in ('node_modules/lucide','node_modules/esbuild') and f.name!='LICENSE':
                    continue
                if folder=='node_modules/emojibase-data' and f.relative_to(base).as_posix() not in ('en/data.json','LICENSE','package.json'):
                    continue
                z.write(f)
    print('Embedded app size:', payload.stat().st_size)

def build(goos,arch):
    name = 'AlienDJ-Windows-x64.exe' if goos=='windows' else 'AlienDJ-macOS-'+('Intel' if arch=='amd64' else 'Apple-Silicon')+'.zip'
    binary = out / (name if goos=='windows' else 'AlienDJ-'+arch)
    env = dict(os.environ, GOOS=goos, GOARCH=arch, CGO_ENABLED='0')
    if '--precompiled' in sys.argv:
        shutil.copyfile(root/'.build'/f'{goos}-{arch}', binary)
    else:
        subprocess.run(['go','build','-trimpath','-ldflags=-s -w','-o',str(binary),'packaging/launcher.go'], check=True, env=env)
    if goos=='darwin':
        plist=dict(CFBundleName='AlienDJ',CFBundleDisplayName='AlienDJ',CFBundleExecutable='AlienDJ',
                   CFBundleIdentifier='com.praveenkumarkanta.aliendj',CFBundlePackageType='APPL',
                   CFBundleShortVersionString='1.0.0',CFBundleVersion='1',LSMinimumSystemVersion='13.0',
                   NSLocalNetworkUsageDescription='Guests on your Wi-Fi can join your AlienDJ party.')
        with zipfile.ZipFile(out/name,'w') as z:
            z.writestr('AlienDJ.app/Contents/Info.plist',plistlib.dumps(plist))
            exe=zipfile.ZipInfo('AlienDJ.app/Contents/MacOS/AlienDJ')
            exe.create_system=3
            exe.external_attr=0o100755<<16
            z.writestr(exe,binary.read_bytes(),zipfile.ZIP_DEFLATED)
        binary.unlink()
    print(name,hashlib.sha256((out/name).read_bytes()).hexdigest())

if __name__=='__main__':
    if '--compile-only' not in sys.argv:
        make_payload()
    if '--payload-only' not in sys.argv:
        for target in [('windows','amd64'),('darwin','arm64'),('darwin','amd64')]:
            build(*target)
        files=sorted(out.glob('AlienDJ-*'))
        (out/'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name+'\n' for p in files if p.suffix in ('.exe','.zip')),encoding='ascii')
