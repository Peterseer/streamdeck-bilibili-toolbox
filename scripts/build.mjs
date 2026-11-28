import fs from 'node:fs/promises';
import { build } from 'esbuild';
import { Resvg } from '@resvg/resvg-js';
import { ACTIONS, UUID } from '../src/config.mjs';
import { followerSvg } from '../src/render.mjs';
import { isMedia, MEDIA_IDS, mediaFeedback, IDLE_FRAME_COUNT } from '../src/media.mjs';
import { buildIdleStrip } from './build-idle-strip.mjs';
const root = `${UUID}.sdPlugin`;
const {version} = JSON.parse(await fs.readFile('package.json','utf8'));
for (const dir of ['bin', 'imgs/keys', 'imgs/dials', 'imgs/actions', 'imgs/idle', 'layouts']) await fs.mkdir(`${root}/${dir}`, { recursive: true });
for (const dir of ['assets/original', 'dist', 'preview']) await fs.mkdir(dir, { recursive: true });
const icons = new Map();
for (const name of ['logo', 'dynamic', 'live', 'profile', 'favorites', 'history', 'creator', 'message', 'upload', 'up', 'search', 'tv','play','pause','volume','muted','danmaku','danmaku-off','fast-forward','view-normal','view-web','view-fullscreen']) {
  icons.set(name, await fs.readFile(`assets/original/${name}.svg`, 'utf8'));
}
const homePng = await fs.readFile('assets/reference/bilibili-logo-png_seeklogo-554719.png');
icons.set('home', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><image width="600" height="600" href="data:image/png;base64,${homePng.toString('base64')}"/></svg>`);
// Reuse the original fast-play arrows, mirrored for the below-1x state.
const fastInner=icons.get('fast-forward').replace(/^<svg[^>]*>/,'').replace(/<\/svg>\s*$/,'');
icons.set('slow',`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 111 66"><g transform="translate(111,0) scale(-1,1)">${fastInner}</g></svg>`);
const resolveColors = svg => svg.replaceAll('var(--brand_blue)', '#00aeec').replaceAll('var(--text2)', '#e3e5e7').replaceAll('var(--text1)', '#f1f2f3').replaceAll('var(--text_white)', '#ffffff').replaceAll('currentColor', '#f1f2f3');
function nested(name, x, y, w, h) {
  const svg = resolveColors(icons.get(name)).replace('<svg ', `<svg x="${x}" y="${y}" width="${w}" height="${h}" `);
  return `<g fill="#f1f2f3">${svg}</g>`;
}
function render(svg, width) { return new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: false, fontFiles: ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/msyhbd.ttc'], defaultFontFamily: 'Microsoft YaHei' } }).render().asPng(); }
function tile(a) {
  if (a.id === 'followers') return followerSvg({ uid: '', followers: null });
  if (a.id === 'home') return icons.get('home');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="22" fill="#14171e"/>${nested(a.icon, a.icon === 'logo' ? 12 : 40, a.icon === 'logo' ? 26 : 23, a.icon === 'logo' ? 120 : 64, 66)}<text x="72" y="119" text-anchor="middle" font-size="18" font-family="Microsoft YaHei" fill="#f1f2f3">${a.title}</text></svg>`;
}
for (const a of ACTIONS) {
  await fs.writeFile(`${root}/imgs/keys/${a.id}.png`, render(tile(a), 144));
  await fs.writeFile(`${root}/imgs/keys/${a.id}@2x.png`, render(tile(a), 288));
  await fs.writeFile(`${root}/imgs/actions/${a.id}.png`, render(`<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28">${nested(a.icon,0,0,28,28)}</svg>`,28));
  await fs.writeFile(`${root}/imgs/actions/${a.id}@2x.png`, render(`<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56">${nested(a.icon,0,0,56,56)}</svg>`,56));
}
for (const [name, svg] of icons) {
  await fs.writeFile(`${root}/imgs/dials/${name}.png`, render(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96">${nested(name,4,4,88,88)}</svg>`,96));
}
function idleSvg(opacity=1) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#14171e"/><g opacity="${opacity.toFixed(4)}">${nested('logo',30,22,140,56)}</g></svg>`;
}
// cubic-bezier(.77,0,.175,1): only a subtle brightness change, no movement.
function easeInOut(t) {
  const cubic=(u,a,b)=>3*(1-u)*(1-u)*u*a+3*(1-u)*u*u*b+u*u*u;
  let low=0,high=1;
  for(let i=0;i<20;i++){const u=(low+high)/2;if(cubic(u,.77,.175)<t)low=u;else high=u;}
  return cubic((low+high)/2,0,1);
}
await fs.writeFile(`${root}/imgs/idle/logo.png`,render(idleSvg(),200));
for(let frame=0;frame<IDLE_FRAME_COUNT;frame++) {
  const phase=frame/IDLE_FRAME_COUNT;
  const opacity=1-.26*easeInOut(phase<.5?phase*2:(1-phase)*2);
  await fs.writeFile(`${root}/imgs/idle/logo-${String(frame).padStart(2,'0')}.png`,render(idleSvg(opacity),200));
}
await buildIdleStrip(root, resolveColors(icons.get('logo')));
await fs.writeFile(`${root}/imgs/plugin.png`, render(tile({ id:'plugin', icon:'logo', title:'B 站工具箱' }),256));
await fs.writeFile(`${root}/imgs/plugin@2x.png`, render(tile({ id:'plugin', icon:'logo', title:'B 站工具箱' }),512));
await fs.writeFile(`${root}/imgs/category.png`, render(`<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28">${nested('tv',0,0,28,28)}</svg>`,28));
await fs.writeFile(`${root}/imgs/category@2x.png`, render(`<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56">${nested('tv',0,0,56,56)}</svg>`,56));
const manifest = {
  $schema: 'https://schemas.elgato.com/streamdeck/plugins/manifest.json',
  Name: 'B 站工具箱', Description: 'Bilibili shortcuts, avatar, followers, and four video-control dials with a Chrome / Edge extension. Original Bilibili icons. Unofficial personal plugin.',
  Author: 'Peter', Version: `${version}.0`, UUID, Icon: 'imgs/plugin', Category: 'B 站工具箱', CategoryIcon: 'imgs/category',
  CodePath: 'bin/plugin.js', Nodejs: { Version: '24' }, SDKVersion: 2,
  Software: { MinimumVersion: '7.1' }, OS: [{ Platform: 'windows', MinimumVersion: '10' }],
  PropertyInspectorPath: 'ui/settings.html',
  Actions: ACTIONS.map(a => ({
    UUID: `${UUID}.${a.id}`, Name: a.label, Icon: `imgs/actions/${a.id}`,
    Controllers: a.id === 'navigator'||isMedia(a.id) ? ['Encoder'] : ['Keypad', 'Encoder'],
    SupportedInMultiActions: false,
    Tooltip: a.id === 'followers' ? '短按刷新粉丝数；长按打开粉丝页。旋钮右转显示万/亿，左转显示完整数字。' : a.id === 'navigator' ? '旋转切换 B 站入口，按下或轻触打开。' : a.label,
    States: [{ Image: `imgs/keys/${a.id}`, ShowTitle: false }],
    Encoder: isMedia(a.id)?{layout:'layouts/media.json',TriggerDescription:{
      Rotate:({'media-seek':'点播每格 5 秒，停转后跳转','media-volume':'每格 5%；按住旋转 1%','media-danmaku':'不透明度每格 5%；按住旋转 1%','media-speed':'点播预览倍率，停转后生效。直播切换观看模式'})[a.id],
      Push:({'media-seek':'播放 / 暂停。点播按住转动每格 30 秒','media-volume':'静音 / 恢复','media-danmaku':'弹幕开关','media-speed':'点播短按恢复 1 倍，长按临时快进，松开恢复原速。直播按下还原窗口'})[a.id],
      Touch:({'media-seek':'播放 / 暂停','media-volume':'静音 / 恢复','media-danmaku':'弹幕开关','media-speed':'点播切换 1 / 2 倍速，直播切到下一模式'})[a.id]
    }}:{ layout: 'layouts/bilibili.json', TriggerDescription: { Push: a.id === 'followers' ? '刷新粉丝数；长按打开粉丝页' : '打开页面', Rotate: a.id === 'navigator' ? '切换入口' : a.id === 'followers' ? '左：精确数值；右：万/亿' : '无操作', Touch: a.id === 'followers' ? '刷新粉丝数' : '打开页面', LongTouch: a.id === 'followers' ? '打开粉丝页' : '打开页面' } }
  }))
};
await fs.writeFile(`${root}/manifest.json`, JSON.stringify(manifest,null,2));
await fs.writeFile(`${root}/package.json`, JSON.stringify({name:UUID,version,type:'module',private:true},null,2));
await fs.writeFile(`${root}/layouts/bilibili.json`, JSON.stringify({
  $schema: 'https://schemas.elgato.com/streamdeck/plugins/layout.json', id: 'Bilibili', items: [
    { key: 'background', type:'pixmap', rect:[0,0,200,100], background:'#14171e', zOrder:0 },
    { key:'title', type:'text', rect:[12,7,176,21], font:{size:13,weight:600}, color:'#fb7299', alignment:'left', zOrder:1 },
    { key:'icon', type:'pixmap', rect:[12,34,38,38], zOrder:1 },
    { key:'value', type:'text', rect:[57,33,135,39], font:{size:21,weight:600}, color:'#ffffff', alignment:'left', 'text-overflow':'ellipsis', zOrder:1 },
    { key:'hint', type:'text', rect:[12,78,180,17], font:{size:11}, color:'#a6aeba', alignment:'left', zOrder:1 }
  ]
},null,2));
await fs.writeFile(`${root}/layouts/media.json`,JSON.stringify({$schema:'https://schemas.elgato.com/streamdeck/plugins/layout.json',id:'BilibiliMedia',items:[
  {key:'background',type:'pixmap',rect:[0,0,200,100],background:'#14171e',zOrder:0},
  {key:'title',type:'text',rect:[12,6,176,22],font:{size:13,weight:600},color:'#fb7299',alignment:'left',zOrder:1},
  {key:'icon',type:'pixmap',rect:[12,32,32,32],zOrder:1},
  {key:'value',type:'text',rect:[51,29,141,39],font:{size:24,weight:600},color:'#ffffff',alignment:'left','text-overflow':'ellipsis',zOrder:1},
  {key:'indicator',type:'bar',rect:[12,71,176,3],value:0,range:{min:0,max:100},bar_bg_c:'#303745',bar_fill_c:'#00aeec',border_w:0,zOrder:1},
  {key:'hint',type:'text',rect:[12,80,176,16],font:{size:11},color:'#a6aeba',alignment:'left','text-overflow':'ellipsis',zOrder:1},
  {key:'idleLogo',type:'pixmap',rect:[0,0,200,100],enabled:false,zOrder:2}
]},null,2));
await build({ entryPoints:['src/plugin.mjs'], bundle:true, platform:'node', target:'node24', format:'esm', outfile:`${root}/bin/plugin.js`, banner:{ js:"import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" }, external:['bufferutil','utf-8-validate'], minify:false });
const sources = await Promise.all(['assets/SOURCES.md', 'assets/reference/SOURCE.md'].map(file => fs.readFile(file, 'utf8')));
await fs.writeFile(`${root}/ASSET-SOURCES.md`, sources.join('\n\n'));
await fs.copyFile('README.md', `${root}/README.md`);
const licenses = await Promise.all(['@elgato/streamdeck','@elgato/utils','@streamdeck/core','ws'].map(async name => `${name}\n${'='.repeat(name.length)}\n${await fs.readFile(`node_modules/${name}/LICENSE`,'utf8')}\n`));
await fs.writeFile(`${root}/THIRD-PARTY-LICENSES.txt`,licenses.join('\n'));
const sampleState = { uid:'demo', followers:123456, statsAt:Date.now() };
await fs.writeFile('preview/followers-demo.png',render(followerSvg(sampleState),288));
const previewItems = ACTIONS.filter(a => a.id !== 'navigator'&&!isMedia(a.id));
const tiles = await Promise.all(previewItems.map(async(a,i) => {
  const png = a.id === 'followers' ? render(followerSvg(sampleState),144) : await fs.readFile(`${root}/imgs/keys/${a.id}.png`);
  return `<image x="${54+(i%4)*174}" y="${111+Math.floor(i/4)*174}" width="144" height="144" href="data:image/png;base64,${png.toString('base64')}"/>`;
}));
const previewSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="585"><rect width="780" height="585" rx="26" fill="#0b0d12"/><g font-family="Microsoft YaHei" fill="#f1f2f3"><text x="54" y="52" font-size="27" font-weight="700">B 站工具箱</text><text x="54" y="81" font-size="15" fill="#a6aeba">Stream Deck+ · B 站原版网页图标</text>${tiles.join('')}<rect x="54" y="476" width="666" height="48" rx="12" fill="#14171e"/><text x="76" y="507" font-size="17">旋钮：切换入口 / 查看粉丝数</text><text x="54" y="555" font-size="13" fill="#a6aeba">布局示意：粉丝数为演示数据；绑定 UID 后，个人主页显示真实头像。</text></g></svg>`;
await fs.writeFile('preview/overview.png',render(previewSvg,1170));
console.log('Built plugin, original-icon derivatives, and preview.');
await fs.mkdir('extension/icons',{recursive:true});
await fs.copyFile('assets/SOURCES.md','extension/ASSET-SOURCES.md');
for(const size of [16,32,128])await fs.writeFile(`extension/icons/${size}.png`,render(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" rx="25" fill="#14171e"/>${nested('logo',10,18,108,90)}</svg>`,size));
await fs.cp('extension','dist/Bilibili-Dial-Extension',{recursive:true});
const demo=[['play','视频进度','1:25 / 5:30','正在播放的视频标题'],['volume','播放器音量','45%','音量调节'],['danmaku','弹幕不透明度','80%','弹幕调节'],['fast-forward','播放速度','1.25×','播放速度']];
const dialPreview=`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="380"><rect width="960" height="380" rx="24" fill="#0b0d12"/><g font-family="Microsoft YaHei" fill="#f1f2f3"><text x="32" y="48" font-size="25" font-weight="700">B 站 · 看视频旋钮</text><text x="32" y="78" font-size="14" fill="#939eae">Chrome / Edge 扩展联动 · 支持指定视频标签页</text>${demo.map(([icon,title,value,hint],i)=>`<g transform="translate(${32+i*224},108)"><rect width="200" height="105" rx="10" fill="#14171e"/><text x="12" y="24" font-size="13" fill="#fb7299">${title}</text>${nested(icon,12,34,32,32)}<text x="51" y="61" font-size="${i===0?17:25}" font-weight="700">${value}</text><rect x="12" y="75" width="176" height="3" fill="#303745"/><rect x="12" y="75" width="95" height="3" fill="#00aeec"/><text x="12" y="96" font-size="11" fill="#9da9bb">${hint}</text><circle cx="100" cy="178" r="42" fill="#20252f" stroke="#3c4452" stroke-width="2"/><path d="M100 144v10" stroke="#fb7299" stroke-width="4" stroke-linecap="round"/></g>`).join('')}<text x="32" y="357" font-size="12" fill="#939eae">界面示意 · 实际触控条显示当前视频状态</text></g></svg>`;
await fs.writeFile('preview/video-dials.png',render(dialPreview,1440));
console.log('Built Chrome / Edge extension and four-dial preview.');
const changeExamples = [
  {title:'首页入口',image:await fs.readFile(`${root}/imgs/keys/home.png`)},
  {title:'粉丝数不变',image:render(followerSvg({...sampleState,followerDelta:0}),144)},
  {title:'检测到增加',image:render(followerSvg({...sampleState,followers:123459,followerDelta:3}),144)},
  {title:'检测到减少',image:render(followerSvg({...sampleState,followers:123454,followerDelta:-2}),144)}
];
const changesSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="352"><rect width="780" height="352" rx="26" fill="#0b0d12"/><g font-family="Microsoft YaHei" fill="#f1f2f3"><text x="54" y="52" font-size="25" font-weight="700">B 站工具箱 · 按键显示</text>${changeExamples.map((item,i)=>`<image x="${54+i*174}" y="88" width="144" height="144" href="data:image/png;base64,${item.image.toString('base64')}"/><text x="${126+i*174}" y="265" text-anchor="middle" font-size="15" fill="#a6aeba">${item.title}</text>`).join('')}<text x="54" y="317" font-size="13" fill="#939eae">示意数据 · 与上次成功检测比较 · 增减颜色可在按键设置中自选</text></g></svg>`;
await fs.writeFile('preview/ui-update.png',render(changesSvg,1170));
const playerDemo={available:true,title:'示例视频标题',paused:false,currentTime:85,duration:330,volume:.45,muted:false,danmakuSupported:true,danmakuEnabled:true,opacity:.8,rate:1.5};
const rows=[
  {label:'播放 / 有声 / 弹幕开启 / 加速',player:playerDemo},
  {label:'暂停 / 静音 / 弹幕关闭 / 减速',player:{...playerDemo,paused:true,muted:true,danmakuEnabled:false,rate:.75}},
  {label:'等待视频 · 四个旋钮合成一枚字标',player:{available:false}}
];
const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;');
const mediaPanels=await Promise.all(rows.map(async(row,r)=>{
  const panels=await Promise.all(MEDIA_IDS.map(async(id,i)=>{
    const f=mediaFeedback(id,{connected:true,player:row.player},{stripColumn:i,idleFrame:13});
    if(f.idleLogo.enabled)return `<image x="${52+i*200}" y="${105+r*156}" width="200" height="100" href="data:image/png;base64,${(await fs.readFile(`${root}/${f.idleLogo.value}`)).toString('base64')}"/>`;
    const icon=await fs.readFile(`${root}/${f.icon.value}`);
    return `<g transform="translate(${28+i*216},${105+r*156})"><rect width="200" height="100" fill="#14171e"/><image x="12" y="32" width="32" height="32" href="data:image/png;base64,${icon.toString('base64')}"/><text x="51" y="55" font-size="${f.value.font.size}" font-weight="600">${esc(f.value.value)}</text><rect x="12" y="71" width="176" height="3" fill="#303745"/><rect x="12" y="71" width="${Math.max(0,Math.min(176,f.indicator.value*1.76))}" height="3" fill="#00aeec"/><text x="12" y="92" font-size="11" fill="#a6aeba">${esc(f.hint.value)}</text></g>`;
  }));
  return `<text x="28" y="${90+r*156}" font-size="14" fill="#a6aeba">${row.label}</text>${panels.join('')}`;
}));
await fs.writeFile('preview/media-states.png',render(`<svg xmlns="http://www.w3.org/2000/svg" width="904" height="560"><rect width="904" height="560" rx="20" fill="#0b0d12"/><g font-family="Microsoft YaHei" fill="#f1f2f3"><text x="28" y="44" font-size="24" font-weight="700">旋钮图标随播放器状态切换</text>${mediaPanels.join('')}<text x="28" y="542" font-size="12" fill="#939eae">待机时亮光从左向右扫过字标。可在旋钮设置中关闭动画。</text></g></svg>`,1356));
