/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  main.js
 *  输入 / 相机 / 主循环 / 流程串联
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF;
  var M = DF.M;
  var $ = function (id) { return document.getElementById(id); };

  var canvas = $('gl');
  var r = new DF.Renderer(canvas);
  var view = new DF.View(r);
  var input = new DF.Input(canvas);
  input.canvas = canvas;
  var audio = new DF.Audio2();
  // 真实枪声管理器：加载 sfx/ 下的 CC0 录音，缺文件自动回退合成音
  var sfx = null;
  function initSfx() {
    if (sfx || !audio.ctx) return;
    sfx = new DF.Sfx(audio.ctx, audio.master, audio);
    sfx.load('sfx/', function (n) {
      if (n > 0) console.log('[sfx] 已加载 ' + n + ' 个真实枪声素材');
      else console.log('[sfx] 未找到真实素材，全部使用程序合成音');
    });
  }

  var game = { world: null, match: null, view: view, r: r, input: input, audio: audio, running: false, cam: { pos: [0, 2, 0], yaw: 0, pitch: 0, fov: 78 }, lastPhase: null, paused: false, armedSkill: -1, chargeT: 0, charging: false, prevArmed: -1, tapKey: -1 };
  DF.game = game;

  /* ------------------------------------------------------------- 启动 */
  function startMatch(mapId, opId) {
    audio.init(); audio.unlock();
    initSfx(); if (sfx && sfx.unlock) sfx.unlock();
    var map = DF.mapById(mapId);
    var nav = DF.NAV.build(map);
    var world = new DF.World(map, nav, sfx || audio);   // 有真实素材时走 sfx 管理器
    var match = new DF.Match(world, { playerOp: opId });
    game.world = world; game.match = match;
    view.loadMap(map);
    match.startRound();
    $('hud').classList.remove('hide');
    game.running = true;
    game.lastPhase = null;
    input.requestLock ? input.requestLock() : canvas.requestPointerLock();
  }
  DF.UI.init({ start: startMatch });

  $('btn-again').onclick = function () { $('matchend').classList.add('hide'); startMatch(DF.UI.mapId, DF.UI.opId); };
  $('buy-close').onclick = function () { DF.UI.closeBuy(); lock(); };
  $('buy-primary').onclick = function () { var res = game.match.buyWeapon(game.world.local, 0, DF.UI.buySel.weapon, DF.UI.buySel.att); DF.UI.toast(res.msg); DF.UI.refreshBuy(); };
  $('buy-secondary').onclick = function () { var res = game.match.buyWeapon(game.world.local, 1, DF.UI.buySel.weapon, DF.UI.buySel.att); DF.UI.toast(res.msg); DF.UI.refreshBuy(); };
  $('buy-armor').onclick = function () { DF.UI.toast(game.match.buyArmor(game.world.local, false).msg); DF.UI.refreshBuy(); };
  $('buy-helm').onclick = function () { DF.UI.toast(game.match.buyArmor(game.world.local, true).msg); DF.UI.refreshBuy(); };

  function lock() { if (canvas.requestPointerLock) canvas.requestPointerLock(); }
  function unlock() { if (document.exitPointerLock) document.exitPointerLock(); }
  function resume() {
    audio.init(); audio.unlock(); initSfx(); if (sfx && sfx.unlock) sfx.unlock();
    if (!game.running || DF.UI.buyOpen()) return;
    // 乐观恢复：先解除暂停，再请求重新锁定鼠标。
    // 浏览器在按过 ESC 后短时间内可能拒绝 requestPointerLock（安全策略），
    // 若请求失败玩家只需再点一次即可，不会卡在暂停界面。
    game.paused = false;
    document.getElementById('pause').classList.add('hide');
    if (!input.locked) lock();
  }
  canvas.addEventListener('click', resume);
  // 浏览器会在标签页后台、ESC 退出指针锁等场景挂起 AudioContext。
  // 任意一次用户手势 + 切回前台都主动 resume，避免「玩着玩着突然没声音」。
  function wakeAudio() { audio.init(); audio.unlock(); if (sfx && sfx.unlock) sfx.unlock(); }
  window.addEventListener('pointerdown', wakeAudio, true);
  window.addEventListener('keydown', wakeAudio, true);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) wakeAudio();
  });
  // 暂停遮罩本身也接收点击：否则 ESC 后点画面点不到 canvas，会卡在暂停界面
  var pauseEl = document.getElementById('pause');
  if (pauseEl) {
    pauseEl.addEventListener('click', resume);
    pauseEl.addEventListener('mousedown', resume);
  }
  // ESC 主动退出到暂停（浏览器默认行为），给一次显式提示
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Escape' && game.running && !DF.UI.buyOpen()) {
      // 已由 pointerlockchange 置为 paused，这里仅确保遮罩可见
      if (game.paused) document.getElementById('pause').classList.remove('hide');
    }
  });
  document.addEventListener('pointerlockchange', function () {
    var locked = document.pointerLockElement === canvas;
    game.paused = game.running && !locked && !DF.UI.buyOpen();
    if (game.paused && game.world) {
      game.armedSkill = -1; game.chargeT = 0; game.charging = false; game.tapKey = -1;
      game.world.previewThrow = false;
    }
    $('pause').classList.toggle('hide', !game.paused);
  });

  /* --------------------------------------------------------- 本地输入 */
  var prevLeft = false;
  function handleInput(dt) {
    var w = game.world, m = game.match, p = w.local;
    var I = input;

    // 视角
    var md = I.takeMouse();
    if (I.locked) {
      // 高倍镜降灵敏度：按当前 FOV 与腰射 FOV 的比例缩放。
      // 4 倍镜（FOV 19.5°）下灵敏度变为 1/4，跟主流 FPS 一致，
      // 否则开镜后视角会飘得根本瞄不住人。
      var fovNow = game.cam.fov || 78;
      var zoomScale = Math.max(0.12, fovNow / 78);
      p.yaw -= md[0] * I.sens * zoomScale;
      p.pitch -= md[1] * I.sens * zoomScale;
      p.pitch = M.clamp(p.pitch, -1.45, 1.45);
    }
    if (!p.alive) {
      game.armedSkill = -1; game.chargeT = 0; game.charging = false; game.tapKey = -1;
      w.previewThrow = false;
      return;
    }

    // 购买阶段：官方规则下双方只能在各自出生区购买，不能离开出生区推进
    var inBuyPhase = (m && m.phase === 'buy');
    if (inBuyPhase) {
      p.moveDir = [0, 0];
      p.silent = false;
      p.stance = 'stand';
      p.slide = 0;
      // 越界则拉回出生点（防止用滑索/位移技能偷跑）
      var sp = w.map.spawns[p.team];
      var home = sp[p.id % sp.length];
      var d = Math.hypot(p.pos[0] - home[0], p.pos[2] - home[1]);
      var leash = ((w.map && w.map.viewCap) || 42) * 0.22;   // 按地图尺度缩放
      if (d > leash) { p.pos = [home[0], 0.2, home[1]]; p.vel = [0, 0, 0]; }
      // 购买阶段只允许开购买菜单，其余输入忽略
      if (I.hit('KeyB')) {
        if (DF.UI.buyOpen()) { DF.UI.closeBuy(); lock(); }
        else DF.UI.openBuy(), unlock();
      }
      DF.UI.scoreboard(w, m, I.down('Tab'));
      return;
    }

    // 移动
    var f = M.dirFrom(p.yaw, 0), rt = [-f[2], 0, f[0]];
    var fw = (I.down('KeyW') ? 1 : 0) - (I.down('KeyS') ? 1 : 0);
    var st = (I.down('KeyD') ? 1 : 0) - (I.down('KeyA') ? 1 : 0);
    var wx = f[0] * fw + rt[0] * st, wz = f[2] * fw + rt[2] * st;
    var mag = Math.hypot(wx, wz);
    if (mag > 1) { wx /= mag; wz /= mag; }
    p.silent = I.down('ShiftLeft') || I.down('ShiftRight');
    if (p.silent && mag > 0) { wx *= 0.55; wz *= 0.55; }   // 静步完全无声，速度降低
    p.moveDir = [wx, wz];

    // 身法：卧倒 / 蹲 / 滑铲 / 跳跃
    if (I.down('ControlLeft') || I.down('ControlRight')) p.stance = 'prone';
    else if (I.down('CapsLock')) {
      var spd = Math.hypot(p.vel[0], p.vel[2]);
      if (spd > 4.2 && p.onGround && p.slide <= 0) {   // 奔跑下蹲触发滑铲
        p.slide = 0.65;
        p.vel[0] += f[0] * fw * 6 + rt[0] * st * 6;
        p.vel[2] += f[2] * fw * 6 + rt[2] * st * 6;
        p.stance = 'stand';
      } else p.stance = 'crouch';
    } else p.stance = 'stand';
    if (I.hit('Space') && p.onGround) { p.vel[1] = 7.4; }

    // 开镜（巡猎蜘蛛捕网：官方「无法开镜与使用干员道具」）
    p.ads = I.mouse.right && p.weapons[p.slot] && !(p.noAds > 0);
    p.adsT = M.clamp(p.adsT + (p.ads ? dt * 8 : -dt * 8), 0, 1);

    // 射击
    var wp = p.weapons[p.slot];
    // 已切出投掷道具时，左键用于「长按蓄力」，不再开枪
    if (I.mouse.left && wp && game.armedSkill < 0) {
      if (wp.def.auto || !prevLeft) w.fire(p);
    }
    prevLeft = I.mouse.left;
    if (I.hit('KeyR')) w.reload(p);
    // 切枪：数字键 1/2 直选 + 滚轮循环切换
    var d1 = I.hit('Digit1'), d2 = I.hit('Digit2'), d3 = I.hit('Digit3');
    if (d1) p.slot = 0;
    if (d2 && p.weapons[1]) p.slot = 1;
    if (d3) p.slot = p.weapons[1] ? 1 : 0;
    var wh = I.takeWheel();
    if (wh !== 0 && p.weapons[1]) p.slot = p.slot === 0 ? 1 : 0;
    else if (wh !== 0) DF.UI.toast('只有一把武器');
    if (d1 || d2 || d3 || wh !== 0) {   // 切回枪 = 收起道具
      game.armedSkill = -1; game.chargeT = 0; game.charging = false; game.tapKey = -1;
    }

    /* ------------------------------------------------------ 战术道具（两段式）
     * 投掷物预览：一条跟随准星的直线弹道（无下坠）——根因是上一版的 ignoreHold 死锁：
     * 切出时设 ignoreHold=true，解除条件却要求「Q/E/左键全部松开」，
     * 于是**按住 Q/E 不放**（最自然的操作）时它永远是 true，
     * 既不蓄力、也不显示弹道、松开也不投出 —— 看起来就是技能完全坏了。
     *
     * 现在改为按「松开时的蓄力时长」区分两种意图，不依赖任何 ignore 标记：
     *   · 短按 Q/E（<0.18s）= 切出 / 收起道具，**不投出**
     *   · 长按 Q/E 或左键（>=0.18s）= 显示直线弹道并捏雷蓄力，松开投出
     *   · 切出后待机**不画任何线**（弹道只在长按时显示、实时跟随视角）
     *     `previewThrow` 仍作为「已切出哪个道具」的数据保留给 HUD，
     *     但只有 `holding=true` 时渲染层才画轨迹、才算落点。
     */
    var qTap = I.hit('KeyQ'), eTap = I.hit('KeyE');
    var qDown = I.down('KeyQ'), eDown = I.down('KeyE');
    var lDown = I.mouse.left;

    if (qTap || eTap) {
      var want = qTap ? 0 : 1;
      // 浏览器可能把一次极短点击的 down+up 全塞进同一帧，此时 qDown 已是 false，
      // 走不到下面的「蓄力→松开」判定。在这里直接处理同帧短按，否则「再点同键收起」永远失效。
      var sameFrameTap = !(qTap ? qDown : eDown);
      if (sameFrameTap && game.armedSkill === want) {
        game.armedSkill = -1; game.tapKey = -1;   // 再点同键 = 收起
        game.chargeT = 0; game.charging = false;
      } else {
        game.prevArmed = game.armedSkill;        // 记住按下前是否已切出
        game.tapKey = want;
        game.armedSkill = want;                  // 按下即切出（不 toggle，永不死锁）
        game.chargeT = 0; game.charging = false;
      }
    }

    var armed = game.armedSkill;
    var keyHeld = qDown || eDown;
    var anyHold = armed >= 0 && (keyHeld || lDown);

    if (anyHold) {
      game.chargeT = Math.min(1.15, game.chargeT + dt);
      game.charging = true;
    } else if (game.charging && armed >= 0) {
      // 松开 → 按蓄力时长决定「切出」还是「投出」
      if (game.chargeT >= 0.18) {
        var ch = Math.min(1, game.chargeT / 1.15);
        p.throwCharge = ch;
        var ok = w.useSkill(p, armed);
        p.throwCharge = 0;
        if (!ok) DF.UI.toast('战术道具 ' + (armed + 1) + ' 已用完（每回合赠送 1 个，可在购买阶段补购）');
        game.armedSkill = -1;                 // 投完自动切回枪
      } else if (game.tapKey === armed && game.prevArmed === armed) {
        game.armedSkill = -1;                 // 已切出状态下再短点同键 = 收起
      }
      game.charging = false; game.chargeT = 0; game.tapKey = -1;
    }

    var chNow = Math.min(1, game.chargeT / 1.15);
    if (armed >= 0 && p.op && p.op.tac && p.op.tac[armed]) {
      var sk = p.op.tac[armed], eff = sk.eff;
      /* 所有「扔出去 / 射出去」的道具统一走**直线弹道**：从准星射出、
       * 随视角实时转动、无下坠；撞墙按法线反弹最多 2 次，终点 = 实际落点。
       * 旧版把 C4 / 掩体 / 陷阱 / 烟雾都算作「就地部署」画直线，
       * 结果这些道具只在玩家身前几米凭空出现，根本抛不出去。*/
      var thrown = !!(DF.THROWN_EFF && DF.THROWN_EFF[eff]);
      var lob = thrown;
      var arc = thrown;
      var ptSpeed = 28;
      var pt = {
        idx: armed, eff: eff, name: sk.name, lob: lob, arc: arc,
        holding: !!game.charging,
        charge: chNow,
        speed: ptSpeed,
        skill: sk,                    // 预览线必须拿到该道具数据（射程/黏着类型）
        ready: !!(p.skills && p.skills[armed] > 0)
      };
      /* HUD 以前显示「预计 R 米」（理论射程），但地图扩大后掩体变宽，
       * 直线弹道撞墙会反弹（最多 2 次），报出来的距离是最终生效点。
       * 直接读预览线终点，玩家看到的距离 = 手雷真正会到的距离。
       * 只在蓄力（holding）时算：待机不画线，也没必要每帧跑 260 步弹道模拟。*/
      if (pt.holding && arc && DF.predictThrow) {
        // 必须把该道具的数据传进去：红狼手炮 80m、威龙磁吸 23m、蝶遥控烟 115m
        // 各不相同。旧版预览一律按 95m 画，和实弹落点对不上。
        var pp = DF.predictThrow(w, p, ptSpeed, chNow, sk);
        var pe = pp[pp.length - 1];
        if (pe) {
          /* 落点 = 反弹后的最终生效点（水平距离），不是第一撞点。*/
          pt.landDist = Math.round(Math.hypot(pe[0] - p.pos[0], pe[2] - p.pos[2]));
          pt.rebounds = pp.bounces || 0;
          pt.blocked = !!DF.throwParams(w, p, ptSpeed, chNow, sk).hit;
        }
      }
      w.previewThrow = pt;
    } else w.previewThrow = false;

    if (I.hit('KeyV')) { if (!w.useSkill(p, 2)) DF.UI.toast('大招充能不足（靠击杀/安包/拆包充能）'); }

    // G：丢下炸药包（真实爆破可丢 C4，掉了会被任何人捡起）
    if (I.hit('KeyG') && w.bomb.state === 'carried' && w.bomb.carrier === p) {
      w.dropBomb(p);
      DF.UI.toast('已丢下黑潮炸弹（靠近可捡起）');
    }
    // F：下包 / 拆包 / 拾取 / 滑索
    var eDown = I.down('KeyF');
    p.wantPlant = false; p.wantDefuse = false;
    if (eDown) {
      if (w.bomb.state === 'carried' && w.bomb.carrier === p && w.inSite(p)) p.wantPlant = true;
      else if (w.bomb.state === 'planted' && w.tryDefuse(p)) p.wantDefuse = true;
      else if (I.hit('KeyF')) {
        // 拾取掉落装备
        var got = false;
        for (var i = 0; i < w.corpses.length; i++) {
          var c = w.corpses[i];
          if (M.vdist(c.pos, p.pos) < 2.4 && c.weapons.length) {
            var nw = w.makeWeapon(c.weapons[0].id, c.weapons[0].att);
            nw.looted = true;
            p.weapons[0] = nw; p.slot = 0;
            if (c.armor > p.armor) { p.armor = c.armor; p.helmet = c.helmet; }
            c.weapons.shift();
            DF.UI.toast('拾取 ' + nw.def.name + '（下回合可変卖换钱）');
            got = true; break;
          }
        }
        // 滑索
        if (!got) {
          var zips = w.map.zips || [];
          for (var z = 0; z < zips.length; z++) {
            var zp = zips[z];
            if (M.vdist([zp.a[0], p.pos[1], zp.a[2]], p.pos) < 3.2) {
              var zipFrom = [p.pos[0], p.pos[1], p.pos[2]];
              p.pos = [zp.b[0], zp.b[1] + 0.05, zp.b[2]];
              p.vel = [0, 0, 0];
              // 落点安全检查：地图放大后二层平台 / 掩体被拉长，
              // 传送若落进实体，会表现为「一下滑索就卡死在墙里」。
              var zipOk = w.resolveEmbed ? w.resolveEmbed(p) : true;
              var zipShift = Math.hypot(p.pos[0] - zp.b[0], p.pos[2] - zp.b[2]);
              // 滑索起点→落点若被整面墙隔断，等于「穿墙瞬移」；
              // 官方滑索是沿索道走，不会从墙里穿过去。这里拒掉这种传送。
              var swZip = DF.sweepSolids ? DF.sweepSolids(w, zipFrom, p.pos) : null;
              if (swZip && swZip.hit && Math.hypot(swZip.pos[0] - zipFrom[0], swZip.pos[2] - zipFrom[2]) > 0.8) zipOk = false;
              if (!zipOk) {
                p.pos = zipFrom; p.vel = [0, 0, 0];
                DF.UI.toast('滑索路径被掩体挡住，换个位置再试');
                break;
              }
              audio.beep(1200, 0.12, 0.2, 'sine');
              DF.UI.toast('滑索：' + zp.name);
              break;
            }
          }
        }
      }
    }

    // 菜单
    if (I.hit('KeyB')) {
      if (DF.UI.buyOpen()) { DF.UI.closeBuy(); lock(); }
      else DF.UI.openBuy(), unlock();
    }
    DF.UI.scoreboard(w, m, I.down('Tab'));
  }

  /* ----------------------------------------------------------- 相机 */
  function updateCamera(dt) {
    var w = game.world, p = w.local, cam = game.cam;
    if (p.alive) {
      var st = DF.STANCE[p.stance];
      cam.pos = w.eyePos(p);          // 含侧身探头偏移
      cam.yaw = p.yaw + p.recoilYaw;
      cam.pitch = M.clamp(p.pitch + p.recoil, -1.5, 1.5);
      var wp = p.weapons[p.slot];
      var zoom = wp ? wp.zoom : 1;
      cam.fov = M.lerp(78, 78 / zoom, p.adsT);
      w.spectate = null;
    } else {
      var mates = w.players.filter(function (q) { return q.alive && q.side === p.side; });
      var t = mates[0];
      if (t) {
        w.spectate = t;
        var st2 = DF.STANCE[t.stance];
        cam.pos = [t.pos[0], t.pos[1] + st2.eye, t.pos[2]];
        cam.yaw = t.yaw; cam.pitch = t.pitch; cam.fov = 78;
      } else {
        cam.pos = [p.pos[0], p.pos[1] + 1.7, p.pos[2]];
        cam.fov = 78;
      }
    }
  }

  /* --------------------------------------------------------- 主循环 */
  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (game.running) {
      var w = game.world, m = game.match;
      var buyOpen = DF.UI.buyOpen();
      var active = !game.paused && !buyOpen;
      if (!game.paused && buyOpen && m && m.phase === 'buy') {
        // 购买菜单打开时丢弃蓄力，避免预览线卡在画面上
        w.previewThrow = false;
        game.armedSkill = -1; game.chargeT = 0; game.charging = false; game.tapKey = -1;
        // 购买菜单打开时：回合倒计时照常推进（否则购买时间无限），世界静止
        m.update(dt);
        w.update(0.0001);
        updateCamera(dt);
        view.draw(w, m, game.cam);
        DF.UI.update(w, m, dt);
        if (m.phase !== game.lastPhase) {
          if (m.phase === 'live') { DF.UI.closeBuy(); DF.UI.hideRoundEnd(); lock(); }
          game.lastPhase = m.phase;
        }
        input.endFrame();
        requestAnimationFrame(frame);
        return;
      }
      if (active) {
        handleInput(dt);
        for (var i = 0; i < w.players.length; i++) {
          var q = w.players[i];
          if (q.isBot) {
            if (q.alive) DF.AI.update(w, q, dt, m);
            else q.moveDir = [0, 0];
          }
        }
        w.update(dt);
        m.update(dt);
        updateCamera(dt);
        // 可破坏墙体被炸开后：重建导航网格与静态渲染几何（偶发，约数毫秒）
        if (w.mapDirty) {
          w.mapDirty = false;
          w.nav = DF.NAV.build(w.map);
          view.loadMap(w.map);
        }
      } else {
        // 暂停 / 购买时世界静止
        w.update(0.0001);
      }
      // 阶段切换
      if (m.phase !== game.lastPhase) {
        if (m.phase === 'buy') { DF.UI.hideRoundEnd(); DF.UI.openBuy(); unlock(); }
        if (m.phase === 'live') { DF.UI.closeBuy(); DF.UI.hideRoundEnd(); lock(); }
        if (m.phase === 'over') DF.UI.roundEnd(m);
        if (m.phase === 'done') { DF.UI.matchEnd(m); unlock(); }
        game.lastPhase = m.phase;
      }
      view.draw(w, m, game.cam);
      DF.UI.update(w, m, dt);
    }
    input.endFrame();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // 改枪台（开局前）
  var btnLo = document.getElementById('btn-loadout');
  if (btnLo) btnLo.onclick = function () { DF.UI.openLoadout(); };
  var btnLoClose = document.getElementById('btn-lo-close');
  if (btnLoClose) btnLoClose.onclick = function () { DF.UI.closeLoadout(); };

  // 首帧：把开始界面显示出来
  DF.UI.showMenu();
})(window);
