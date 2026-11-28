import { BilibiliClient } from '../src/bilibili.mjs';
import { normalizeUid } from '../src/config.mjs';
const uid = normalizeUid(process.argv[2]);
if (!uid) { console.error('Usage: npm run verify:live -- PUBLIC_UID'); process.exitCode = 1; }
else {
  const client = new BilibiliClient();
  const [followers, profile] = await Promise.all([client.followers(uid), client.profile(uid)]);
  const avatar = await client.avatar(profile.face);
  console.log(JSON.stringify({ uid, followers, name:profile.name, avatarType:avatar.split(';')[0], avatarBytes:Buffer.from(avatar.split(',')[1],'base64').length, settingsWritten:false },null,2));
}
