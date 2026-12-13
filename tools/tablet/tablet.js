/* =============================================================================
 *  平板触屏适配层（单文件版内嵌）
 *
 *  设计原则：**不改任何游戏逻辑**。把触摸操作翻译成原 PC 版 DF.Input 的
 *  keys / pressed / mouse.dx|dy / mouse.left|right / mouse.wheel，
 *  于是 main.js 的 handleInput、两段式捏雷、CS 式急停、FOV 缩放灵敏度、
 *  购买阶段锁定、AI、道具物理、音效等全部原样工作。
 *
 *  PC 版依赖 pointerlock（平板 Safari/Chrome 不支持），这里做三件事：
 *    · input.locked 逻辑上恒为 true（视角照常处理）
 *    · 拦截 pointerlockchange / mousemove，避免被判成暂停 / 视角乱跳
 *    · requestPointerLock / exitPointerLock 变成空操作
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF, doc = document;
  var coarse = (root.matchMedia && root.matchMedia('(pointer: coarse)').matches) ||
               (root.navigator && root.navigator.maxTouchPoints > 0) ||
               ('ontouchstart' in root);
  var force = /[?&]tablet=1/.test(root.location.search);
  var T = { on: coarse || force, input: null, pending: {}, stick: null, look: null };
  DF.__TAB = T;
  if (!T.on) return;                 // 桌面打开同一个 HTML = 原版 PC 体验
  doc.body.classList.add('tab-on');
  var $ = function (id) { return doc.getElementById(id); };

  /* ------------------------------------------------------ Input 包装 */
  var Orig = DF.Input;
  function TabInput(canvas) {
    Orig.call(this, canvas);
    this.canvas = canvas;
    this.locked = true;             // 触屏不需要指针锁，但视角逻辑要求 locked
    this.sens = 0.0034;             // 触屏拖动基准灵敏度；开镜仍按 FOV/78 缩放
    T.input = this;
    if (canvas) canvas.requestPointerLock = function () {};
  }
  TabInput.prototype = Orig.prototype;
  DF.Input = TabInput;
  TabInput.prototype.requestLock = function () {};   // 不请求指针锁
  if (doc.exitPointerLock) doc.exitPointerLock = function () {};

  /* capture 阶段抢在 core.js 的 Input 构造 / main.js 的帧回调之前注册，
   * 同 target 上按注册顺序执行，stopImmediatePropagation 能挡住后面两个。*/
  doc.addEventListener('pointerlockchange', function (e) { e.stopImmediatePropagation(); }, true);
  doc.addEventListener('mousemove', function (e) { e.stopImmediatePropagation(); }, true);

  /* endFrame 里把本帧的虚拟「按下沿」注入 pressed，供 I.hit() 读取；
   * 与原版 endFrame 清空 pressed 的时机完全一致，不会重复触发。*/
  var origEnd = TabInput.prototype.endFrame;
  TabInput.prototype.endFrame = function () {
    origEnd.call(this);
    for (var k in T.pending) if (T.pending[k]) this.pressed[k] = true;
    T.pending = {};
    syncVisible();
  };

  /* ------------------------------------------------ 竖屏→横屏坐标逆变换
   * #app 在竖屏下 rotate(90deg)（CSS 顺时针）。设视口 VW×VH，
   * 未旋转的 #app 布局尺寸 W×H（竖屏时 W=VH、H=VW），旋转中心 = 视口中心。
   * CSS 顺时针旋转把 (x,y) 映成 (-y,x)，反解：
   *   局部 x = 屏幕 y - VH/2 + W/2
   *   局部 y = VW/2 - 屏幕 x + H/2
   * 于是「屏幕坐标 → 游戏画面坐标」；横屏时原样返回。*/
  function rotActive() {
    return T.on && !!(root.matchMedia && root.matchMedia('(orientation: portrait)').matches);
  }
  function toLocal(sx, sy) {
    if (!rotActive()) return [sx, sy];
    var app = $('app'); if (!app) return [sx, sy];
    var VW = root.innerWidth, VH = root.innerHeight;
    var W = app.clientWidth, H = app.clientHeight;   // 不受 transform 影响的布局尺寸
    return [sy - VH / 2 + W / 2, VW / 2 - sx + H / 2];
  }
  T.toLocal = toLocal; T.rotActive = rotActive;

  /* ------------------------------------------------------ 状态注入 */
  function keyDown(code, on, edge) {
    var I = T.input; if (!I) return;
    if (on && edge && !I.keys[code]) T.pending[code] = true;
    I.keys[code] = !!on;
  }
  function tapWheel() { if (T.input) T.input.mouse.wheel += 1; }

  /* ------------------------------------------------------ 显隐 */
  function syncVisible() {
    var ui = $('tab-ui'); if (!ui) return;
    var g = DF.game;
    var vis = !!(g && g.running && !g.paused && !DF.UI.buyOpen() &&
      $('menu').classList.contains('hide') &&
      $('loadout').classList.contains('hide') &&
      $('matchend').classList.contains('hide') &&
      $('roundend').classList.contains('hide'));
    /* 计分板不计入：按住 Tab 时它盖住触控层，但按钮的 pointercapture
     * 仍需能收到 pointerup；隐藏 #tab-ui 会让计分板卡住松不开。*/
    ui.classList.toggle('hide', !vis);
    if (!vis) releaseAll();
  }
  T.syncVisible = syncVisible;

  function releaseAll() {
    var I = T.input; if (!I) return;
    for (var k in I.keys) I.keys[k] = false;
    I.mouse.left = false; I.mouse.right = false;
    T.pending = {};
    resetStick();
    var bs = doc.querySelectorAll('#tab-ui button.pressed');
    for (var i = 0; i < bs.length; i++) bs[i].classList.remove('pressed');
  }

  /* ------------------------------------------------------ 按钮 */
  var ACTIONS = {
    fire:  { down: function () { if (T.input) T.input.mouse.left = true; },
             up:   function () { if (T.input) T.input.mouse.left = false; } },
    ads:   { down: function () { if (T.input) T.input.mouse.right = true; },
             up:   function () { if (T.input) T.input.mouse.right = false; } },
    pause: { down: function () {
               var g = DF.game; if (!g) return;
               g.paused = true;
               $('pause').classList.remove('hide');
               if (g.world) { g.world.previewThrow = false; g.armedSkill = -1; g.charging = false; }
             } }
  };

  function bindAction(btn) {
    var act = btn.getAttribute('data-act');
    var a;
    if (act === 'tap:wheel') a = { down: tapWheel };
    else if (act.indexOf('hold:') === 0 || act.indexOf('tap:') === 0) {
      var code = act.split(':')[1];   // tap: 是 4 字符、hold: 是 5 字符，不能用固定 slice
      a = { down: function () { keyDown(code, true, true); },
            up:   function () { keyDown(code, false, false); } };
    } else a = ACTIONS[act] || null;
    if (!a) return;
    var pid = null;
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation();
      pid = e.pointerId;
      try { btn.setPointerCapture(pid); } catch (er) {}
      btn.classList.add('pressed');
      $('tab-ui').classList.add('engaged');
      a.down && a.down();
    });
    var end = function (e) {
      if (pid !== null && e.pointerId !== pid) return;
      pid = null; btn.classList.remove('pressed');
      a.up && a.up();
    };
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    btn.addEventListener('lostpointercapture', end);
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  var btns = doc.querySelectorAll('#tab-ui [data-act]');
  for (var i = 0; i < btns.length; i++) bindAction(btns[i]);

  /* ------------------------------------------------------ 右半屏拖动瞄准 */
  var look = $('tab-look');
  if (look) {
    var lpid = null, lx = 0, ly = 0;
    look.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      lpid = e.pointerId; lx = e.clientX; ly = e.clientY;
      try { look.setPointerCapture(lpid); } catch (er) {}
      $('tab-ui').classList.add('engaged');
    });
    look.addEventListener('pointermove', function (e) {
      if (e.pointerId !== lpid || !T.input) return;
      e.preventDefault();
      var cur = toLocal(e.clientX, e.clientY), prv = toLocal(lx, ly);
      T.input.mouse.dx += cur[0] - prv[0];
      T.input.mouse.dy += cur[1] - prv[1];
      lx = e.clientX; ly = e.clientY;
    });
    var lookEnd = function (e) { if (e.pointerId === lpid) lpid = null; };
    look.addEventListener('pointerup', lookEnd);
    look.addEventListener('pointercancel', lookEnd);
    look.addEventListener('lostpointercapture', lookEnd);
    look.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  /* ------------------------------------------------------ 左摇杆（8 向） */
  var stick = $('tab-stick'), knob = $('tab-knob');
  var spid = null, scx = 0, scy = 0, srad = 60;
  function resetStick() {
    spid = null;
    if (knob) knob.style.transform = 'translate(0px, 0px)';
    if (T.input) for (var c = 0; c < MOVE_KEYS.length; c++) T.input.keys[MOVE_KEYS[c]] = false;
  }
  var MOVE_KEYS = ['KeyW', 'KeyS', 'KeyA', 'KeyD'];
  function stickMove(dx, dy) {
    var I = T.input; if (!I) return;
    var len = Math.hypot(dx, dy), k = len > srad ? srad / len : 1;
    var vx = dx * k, vy = dy * k;
    if (knob) knob.style.transform = 'translate(' + vx.toFixed(1) + 'px,' + vy.toFixed(1) + 'px)';
    var nx = vx / srad, ny = vy / srad, th = 0.32;
    I.keys.KeyW = ny < -th; I.keys.KeyS = ny > th;
    I.keys.KeyA = nx < -th; I.keys.KeyD = nx > th;
  }
  if (stick) {
    stick.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation();
      var r = stick.getBoundingClientRect();
      var c = toLocal(r.left + r.width / 2, r.top + r.height / 2);
      scx = c[0]; scy = c[1]; srad = stick.clientWidth * 0.39;
      spid = e.pointerId;
      try { stick.setPointerCapture(spid); } catch (er) {}
      $('tab-ui').classList.add('engaged');
      var q0 = toLocal(e.clientX, e.clientY);
      stickMove(q0[0] - scx, q0[1] - scy);
    });
    stick.addEventListener('pointermove', function (e) {
      if (e.pointerId !== spid) return;
      e.preventDefault();
      var q = toLocal(e.clientX, e.clientY);
      stickMove(q[0] - scx, q[1] - scy);
    });
    var stickEnd = function (e) { if (e.pointerId === spid) resetStick(); };
    stick.addEventListener('pointerup', stickEnd);
    stick.addEventListener('pointercancel', stickEnd);
    stick.addEventListener('lostpointercapture', stickEnd);
    stick.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  /* ------------------------------------------------------ 灵敏度 */
  var sens = $('tab-sens');
  if (sens) {
    var saved = 100;
    try { saved = parseInt(root.localStorage.getItem('df_tab_sens') || '100', 10) || 100; } catch (er) {}
    sens.value = String(saved);
    function applySens() {
      var v = parseInt(sens.value, 10) / 100;
      if (T.input) T.input.sens = 0.0034 * v;
      try { root.localStorage.setItem('df_tab_sens', sens.value); } catch (er) {}
    }
    applySens();
    sens.addEventListener('input', applySens);
    sens.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  }

  /* 切后台 / 失焦：清掉按住状态，避免回来后角色一直走或一直开火 */
  root.addEventListener('blur', releaseAll);
  doc.addEventListener('visibilitychange', function () { if (doc.hidden) releaseAll(); });
  root.addEventListener('orientationchange', function () { releaseAll(); });
})(window);
