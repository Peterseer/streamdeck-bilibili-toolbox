import { normalizeUid } from './config.mjs';
export const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Referer: 'https://www.bilibili.com/'
};
export class BiliError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}
export class BilibiliClient {
  constructor(fetcher = globalThis.fetch) { this.fetcher = fetcher; }
  async request(path, uid, key) {
    uid = normalizeUid(uid);
    if (!uid) throw new BiliError('请在设置中绑定有效 UID');
    let response;
    try {
      response = await this.fetcher(`https://api.bilibili.com${path}?${key}=${uid}`, { headers: HEADERS, signal: AbortSignal.timeout(12000), redirect: 'error' });
    } catch { throw new BiliError('无法连接 B 站，请检查网络后重试'); }
    if (!response.ok) throw new BiliError(response.status === 412 || response.status === 429 ? 'B 站暂时限制请求，稍后自动重试' : `B 站请求失败（HTTP ${response.status}）`, response.status);
    let body;
    try { body = await response.json(); } catch { throw new BiliError('B 站返回了无法解析的数据'); }
    if (body.code !== 0 || !body.data) throw new BiliError(body.code === -404 ? '未找到此 UID，请检查数字是否正确' : `B 站接口暂不可用（${body.code ?? '未知错误'}）`, body.code);
    return body.data;
  }
  async followers(uid) {
    const data = await this.request('/x/relation/stat', uid, 'vmid');
    if (!Number.isSafeInteger(data.follower) || data.follower < 0) throw new BiliError('粉丝数量缺失，稍后重试');
    return data.follower;
  }
  async profile(uid) {
    const data = await this.request('/x/web-interface/card', uid, 'mid');
    if (!data.card || String(data.card.mid) !== normalizeUid(uid) || typeof data.card.name !== 'string') throw new BiliError('账号资料缺失，请检查 UID');
    return { name: data.card.name, face: this.avatarUrl(data.card.face) };
  }
  avatarUrl(input) {
    let url;
    try { url = new URL(input.startsWith('//') ? `https:${input}` : input); } catch { throw new BiliError('头像地址无效'); }
    if (!/^i\d+\.hdslb\.com$/.test(url.hostname) || url.username || url.password || url.port || !['http:', 'https:'].includes(url.protocol)) throw new BiliError('头像不是 B 站官方图片地址');
    url.protocol = 'https:';
    url.search = ''; url.hash = '';
    url.pathname = url.pathname.split('@')[0] + '@144w_144h_1c.png';
    return url.href;
  }
  async avatar(url) {
    // Validate again at the network boundary; never request arbitrary hosts.
    url = this.avatarUrl(url);
    let response;
    try { response = await this.fetcher(url, { headers: HEADERS, signal: AbortSignal.timeout(12000), redirect: 'error' }); }
    catch { throw new BiliError('头像下载失败，稍后自动重试'); }
    if (!response.ok) throw new BiliError('头像下载失败，稍后自动重试');
    const mime = response.headers.get('content-type')?.split(';')[0];
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) throw new BiliError('头像图片格式不可用');
    const chunks = []; let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) throw new BiliError('头像图片超出大小限制');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.length < 12) throw new BiliError('头像图片内容不完整');
    return `data:${mime};base64,${bytes.toString('base64')}`;
  }
}

// One account, one refresh shared by every key/dial. Changing UID invalidates
// in-flight results so the previous account can never overwrite the new one.
export class AccountStore {
  constructor(client = new BilibiliClient(), now = Date.now) {
    this.client = client; this.now = now; this.generation = 0; this.uid = ''; this.reset();
  }
  reset() {
    this.state = { uid: this.uid, name: '', avatar: '', followers: null, followerDelta: null, statsAt: 0, profileAt: 0, statsError: '', profileError: '', loading: false };
    this.nextAllowed = 0; this.failures = 0; this.inflight = null;
  }
  bind(uid) {
    uid = normalizeUid(uid);
    if (uid === this.uid) return false;
    this.uid = uid; this.generation++; this.reset(); return true;
  }
  refresh({ force = false, interval = 300 } = {}) {
    if (!this.uid) return Promise.resolve(this.state);
    if (this.inflight) return this.inflight;
    const now = this.now();
    if (now < this.nextAllowed || (!force && this.state.statsAt && now - this.state.statsAt < interval * 1000)) return Promise.resolve(this.state);
    const generation = this.generation, uid = this.uid;
    this.state.loading = true;
    const needProfile = force || !this.state.profileAt || now - this.state.profileAt > 6 * 3600000 || this.state.profileError;
    const job = (async () => {
      const [stats, profile] = await Promise.allSettled([
        this.client.followers(uid),
        needProfile ? this.client.profile(uid).then(async p => ({ ...p, avatar: await this.client.avatar(p.face) })) : Promise.resolve(null)
      ]);
      if (generation !== this.generation) return this.state;
      if (stats.status === 'fulfilled') {
        const previous = this.state.followers;
        this.state.followerDelta = previous === null ? null : stats.value - previous;
        this.state.followers = stats.value; this.state.statsAt = this.now(); this.state.statsError = '';
      } else this.state.statsError = stats.reason.message || '粉丝数更新失败';
      if (needProfile) {
        if (profile.status === 'fulfilled') {
          this.state.name = profile.value.name; this.state.avatar = profile.value.avatar; this.state.profileAt = this.now(); this.state.profileError = '';
        } else this.state.profileError = profile.reason.message || '头像更新失败';
      }
      const failed = stats.status === 'rejected' || (needProfile && profile.status === 'rejected');
      this.failures = failed ? this.failures + 1 : 0;
      this.nextAllowed = this.now() + (failed ? Math.min(300000, 30000 * 2 ** Math.min(this.failures - 1, 4)) : 10000);
      this.state.loading = false;
      return this.state;
    })();
    this.inflight = job;
    job.finally(() => { if (generation === this.generation) this.inflight = null; });
    return job;
  }
}
