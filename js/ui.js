/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  ui.js
 *  HUD / 小地图 / 购买菜单 / 计分板 / 结算面板 / 开始界面
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }

  var UI = {
    hooks: {}, killfeed: [], minimap: null, mmCtx: null, buySel: { slot: 0, weapon: 'm4a1', att: { sight: 'iron', muzzle: 'none', barrel: 'std', grip: 'none', reargrip: 'std', stock: 'std', mag: 'std' } },
    toastT: 0
  };

  /* ------------------------------------------------------------- 初始化 */
  UI.init = function (hooks) {
    this.hooks = hooks || {};
    this.buildMenu();
    this.buildBuy();
    var mm = $('minimap');
    this.minimap = mm; this.mmCtx = mm.getContext('2d');
  };

  /* ------------------------------------------------------- 开始界面 */
  UI.buildMenu = function () {
    var self = this;
    var mapWrap = $('menu-maps'); clear(mapWrap);
    DF.MAPS.forEach(function (m, i) {
      var c = el('div', 'card' + (i === 0 ? ' sel' : ''));
      c.appendChild(el('div', 'card-title', m.name));
      c.appendChild(el('div', 'card-code', m.code));
      c.appendChild(el('div', 'card-desc', m.desc));
      c.onclick = function () {
        mapWrap.querySelectorAll('.card').forEach(function (x) { x.classList.remove('sel'); });
        c.classList.add('sel'); self.mapId = m.id;
        var struct = m.levels.length > 1 ? '多层立体（含检修管道与滑索）'
          : (m.solids.some(function (s) { return s.tag === 'breakable'; }) ? '含可破坏墙体（炸开可撕出新路线）' : '三路布局');
        $('menu-mapinfo').textContent = '包点：A / B　·　结构：' + struct;
      };
      mapWrap.appendChild(c);
    });
    this.mapId = DF.MAPS[0].id;

    var opWrap = $('menu-ops'); clear(opWrap);
    var clsName = { '突击': 'c-assault', '侦察': 'c-recon', '支援': 'c-support', '工程': 'c-eng' };
    DF.OPERATORS.forEach(function (o, i) {
      var c = el('div', 'op' + (i === 0 ? ' sel' : ''));
      c.appendChild(el('div', 'op-name', o.name));
      c.appendChild(el('div', 'op-cls ' + (clsName[o.cls] || ''), o.cls));
      c.onclick = function () {
        opWrap.querySelectorAll('.op').forEach(function (x) { x.classList.remove('sel'); });
        c.classList.add('sel'); self.opId = o.id;
        $('menu-opinfo').innerHTML =
          '<b>' + o.full + '　·　' + o.cls + '</b><br>' +
          '<span class="k">被动</span> ' + o.passive.name + '：' + o.passive.desc + '<br>' +
          '<span class="k">战术1（Q）</span> ' + o.tac[0].name + '（' + o.price[0] + '）' + (o.core === 0 ? ' <b>[每回合赠送]</b>' : '') +
            ' <span class="dim small">CD ' + (o.tac[0].cd || '-') + 's · 上限 ' + (o.tac[0].max || 2) + '</span><br>' +
            '<span class="dim small">　' + (o.tac[0].official || '') + '</span><br>' +
          '<span class="k">战术2（E）</span> ' + o.tac[1].name + '（' + o.price[1] + '）' + (o.core === 1 ? ' <b>[每回合赠送]</b>' : '') +
            ' <span class="dim small">CD ' + (o.tac[1].cd || '-') + 's · 上限 ' + (o.tac[1].max || 2) + '</span><br>' +
            '<span class="dim small">　' + (o.tac[1].official || '') + '</span><br>' +
          '<span class="k">大招（V）</span> ' + o.ult.name + '：' + o.ult.desc + '　<span class="dim">（不可购买，靠击杀/安包/拆包充能）</span>' +
          '<br><span class="dim small">官方规则：每回合只白送 1 件核心装备，另一件需购买阶段（B）花钱买；本模式没有通用投掷物。</span>';
      };
      opWrap.appendChild(c);
    });
    this.opId = DF.OPERATORS[0].id;
    $('btn-start').onclick = function () {
      $('menu').classList.add('hide');
      self.hooks.start && self.hooks.start(self.mapId, self.opId);
    };
    $('menu-rules').innerHTML =
      '<b>模式规则（按官方数值还原）</b><br>' +
      '· 5v5 回合制 · 单回合 1 分 55 秒 · 开局 30 秒购买<br>' +
      '· 下包 4 秒 / 拆包 6 秒（期间不能移动开火）· 引爆倒计时 50 秒<br>' +
      '· 半场 6 回合后攻守互换 · 常规赛先拿 7 分获胜<br>' +
      '· 12 回合打完 6:6 → 投票决定平局或加赛<br>' +
      '· 加时赛：每回合攻防转换 · 资金固定 6000 · 先到 8 分获胜<br>' +
      '· 手枪局固定 800 · 改枪只能在开局前完成（局内不可改）· 击杀可拾取敌方装备变卖<br>' +
      '· 护甲为头盔+护甲一套，头盔不能单独买，补满需买全套 1000<br>' +
      '· 战术道具每回合赠送 1 个，一回合内用完即无 · 本模式无投掷物';
  };
  UI.showMenu = function () { $('menu').classList.remove('hide'); this.refreshLoadoutSummary(); this.refreshRank(); this.refreshSfx(); };

  /* --------------------------------------------------------- 音效状态 */
  UI.refreshSfx = function () {
    var box = document.getElementById('menu-sfx'); if (!box) return;
    var isFile = location.protocol === 'file:';
    var s = (DF.game && DF.game.world && DF.game.world.sfx) ? DF.game.world.sfx : null;
    var realN = 0, totalN = 0;
    if (s && s.bank) {
      for (var g in s.bank) { if (g === 'mech') continue; totalN++; if (s.bank[g] && s.bank[g].length) realN++; }
    }
    var html;
    var blocked = isFile || (s && s.fileBlocked);
    if (blocked) {
      html = '<div class="dim">当前为 <b>file://</b> 直接打开，浏览器会拦截素材加载，' +
        '已自动使用<b>程序合成音</b>（按真实枪械声学数据合成，33 把枪各有独立参数）。</div>' +
        '<div class="dim small">要听真实枪声录音：先运行 <b>tools/fetch_sfx.py</b> 下载，' +
        '再运行 <b>start.sh</b>（Windows 用 start.bat）启动本地服务器。</div>';
    } else if (s && realN > 0) {
      html = '<div>真实枪声素材：<b class="accent">' + realN + ' / ' + totalN +
        '</b> 个类别已加载</div><div class="dim small">其余类别自动回退到程序合成音。</div>';
    } else if (s) {
      html = '<div class="dim">未检测到真实素材，当前使用<b>程序合成音</b>' +
        '（按真实枪械声学数据合成，33 把枪各有独立参数）。</div>' +
        '<div class="dim small">下载真实录音：运行 <b>tools/fetch_sfx.py</b>。</div>';
    } else {
      html = '<div class="dim">开始一局后显示音效状态。</div>';
    }
    // 音频引擎实时状态：挂起时给明确提示（之前「玩着没声音」无法自查）
    var a = DF.game && DF.game.audio;
    if (a) {
      var st = a.ctx ? a.ctx.state : '未初始化';
      var ok = st === 'running';
      html += '<div class="dim small" style="margin-top:6px">音频引擎：<b class="' +
        (ok ? 'accent' : '') + '">' + (ok ? '运行中' : st) + '</b>' +
        (a.ctx ? '　活动声部 ' + a._voices + ' / ' + a.MAX_VOICES : '') +
        (ok ? '' : '　→ 点击画面或按任意键恢复') + '</div>';
    }
    box.innerHTML = html;
  };

  /* --------------------------------------------------------- 段位显示 */
  UI.refreshRank = function () {
    var box = document.getElementById('menu-rank'); if (!box) return;
    var r = DF.loadRank(), rk = DF.rankOf(r.score);
    var nextIdx = rk.idx + 1;
    var nextTxt = nextIdx < DF.RANKS.length
      ? '　→ 距 <b>' + DF.RANKS[nextIdx].name + '</b> 还差 ' + (DF.RANKS[nextIdx].base - r.score) + ' 分'
      : '　已封顶';
    var placing = !r.placed;
    box.innerHTML = '<div class="rank-badge"><span class="rank-name">' + rk.label + '</span>' +
      '<span class="rank-score">' + r.score + ' 分</span></div>' +
      '<div class="dim">' + (placing ? '定级赛剩余 <b>' + Math.max(0, 5 - (r.wins + r.losses)) + '</b> 场（定级赛只加分不扣分）' : '战绩 ' + r.wins + ' 胜 ' + r.losses + ' 负') + nextTxt + '</div>' +
      '<div class="dim small">对局 AI 强度随段位提升：当前基准实力 <b>' + rk.skill + '</b>/100</div>';
  };

  /* --------------------------------------------- 战术改装台（开局前专用） */
  // 官方：改枪在「战术改装」界面完成，保存方案后带入对局；进入对局后不能再改配件。
  UI.openLoadout = function () {
    var self = this;
    var ov = document.getElementById('loadout');
    if (!ov) return;
    ov.classList.remove('hide');
    this.buildLoadout();
  };
  UI.closeLoadout = function () {
    var ov = document.getElementById('loadout');
    if (ov) ov.classList.add('hide');
    this.refreshLoadoutSummary();
  };
  UI.loadoutSel = { weapon: 'm4a1' };
  UI.buildLoadout = function () {
    var self = this;
    var wrap = document.getElementById('lo-weapons'); if (!wrap) return; clear(wrap);
    var tiers = [['pistol', '手枪'], ['standard', '标准'], ['elite', '精锐'], ['special', '特种']];
    tiers.forEach(function (t) {
      wrap.appendChild(el('div', 'buy-tier', t[1] + '档（改装预算 ' + DF.TIERS[t[0]].budget + '）'));
      var row = el('div', 'buy-row');
      DF.WEAPONS.filter(function (w) { return w.tier === t[0]; }).forEach(function (w) {
        var b = el('div', 'wbtn', w.name + '　' + w.price);
        b.dataset.id = w.id;
        b.onclick = function () { self.loadoutSel.weapon = w.id; self.refreshLoadout(); };
        row.appendChild(b);
      });
      wrap.appendChild(row);
    });
    var attWrap = document.getElementById('lo-attach'); if (!attWrap) return; clear(attWrap);
    Object.keys(DF.ATTACH).forEach(function (slot) {
      var a = DF.ATTACH[slot];
      var line = el('div', 'att-line');
      line.appendChild(el('span', 'att-name', a.name));
      a.opts.forEach(function (o) {
        var b = el('span', 'att-opt', o.name + (o.cost ? '(' + o.cost + ')' : ''));
        b.dataset.slot = slot; b.dataset.id = o.id;
        b.onclick = function () {
          var att = DF.getLoadout(self.loadoutSel.weapon);
          att[slot] = o.id;
          DF.setLoadout(self.loadoutSel.weapon, att);
          self.refreshLoadout();
        };
        line.appendChild(b);
      });
      attWrap.appendChild(line);
    });
    this.refreshLoadout();
  };
  UI.refreshLoadout = function () {
    var self = this, id = this.loadoutSel.weapon;
    var def = DF.weaponById(id), att = DF.getLoadout(id);
    var w = { def: def, att: att };
    // 用真实 applyAttach 计算花费
    var probe = DF.game && DF.game.world ? DF.game.world.makeWeapon(id, att) : null;
    var cost = probe ? probe.attCost : 0;
    var budget = DF.TIERS[def.tier].budget;
    var over = cost > budget;
    var elName = document.getElementById('lo-name'); if (elName) elName.textContent = def.name + '　售价 ' + def.price + ' + 改装 ' + cost + ' = ' + (def.price + cost);
    var elBud = document.getElementById('lo-budget');
    if (elBud) { elBud.textContent = '改装花费 ' + cost + ' / 上限 ' + budget + (over ? '　超出上限！' : ''); elBud.className = over ? 'warn' : ''; }
    var ws = document.querySelectorAll('#lo-weapons .wbtn');
    for (var i = 0; i < ws.length; i++) ws[i].classList.toggle('sel', ws[i].dataset.id === id);
    var as = document.querySelectorAll('#lo-attach .att-opt');
    for (var j = 0; j < as.length; j++) as[j].classList.toggle('sel', att[as[j].dataset.slot] === as[j].dataset.id);
  };
  UI.refreshLoadoutSummary = function () {
    var box = document.getElementById('menu-loadout'); if (!box) return;
    var n = Object.keys(DF.LOADOUT).length;
    var m4 = DF.getLoadout('m4a1');
    box.innerHTML = '已为 <b>' + n + '</b> 把武器保存了改装方案。进入对局后按预设购买，局内不可再改配件。' +
      '<br><span class="dim">示例 · M4A1：' + DF.ATTACH.sight.opts.filter(function (o) { return o.id === m4.sight; })[0].name +
      ' / ' + DF.ATTACH.grip.opts.filter(function (o) { return o.id === m4.grip; })[0].name +
      ' / ' + DF.ATTACH.stock.opts.filter(function (o) { return o.id === m4.stock; })[0].name + '</span>';
  };

  /* --------------------------------------------------------- 购买菜单 */
  UI.buildBuy = function () {
    var self = this;
    var wrap = $('buy-weapons'); clear(wrap);
    var tiers = [['pistol', '手枪'], ['standard', '标准'], ['elite', '精锐'], ['special', '特种']];
    tiers.forEach(function (t) {
      var h = el('div', 'buy-tier', t[1] + '档（改装预算 ' + DF.TIERS[t[0]].budget + '）');
      wrap.appendChild(h);
      var row = el('div', 'buy-row');
      DF.WEAPONS.filter(function (w) { return w.tier === t[0]; }).forEach(function (w) {
        var b = el('div', 'wbtn', w.name + '　' + w.price);
        b.onclick = function () { self.buySel.weapon = w.id; self.refreshBuy(); };
        b.dataset.id = w.id;
        row.appendChild(b);
      });
      wrap.appendChild(row);
    });
    // 局内购买阶段：改枪已被锁定，只展示该枪在「战术改装」里预设好的配件，不可点改
    var attWrap = $('buy-attach'); clear(attWrap);
    attWrap.appendChild(el('div', 'dim', '配件已锁定（改枪需在开局前的战术改装台完成）'));
    var prev = el('div', 'att-preview'); attWrap.appendChild(prev);
    attWrap.dataset.readonly = '1';
    // 本模式没有投掷物（用户确认），商店不提供投掷道具栏
    var utilWrap = $('buy-util'); if (utilWrap) { clear(utilWrap); utilWrap.appendChild(el('div', 'dim', '本模式无投掷物')); }
  };
  UI.refreshBuy = function () {
    var self = this, m = DF.game.match, p = DF.game.world.local;
    $('buy-money').textContent = p.money;
    var def = DF.weaponById(this.buySel.weapon);
    // 局内只能用局外预设方案
    this.buySel.att = DF.getLoadout(this.buySel.weapon);
    var priceInfo = m.priceOf(this.buySel.weapon, this.buySel.att);
    $('buy-selected').textContent = def.name + '　' + priceInfo + ' 金币';
    var probe = DF.game.world.makeWeapon(this.buySel.weapon, this.buySel.att);
    var over = probe.attCost > DF.TIERS[def.tier].budget;
    $('buy-budget').textContent = '改装花费 ' + probe.attCost + ' / 上限 ' + DF.TIERS[def.tier].budget + (over ? '　超出上限！' : '');
    $('buy-budget').className = over ? 'warn' : '';
    $('buy-warn').textContent = over ? '改装预算超出该档位上限，无法购买' : '';
    // 高亮
    var ws = document.querySelectorAll('#buy-weapons .wbtn');
    for (var i = 0; i < ws.length; i++) ws[i].classList.toggle('sel', ws[i].dataset.id === this.buySel.weapon);
    // 只读预览：列出预设配件名
    var prev = document.querySelector('#buy-attach .att-preview');
    if (prev) {
      clear(prev);
      Object.keys(DF.ATTACH).forEach(function (slot) {
        var a = DF.ATTACH[slot];
        var picked = null;
        a.opts.forEach(function (o) { if (o.id === self.buySel.att[slot]) picked = o; });
        if (!picked) picked = a.opts[0];
        var line = el('div', 'att-line');
        line.appendChild(el('span', 'att-name', a.name));
        line.appendChild(el('span', 'att-fixed', picked.name + (picked.cost ? '（' + picked.cost + '）' : '')));
        prev.appendChild(line);
      });
    }
    // 当前装备
    var eq = $('buy-equipped'); clear(eq);
    [0, 1].forEach(function (i) {
      var w = p.weapons[i];
      var d = el('div', 'eq-line');
      d.appendChild(el('span', 'eq-slot', i === 0 ? '主武器' : '副武器'));
      var eqTxt = w ? (w.def.name + (w.modified ? '（已改枪 +' + w.attCost + '）' : '') + (w.looted ? '【拾取】' : '')) : '空';
      d.appendChild(el('span', '', eqTxt));
      if (w && (w.looted || i === 1)) {
        var sb = el('span', 'eq-btn', '变卖');
        sb.onclick = function () { self.toast(m.sellLooted(p, i).msg); self.refreshBuy(); };
        d.appendChild(sb);
      }
      eq.appendChild(d);
    });
    var ar = el('div', 'eq-line');
    ar.appendChild(el('span', 'eq-slot', '护甲'));
    var E = DF.RULES.ECON || {};
    var fullPrice = E.HELMET_ARMOR_PRICE || 1000, armPrice = E.ARMOR_PRICE || 600;
    var needArm = p.armor < (DF.RULES.ARMOR_MAX || 100) || !p.helmet;
    ar.appendChild(el('span', '', (p.armor | 0) + '/100' + (p.helmet ? '　⛑头盔+护甲已补满' : '　⚠ 无头盔')));
    if (needArm) {
      var canFull = p.money >= fullPrice && !(p.armor >= 100 && p.helmet);
      if (canFull) {
        var bF = el('span', 'eq-btn', '买全套 ' + fullPrice + '（头盔+护甲）');
        bF.onclick = function () { self.toast(m.buyArmor(p, true).msg); self.refreshBuy(); };
        ar.appendChild(bF);
      }
      if (p.money >= armPrice && p.armor < 100) {
        var bA = el('span', 'eq-btn', '单护甲 ' + armPrice + '（不含头盔）');
        bA.onclick = function () { self.toast(m.buyArmor(p, false).msg); self.refreshBuy(); };
        ar.appendChild(bA);
      }
    }
    eq.appendChild(ar);
    // 醒目提示：没买护甲会明显吃亏（AI 每回合都买满，减伤 35%）
    var warnEl = $('buy-armor-warn');
    if (warnEl) {
      if (!p.helmet || p.armor < 100) {
        warnEl.style.display = '';
        warnEl.innerHTML = '⚠ <b>未装备护甲 / 头盔</b>：AI 每回合都会买满（减伤 ' +
          Math.round((DF.RULES.ARMOR_MITIGATION || 0.35) * 100) + '%），你不买会觉得「对面血很厚」。' +
          '护甲 600（单）／头盔+护甲 ' + fullPrice + '（全套）。';
      } else warnEl.style.display = 'none';
    }
    // 技能
    var sk = $('buy-skills'); clear(sk);
    p.op.tac.forEach(function (t, i) {
      var cap = t.max || 2, have = p.skills[i] || 0;
      var line = el('div', 'eq-line');
      line.appendChild(el('span', 'eq-slot', ['Q', 'E'][i]));
      line.appendChild(el('span', '', t.name + '　' + p.op.price[i] + '　持有 ' + have + '/' + cap));
      var b = el('span', 'eq-btn', have >= cap ? '已满' : '购买');
      if (have < cap) b.onclick = function () { self.toast(m.buySkill(p, i).msg); self.refreshBuy(); };
      line.appendChild(b);
      sk.appendChild(line);
    });
    var ul = el('div', 'eq-line');
    ul.appendChild(el('span', 'eq-slot', 'V'));
    ul.appendChild(el('span', '', p.op.ult.name + '　充能 ' + Math.floor(p.ult) + '%'));
    sk.appendChild(ul);
  };
  UI.openBuy = function () {
    if (DF.game.match.phase !== 'buy') { this.toast('只能在购买阶段（30 秒）购买'); return; }
    this.refreshBuy(); $('buy').classList.remove('hide');
  };
  UI.closeBuy = function () { $('buy').classList.add('hide'); };
  UI.buyOpen = function () { return !$('buy').classList.contains('hide'); };

  /* ------------------------------------------------------------- 提示 */
  UI.toast = function (msg) { var t = $('toast'); t.textContent = msg; t.classList.remove('hide'); this.toastT = 2.2; };

  /* ------------------------------------------------------------- HUD */
  var _sfxRefreshT = 0;
  UI.update = function (world, match, dt) {
    _sfxRefreshT -= dt;
    if (_sfxRefreshT <= 0) { _sfxRefreshT = 2.5; UI.refreshSfx(); }
    var p = world.local;
    if (!p) return;
    var self = this;
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) $('toast').classList.add('hide'); }

    // 生命 / 护甲 / 弹药 / 经济
    $('hp-val').textContent = Math.max(0, Math.round(p.hp));
    $('hp-bar').style.width = Math.max(0, p.hp) + '%';
    $('ar-val').textContent = Math.round(p.armor) + (p.helmet ? ' ⛑' : '');
    $('ar-wrap').style.display = p.armor > 0 ? '' : 'none';
    var w = p.weapons[p.slot];
    $('ammo').innerHTML = w ? (w.mag + ' <span class="dim">/ ' + w.reserve + '</span>') : '-';
    $('wname').textContent = w ? w.def.name + (w.modified ? ' ✦' : '') : '';
    $('money').textContent = p.money;
    var zone = world.zoneAt(p.pos);
    $('opname').textContent = p.op.name + ' · ' + p.op.cls + (zone ? '　【' + zone + '】' : '');

    // 顶部：比分 / 回合 / 计时
    var sd = match.scoreDisplay();
    $('score').innerHTML = '<span class="t0">' + sd.me + '</span> : <span class="t1">' + sd.opp + '</span>';
    $('round-no').textContent = '第 ' + match.roundNo + ' 回合' + (match.overtime ? '（加时）' : '');
    var t = Math.max(0, match.timer);
    $('timer').textContent = (t >= 60 ? Math.floor(t / 60) + ':' : '') + ('' + Math.floor(t % 60)).padStart(2, '0') + (t < 60 && t % 1 >= 0.5 ? '' : '');
    $('timer').className = (match.phase === 'live' && t < 20) ? 'urgent' : '';
    $('phase').textContent = match.phase === 'buy' ? '购买阶段' : (match.phase === 'live' ? (p.team === 'atk' ? '进攻方' : '防守方') : '回合结束');
    var atkAlive = 0, defAlive = 0;
    world.players.forEach(function (q) { if (q.alive) { if (q.team === 'atk') atkAlive++; else defAlive++; } });
    $('alive').innerHTML = '<span class="t1">攻 ' + atkAlive + '</span>　<span class="t0">守 ' + defAlive + '</span>';

    // 炸弹
    var b = world.bomb, bw = $('bombwrap');
    if (b.state === 'planted') {
      bw.classList.remove('hide');
      $('bomb-timer').textContent = Math.ceil(b.timer) + 's';
      $('bomb-bar').style.width = (b.timer / DF.RULES.FUSE * 100) + '%';
      $('bomb-label').textContent = (p.team === 'def')
        ? '黑潮炸弹已安放 · 靠近后按住 F 拆包（6 秒）'
        : '黑潮炸弹已安放 · 守住包点等引爆';
    } else if (b.state === 'carried' && b.carrier === p) {
      bw.classList.remove('hide');
      $('bomb-timer').textContent = '—';
      $('bomb-bar').style.width = '0%';
      $('bomb-label').textContent = '你携带黑潮炸弹 · 按住 F 安放（4 秒）／ G 丢包';
    } else if (b.state === 'dropped') {
      bw.classList.remove('hide');
      $('bomb-timer').textContent = '—';
      $('bomb-bar').style.width = '0%';
      $('bomb-label').textContent = '黑潮炸弹已掉落 · 靠近自动捡起';
    } else if (b.state === 'carried' && b.carrier && p.team === 'atk') {
      bw.classList.remove('hide');
      $('bomb-timer').textContent = '—';
      $('bomb-bar').style.width = '0%';
      $('bomb-label').textContent = '队友 ' + b.carrier.name + ' 携带黑潮炸弹';
    } else bw.classList.add('hide');

    // 进度条（下包 / 拆包）
    var pw = $('progwrap');
    if (p.planting > 0 || p.defusing > 0) {
      pw.classList.remove('hide');
      var isPlant = p.planting > 0;
      var v = isPlant ? p.planting : p.defusing;
      var tot = isPlant ? DF.RULES.PLANT_TIME : DF.RULES.DEFUSE_TIME;
      $('prog-label').textContent = isPlant ? '正在安放炸弹…（移动或中弹会中断）' : '正在拆除炸弹…（移动或中弹会中断）';
      $('prog-bar').style.width = (v / tot * 100) + '%';
    } else pw.classList.add('hide');

    // 技能栏
    var sb = $('skillbar'); clear(sb);
    function chip(key, name, ready, sub) {
      var c = el('div', 'chip' + (ready ? ' on' : ''));
      c.appendChild(el('span', 'key', key));
      c.appendChild(el('span', 'nm', name));
      if (sub) c.appendChild(el('span', 'sub', sub));
      return c;
    }
    p.op.tac.forEach(function (t, i) {
      var n = p.skills[i] || 0;
      var cd = (p.skillCd && p.skillCd[i]) || 0;
      sb.appendChild(chip(i === 0 ? 'Q' : 'E', t.name, n > 0,
        n > 0 ? 'x' + n : (cd > 0 ? '回复 ' + Math.ceil(cd) + 's' : '已用完')));
    });
    sb.appendChild(chip('V', p.op.ult.name, p.ult >= 100, Math.floor(p.ult) + '%'));

    // 击杀播报
    while (world.events.length) {
      var e = world.events.shift();
      if (e.type === 'kill') {
        this.killfeed.push({ t: 6, html: '<span class="' + (e.killerTeam === 'atk' ? 't1' : 't0') + '">' + e.killer + '</span> ' + (e.head ? '爆头 ' : '') + '<span class="dim">' + e.weapon + '</span> <span class="x">击杀</span> <span class="' + (e.victimTeam === 'atk' ? 't1' : 't0') + '">' + e.victim + '</span>' });
      } else if (e.type === 'plant') this.killfeed.push({ t: 5, html: '<span class="warn">⚠ ' + e.name + ' 安放了黑潮炸弹（' + e.site + ' 点）</span>' });
      else if (e.type === 'defuse') this.killfeed.push({ t: 5, html: '<span class="ok">' + e.name + ' 拆除了炸弹</span>' });
      else if (e.type === 'ult') this.killfeed.push({ t: 4, html: '<span class="ult">' + e.name + ' 发动大招：' + e.skill + '</span>' });
      else if (e.type === 'skill') this.killfeed.push({ t: 3, html: '<span class="dim">' + e.name + ' 使用 ' + e.skill + '</span>' });
      else if (e.type === 'hurt') this.hurtFlash(e.dir);
    }
    for (var i = this.killfeed.length - 1; i >= 0; i--) { this.killfeed[i].t -= dt; if (this.killfeed[i].t <= 0) this.killfeed.splice(i, 1); }
    var kf = $('killfeed'); clear(kf);
    this.killfeed.slice(-5).forEach(function (k) { var d = el('div', 'kf', ''); d.innerHTML = k.html; kf.appendChild(d); });

    // 小地图
    this.drawMinimap(world, match, p);

    // 状态覆盖：致盲 / 受伤 / 死亡观战
    var bl = $('blind');
    bl.style.opacity = p.alive ? Math.min(0.95, p.blind / 2.6) : 0;
    var dead = $('spectate');
    if (!p.alive) {
      dead.classList.remove('hide');
      var mates = world.players.filter(function (q) { return q.alive && q.side === p.side; });
      $('spectate-txt').textContent = mates.length ? '阵亡 · 观战 ' + (world.spectate ? world.spectate.name : mates[0].name) : '阵亡 · 等待回合结束';
    } else dead.classList.add('hide');

    // 准星状态
    $('crosshair').className = p.ads ? 'ads' : '';   // 开镜时收细准心
    // ---- 动态准星：大小实时反映当前散布，急停时肉眼可见地收拢 ----
    var chEl = $('crosshair');
    if (chEl && world.aimCone) {          // 注意：这里的 w 是当前武器，World 实例是 world
      var aim = world.aimCone(p);
      var ratio = aim.base > 0 ? (aim.cone / aim.base) : 1;
      // 从静止基准 1.0 放大，最多 2.6 倍（M4A1 全速 ×11 会直接顶到上限）
      var scale = Math.max(1, Math.min(2.6, 1 + (ratio - 1) * 0.16));
      chEl.style.transform = 'scale(' + scale.toFixed(3) + ')';
    }
    // 战术道具：已切出 / 蓄力中 / 用完
    var hhEl = $('holdhint');
    if (hhEl) {
      var pt = world.previewThrow;
      if (pt && typeof pt === 'object') {
        // 用预览线终点算的真实落点（可能撞墙提前终止）；只在蓄力时才有值
        var dist0 = pt.landDist !== undefined ? pt.landDist : 0;
        var blockTxt = pt.rebounds ? ' · 撞墙反弹 ' + pt.rebounds + ' 次'
                      : (pt.blocked ? ' · 前方有掩体' : '');
        if (!pt.ready) {
          hhEl.className = 'show empty';
          hhEl.textContent = pt.name + ' 已用完（按 1 / 2 或滚轮收起，购买阶段可补购）';
        } else if (pt.holding) {
          hhEl.className = 'show';
          hhEl.textContent = '捏雷 ' + Math.round(pt.charge * 100) + '% · 落点 ' + dist0 + 'm' +
            blockTxt + ' · 松开投出';
        } else {
          // 待机不画弹道，所以这里不再报「预览 · 落点」，只提示怎么操作
          hhEl.className = 'show';
          hhEl.textContent = '已切出 ' + pt.name + ' · 长按 Q/E 或左键显示直线弹道并蓄力（跟随视角），松开投出；1 / 2 收起';
        }
      } else { hhEl.className = ''; hhEl.textContent = ''; }
    }

    // 急停状态指示（CSGO 式：速度直接决定散布）
    var accEl = $('accstate');
    if (accEl) {
      var wpEl = p.weapons ? p.weapons[p.slot] : null;
      var maxSpd = p.stance === 'crouch' ? 3.0 : (p.stance === 'prone' ? 1.5 : 5.6);
      var spdNow = Math.hypot(p.vel[0], p.vel[2]);
      var ratio = Math.min(1, spdNow / maxSpd);
      if (p.brakeFlash > 0) { accEl.className = 'brake'; accEl.textContent = '急停 ✓'; }
      else if (p.ads) { accEl.className = 'ready'; accEl.textContent = '开镜（无散布）'; }
      else if (p.csT > 0) { accEl.className = 'brake'; accEl.textContent = '急停 ✓'; }
      else if (p.dzT > 0) { accEl.className = 'ready'; accEl.textContent = '已停稳 ✓'; }
      else if (ratio < 0.06) { accEl.className = 'ready'; accEl.textContent = '稳定 ✓'; }
      else if (ratio < 0.34) { accEl.className = ''; accEl.textContent = '减速中'; }
      else { accEl.className = 'moving'; accEl.textContent = '移动中 ✗ 打不准'; }
    }
  };

  UI.hurtFlash = function (dir) {
    var h = $('hurt'); h.style.opacity = 0.75;
    setTimeout(function () { h.style.opacity = 0; }, 160);
  };

  /* --------------------------------------------------------- 小地图 */
  UI.drawMinimap = function (world, match, p) {
    var ctx = this.mmCtx, mm = this.minimap;
    if (!ctx) return;
    var map = world.map, W = mm.width, H = mm.height;
    var span = Math.max(map.bounds.x, map.bounds.z) * 2 + 8;
    var sc = W / span, cx = W / 2, cy = H / 2;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b0f14'; ctx.fillRect(0, 0, W, H);
    ctx.save();
    // 以玩家为中心
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.translate(-p.pos[0], -p.pos[2]);
    for (var i = 0; i < map.solids.length; i++) {
      var s = map.solids[i];
      if (s.tag === 'ground') continue;
      var x = s.c[0] - s.h[0], z = s.c[2] - s.h[2], w = s.h[0] * 2, d = s.h[2] * 2;
      if (x > p.pos[0] + span || x + w < p.pos[0] - span) continue;
      ctx.fillStyle = s.tag === 'cover' ? '#3a4a52' : (s.tag === 'block' ? '#33404a' : '#46545e');
      ctx.fillRect(x, z, w, d);
    }
    // 包点
    ['A', 'B'].forEach(function (k) {
      var st = map.sites[k];
      ctx.strokeStyle = k === 'A' ? '#21b3c4' : '#d97a12';
      ctx.lineWidth = 1.2 / sc;
      ctx.beginPath(); ctx.arc(st.p[0], st.p[2], st.r, 0, 6.283); ctx.stroke();
      ctx.fillStyle = k === 'A' ? '#21b3c4' : '#d97a12';
      ctx.font = (4 / sc) + 'px sans-serif';
      ctx.fillText(k, st.p[0] - 1, st.p[2] + 1.5);
    });
    // 炸弹
    if (world.bomb.state === 'planted' && world.bomb.pos) {
      ctx.fillStyle = '#ff2b1d';
      ctx.beginPath(); ctx.arc(world.bomb.pos[0], world.bomb.pos[2], 1.4, 0, 6.283); ctx.fill();
    }
    // 玩家
    for (var q = 0; q < world.players.length; q++) {
      var pl = world.players[q];
      if (!pl.alive || pl === p) continue;
      var ally = pl.side === p.side;
      if (!ally && !world.canSee(p, pl) && pl.marked <= 0) continue;
      ctx.fillStyle = ally ? (pl.side === 0 ? '#3d8fe8' : '#f26a1b') : '#ff3b30';
      ctx.beginPath(); ctx.arc(pl.pos[0], pl.pos[2], 1.0, 0, 6.283); ctx.fill();
      // 朝向
      var f = DF.M.dirFrom(pl.yaw, 0);
      ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.6 / sc;
      ctx.beginPath(); ctx.moveTo(pl.pos[0], pl.pos[2]); ctx.lineTo(pl.pos[0] + f[0] * 2.4, pl.pos[2] + f[2] * 2.4); ctx.stroke();
    }
    // 官方：投掷物脱手瞬间，小地图高亮显示最终落点；
    // 敌方掐雷 / 投出的雷显示白圈，用来辅助定位投掷点位。
    for (var mi = 0; mi < (world.throwMarks || []).length; mi++) {
      var mk = world.throwMarks[mi];
      var mine = mk.owner === p || (mk.team && mk.team === p.team);
      var al = Math.max(0.15, mk.life / mk.max);
      ctx.strokeStyle = mine ? 'rgba(90,230,140,' + al.toFixed(2) + ')'
                             : 'rgba(255,255,255,' + al.toFixed(2) + ')';
      ctx.lineWidth = 1.2 / sc;
      ctx.beginPath(); ctx.arc(mk.pos[0], mk.pos[2], 2.4, 0, 6.283); ctx.stroke();
      ctx.beginPath(); ctx.arc(mk.pos[0], mk.pos[2], 0.7, 0, 6.283); ctx.fillStyle = ctx.strokeStyle; ctx.fill();
    }
    // 飞行中的投掷物当前位置（小点），配合落点能看出直线弹道走向
    for (var pj = 0; pj < (world.projectiles || []).length; pj++) {
      var pjr = world.projectiles[pj];
      ctx.fillStyle = (pjr.owner && pjr.owner.team === p.team) ? '#8ef0b4' : '#ffffff';
      ctx.beginPath(); ctx.arc(pjr.pos[0], pjr.pos[2], 0.9, 0, 6.283); ctx.fill();
    }
    ctx.restore();
    // 自己的箭头
    ctx.save(); ctx.translate(cx, cy);
    ctx.rotate(-p.yaw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(3.4, 4); ctx.lineTo(0, 2); ctx.lineTo(-3.4, 4); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  };

  /* --------------------------------------------------------- 计分板 */
  UI.scoreboard = function (world, match, show) {
    var sb = $('scoreboard');
    if (!show) { sb.classList.add('hide'); return; }
    sb.classList.remove('hide');
    var body = $('sb-body'); clear(body);
    [0, 1].forEach(function (side) {
      var hdr = el('div', 'sb-team', (side === 0 ? '阵营 A（上半场进攻）' : '阵营 B（上半场防守）') + '　得分 ' + match.sideScore[side]);
      body.appendChild(hdr);
      world.players.filter(function (p) { return p.side === side; }).forEach(function (p) {
        var row = el('div', 'sb-row' + (p === world.local ? ' me' : '') + (p.alive ? '' : ' dead'));
        row.appendChild(el('span', 'sb-op', p.op.name + (p.isBot ? ' <span class="dim">·' + (p.rating|0) + '</span>' : '')));
        row.appendChild(el('span', 'sb-nm', p.name + (p.isBot ? ' <span class="dim">·' + (p.rating|0) + '</span>' : '')));
        row.appendChild(el('span', 'sb-num', p.kills + '/' + p.deaths));
        row.appendChild(el('span', 'sb-num', Math.round(p.damage)));
        row.appendChild(el('span', 'sb-num', p.money));
        row.appendChild(el('span', 'sb-num', Math.floor(p.ult) + '%'));
        body.appendChild(row);
      });
    });
  };

  /* --------------------------------------------------------- 结算面板 */
  UI.roundEnd = function (match) {
    var r = match.roundResult;
    var e = $('roundend');
    e.classList.remove('hide');
    var win = r.winTeam === (match.teamOf(match.w_local || match.w.local));
    $('re-title').textContent = (r.winTeam === match.teamOf(match.w.local) ? '回合胜利' : '回合失败');
    $('re-title').className = (r.winTeam === match.teamOf(match.w.local)) ? 'win' : 'lose';
    $('re-reason').textContent = r.reason;
    $('re-score').textContent = r.score[match.w.local.side] + ' : ' + r.score[1 - match.w.local.side];
  };
  UI.hideRoundEnd = function () { $('roundend').classList.add('hide'); };
  UI.matchEnd = function (match) {
    $('matchend').classList.remove('hide');
    var my = match.w.local.side;
    $('me-title').textContent = match.winner === my ? '胜利' : '失败';
    $('me-title').className = match.winner === my ? 'win' : 'lose';
    $('me-score').textContent = match.sideScore[my] + ' : ' + match.sideScore[1 - my];

    // 段位结算
    var rr = match.rankResult;
    var box = document.getElementById('me-rank');
    if (box) {
      if (!rr) { box.innerHTML = '<span class="dim">（平局，不计段位分）</span>'; }
      else {
        var sign = rr.delta >= 0 ? '+' : '';
        var tag = rr.placing ? '定级赛' : (rr.win ? '胜利' : '失败');
        var move = rr.promoted ? '　<span class="accent">↑ 升段</span>' : (rr.demoted ? '　<span style="color:#ff5b5b">↓ 掉段</span>' : '');
        box.innerHTML = '<div><b>' + rr.beforeLabel + '</b> ' + rr.before + ' 分 → <b>' + rr.afterLabel + '</b> ' + rr.after + ' 分</div>' +
          '<div class="' + (rr.delta >= 0 ? 'accent' : '') + '">段位分 ' + sign + rr.delta + '（' + tag + ' · 表现分 ' + rr.perf + '）' + move + '</div>' +
          (rr.placing ? '<div class="dim small">定级赛剩余 ' + rr.placementLeft + ' 场</div>' : '');
      }
    }
    // 本局 AI 强度范围
    var ai = document.getElementById('me-ai');
    if (ai && match.ratingRange) {
      var rg = match.ratingRange;
      ai.innerHTML = '本局 AI 强度：<b>' + rg.min + ' – ' + rg.max + '</b> / 100' +
        '（友队基准 ' + rg.allyBase + ' · 敌队基准 ' + rg.enemyBase + '）';
    }
    this.refreshRank();
  };

  DF.UI = UI;
})(window);
