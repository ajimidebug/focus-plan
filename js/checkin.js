/* ============================================================
 * checkin.js — ✅ 每天打卡（v99）
 *
 * 为什么要有它：有些事不是"任务"，是**每天要养成/坚持的小习惯** ——
 * 喝够 2000ml 水、吃保健品、运动一下、几点之前休息。它们不该占"今天要完成几条"的名额，
 * 但应该有地方记、有正反馈（打卡给积分、看连续多少天）。
 *
 * 数据（懒初始化）：
 *   data.checkins = [ { id, text, points, target, note, createdAt,
 *                       days: { '2026-09-22': 1 } } ]     // days[日期] = 那天打了几次
 * 积分走账本（type = 'earn-checkin'），取消打卡会把那一笔撤掉。
 * 🔁 v119：补打卡 —— 最近一周没打满的小圆点直接点就能补（或 ✏️ 编辑里勾选）。
 *    积分照发、记在补的那天，算「那天打了」（连续天数自动接上）；
 *    但补卡永远 ×1，不触发连击倍率（防「想起来一起补 7 天刷倍率」）。未来日期不能补。
 * ============================================================ */
(function () {
  'use strict';

  const App = (window.App = window.App || {});
  const S = function () { return App.store; };
  const esc = function (s) { return S().esc(s); };

  /* ---------- 数据 ---------- */
  function D() {
    const d = S().data(); if (!d) return [];
    if (!Array.isArray(d.checkins)) d.checkins = [];
    return d.checkins;
  }
  function find(id) { return D().filter(function (x) { return x.id === id; })[0] || null; }
  function today() { return window.__MEMO_MODE && App.memoCore ? App.memoCore.userDay() : S().todayKey(); }
  function keyOf(dt) {
    const z = function (n) { return (n < 10 ? '0' : '') + n; };
    return dt.getFullYear() + '-' + z(dt.getMonth() + 1) + '-' + z(dt.getDate());
  }
  function shiftKey(k, n) {
    const p = String(k || '').split('-');
    const d = new Date(+p[0], (+p[1]) - 1, +p[2]);
    d.setDate(d.getDate() + n);
    return keyOf(d);
  }
  function timesToday(it) { return (it && it.days && it.days[today()]) || 0; }
  function targetOf(it) { return S().habitRules(it).target; }
  function doneToday(it) { return targetOf(it) > 0 && timesToday(it) >= targetOf(it); }
  /** 连续多少天（今天还没打就从昨天数起，不然一早就显示 0 很打击人） */
  function streakOf(it) {
    if (!it || !it.days) return 0;
    if (App.memoEconomy?.state() && today() >= App.memoEconomy.state().startedDay) {
      const prev=App.memoEconomy.previousStreak(it,today());
      return prev + (timesToday(it)>=Math.max(1,targetOf(it)) ? 1:0);
    }
    let k = today(), n = 0;
    if (!it.days[k]) k = shiftKey(k, -1);
    while (it.days[k]) { n++; k = shiftKey(k, -1); }
    return n;
  }
  /** 最近 7 天的完成情况（今天在最右） */
  function weekOf(it) {
    const out = [];
    for (let i = 6; i >= 0; i--) {
      const k = shiftKey(today(), -i);
      out.push({ k: k, on: !!(it.days && it.days[k]), times: (it.days && it.days[k]) || 0 });
    }
    return out;
  }
  function save() { S().save(); try { App.app.refreshStats && App.app.refreshStats(); } catch (e) { /* 忽略 */ } }

  /* ---------- 🔥 v108：长期打卡的连击奖励 ----------
     用户：「你长期打卡的话，实际上是有一些奖励…比如说，你连续打7天的话，最后一天那个奖励翻倍，
            然后每周都是这个样子。然后，你如果持续一个月的话，那么就是翻4倍，像是这个样子。」

     口径（跟用户对齐过的那种"越坚持越值钱"）：
       · **连击按"全局连续打卡天数"算** —— 那天只要打过任意一项，就算这一天打了卡（跟"一年打卡多少天"同一套口径）
       · 倍率分档：连续 7 天起 ×2、30 天起 ×4、60 天起 ×6、90 天起 ×8（一档一档往上涨，断一天就回 ×1）
       · **只有"每天第一次打卡"吃倍率** —— 连击奖励是奖励"你今天来了"，不是奖励多刷几次
     ⚠️ 想改档位只动 multOf() 这一张表就行。 */
  const MULT_TABLE = [[7, 2], [30, 4], [60, 6], [90, 8]];   // [连续满多少天, 倍率]
  function multOf(cs) {
    let m = 1;
    for (let i = 0; i < MULT_TABLE.length; i++) if (cs >= MULT_TABLE[i][0]) m = MULT_TABLE[i][1];
    return m;
  }
  /** 全局"哪天打过卡"：{ '2026-09-22': 当天总次数 } */
  function dayMap() {
    const s = {};
    D().forEach(function (it) {
      Object.keys(it.days || {}).forEach(function (k) {
        const n = it.days[k] || 0;
        if (n > 0 && App.memoPenalty?.policy(it,k).mode !== 'punch') s[k] = (s[k] || 0) + n;
      });
    });
    return s;
  }
  /** 全局连续打卡天数（今天还没打就从昨天数起，不然一早显示 0 很打击人） */
  function streakAll() {
    const s = dayMap();
    let k = today(), n = 0;
    if (!s[k]) k = shiftKey(k, -1);
    while (s[k]) { n++; k = shiftKey(k, -1); }
    return n;
  }
  /** 算上今天之后的连续天数（今天打了就接上，没打就算"打了会变成几天"） */
  function streakWithToday() {
    const s = dayMap();
    return s[today()] ? streakAll() : streakAll() + 1;
  }
  function timesTodayAll() { let n = 0; D().forEach(function (it) { if (App.memoPenalty?.policy(it,today()).mode !== 'punch') n += timesToday(it); }); return n; }
  /** 下一次打卡能拿到的倍率（今天已经打过就只剩 ×1） */
  function nextMult() { return timesTodayAll() > 0 ? 1 : multOf(streakWithToday()); }
  /** 倍率说明（给界面用）：下一档还差几天 */
  function nextTierHint() {
    const cs = streakWithToday();
    for (let i = 0; i < MULT_TABLE.length; i++) {
      if (cs < MULT_TABLE[i][0]) return { need: MULT_TABLE[i][0] - cs, mult: MULT_TABLE[i][1] };
    }
    return null;
  }

  /* ---------- 📊 v108：年度统计（一年打卡多少天） ---------- */
  const pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  function yearOf(k) { return +String(k).slice(0, 4); }
  function yearsWithData() {
    const ys = {};
    const s = dayMap();
    Object.keys(s).forEach(function (k) { if (s[k] > 0) ys[yearOf(k)] = true; });
    const arr = Object.keys(ys).map(Number).sort(function (a, b) { return b - a; });
    return arr;
  }
  function yearStats(y) {
    const s = dayMap();
    const keys = Object.keys(s).filter(function (k) { return yearOf(k) === y && s[k] > 0; }).sort();
    const months = [];
    for (let m = 0; m < 12; m++) months.push({ days: 0, times: 0 });
    let times = 0, maxStreak = 0, run = 0, prev = '';
    keys.forEach(function (k) {
      const n = s[k];
      times += n;
      const m = (+String(k).slice(5, 7)) - 1;
      if (months[m]) { months[m].days++; months[m].times += n; }
      if (prev && shiftKey(prev, 1) === k) run++; else run = 1;
      if (run > maxStreak) maxStreak = run;
      prev = k;
    });
    return { year: y, days: keys.length, times: times, maxStreak: maxStreak, months: months, map: s };
  }
  let yearSel = null;   // 📊 年度卡看的是哪一年（默认今年，可左右翻）
  function yearCardHTML() {
    const ys = yearsWithData();
    const thisYear = new Date().getFullYear();
    // 📅 v108：允许往前翻最近 5 年（空年份也要能看 —— "去年几乎没打"本身就是有用的信息），但不给看未来
    const minY = thisYear - 4;
    if (yearSel == null) yearSel = thisYear;
    if (yearSel > thisYear) yearSel = thisYear;
    if (yearSel < minY) yearSel = minY;
    const st = yearStats(yearSel);
    const kToday = today();
    let rows = '';
    for (let m = 0; m < 12; m++) {
      const daysIn = new Date(yearSel, m + 1, 0).getDate();
      let cells = '';
      for (let d = 1; d <= daysIn; d++) {
        const k = yearSel + '-' + pad2(m + 1) + '-' + pad2(d);
        const n = st.map[k] || 0;
        const future = k > kToday;
        const lv = n <= 0 ? 0 : (n >= 3 ? 3 : (n >= 2 ? 2 : 1));
        cells += '<span class="ck-cell lv' + lv + (future ? ' future' : '') + (k === kToday ? ' today' : '') +
          '" title="' + k + (future ? '（还没到）' : '：' + (n ? n + ' 次' : '没打卡')) + '"></span>';
      }
      const mm = st.months[m];
      rows += '<div class="ck-yrow"><span class="ck-ymon">' + (m + 1) + '月</span>' +
        '<span class="ck-ycells">' + cells + '</span>' +
        '<span class="ck-ymsum">' + (mm.days ? mm.days + ' 天' : '—') + '</span></div>';
    }
    const hint = nextTierHint();
    return '<div class="card">' +
      '<h2>📊 打卡统计' +
      '<span class="ck-yhead">' +
      '<button class="q-ib" data-act="ck-y-prev" title="上一年"' + (yearSel <= thisYear - 4 ? ' disabled style="opacity:.35"' : '') + '>‹</button>' +
      '<b>' + yearSel + '</b>' +
      '<button class="q-ib" data-act="ck-y-next" title="下一年"' + (yearSel >= thisYear ? ' disabled style="opacity:.35"' : '') + '>›</button>' +
      '</span></h2>' +
      '<div class="ck-ystats">' +
      '<span>这一年打卡 <b>' + st.days + '</b> 天</span>' +
      '<span>共 <b>' + st.times + '</b> 次</span>' +
      '<span>最长连续有记录 <b>' + st.maxStreak + '</b> 天</span>' +
      '<span>当前连续有记录 <b>' + streakAll() + '</b> 天</span>' +
      '</div>' +
      '<p class="hint" style="margin-top:-2px">所有打卡项合起来算：<b>那天只要打过任意一项，就算一天</b>。' +
      '格子颜色越深 = 那天打得越多（超过 2 次就到顶）。<b>以后的日子留白</b>，还没到不算。' +
      (S().data().memoCurrency?.version === 3 ? '<br>固定基础分模式：连续记录不改变所得积分。' : S().data().memoCurrency?.version === 2 ? '<br>连续奖励：7／30／60／90天每天一次固定加1／2／3／5分。' : hint ? '<br>🔥 连击：再连续 <b>' + hint.need + '</b> 天，每天第一次打卡就是 <b>×' + hint.mult + '</b>。' :
        '<br>🔥 连击已经到顶（×' + multOf(streakWithToday()) + '）—— 保持住！') +
      '</p>' +
      rows +
      '</div>';
  }

  /* ---------- 打卡 / 取消 ---------- */
  function punch(id) {
    if (window.__MEMO_MODE && App.memoActions) return App.memoActions.checkin(id);
    const it = find(id); if (!it) return;
    const k = today();
    if (!it.days) it.days = {};
    const n = (it.days[k] || 0) + 1;
    const tg = targetOf(it);
    if (n > tg) { App.ui.toast('今天已经打满 ' + tg + ' 次啦'); return; }
    // 🔥 v108：今天第一次打卡 → 吃连击倍率（多刷的不加，免得刷分）
    const mult = timesTodayAll() === 0 ? multOf(streakWithToday()) : 1;
    it.days[k] = n;
    const base = Math.max(0, +it.points || 0);
    const pts = base * mult;
    if (pts > 0) {
      S().addLedger(k, 'earn-checkin', {
        points: pts, taskId: it.id,
        note: '✅ 打卡：' + it.text + (mult > 1 ? '（连击 ×' + mult + '）' : '')
      });
    }
    save(); render();
    const stAll = streakAll();
    App.ui.toast('✅ ' + it.text.slice(0, 12) + ' +' + pts + ' 分' +
      (mult > 1 ? '（🔥 连击 ×' + mult + '）' : '') +
      (tg > 1 ? '（今天 ' + n + '/' + tg + '）' : '') +
      (stAll > 1 ? ' · 连续打卡 ' + stAll + ' 天' : ''), 4200);
  }
  function unpunch(id) {
    if (window.__MEMO_MODE && App.memoActions) return App.memoActions.checkin(id, today(), true);
    const it = find(id); if (!it) return;
    const k = today();
    const n = (it.days && it.days[k]) || 0;
    if (!n) return;
    if (n > 1) { it.days[k] = n - 1; }
    else { delete it.days[k]; }
    // 撤掉今天这笔积分
    try {
      const led = S().ledger();
      for (let i = led.length - 1; i >= 0; i--) {
        if (led[i].type === 'earn-checkin' && led[i].taskId === id && led[i].date === k) {
          S().undoLastLedger(led[i].id);
          break;
        }
      }
    } catch (e) { /* 忽略 */ }
    save(); render();
    App.ui.toast('↩ 撤销了今天一次：' + it.text.slice(0, 12));
  }

  /* ---------- 🔁 v119：补打卡 ----------
     用户：「可不可以加一个补打卡？」—— 忘了打的卡要能补。
     口径（AGENTS.md 待办里对齐过的）：
       · 入口两个：① 最近 7 天的小圆点直接点（过去且没打满的 = 补那天）
                   ② ✏️ 编辑弹窗里列最近 6 天勾选（今天的卡用页面上那个按钮打）
       · 补卡走同一账本 earn-checkin，积分照发（记在补的那天，不扣）
       · 补卡算「那天打了」（days[日期] 落了就是打了 → 连续天数自动接上）
       · 🔴 但补卡永远 ×1 —— 倍率只给「真实打卡那次」，防「想起来一起补 7 天刷倍率」
       · 未来日期不能补（还没到的日子不存在「忘了打」） */
  function makeupCore(it, k) {
    const t = today();
    if (!k || k >= t) return '未来的日子不能补 —— 还没到的不存在「忘了打」';
    if (k < shiftKey(t, -6)) return '只能补最近一周的卡，更早的就翻篇啦';
    if (!it.days) it.days = {};
    const tg = targetOf(it);
    const cur = it.days[k] || 0;
    if (cur >= tg) return '那天已经打满 ' + tg + ' 次啦';
    it.days[k] = cur + 1;
    const base = Math.max(0, +it.points || 0);
    if (base > 0) {
      S().addLedger(k, 'earn-checkin', {
        points: base, taskId: it.id,
        note: '✅ 补卡：' + it.text + '（补 ' + k.slice(5).replace('-', '/') + ' 的卡）'
      });
    }
    return null;
  }
  function makeupPunch(id, k) {
    if (window.__MEMO_MODE && App.memoActions) {
      if (!k || k >= today() || k < shiftKey(today(), -6)) { App.ui.toast('只能补最近六天的卡'); return; }
      return App.memoActions.checkin(id, k);
    }
    const it = find(id); if (!it) return;
    const err = makeupCore(it, k);
    if (err) { App.ui.toast('⚠️ ' + err); return; }
    save(); render();
    App.ui.toast('✅ 补了 ' + k.slice(5).replace('-', '/') + ' 的卡：' + it.text.slice(0, 12) +
      ' +' + Math.max(0, +it.points || 0) + ' 分（记在那天 · 不吃连击倍率）', 4200);
  }

  /* ---------- 弹窗：加 / 改 ---------- */
  function editModal(id) {
    if (window.__MEMO_MODE && App.memoActions?.busy()) return App.ui.toast('请先重试保存当前操作');
    const it = id ? find(id) : null;
    const isNew = !it;
    const v = it || { text: '', points: 5, target: 1, note: '' };
    const effective = it ? (App.memoPenalty?.policy(it,shiftKey(today(),1)) || {mode:'reward',amount:0}) : {mode:'reward',amount:5};
    // 🔁 v119：编辑已有项时，列最近 6 天补卡勾选（今天除外 —— 今天的卡用页面按钮打）
    let mkHTML = '';
    if (!isNew && !window.__MEMO_MODE) {
      const tg0 = targetOf(it);
      let rows = '';
      for (let i = 6; i >= 1; i--) {
        const k = shiftKey(today(), -i);
        const n = (it.days && it.days[k]) || 0;
        const full = n >= tg0;
        rows += '<label class="ck-mk-row' + (full ? ' full' : '') + '">' +
          '<input type="checkbox" class="ck-mk" data-day="' + k + '"' + (full ? ' disabled' : '') + ' />' +
          '<span class="ck-mk-day">' + k.slice(5).replace('-', '/') + '</span>' +
          '<span class="ck-mk-st">' + (full ? '✅ 已打满' : (n ? '打过 ' + n + '/' + tg0 + '，还能补' : '没打')) + '</span>' +
          '</label>';
      }
      mkHTML = '<div class="field"><label>🔁 漏打了？勾上就补那张卡（积分照发记在那天 · 不触发连击倍率）</label>' +
        '<div class="ck-mk-list">' + rows + '</div></div>';
    }
    const modal = App.ui.openModal(isNew ? '✅ 加一个打卡项' : '✏️ 改打卡项',
      '<p class="hint" style="margin-top:0">每天要养成的小习惯 —— 喝水、保健品、运动、几点休息都行。' +
      '每次打卡分别记录；可得积分依照当前规则和当日次数计算。</p>' +
      '<div class="field"><label>打卡项（想坚持的事）</label>' +
      '<input id="ck-text" type="text" value="' + esc(v.text) + '" placeholder="比如：喝水 2000ml / 运动 20 分钟 / 23:30 前躺下" /></div>' +
      '<div class="field-row">' +
      '<div class="field"><label>打卡奖励分（0＝不奖励）</label>' +
      '<input id="ck-points" type="number" min="0" value="' + (v.points == null ? 5 : v.points) + '" /></div>' +
      '<div class="field"><label>每日目标（0＝选做）</label>' +
      '<input id="ck-target" type="number" min="0" step="1" value="' + targetOf(v) + '" /></div>' +
      '</div>' +
      '<div class="field"><label>奖惩模式<select id="ck-penalty-mode"><option value="reward">普通打卡：完成加分</option><option value="miss">漏打卡扣分：当天未达标就扣分</option><option value="punch">坏习惯：每记录一次扣分</option></select></label></div>' +
      '<div class="field" id="ck-penalty-field"><label>扣分额度（1～10000分）<input id="ck-penalty-points" type="number" min="1" max="10000" step="1" value="'+(effective.amount || 5)+'"></label><p class="hint">漏打卡：次日04:00后按上一用户日结算一次；补记达标自动退回。坏习惯：每记录一次扣分。修改现有规则从下一用户日生效。</p></div>' +
      '<div class="field"><label>预计用时（分钟，选填）</label><input id="ck-estimate" type="number" min="0" max="1440" value="' + (v.estimatedMinutes || '') + '"></div>' +
      '<div class="field"><label>每日奖励次数上限（0＝只记录）</label><input id="ck-reward-limit" type="number" min="0" max="10000" step="1" value="' + S().habitRules(v).rewardLimit + '"><p class="hint">选做不要求每日完成；奖励上限与目标独立。达到上限仍可记录。此上限适用于固定基础分模式。</p></div>' +
      '<div class="field"><label>备注（选填，写给自己）</label>' +
      '<input id="ck-note" type="text" value="' + esc(v.note || '') + '" placeholder="比如：分 4 次喝，每次 500ml" /></div>' + mkHTML + '<p id="ck-save-error" role="alert"></p>',
      '<button class="btn btn-primary" data-act="ok">' + (isNew ? '加好' : '保存') + '</button>' +
      '<button class="btn" data-act="cancel">取消</button>', { lock: !!window.__MEMO_MODE });
    App.ui.estimateChoices?.(modal.querySelector('#ck-estimate'));
    modal.querySelector('#ck-penalty-mode').value = effective.mode;
    const showPenalty = () => {
      const mode = modal.querySelector('#ck-penalty-mode').value;
      modal.querySelector('#ck-penalty-field').hidden = mode === 'reward';
      modal.querySelector('#ck-points').closest('.field').hidden = mode === 'punch';
      if (mode === 'miss' && Number(modal.querySelector('#ck-target').value) === 0)
        modal.querySelector('#ck-target').value = '1';
      if (mode === 'punch') modal.querySelector('#ck-target').value = '0';
    };
    modal.querySelector('#ck-penalty-mode').onchange = showPenalty;
    showPenalty();
    let rewardLimitEdited = !isNew || v.rewardLimit != null;
    modal.querySelector('#ck-reward-limit').addEventListener('input', () => { rewardLimitEdited = true; });
    modal.querySelector('#ck-target').addEventListener('input', () => { if (!rewardLimitEdited) modal.querySelector('#ck-reward-limit').value = S().habitRules({ target: modal.querySelector('#ck-target').value }).rewardLimit; });
    App.ui.bindActions({
      ok: async function (button) {
        const t = (modal.querySelector('#ck-text').value || '').trim();
        if (!t) { App.ui.toast('先写个名字'); return; }
        const pts = Math.max(0, +modal.querySelector('#ck-points').value || 0);
        const tg = S().habitRules({ target: modal.querySelector('#ck-target').value }).target;
        const estimatedMinutes = Math.min(1440, Math.max(0, Number(modal.querySelector('#ck-estimate').value) || 0));
        const rewardLimit = S().habitRules({ target: tg, rewardLimit: modal.querySelector('#ck-reward-limit').value }).rewardLimit;
        const nt = (modal.querySelector('#ck-note').value || '').trim();
        const penaltyMode = modal.querySelector('#ck-penalty-mode').value;
        const penaltyAmount = Number(modal.querySelector('#ck-penalty-points').value);
        if (penaltyMode !== 'reward' && (!Number.isSafeInteger(penaltyAmount) || penaltyAmount < 1 || penaltyAmount > 10000))
          { App.ui.toast('扣分须为1～10000的整数'); return; }
        if (penaltyMode === 'miss' && tg < 1) { App.ui.toast('漏打卡扣分必须设置每日目标'); return; }
        const idForNew = isNew ? S().uid() : id;
        const mutate = () => {
        if (isNew) {
          D().push({
            id: idForNew, text: t, points: pts, target: tg, rewardLimit, estimatedMinutes, note: nt,
            days: {}, createdAt: new Date().toISOString()
          });
          if (penaltyMode !== 'reward') App.memoPenalty.configure(D().at(-1), penaltyMode, penaltyAmount, tg, today());
        } else {
          it.text = t; it.points = pts; it.target = tg; it.estimatedMinutes = estimatedMinutes; it.rewardLimit = rewardLimit; it.note = nt;
          App.memoPenalty.configure(it, penaltyMode, penaltyMode === 'reward' ? 0 : penaltyAmount, tg, shiftKey(today(),1));
        }
        };
        if (window.__MEMO_MODE && App.memoActions) {
          button.disabled = true;
          try {
            if (!await App.memoActions.commit(mutate)) return;
            render(); App.ui.closeModal(); App.ui.toast('已保存');
          } catch (error) { modal.querySelector('#ck-save-error').textContent = error.message; button.textContent = App.memoActions.busy() ? '重试保存' : '保存'; }
          finally { button.disabled = false; }
          return;
        }
        mutate();
        // 🔁 v119：勾了的补卡一起落账（积分照发记在那天 · 永远 ×1）
        const mks = [];
        modal.querySelectorAll('.ck-mk:checked:not(:disabled)').forEach(function (c) {
          mks.push(c.dataset.day);
        });
        const mkBad = [];
        mks.forEach(function (k) { const e = makeupCore(it, k); if (e) mkBad.push(k + '：' + e); });
        save(); render();
        App.ui.closeModal();
        App.ui.toast((isNew ? '✅ 加好了：' + t.slice(0, 14) : '改好了') +
          (mks.length ? ' · 补卡 ' + (mks.length - mkBad.length) + '/' + mks.length + ' 张' +
          (mkBad.length ? '（' + mkBad[0] + '）' : '') : ''), 4200);
      },
      cancel: function () { if (!window.__MEMO_MODE || !App.memoActions?.busy()) App.ui.closeModal(); }
    });
  }

  /* ---------- 渲染 ---------- */
  function rowHTML(it, detailsOnly = false) {
    if (it.archived) return '';
    const n = timesToday(it), tg = targetOf(it), done = doneToday(it), st = streakOf(it);
    // 🔥 v108：这是今天第一次打卡时，按钮上直接写明"连击后到手多少分"
    const firstToday = timesTodayAll() === 0;
    const mult = [2, 3].includes(S().data().memoCurrency?.version) ? 1 : firstToday ? multOf(streakWithToday()) : 1;
    const gain = window.__MEMO_MODE ? memoPoints(it, today()) : Math.max(0, +it.points || 0) * mult;
    const penaltyMode = window.__MEMO_MODE ? (App.memoPenalty?.policy(it,today()).mode || 'reward') : 'reward';
    const rewardLimit = S().habitRules(it).rewardLimit;
    const remaining = Math.max(0,rewardLimit-n);
    const streakQuote = penaltyMode !== 'punch' ? App.memoEconomy?.quote(it,today()) : null;
    const streakText = streakQuote ? ' · 连胜 ' + streakOf(it) + '天 · ' + Math.round(streakQuote.factor*100) + '%奖励' : '';
    const rewardText = penaltyMode==='punch' ? '' : ' · 奖励 '+Math.min(n,rewardLimit)+'/'+rewardLimit+'次'+(remaining===0?' · 已达奖励上限':'');
    const penaltyInfo = penaltyMode === 'miss' ? ' · 未达标扣分 ' + (App.memoPenalty?.policy(it,today()).amount || 0) + '分/日' : penaltyMode === 'punch' ? ' · 负积分记录' : '';
    const kToday = today();
    const wk = weekOf(it).map(function (w) {
      const on = w.times > 0;
      const full = tg > 0 && w.times >= tg;
      // 🔁 v119：过去且没打满的圆点 → 直接点就是补卡（今天/未来不在其列）
      if (w.k < kToday && (!full || window.__MEMO_MODE) && (penaltyMode !== 'punch' || App.memoPenalty?.policy(it,w.k).mode === 'punch')) {
        return '<button type="button" class="ck-day makeup" data-act="ck-makeup" data-id="' + it.id + '" data-day="' + w.k +
          '" aria-label="' + esc(it.text+'，'+w.k+'，已有'+w.times+'次，补记一次') + '" title="' + w.k + '：' + (w.times ? w.times + ' 次，点一下再补一次' : '没打，点一下补这张卡') +
          '（按目标和当日次数计算积分，不补发连续奖励）"><span class="ck-dot'+(full?' on':on?' half':'')+'" aria-hidden="true"></span><small>'+w.k.slice(5)+'</small></button>';
      }
      return '<span class="ck-day ck-day-static" title="' + w.k + '：' + (w.times ? w.times + ' 次' : '没打') + '"><span class="ck-dot' + (full || (tg === 0 && on) ? ' on' : (on ? ' half' : '')) + '"></span><small>'+w.k.slice(5)+'</small></span>';
    }).join('');
    if(window.__MEMO_MODE){
      const count=tg===0?'选做 · 今日已做 '+n+' 次':'今日 '+n+'/'+tg+' 次'+(n>tg?' · 超额 '+(n-tg)+' 次':'');
      const detail = '<button class="btn" data-act="ck-plan" data-id="'+esc(it.id)+'">安排到任务</button><button class="btn" data-act="ck-up" data-id="'+esc(it.id)+'">上移</button><button class="btn" data-act="ck-down" data-id="'+esc(it.id)+'">下移</button><div class="ck-item-information">'+(it.note?'<p class="ck-note">'+esc(it.note)+'</p>':'')+'<p>'+count+'</p><p>每日目标 '+tg+' 次 · 本次积分 '+(gain>0?'+':'')+gain+' 分</p><h3>近七日记录与补卡</h3><p class="hint">日期按北京时间04:00划分，点击过去的日期补记一次。</p><div class="ck-week">'+wk+'</div><p>连续有记录 '+st+' 天 · 今年 '+yearDaysOf(it)+' 天</p><div class="ck-acts">'+(n>0?'<button type="button" class="btn" data-act="ck-undo" data-id="'+esc(it.id)+'">撤销最近一次</button>':'')+'<button type="button" class="btn" data-act="ck-history" data-id="'+esc(it.id)+'">打卡记录</button><button type="button" class="btn" data-act="ck-edit" data-id="'+esc(it.id)+'">编辑项目</button><button type="button" class="btn" data-act="ck-del" data-id="'+esc(it.id)+'">停用项目</button></div></div>';
      if(detailsOnly)return detail;
      return '<div class="ck-row'+(done?' done':'')+'" data-habit-kind="'+penaltyMode+'" data-id="'+esc(it.id)+'"><div class="ck-main"><button type="button" class="ck-name ck-info-entry" data-act="ck-info" data-id="'+esc(it.id)+'" aria-label="'+esc(it.text)+'，更多信息">'+esc(it.text)+'<span aria-hidden="true"> ›</span></button><div class="ck-cnt">'+count+penaltyInfo+rewardText+streakText+(done?' · 已达标':'')+'</div></div><button type="button" class="btn '+(penaltyMode==='punch'?'btn-danger':'btn-primary')+' ck-punch-main" data-act="ck-punch" data-id="'+esc(it.id)+'" aria-label="'+esc(it.text+'，打卡，本次积分'+(gain>0?'+':'')+gain+'分')+'">'+(penaltyMode==='punch'?'记录坏习惯':n>0?'再记一次':'打卡')+' '+(gain>0?'+':'')+gain+'分</button></div>';
    }
    return '<div class="ck-row' + (done ? ' done' : '') + '" data-id="' + it.id + '">' +
      '<div class="ck-main">' +
      '<div class="ck-name">' + esc(it.text) +
      ((tg !== 1 || window.__MEMO_MODE) ? ' <span class="ck-cnt">' + (tg === 0 ? '选做 · 今日已做 ' + n + ' 次' : '今日 ' + n + '/' + tg + ' 次' + (n > tg ? ' · 超额 ' + (n - tg) + ' 次' : '')) + '</span>' : '') +
      (st > 1 ? '<span class="ck-streak">连续有记录 ' + st + ' 天</span>' : '') +
      (yearDaysOf(it) > 0 ? '<span class="ck-year">今年 ' + yearDaysOf(it) + ' 天</span>' : '') + '</div>' +
      (it.note ? '<div class="ck-note">' + esc(it.note) + '</div>' : '') +
      '<div class="ck-week">' + wk + '</div>' +
      '</div>' +
      '<span class="ck-acts">' +
      (done && !window.__MEMO_MODE
        ? '<button class="btn btn-small" data-act="ck-undo" data-id="' + it.id + '" title="撤销今天一次">↩ 撤销</button>'
        : '<button class="btn btn-small btn-primary" data-act="ck-punch" data-id="' + it.id + '" aria-label="' + esc(it.text+'，打卡，本次可得'+gain+'分') + '">' + (done ? '＋ 再打一次' : '✅ 打卡') +
          (window.__MEMO_MODE ? ' +' + gain + '分' : it.points ? ' +' + gain : '') + (mult > 1 ? '（×' + mult + '）' : '') + '</button>') +
      (window.__MEMO_MODE && n > 0 ? '<button class="btn btn-small" data-act="ck-undo" data-id="' + it.id + '">撤销一次</button>' : '') +
      (window.__MEMO_MODE ? '<button class="btn btn-small" data-act="ck-history" data-id="' + it.id + '">记录</button>' : '') +
      '<button class="q-ib" data-act="ck-edit" data-id="' + it.id + '" aria-label="编辑：' + esc(it.text) + '" title="改">✏️</button>' +
      '<button class="q-ib" data-act="ck-del" data-id="' + it.id + '" aria-label="停用：' + esc(it.text) + '" title="停用">🗑</button>' +
      '</span></div>';
  }

  /** 这一项在今年打了多少天（行里显示用） */
  function yearDaysOf(it) {
    const y = String(new Date().getFullYear());
    let n = 0;
    Object.keys(it.days || {}).forEach(function (k) { if (k.indexOf(y + '-') === 0 && it.days[k] > 0) n++; });
    return n;
  }

  function pageHTML() {
    const list = D();
    const k = today();
    const doneN = list.filter(doneToday).length;
    let ptsToday = 0;
    try {
      S().ledger().forEach(function (e) {
        if (e.type === 'earn-checkin' && e.date === k) ptsToday += (e.points || 0);
      });
    } catch (e) { /* 忽略 */ }

    let h = '<div class="card">' +
      '<h2>✅ 每天打卡</h2>' +
      '<p class="hint" style="margin-top:-2px">想养成的小习惯放这儿 —— <b>喝水、保健品、运动、几点休息</b>都行。' +
      '打一次卡得一次分，下面那 7 个小点是最近一周（今天在最右），还能看连续了多少天。<br>' +
      '🔁 <b>漏打了能补（v119）</b>：最近一周里<b>没打满的小圆点直接点一下就是补卡</b>（积分照发、记在那天，' +
      '不触发连击倍率），或在 ✏️ 编辑里勾选补卡；<b>未来的日子不能补</b>。<br>' +
      '⚠️ 它<b>不算进「必须 x/x」的完成率</b>，也不占队列 —— 就是给自己的一个正反馈。' +
      '<br>🔥 <b>长期打卡有奖励</b>：连续 7 天起、每天第一次打卡 <b>×2</b>；满 30 天 <b>×4</b>；满 60 天 <b>×6</b>；满 90 天 <b>×8</b>（断一天回 ×1）。' +
      (list.length
        ? '<br>今天：<b>' + doneN + '/' + list.length + '</b>' +
          (streakAll() > 0 ? ' · 连续打卡 <b>' + streakAll() + '</b> 天' + (multOf(streakAll()) > 1 ? '（今天第一次打卡 <b>×' + multOf(streakAll()) + '</b>）' : '') : '') +
          (ptsToday ? ' · 打卡已得 <b>' + ptsToday + '</b> 分' : '')
        : '') +
      '</p>' +
      '<div class="mc-acts" style="margin-bottom:10px">' +
      '<button class="btn btn-small" data-act="ck-add">＋ 加一个打卡项</button>' +
      '</div>';

    if (window.__MEMO_MODE) h = '<div class="card"><div class="ck-titlebar"><h2>积分打卡</h2><button type="button" class="btn btn-primary ck-add-main" data-act="ck-add">＋ 添加</button></div><p class="hint">重复做的事情放在这里。打卡时可写入笔记，撤销会删除对应文段并退回原次积分。北京时间04:00分日；点击过去六天的小圆点可补卡，达到目标后可继续记录；本次可得积分显示在按钮上，积分规则与额外得分次数在设置中查看。创建打卡项时可选择“漏打卡每日扣分”或“坏习惯每次记录扣分”，两者都保留原次记录及撤销。</p>';

    if (window.__MEMO_MODE) {
      const goals = list.filter(it => !it.archived && targetOf(it) > 0 && App.memoPenalty?.policy(it,k).mode!=='punch'), active = list.filter(it => !it.archived && App.memoPenalty?.policy(it,k).mode!=='punch');
      h += '<p class="ck-goal-status">' + (goals.length ? '今日目标达标 ' + goals.filter(doneToday).length + '/' + goals.length + ' 项' : '无每日目标') + ' · 选做 ' + (active.length - goals.length) + ' 项 · 连续有记录 ' + streakAll() + ' 天</p><p class="hint">目标0表示选做，不计入目标达标比例；有记录天数不等于全勤。当前积分：' + (App.memoCurrency?.ruleLabel?.() || '旧连续倍率') + '。</p>';
    }
    if (!(window.__MEMO_MODE?list.filter(x=>!x.archived):list).length) {
      h += '<div class="q-empty">暂无启用的打卡项。<br>想坚持什么事？加一条，每天来点一下 —— 比如「喝水 2000ml」「23:30 前躺下」。</div>';
    } else {
      h += '<div class="ck-grid">'+list.map(it=>rowHTML(it)).join('')+'</div>';
    }
    if(window.__MEMO_MODE)h+='</div><div class="ck-secondary">';
    if (window.__MEMO_MODE) h += '<details><summary>已停用习惯</summary>' + list.filter(x => x.archived).map(x => '<div class="memo-queue-row">' + esc(x.text) + ' <button class="btn btn-small" data-act="ck-unarchive" data-id="' + esc(x.id) + '">恢复习惯</button><button class="btn btn-small" data-act="ck-history" data-id="' + esc(x.id) + '">历史记录</button></div>').join('') + '</details>';
    if(!window.__MEMO_MODE)h += '</div>';
    h += yearCardHTML()+(window.__MEMO_MODE?'</div>':'')+(window.__MEMO_MODE?(App.memoEconomy?.bankHTML()||''):'');      // 📊 v108：年度统计（一年打卡多少天）
    return h;
  }

  function render() {
    const el = document.getElementById('checkin-view');
    if (el) {
      const active=document.activeElement,focused=el.contains(active)?{id:active.dataset.id,act:active.dataset.act,day:active.dataset.day}:null;
      const root=document.getElementById('view-checkin'),old=root.querySelector(':scope > .ck-secondary'),open=old?.querySelector('details')?.open;old?.remove();el.innerHTML=pageHTML();
      const secondary=el.querySelector('.ck-secondary'),summary=document.getElementById('point-summary');if(secondary){(summary||el).after(secondary);secondary.hidden=el.hidden;if(open&&secondary.querySelector('details'))secondary.querySelector('details').open=true;}
      if(focused)[...el.querySelectorAll('[data-act]')].find(b=>b.dataset.id===focused.id&&b.dataset.act===focused.act&&b.dataset.day===focused.day)?.focus({preventScroll:true});
    }
  }

  function onClick(e) {
    const b = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!b) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (act === 'ck-plan') {App.ui.closeModal();App.memoFinance.arrange(id);return;}
    if (act === 'ck-info') { const it=find(id);if(!it)return;const m=App.ui.openModal(it.text+' · 更多信息',rowHTML(it,true),'<button type="button" class="btn" data-act="ck-close-info" data-id="'+esc(id)+'">关闭</button>');m.addEventListener('click',onClick);return; }
    if (act === 'ck-close-info') { App.ui.closeModal();focusItem(id);return; }
    if (act === 'ck-add') { editModal(null); return; }
    if (act === 'ck-y-prev') { yearSel = (yearSel || new Date().getFullYear()) - 1; render(); return; }
    if (act === 'ck-y-next') { yearSel = (yearSel || new Date().getFullYear()) + 1; render(); return; }
    if (b.closest('.ck-item-information')) App.ui.closeModal();
    if ((act === 'ck-up' || act === 'ck-down') && window.__MEMO_MODE && App.memoActions) {
      const from=D().findIndex(x=>x.id===id),to=from+(act==='ck-up'?-1:1);
      if(from<0||to<0||to>=D().length)return;
      App.memoActions.commit(()=>{const list=D(),[it]=list.splice(from,1);list.splice(to,0,it);})
        .then(ok=>{if(ok){App.ui.closeModal();render();App.memoWorkspace?.render();}})
        .catch(err=>App.ui.toast(err.message));
      return;
    }
    if (act === 'ck-edit') { editModal(id); return; }
    if (act === 'ck-unarchive' && App.memoActions) { App.memoActions.restoreHabit(id); return; }
    if (act === 'ck-history' && App.memoActions) { App.memoActions.checkinHistory(id); return; }
    if (act === 'ck-punch') { punch(id); return; }
    if (act === 'ck-makeup') { makeupPunch(id, b.dataset.day); return; }
    if (act === 'ck-undo') { unpunch(id); return; }
    if (act === 'ck-del' && window.__MEMO_MODE && App.memoActions) { App.memoActions.archiveHabit(id); return; }
    if (act === 'ck-del') {
      const it = find(id); if (!it) return;
      App.ui.confirm('删掉打卡项「<b>' + esc(it.text) + '</b>」？<br>' +
        '<span class="hint">以前打过的记录也一起没了（已经拿到的积分不退）。</span>', '删掉', function () {
        const i = D().findIndex(function (x) { return x.id === id; });
        if (i >= 0) D().splice(i, 1);
        save(); render();
        App.ui.toast('🗑 删掉了');
      });
      return;
    }
  }

  function init() {
    const el = document.getElementById('view-checkin');
    if (el) el.addEventListener('click', onClick);
    render();
  }

  function memoPoints(it, day) {
    if (!it) return 0;
    const policy = App.memoPenalty?.policy(it,day);
    if (policy?.mode === 'punch') return -policy.amount;
    const award = App.memoCurrency?.quote(it, day); if (award) return award.total;
    const h = S().habitRules(it); if (h.optional && (Number(it.days?.[day]) || 0) >= h.rewardLimit) return 0;
    const mult = day === today() && timesTodayAll() === 0 ? multOf(streakWithToday()) : 1;
    return Math.max(0, Number(it.points) || 0) * mult;
  }
  function focusItem(id){const root=document.getElementById('checkin-view');if(root&&!root.hidden)[...root.querySelectorAll('[data-act="ck-punch"]')].find(b=>b.dataset.id===id)?.focus({preventScroll:true});}
  App.checkin = {
    onClick: onClick,
    detailHTML: id => { const it=find(id);return it?rowHTML(it,true):''; },
    focusItem: focusItem,
    memoPoints: memoPoints,
    init: init,
    render: render,
    pageHTML: pageHTML,
    punch: punch,
    unpunch: unpunch,
    streakOf: streakOf,
    doneToday: doneToday,
    // 🔁 v119：补打卡（也给测试用）
    makeupPunch: makeupPunch, makeupCore: makeupCore, timesTodayAll: timesTodayAll,
    // 🔥 v108：连击与年度统计（也给测试/别处用）
    multOf: multOf, streakAll: streakAll, streakWithToday: streakWithToday,
    nextMult: nextMult, dayMap: dayMap, yearStats: yearStats, yearsWithData: yearsWithData,
    countDone: function () { return D().filter(it => !it.archived && doneToday(it)).length; },
    countAll: function () { return D().filter(it => !it.archived && targetOf(it) > 0).length; }
  };
})();
