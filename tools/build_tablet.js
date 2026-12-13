/* 把多文件工程内联成「一个 HTML」的平板单文件版。
 * 规则：所有原有 JS / CSS 逐字内联，不裁剪、不压缩、不改逻辑；
 *       仅追加平板触屏层，并替换两处桌面操作提示文案。*/
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TAB = path.join(__dirname, 'tablet');
const OUT = '/data/workspace/三角洲行动-黑潮爆破-平板单文件版.html';

const read = p => fs.readFileSync(p, 'utf8');
let html = read(path.join(ROOT, 'index.html'));

// ① viewport + 移动端 meta
html = html.replace(
  '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">',
  '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">\n' +
  '<meta name="apple-mobile-web-app-capable" content="yes">\n' +
  '<meta name="mobile-web-app-capable" content="yes">\n' +
  '<meta name="format-detection" content="telephone=no">');

// ② CSS 内联（原样式一字不动，平板样式追加在后面）
const css = read(path.join(ROOT, 'css/style.css')) + '\n' + read(path.join(TAB, 'tablet.css'));
html = html.replace('<link rel="stylesheet" href="css/style.css">',
  '<style>\n' + css + '\n</style>');

// ③ 平板触控层 DOM：插在 #pause 之后、开始界面之前（保证菜单/购买/结算层天然盖住它）
html = html.replace('  <!-- ================= 开始界面 ================= -->',
  read(path.join(TAB, 'tablet.html')) + '  <!-- ================= 开始界面 ================= -->');

// ④ 桌面键位提示 → 平板提示
html = html.replace(
  '<div id="hint">B 购买　Tab 计分板　F 下包/拆弹/拾取　Q E 战术道具　V 大招　Shift 静步　CapsLock 蹲/滑铲　Ctrl 卧倒　滚轮切枪</div>',
  '<div id="hint">左摇杆移动 · 右半屏拖动瞄准 · 右下开火/开镜 · Q/E 长按捏雷松开投出 · F 按住下包拆弹 · 顶部购买/计分板/暂停</div>');
const oldDesc = /<div class="dim small">鼠标：左键射击[\s\S]*?建议在全屏电脑浏览器中游玩<\/div>/;
const newDesc = '<div class="dim small">' +
  '平板 · 单文件版：左摇杆移动，右半屏拖动瞄准；右下开火 / 开镜 / 换弹 / 切枪<br>' +
  'Q / E 战术道具（<b>长按显示弹道并捏雷，松开投出</b>）· V 大招 · F 按住下包 / 拆弹 / 拾取 / 滑索 · G 丢包<br>' +
  '左下静步 / 跳 / 蹲(滑铲) / 卧倒；顶部购买 B · 计分板 · 暂停 · 灵敏度滑杆<br>' +
  '开局前可在「战术改装台」预设配件；购买阶段用弹出的购买菜单（触摸已放大）<br>' +
  '<b>竖屏握持时自动横屏渲染</b>（设备锁竖屏也能玩横屏画面）；插上键鼠时也可直接用原 PC 键位</div>';
if (!oldDesc.test(html)) throw new Error('未匹配到菜单操作说明');
html = html.replace(oldDesc, newDesc);

// ⑤ JS 内联（保持原加载顺序），平板适配层插在 ui.js 之后、main.js 之前
const scripts = [...html.matchAll(/<script src="js\/([a-z]+\.js)"><\/script>/g)].map(m => m[1]);
if (scripts.length !== 11) throw new Error('脚本数量异常: ' + scripts.length);
for (const f of scripts) {
  const src = read(path.join(ROOT, 'js', f));
  if (/<\/script/i.test(src)) throw new Error('JS 含 </script: ' + f);
  let block = '<script>\n' + src + '\n</script>';
  if (f === 'main.js') block = '<script>\n' + read(path.join(TAB, 'tablet.js')) + '\n</script>\n' + block;
  html = html.replace('<script src="js/' + f + '"></script>', () => block);
}
// 逐字校验
for (const f of scripts) {
  if (!html.includes(read(path.join(ROOT, 'js', f)))) throw new Error('内联内容不完整: ' + f);
}
if (!html.includes(read(path.join(TAB, 'tablet.js')))) throw new Error('平板层未内联');
if (html.includes('<script src=') || html.includes('<link rel="stylesheet"')) throw new Error('仍有外部资源引用');

fs.writeFileSync(OUT, html, 'utf8');
console.log('已生成:', OUT);
console.log('大小:', (Buffer.byteLength(html) / 1024).toFixed(0), 'KB');
console.log('内联脚本:', scripts.join(', '));
