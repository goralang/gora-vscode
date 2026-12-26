// CI only. Pin each SDK archive independently of the remote checksum file.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const digests = {
  linux: '595d73fd81cf1e1c63f3818b57d72a2627ee4f9274698a27a6685e56cb71354f',
  darwin: '2a71347bb4412055c3a91781c713304c4dd4a322498abc4dfa5fa070fab7d2e5',
  win32: '51639fb8d8e9b6952c4c1a3db23227aa5a7eaec51ff4cf01daaeb3ea02dc5f59'
};
assert.equal(process.arch, 'x64');
const win = process.platform === 'win32';
const name = 'gorac_v2.5.0_' + (win ? 'windows' : process.platform) + '_amd64.' + (win ? 'zip' : 'tar.gz');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gora-ci-'));
try {
  const url = 'https://github.com/goralang/Gora/releases/download/v2.5.0/' + name;
  const file = path.join(dir, name);
  execFileSync('curl', ['-qfsSL', '--proto', '=https', '--retry', '3', '--max-time', '90', '-o', file, url]);
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), digests[process.platform]);
  const tar = win ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  execFileSync(tar, ['-xf', file, '-C', dir]);
  const GORAC = path.join(dir, win ? 'gorac.exe' : 'gorac');
  execFileSync(process.execPath, [path.join(__dirname, 'sdk.cjs')], {
    stdio: 'inherit', env: { ...process.env, GORAC }
  });
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}
