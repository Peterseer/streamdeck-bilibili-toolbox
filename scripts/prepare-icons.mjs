import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
const index = JSON.parse(await fs.readFile('research/extracted/index.json','utf8'));
const wanted = {
  logo: {name:'sG'}, dynamic:{usage:'DynamicIcon'}, live:{usage:'AvatarLiveIcon'},
  profile:{usage:'AvatarCenterIcon'}, favorites:{usage:'FavIcon'}, history:{usage:'HistoryIcon'},
  creator:{usage:'AvatarUploadIcon'}, message:{usage:'MessageIcon'}, upload:{usage:'UploadIcon'},
  up:{usage:'UpIcon'}, search:{usage:'SearchIcon'}, tv:{name:'Kzt'}
};
await fs.mkdir('assets/original',{recursive:true});
let rows = '';
for (const [name, selector] of Object.entries(wanted)) {
  const match = index.find(item => selector.usage ? item.usage.includes(selector.usage) : item.name === selector.name);
  if (!match) throw Error(`Missing official SVG: ${name}`);
  await fs.copyFile(`research/extracted/${match.filename}`,`assets/original/${name}.svg`);
  rows += `| ${name}.svg | ${selector.usage || (name === 'logo' ? '首页 bilibili 字标' : '网页小电视')} | ${match.name} |\n`;
}
const hash = createHash('sha256').update(await fs.readFile('research/home.js')).digest('hex');
await fs.writeFile('assets/SOURCES.md',`# B 站原版图标来源\n\n提取日期：2026-11-28（Asia/Hong_Kong）。\n\n官方页面：https://www.bilibili.com/\n\n官方静态资源：https://s1.hdslb.com/bfs/static/shanks/laputa-home/assets/index-a5f8e5ab.js\n\n资源 SHA-256：\n\n\`${hash}\`\n\n| 文件 | 官方组件 / 页面元素 | 原始 render 函数 |\n| --- | --- | --- |\n${rows}\n提取方式：用 Acorn 仅解析 AST，读取静态 SVG 元素；未执行下载的 JS。几何路径没有重绘，原始 CSS 颜色变量保存在 SVG 中。运行用 PNG 将 brand_blue 解析为 #00aeec、text2 为 #e3e5e7、currentColor 为 #f1f2f3（深色背景），并添加按键画布和中文标签。头像由用户绑定 UID 后从 B 站官方 i*.hdslb.com CDN 下载。\n\n粉丝数量动作的列表图标复用官方个人中心图标；数字屏幕本身是本插件的文字排版，不宣称存在官方粉丝数图标。\n\n原版 SVG 离开网页 CSS 后需要自行设置颜色变量；PNG 已解析这些变量，可以直接使用。商标及图形权利属于原权利人。本工具箱为个人使用的非官方插件，不代表 B 站授权或发布。\n`);
