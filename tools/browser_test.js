/* 浏览器实测：加载页面 → 开始比赛 → 检查报错 / 渲染像素 / 输入响应 */
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const path = '/data/workspace/delta_blacktide/index.html';

(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [], logs = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); else logs.push(m.text()); });

  await page.goto('file://' + path);
  await page.waitForTimeout(800);
  console.log('加载后错误:', errors.length ? errors.join(' | ') : '无');
  console.log('环境:', JSON.stringify(await page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl');
    return { webgl: !!gl, renderer: gl ? gl.getParameter(gl.RENDERER) : null, DF: typeof DF, game: typeof window.DF !== 'undefined' ? typeof DF.game : 'noDF' };
  })));
  await page.screenshot({ path: '/tmp/shot_menu.png' });

  // 选地图 / 干员
  await page.click('#menu-maps .card:nth-child(2)').catch(() => { });
  await page.click('#menu-ops .op:nth-child(8)').catch(() => { });
  await page.click('#btn-start');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: '/tmp/shot_buy.png' });

  if (errors.length) { console.log('启动后错误:', errors.join(' | ')); }
  let st = await page.evaluate(() => ({
    running: DF.game.running, phase: DF.game.match.phase, round: DF.game.match.roundNo,
    players: DF.game.world.players.length, map: DF.game.world.map.name,
    op: DF.game.world.local.op.name, money: DF.game.world.local.money,
    navNodes: DF.game.world.nav.count, solids: DF.game.world.map.solids.length
  }));
  console.log('状态(购买阶段):', JSON.stringify(st));

  // 关闭购买菜单，进入交战
  await page.keyboard.press('KeyB');
  await page.waitForTimeout(500);
  // 让购买阶段快速过去：直接把计时器调小
  await page.evaluate(() => { DF.game.match.timer = 1.0; });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: '/tmp/shot_live.png' });

  // 输入测试：前进 + 射击 + 技能
  await page.keyboard.down('KeyW');
  await page.mouse.move(640, 360);
  await page.waitForTimeout(1500);
  await page.mouse.down(); await page.waitForTimeout(400); await page.mouse.up();
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/shot_move.png' });

  st = await page.evaluate(() => {
    const p = DF.game.world.local, w = DF.game.world;
    return {
      phase: DF.game.match.phase, hp: Math.round(p.hp), pos: p.pos.map(v => +v.toFixed(1)),
      team: p.team, alive: p.alive, ammo: p.weapons[0].mag, fx: w.fx.length,
      timer: +DF.game.match.timer.toFixed(1), round: DF.game.match.roundNo
    };
  });
  console.log('状态(交战中):', JSON.stringify(st));

  // 计分板
  await page.keyboard.down('Tab'); await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/shot_scoreboard.png' });
  await page.keyboard.up('Tab');

  // 像素检查：判断画面是否全黑
  const pix = await page.evaluate(() => {
    const c = document.getElementById('gl');
    const gl = c.getContext('webgl');
    const w = 64, h = 36;
    // 用 2D canvas 缩放采样
    const t = document.createElement('canvas'); t.width = w; t.height = h;
    const ctx = t.getContext('2d'); ctx.drawImage(c, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    let sum = 0, sum2 = 0, n = w * h;
    for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += v; sum2 += v * v; }
    const mean = sum / n; const sd = Math.sqrt(sum2 / n - mean * mean);
    return { mean: +mean.toFixed(1), sd: +sd.toFixed(1) };
  });
  console.log('画面像素统计(均值/标准差):', JSON.stringify(pix));

  // 跑 20 秒看是否推进回合
  await page.evaluate(() => { window.__r0 = DF.game.match.roundNo; });
  await page.waitForTimeout(3000);
  st = await page.evaluate(() => ({
    round: DF.game.match.roundNo, phase: DF.game.match.phase, score: DF.game.match.sideScore,
    kills: DF.game.world.players.reduce((s, p) => s + p.kills, 0),
    bomb: DF.game.world.bomb.state, localAlive: DF.game.world.local.alive
  }));
  console.log('20 秒后:', JSON.stringify(st));
  await page.screenshot({ path: '/tmp/shot_late.png' });

  console.log('--- 报错 ---');
  console.log(errors.length ? errors.slice(0, 12).join('\n') : '无');
  await browser.close();
})();
