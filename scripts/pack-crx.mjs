import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { constants, createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const extension = path.join(root, 'dist/Bilibili-Dial-Extension');
const keyPath = path.join(root, 'signing/Bilibili-Dial-Extension.pem');
const output = path.join(root, 'dist/Bilibili-Dial-Extension.crx');
const manifest = JSON.parse(await fs.readFile(path.join(extension, 'manifest.json'), 'utf8'));
const candidates = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe')
].filter(Boolean);
let chrome;
for (const candidate of candidates) {
  try { await fs.access(candidate); chrome = candidate; break; } catch {}
}
if (!chrome) throw Error('找不到 Chrome，请通过 CHROME_PATH 指定 chrome.exe。');

// The private signing key always stays outside the extension and release folder.
await fs.mkdir(path.dirname(keyPath), {recursive:true});
try { await fs.access(keyPath); } catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const {privateKey} = generateKeyPairSync('rsa', {modulusLength:3072,
    privateKeyEncoding:{type:'pkcs8', format:'pem'},
    publicKeyEncoding:{type:'spki', format:'der'}});
  await fs.writeFile(keyPath, privateKey, {flag:'wx', mode:0o600});
}
await fs.mkdir(path.join(root, '.cache'), {recursive:true});
const stage = await fs.mkdtemp(path.join(root, '.cache/crx-pack-'));
const stagedExtension = path.join(stage, 'Bilibili-Dial-Extension');
await fs.cp(extension, stagedExtension, {recursive:true});
await promisify(execFile)(chrome, [
  `--user-data-dir=${path.join(stage, 'chrome-profile')}`,
  `--pack-extension=${stagedExtension}`,
  `--pack-extension-key=${keyPath}`,
  '--no-message-box', '--no-first-run', '--no-default-browser-check', '--disable-background-networking'
], {windowsHide:true, timeout:30000});

// Verify CRX3 framing, signer identity and signature before publishing the file.
// Format: https://chromium.googlesource.com/chromium/src/+/main/components/crx_file/crx3.proto
const crx = await fs.readFile(`${stagedExtension}.crx`);
if (crx.length < 12 || crx.toString('ascii', 0, 4) !== 'Cr24' || crx.readUInt32LE(4) !== 3) throw Error('不是有效的 CRX3 文件');
const headerEnd = 12 + crx.readUInt32LE(8);
if (headerEnd >= crx.length || crx.readUInt32LE(headerEnd) !== 0x04034b50) throw Error('CRX3 ZIP 数据缺失');
function fields(buffer) {
  let offset = 0;
  const values = new Map();
  function varint() {
    let value = 0, multiplier = 1;
    for (let i = 0; i < 5; i++) {
      if (offset >= buffer.length) throw Error('CRX3 字段截断');
      const byte = buffer[offset++]; value += (byte & 127) * multiplier;
      if (!(byte & 128)) return value;
      multiplier *= 128;
    }
    throw Error('CRX3 字段长度无效');
  }
  while (offset < buffer.length) {
    const tag = varint();
    if ((tag & 7) !== 2) throw Error('不支持的 CRX3 字段格式');
    const size = varint(), end = offset + size;
    if (end > buffer.length) throw Error('CRX3 字段越界');
    values.set(tag >>> 3, buffer.subarray(offset, end)); offset = end;
  }
  return values;
}
const header = fields(crx.subarray(12, headerEnd));
const proof = fields(header.get(2));
const publicKeyBytes = proof.get(1), signature = proof.get(2), signedHeader = header.get(10000);
const expectedPublicKey = createPublicKey(await fs.readFile(keyPath)).export({type:'spki', format:'der'});
if (!expectedPublicKey.equals(publicKeyBytes)) throw Error('CRX 签名密钥与本地密钥不一致');
const digest = createHash('sha256').update(publicKeyBytes).digest().subarray(0, 16);
if (!digest.equals(fields(signedHeader).get(1))) throw Error('CRX 扩展 ID 校验失败');
const size = Buffer.alloc(4); size.writeUInt32LE(signedHeader.length);
const signed = Buffer.concat([Buffer.from('CRX3 SignedData\0'), size, signedHeader, crx.subarray(headerEnd)]);
const publicKey = createPublicKey({key:publicKeyBytes, type:'spki', format:'der'});
const valid = verify('sha256', signed, publicKey, signature) || verify('sha256', signed,
  {key:publicKey, padding:constants.RSA_PKCS1_PSS_PADDING, saltLength:constants.RSA_PSS_SALTLEN_AUTO}, signature);
if (!valid) throw Error('CRX3 数字签名验证失败');
await fs.writeFile(output, crx);
const extensionId = digest.toString('hex').replace(/[0-9a-f]/g, c => String.fromCharCode(97 + parseInt(c, 16)));
const report = {file:path.basename(output), name:manifest.name, version:manifest.version,
  format:'CRX3', extensionId, bytes:crx.length, sha256:createHash('sha256').update(crx).digest('hex'), signatureVerified:true};
await fs.writeFile(`${output}.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
console.log(`签名私钥单独保存在 ${keyPath}；未包含在扩展包中。`);
