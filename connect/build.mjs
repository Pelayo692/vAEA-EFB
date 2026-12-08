// Construye AEA-Connect.exe para Windows (se puede ejecutar desde Linux, macOS o Windows).
//   cd connect && npm install && node build.mjs
// Resultado: dist/AEA-Connect-windows.zip  (AEA-Connect.exe + LEEME.txt)
// Usa "Node SEA": el programa y el motor de Node van en un solo .exe, así el piloto no instala nada.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const NODE_VERSION = process.versions.node;         // el motor del .exe debe ser exactamente el de esta máquina
const cache = path.join(here, '.cache'), dist = path.join(here, 'dist'), work = path.join(cache, 'work');
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true }); fs.mkdirSync(dist, { recursive: true });
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: here, ...opts });

// 1. Un solo archivo con todo el código
const bundle = path.join(work, 'aea-connect.cjs');
run('npx', ['esbuild', 'src/main.mjs', '--bundle', '--platform=node', '--format=cjs', '--target=node22', `--outfile=${bundle}`, '--log-level=warning']);

// 2. Motor de Node para Windows, de la misma versión (paquete npm node-win-x64)
const nodeExe = path.join(cache, `node-${NODE_VERSION}.exe`);
if (!fs.existsSync(nodeExe)) {
  const tmp = path.join(cache, 'pack'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  run('npm', ['pack', `node-win-x64@${NODE_VERSION}`, '--silent'], { cwd: tmp });
  run('tar', ['xzf', fs.readdirSync(tmp).find((f) => f.endsWith('.tgz')), 'package/bin/node.exe'], { cwd: tmp });
  fs.copyFileSync(path.join(tmp, 'package/bin/node.exe'), nodeExe);
}

// 3. Bloque SEA con el código, inyectado en una copia de node.exe
const cfg = path.join(work, 'sea-config.json'), blob = path.join(work, 'sea.blob');
fs.writeFileSync(cfg, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true }));
run(process.execPath, ['--experimental-sea-config', cfg]);
const exe = path.join(work, 'AEA-Connect.exe');
fs.copyFileSync(nodeExe, exe);
run('npx', ['postject', exe, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2']);

// 3b. El node.exe original lleva la firma digital de OpenJS, que deja de valer al modificarlo. Se quita para que no
// quede una firma rota (Windows lo trata igual que a cualquier programa sin firmar).
run('python3', ['-c', `import struct,sys
f=sys.argv[1]; d=bytearray(open(f,'rb').read()); e=struct.unpack_from('<I',d,0x3c)[0]; assert d[e:e+4]==b'PE\\0\\0'
opt=e+24; dd=opt+(112 if struct.unpack_from('<H',d,opt)[0]==0x20b else 96)+4*8
struct.pack_into('<II',d,dd,0,0); open(f,'wb').write(d)`, exe]);

// 4. Zip con el programa y las instrucciones
fs.writeFileSync(path.join(work, 'LEEME.txt'), fs.readFileSync(path.join(here, 'LEEME.txt'), 'utf8').replace(/\n/g, '\r\n'));
const zip = path.join(dist, 'AEA-Connect-windows.zip');
fs.rmSync(zip, { force: true });
run('python3', ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED,compresslevel=9); [z.write(sys.argv[2]+"/"+f,f) for f in ("AEA-Connect.exe","LEEME.txt")]; z.close()', zip, work]);
console.log(`\nListo: ${zip} (${(fs.statSync(zip).size / 1e6).toFixed(1)} MB)`);
