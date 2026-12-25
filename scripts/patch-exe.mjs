// Embed the AGwargon icon and product version strings into the packaged Windows exe
// without needing Wine (pure JS PE resource editing via resedit).
import fs from 'node:fs';
import * as ResEdit from 'resedit';

const exePath = process.argv[2] || 'release/win-unpacked/AGwargon.exe';
const icoPath = process.argv[3] || 'build/icon.ico';
const pkgVersion = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;

const buf = fs.readFileSync(exePath);
const exe = ResEdit.NtExecutable.from(buf, { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);

const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  1,
  1033,
  ico.icons.map((i) => i.data),
);

try {
  const [vi] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  if (vi) {
    vi.setStringValues({ lang: 1033, codepage: 1200 }, {
      ProductName: 'AGwargon',
      FileDescription: 'AGwargon — Agent Grind',
      CompanyName: 'Ardy',
      LegalCopyright: 'MIT Licensed',
      FileVersion: pkgVersion,
      ProductVersion: pkgVersion,
      OriginalFilename: 'AGwargon.exe',
      InternalName: 'AGwargon',
    });
    vi.outputToResourceEntries(res.entries);
  }
} catch (err) {
  console.warn('version info skipped:', err.message);
}

res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('patched', exePath, 'icons:', ico.icons.length);
