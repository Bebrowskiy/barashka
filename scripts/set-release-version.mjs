import { readFile, writeFile } from 'node:fs/promises';

const version = process.argv[2];
const match = /^(?<major>0|[1-9]\d*)\.(?<minor>0|[1-9]\d*)\.(?<patch>0|[1-9]\d*)(?:-(?<channel>alpha|beta|rc)\.(?<counter>\d+))?$/.exec(version ?? '');

if (!match) {
  throw new Error('Expected X.Y.Z or X.Y.Z-alpha.N / beta.N / rc.N.');
}

const major = Number(match.groups.major);
const minor = Number(match.groups.minor);
const patch = Number(match.groups.patch);
const channel = match.groups.channel ?? '';
const counter = Number(match.groups.counter ?? 0);

if (major > 255 || minor > 255 || patch > 65535) {
  throw new Error('MSI supports major/minor up to 255 and patch up to 65535.');
}
if (channel && counter > 9999) {
  throw new Error('MSI prerelease counter must be 9999 or lower.');
}

const wixRevision = channel === 'alpha'
  ? counter
  : channel === 'beta'
    ? 10000 + counter
    : channel === 'rc'
      ? 20000 + counter
      : 65535;
const wixVersion = `${major}.${minor}.${patch}.${wixRevision}`;

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const writeJson = async (path, value) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');

const packageJson = await readJson('package.json');
const packageLock = await readJson('package-lock.json');
const tauriConfig = await readJson('src-tauri/tauri.conf.json');
const windowsConfig = await readJson('src-tauri/tauri.windows.conf.json');
let cargoToml = await readFile('src-tauri/Cargo.toml', 'utf8');
let cargoLock = await readFile('src-tauri/Cargo.lock', 'utf8');

if (!packageLock.packages?.['']) throw new Error('package-lock.json is missing packages[""] root entry.');
if (!windowsConfig.bundle?.windows?.wix) throw new Error('tauri.windows.conf.json is missing bundle.windows.wix.');
if (!/^\[package\]\r?\n[\s\S]*?^version\s*=\s*"[^"]+"/m.test(cargoToml)) {
  throw new Error('Could not find the package version in Cargo.toml.');
}
if (!/^\[\[package\]\]\r?\nname = "app"\r?\nversion = "[^"]+"/m.test(cargoLock)) {
  throw new Error('Could not find the app package version in Cargo.lock.');
}

packageJson.version = version;
packageLock.version = version;
packageLock.packages[''].version = version;
tauriConfig.version = version;
windowsConfig.bundle.windows.wix.version = wixVersion;
cargoToml = cargoToml.replace(/(^\[package\]\r?\n[\s\S]*?^version\s*=\s*")[^"]+("[^\S\r\n]*$)/m, (_match, prefix, suffix) => `${prefix}${version}${suffix}`);
cargoLock = cargoLock.replace(/(^\[\[package\]\]\r?\nname = "app"\r?\nversion = ")[^"]+("[^\S\r\n]*$)/m, (_match, prefix, suffix) => `${prefix}${version}${suffix}`);

await Promise.all([
  writeJson('package.json', packageJson),
  writeJson('package-lock.json', packageLock),
  writeJson('src-tauri/tauri.conf.json', tauriConfig),
  writeJson('src-tauri/tauri.windows.conf.json', windowsConfig),
  writeFile('src-tauri/Cargo.toml', cargoToml, 'utf8'),
  writeFile('src-tauri/Cargo.lock', cargoLock, 'utf8'),
]);

console.log(`Versions synchronized: ${version} (Windows MSI ${wixVersion}).`);
