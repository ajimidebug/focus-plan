/* ============================================================
 * store.js — 数据模型 · 存储（localStorage + IndexedDB 双备份）
 *            · 积分/休闲账本 · 导入导出 · 日期与时间工具
 * ============================================================ */
(function () {
  'use strict';

  const App = (window.App = window.App || {});
  const KEY = 'focusPlanData.v1';
  const DB_NAME = 'focus-plan';
  const DB_STORE = 'backup';
  const DB_KEY = 'data';

  /* ---------- 基础工具 ---------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function uid() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayKey() { return dateKey(new Date()); }
  function tomorrowKey() { const d = new Date(); d.setDate(d.getDate() + 1); return dateKey(d); }
  function keyToDate(k) { const p = String(k).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function nowIso() { return new Date().toISOString(); }
  /** 'HH:MM' → 当日分钟数 */
  function minOfDay(hhmm) {
    const p = String(hhmm).split(':').map(Number);
    return (p[0] || 0) * 60 + (p[1] || 0);
  }
  /** 分钟数(0-1439) → 'HH:MM' */
  function hhmmOf(min) {
    min = ((Math.round(min) % 1440) + 1440) % 1440;
    return pad(Math.floor(min / 60)) + ':' + pad(min % 60);
  }
  /** 分钟数 → 'X小时Y分钟' / 'Y分钟' / 'X.X小时' */
  function fmtDur(min) {
    min = Math.round(min || 0);
    if (min < 60) return min + '分钟';
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? h + '小时' + m + '分钟' : h + '小时';
  }
  function fmtClock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    return (h > 0 ? h + ':' + pad(m) : pad(m)) + ':' + pad(ss);
  }
  /** 只取「9月17日」这种短日期。⚠️ 参数和 fmtDateCN 一样是 key 字符串（'2026-09-17'），
      不是 Date 对象——传 Date 会变成 NaN 月，所以统一走这里，别在外面手写 slice */
  function shortDateCN(k) { return fmtDateCN(k).replace(/^\d{4}年/, '').replace(/ 周.$/, ''); }
  function fmtDateCN(k) {
    const d = keyToDate(k);
    const w = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + w;
  }

  /* ---------- 默认数据 ---------- */
  function defaultSettings() {
    return {
      taskStart: '08:00', taskEnd: '22:00',
      extStart: '22:00', extEnd: '23:00',
      baseRewardTime: 30,   // 保底奖励：休闲分钟
      baseRewardPoints: 10, // 保底奖励：积分
      idealPoints: 1,       // 新理想任务默认积分
      extPoints: 5,         // 每条拓展任务积分
      subDefaultPoints: 10, // 每个新小题的默认积分（可自定义）
      perfectRewardTime: 30,  // 100% 额外奖励：休闲分钟
      perfectRewardPoints: 20, // 100% 额外奖励：积分
      extAppendable: true,  // 拓展任务可追加
      extStrict: true,      // 🌱 长期拓展：不顺延；没做完挂账宽限一次，到期没补完按分值扣
      extDebtRate: 1,       // 🌱 拓展欠账到期没补完 → 按任务分值的这个倍数扣（0 = 只记账不扣分）
      groupRewardPoints: 10, // 🎯 任务组「整组做完」的整体奖励积分（每个组还能单独改）
      rollover: true,       // 未完成顺延
      autoEndDay: true,     // ⏰ 到点自动结算（不用手动点「结束今天」）
      autoEndDayAt: '23:59', // ⏰ 每天的结算时刻；设在凌晨（如 01:30）也算「前一天的收工点」
      recordMode: 'strict', // 记录模式：strict=严格监管休息 / easy=平常心只记学习
      restRewardPoints: 5,  // 严格模式下「好好休息」得积分
      aiKey: '',            // SiliconFlow API Key（存本地）
      aiModel: 'Qwen/Qwen2.5-7B-Instruct', // AI 复盘所用模型
      srRestAt: 70,         // 强化休息系统：做到预计时间的这个百分比就提醒小休
      srRestMin: 2,         // 强化休息系统：每次任务内小休的分钟数（短时）
      srMaxMin: 40,         // 强化休息系统：实际连续用时超过这个分钟且没休息就强制提醒
      srEnableProgress: true, // 强化休息系统：进度自动提醒开关（用户可关）
      srEnableTime: true,     // 强化休息系统：定时自动提醒开关（用户可关）
      srCooldownMin: 5,       // 强化休息系统：两次自动提醒的最小间隔（避免冲突连推）
      splitEnabled: true,     // 🧭 逐题拆解工具开关（语音/文字引导式做题，复用小题倒计时与三档积分）
      theme: '',             // 🎨 主题外观（空=默认浅色；ocean/sakura/forest/dark/purple）
      hourPlanDefaultMin: 30, // ⏱ 小时计划：每段的默认时长（分钟），开始时可临时改
      hourDistractCut: 100, // ⏱ 小时计划：中途消耗自查——出现一次扣这段奖励积分的百分比（默认100=扣光）
      // 🌱 v70 主动回忆 + 间隔重复
      srEnabled: true,          // 🌱 总开关
      srDeadline: '',           // 🌱 v115：留空 = 不限时刻（按间隔从「做完那一刻」往后推，不挤在当天）
      srGaps: [30, 120, 360],   // （旧 v70）三轮复习的分钟数 —— v115 起改用 srPlanGaps，留着只为兼容老数据
      srPlanGaps: [1440, 4320, 10080], // 🌱 v115：三轮复习的间隔（分钟）。默认 1天 / 3天 / 7天，用户可自己写
      srPerDay: 1,              // 🌱 v115：同一个知识点一天里过几遍（每轮要过够才算出这一轮完成）
      srPoints: 5,              // 🌱 每完成一轮复习的积分
      srKpPoints: 2,            // 🌱 每设一条知识点的积分
      srFinishBonus: 5,         // 🌱 当天所有轮次全做完的额外奖励
      // ⏰ v71 学习时段：新知识时间 / 复习时间（只是给自己看的参考，不是硬性规定）
      slotOn: true,             // ⏰ 首页顶部显示「现在是新知识时间还是复习时间」
      slotNewStart: '08:00',    // ⏰ 新知识时间从几点开始
      slotNewEnd: '16:00',      // ⏰ 新知识时间到几点结束（之后到次日开始 = 复习时间）
      lectureBonusPts: 15,  // 🎓 听课三步：三步齐发的大奖默认积分（开课时可临时改）
      floatPiP: true,       // 🪟 计时悬浮窗拖出浏览器（Document PiP）；关掉就用页内悬浮窗
      notifyOnEnd: true,    // ⏰ 到点发系统通知（小时代 / 休息结束）
      // 📋 v77 队列 + 📌 每日必做
      queuePoints: 5,       // 📋 完成一条队列任务的积分
      queueBarOn: true,     // 📋 任务页顶部显示「现在做这条」
      queueFirst: false,    // 🧲 v83 队列优先：打开 app 落在队列页 + 空栏目收起（用户自己选）
      queueFirst: false,    // 🧲 v83 队列优先：打开 app 落在队列页 + 空栏目收起（用户自己选）
      redeemTable: [
        { points: 10, item: '一包零食' },
        { points: 30, item: '玩一小时游戏' },
        { points: 50, item: '买一个小物件' },
        { points: 100, item: '买一个游戏' }
      ]
    };
  }
  function freshDay() {
    return {
      tasks: { required: [], ideal: [], extra: [] },
      sessions: [],   // 计时会话 [{id, taskId, taskText, planContent, planMinutes, actualMinutes, startAt, endAt, pausedMs}]
      timeline: [],   // 时间轴记录 [{id, start, end, minutes, content, category, taskId, auto, countAsStudy}]
      rewards: [],    // 当日触发奖励 [{kind:'base'|'perfect', choice:'time'|'points', value, at}]
      hourPlans: [],        // ⏱ 小时计划已结算记录 [{id,startAt,endAt,targets,actual,met,rewardPoints,duration}]
      activeHourPlan: null, // ⏱ 当前进行中的小时计划 {id,startAt,targets:{required,ideal,extra}}
      rests: [],            // ☕ 已结束的休息记录 [{id,startAt,endAt,duration,type,typeName,reward,rewardPoints,distracted}]
      activeRest: null,     // ☕ 当前休息 {id,startAt,duration,type,typeName,reward}
      plannedHourPlans: [], // 📌 明天预定的时段 [{start,dur,req,ide,ext,pts}]
      sports: [],           // 🏃 运动安排 [{id,name,items:[{id,text,points,done,rewarded,settled}]}]
      lectures: [],         // 🎓 听课三步记录 [{id,course,phase,previewMin,attendMin,consMin,pts,question,note,chain,awarded,abandoned,...}]
      activeLecture: null,  // 🎓 进行中的听课三步
      ended: false
    };
  }
  function defaultData() {
    return {
      version: 1,
      memoIdealDefaultVersion: 1,
      createdAt: nowIso(),
      settings: defaultSettings(),
      days: {},
      queue: [],      // 📋 v77 队列：未完成，数组顺序 = 执行顺序
      queueDone: [],  // 📋 v77 已完成（可「↻ 放回队列」）
      daily: [],      // 📌 v77 每日必做：{id,text,days:{'2026-09-20':ts}}
      ledger: [], // 账本事件 [{id, date, type, points, leisure, note, at}]
      trash: []   // 回收站 [{id, kind, dayKey, col, taskId, groupId, payload, at}]
    };
  }

  /* 程序升级不改变这些存储名称；_storageRevision 仅用于挑选较新的镜像。 */
  let data = null;
  let loaded = false;
  let blocked = false;
  let revision = 0;
  let mirrorStamp = null;
  let localStamp = null;
  let saveEpoch = 0;
  const stamp = value => value == null ? null : JSON.stringify([value.version, Number(value._storageRevision) || 0, value._storageCommit || null]);
  let pending = Promise.resolve(true);
  let recovery = {};
  const mirrorWarning = '已保存到此浏览器，备用副本未更新';
  let state = { phase: 'loading', message: '正在读取记录', readOnly: false };
  function report(phase, message) {
    const mirrorUnavailable = message === mirrorWarning || phase === 'saving' && !!state.mirrorUnavailable;
    state = { phase, message: mirrorUnavailable ? mirrorWarning : message || '', readOnly: blocked, mirrorUnavailable };
    if (window.dispatchEvent && window.CustomEvent) window.dispatchEvent(new CustomEvent('focus-storage', { detail: state }));
  }
  function stop(message) {
    blocked = true;
    report('blocked', message);
    return false;
  }
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('浏览器数据库不可用')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('数据库打开失败')); };
      req.onblocked = function () { reject(new Error('请关闭其他打开此网站的标签页后重试')); };
    });
  }
  // The revision comparison and write share one readwrite transaction. This
  // still works when localStorage is full and no storage event is delivered.
  function idbPut(obj, expected) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(DB_STORE, 'readwrite');
        const store = tx.objectStore(DB_STORE), read = store.get(DB_KEY);
        let conflict = false;
        read.onsuccess = function () {
          if (stamp(read.result) !== expected) { conflict = true; tx.abort(); return; }
          store.put(obj, DB_KEY);
        };
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = tx.onabort = function () {
          db.close();
          const error = new Error(conflict ? '其他页面已保存较新的记录，本页停止写入；请先导出本页内容。' : '数据库写入失败');
          error.conflict = conflict; reject(error);
        };
      });
    });
  }
  function idbGet() {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(DB_STORE, 'readonly');
        const rq = tx.objectStore(DB_STORE).get(DB_KEY);
        let value;
        rq.onsuccess = function () { value = rq.result; };
        tx.oncomplete = function () { db.close(); resolve(value); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error || new Error('数据库读取失败')); };
      });
    });
  }
  function valid(d) {
    return !!(d && d.version === 1 && d.days && typeof d.days === 'object' && !Array.isArray(d.days)
      && d.settings && typeof d.settings === 'object' && !Array.isArray(d.settings) && Array.isArray(d.ledger));
  }
  function normalise(d) {
    const clean = defaultData();
    Object.keys(d).forEach(function (k) {
      if (['__proto__', 'constructor', 'prototype'].indexOf(k) < 0) clean[k] = d[k];
    });
    clean.settings = Object.assign(defaultSettings(), d.settings);
    if(d.memoIdealDefaultVersion!==undefined&&d.memoIdealDefaultVersion!==1)throw new Error('理想任务默认值版本不兼容');
    Object.keys(clean.days).forEach(function (key) {
      const old = clean.days[key];
      if (!old || typeof old !== 'object' || Array.isArray(old)) throw new Error('日记录结构异常');
      const day = Object.assign(freshDay(), old);
      day.tasks = Object.assign({ required: [], ideal: [], extra: [] }, old.tasks || {});
      ['required', 'ideal', 'extra'].forEach(function (col) { if (!Array.isArray(day.tasks[col])) throw new Error('任务结构异常'); });
      Object.values(day.tasks).flat().forEach(t=>{const x=t.memoDeferred;if(x!==undefined&&(!x||x.version!==1||!Number.isFinite(Date.parse(x.at))||!/^\d{4}-\d{2}-\d{2}$/.test(x.toDay)))throw new Error('延期历史结构异常');});
      if (!Array.isArray(day.timeline) || !Array.isArray(day.sessions)) throw new Error('时间线结构异常');
      clean.days[key] = day;
    });
    // Review metadata is optional in v1; unknown module versions are protected.
    if (clean.memoReview !== undefined) {
      const x=clean.memoReview, obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v), ref=v=>obj(v)&&['task','queue','three'].includes(v.kind)&&typeof v.id==='string'&&(v.kind==='queue'||v.kind==='three'||typeof v.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v.day)&&['required','ideal','extra'].includes(v.list));
      if(!obj(x)||x.version!==1||!Array.isArray(x.series)||!Array.isArray(x.rounds))throw Error('复习数据版本或结构不兼容');
      const ids=new Set(),numbers=new Set();
      x.series.forEach(v=>{if(v.intervals!==undefined&&(!Array.isArray(v.intervals)||v.intervals.length>32||v.intervals.some(n=>!Number.isSafeInteger(n)||n<1||n>525600)))throw Error('复习间隔模板异常');if(!obj(v)||typeof v.id!=='string'||!v.id||ids.has(v.id)||typeof v.text!=='string'||!v.text.trim()||!Number.isFinite(v.points)||v.points<0||!Number.isFinite(v.estimatedMinutes)||v.estimatedMinutes<0||v.estimatedMinutes>1440||!['required','ideal','extra'].includes(v.list)||typeof v.paused!=='boolean'||v.source!=null&&!ref(v.source))throw Error('复习系列结构异常');ids.add(v.id);});
      const seen=new Set();
      x.rounds.forEach(r=>{if(r.templateStep!==undefined&&(!Number.isSafeInteger(r.templateStep)||r.templateStep<0))throw Error('复习模板进度异常');const key=r.seriesId+':'+r.n;if(!obj(r)||typeof r.id!=='string'||!r.id||seen.has(r.id)||!ids.has(r.seriesId)||!Number.isSafeInteger(r.n)||r.n<1||numbers.has(key)||!Number.isFinite(r.due)||r.due<=0||!Number.isFinite(r.originalDue)||r.originalDue<=0||!['pending','done','cancelled'].includes(r.status)||!['','no','partial','yes'].includes(r.result)||!Array.isArray(r.history)||r.taskRef!=null&&!ref(r.taskRef)||r.at!=null&&!Number.isFinite(Date.parse(r.at))||r.status==='pending'&&!ref(r.taskRef))throw Error('复习轮次结构异常');seen.add(r.id);numbers.add(key);});
      const roundIds=new Set(x.rounds.map(r=>r.id));
      const tasks=Object.values(clean.days).flatMap(day=>Object.values(day.tasks).flat()).concat(clean.queue||[],clean.queueDone||[]);
      tasks.forEach(t=>{if(t.memoReviewRoundId!==undefined&&(!roundIds.has(t.memoReviewRoundId)||typeof t.memoReviewRoundId!=='string'))throw Error('复习任务关联异常');});
    }
    if(clean.memoRecurrence!==undefined){
      const x=clean.memoRecurrence,obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v),date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T12:00:00Z'));
      const ref=v=>obj(v)&&['task','queue','three'].includes(v.kind)&&typeof v.id==='string'&&(v.kind==='queue'||v.kind==='three'||date(v.day)&&['required','ideal','extra'].includes(v.list));
      if(!obj(x)||x.version!==1||!Array.isArray(x.series)||!Array.isArray(x.occurrences))throw Error('周期数据版本或结构不兼容');
      const ids=new Set(),occ=new Set();
      x.series.forEach(s=>{if(s.pausedRanges!==undefined&&(!Array.isArray(s.pausedRanges)||s.pausedRanges.some(v=>!obj(v)||!date(v.from)||!date(v.until)||v.until<=v.from)))throw Error('周期暂停区间异常');});
      x.series.forEach(s=>{if(!obj(s)||typeof s.id!=='string'||!s.id||ids.has(s.id)||typeof s.paused!=='boolean'||s.checkedThrough!=null&&!date(s.checkedThrough)||s.pauseFrom!=null&&!date(s.pauseFrom)||!date(s.enabledDay)||s.end!=null&&!date(s.end)||!Array.isArray(s.revisions)||!s.revisions.length||!s.revisions.some(c=>c&&c.from<=s.enabledDay))throw Error('周期系列结构异常');ids.add(s.id);const dates=new Set();s.revisions.forEach(c=>{const r=c.rule;if(!obj(c)||!date(c.from)||dates.has(c.from)||typeof c.text!=='string'||!c.text.trim()||typeof c.note!=='string'||!Number.isFinite(c.points)||c.points<0||!Number.isFinite(c.estimatedMinutes)||c.estimatedMinutes<0||c.estimatedMinutes>1440||!['required','ideal','extra'].includes(c.list)||!obj(r)||!date(r.anchor)||!['days','month'].includes(r.kind)||r.kind==='days'&&(!Number.isSafeInteger(r.every)||r.every<1||r.every>3660)||r.kind==='month'&&(!Number.isInteger(r.monthDay)||r.monthDay<1||r.monthDay>31||!['last','skip'].includes(r.missing)))throw Error('周期规则异常');dates.add(c.from);});});
      x.occurrences.forEach(o=>{if(!obj(o)||typeof o.id!=='string'||occ.has(o.id)||!ids.has(o.seriesId)||!date(o.day)||o.id!==o.seriesId+':'+o.day||!['pending','done','skipped','retired'].includes(o.status)||!ref(o.taskRef))throw Error('周期期次结构异常');occ.add(o.id);});
      Object.values(clean.days).flatMap(d=>Object.values(d.tasks).flat()).concat(clean.queue||[],clean.queueDone||[]).forEach(t=>{if(t.memoOccurrenceId!==undefined&&!occ.has(t.memoOccurrenceId))throw Error('周期任务关联异常');});
    }
    // Reject malformed optional memo modules before a snapshot is accepted.
    if (clean.memoFlow !== undefined) {
      const f = clean.memoFlow;
      if (!f || f.version !== 1 || typeof f.startedDay !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(f.startedDay) ||
          !Array.isArray(f.settlements) || !f.copies || typeof f.copies !== 'object' ||
          Array.isArray(f.copies) || !Number.isFinite(f.rate) || f.rate <= 0 ||
          !Number.isFinite(f.penalty) || f.penalty < 0 ||
          !Number.isFinite(f.dailyCap) || f.dailyCap < 0) throw new Error('新流程记录结构异常');
      const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
      const execution=x=>object(x)&&Object.entries(x).every(([day,v])=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&object(v)&&
        Number.isFinite(v.actualMs)&&v.actualMs>=0&&Array.isArray(v.segments)&&v.segments.every(c=>object(c)&&
          typeof c.id==='string'&&typeof c.taskKey==='string'&&typeof c.title==='string'&&typeof c.status==='string'&&
          Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.end>c.start&&Number.isFinite(c.rawStart)&&
          (c.rawEnd===null||Number.isFinite(c.rawEnd)&&c.rawEnd>=c.rawStart)&&
          typeof c.ongoing==='boolean'&&typeof c.clipped==='boolean'&&typeof c.overlap==='boolean'));
      const checkpoint=x=>object(x)&&x.version===1&&object(x.days)&&object(x.ledger)&&
        (x.execution===undefined||execution(x.execution))&&
        Object.entries(x.days).every(([day,v])=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&object(v)&&
          (v.legacyPending===day||Array.isArray(v.columns)&&Array.isArray(v.habits)&&Array.isArray(v.goals)))&&
        Object.entries(x.ledger).every(([id,v])=>object(v)&&v.id===id&&Number.isFinite(v.points));
      if(f.reportFacts!==undefined&&!checkpoint(f.reportFacts))throw new Error('复制事实记录结构异常');
      if(f.factCarry!==undefined&&(!object(f.factCarry)||!/^\d{4}-\d{2}-\d{2}$/.test(f.factCarry.day)||
        !/^\d{4}-\d{2}-\d{2}$/.test(f.factCarry.selected)||!checkpoint(f.factCarry.base)))throw new Error('复制补记基线结构异常');
    }
    if (clean.memoThree !== undefined) {
      const x=clean.memoThree;
      const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
      const validIndex=n=>Number.isSafeInteger(n)&&n>=0;
      const validRows=rows=>Array.isArray(rows)&&rows.every(r=>r&&typeof r.id==='string'&&typeof r.text==='string'&&typeof r.done==='boolean'&&typeof r.delayed==='boolean'&&(r.note===undefined||typeof r.note==='string'));
      if(!x||![1,2].includes(x.version)||!validDay(x.anchor)||!validIndex(x.settledRound)||!Array.isArray(x.tasks)||!Array.isArray(x.history)||x.history.length!==x.settledRound||
        new Set(x.tasks.map(t=>t?.id)).size!==x.tasks.length||
        x.tasks.some(t=>!t||typeof t.id!=='string'||typeof t.text!=='string'||!validDay(t.createdDay)||!validIndex(t.originRound)||typeof t.done!=='boolean'||!Number.isFinite(t.points)||t.points<0||!Number.isFinite(t.estimatedMinutes)||t.estimatedMinutes<0||t.estimatedMinutes>1440||(t.done&&!Number.isFinite(Date.parse(t.doneAt))))||
        x.history.some(h=>!h||!validIndex(h.index)||!validRows(h.rows)))throw new Error('轮次记录结构异常或版本不支持');
      if (x.redirects !== undefined && (!x.redirects || typeof x.redirects !== 'object' || Array.isArray(x.redirects) || Object.values(x.redirects).some(ref =>
        !ref || typeof ref.id !== 'string' || !['task','queue','three'].includes(ref.kind) ||
        (ref.kind === 'task' && (!validDay(ref.day) || !['required','ideal','extra'].includes(ref.list)))))) {
        throw Error('轮次任务移动关联异常');
      }
      if(x.version===1&&x.history.some((h,i)=>h.index!==i))throw new Error('旧三天轮次历史异常');
      if(x.version===2){
        if(!Array.isArray(x.rounds)||new Set(x.rounds.map(r=>r?.index)).size!==x.rounds.length||
          x.rounds.some(r=>!r||!validIndex(r.index)||!validDay(r.start)||!validDay(r.end)||r.end<r.start||(r.closedAt!==undefined&&!Number.isFinite(Date.parse(r.closedAt)))||(r.originalEnd!==undefined&&(!validDay(r.originalEnd)||r.originalEnd<r.end))))throw new Error('轮次日期结构异常');
        const sorted=x.rounds.slice().sort((a,b)=>a.start.localeCompare(b.start));
        if(sorted.some((r,i)=>i>0&&r.start<=sorted[i-1].end))throw new Error('轮次日期重叠');
        const ids=new Set(x.rounds.map(r=>r.index)),closed=new Set(x.rounds.filter(r=>r.closedAt).map(r=>r.index));
        if(new Set(x.history.map(h=>h.index)).size!==x.history.length||x.history.length!==closed.size||x.history.some(h=>!closed.has(h.index))||x.tasks.some(t=>t.roundIndex!==null&&!ids.has(t.roundIndex)))throw new Error('轮次任务或历史关联异常');
      }
    }
    const roundTasks=[...Object.values(clean.days||{}).flatMap(d=>Object.values(d.tasks||{}).flat()),...(clean.queue||[]),...(clean.queueDone||[]),...(clean.memoProjects||[])];
    for(const task of roundTasks){
      const a=task.memoRoundAssignment;if(a===undefined)continue;
      if(!a||!['auto','manual','carry'].includes(a.mode)||(a.roundIndex!==null&&(!Number.isSafeInteger(a.roundIndex)||a.roundIndex<0||!clean.memoThree?.rounds?.some(r=>r.index===a.roundIndex)))||(a.due!==undefined&&typeof a.due!=='string'))throw new Error('甘特任务轮次关联异常');
    }
    if (clean.memoSchedule !== undefined) {
      const x = clean.memoSchedule;
      if (!x || x.version !== 1 || !Array.isArray(x.items) || !Array.isArray(x.sessions) ||
          x.items.some(p => !p || typeof p.id !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(p.day) || !Number.isFinite(p.start) ||
            !['point', 'span'].includes(p.type) ||
            (p.type === 'span' && (!Number.isFinite(p.end) || p.end <= p.start))) ||
          x.sessions.some(s => !s || !Array.isArray(s.chunks) ||
            !['running', 'paused', 'ended'].includes(s.status) ||
            s.chunks.some(c => !c || !Number.isFinite(c.start) ||
              (c.end != null && (!Number.isFinite(c.end) || c.end < c.start))))) {
        throw new Error('新时间线记录结构异常');
      }
    }
    // Guard all optional top-level collections used directly by memo modules.
    ['queue','queueDone','daily','memoProjects','memoEvents','memoHabitPlans','memoTaskGroups','checkins'].forEach(function (field) {
      if (clean[field] !== undefined && !Array.isArray(clean[field])) throw new Error(field + ' 记录结构异常');
    });
    if (clean.memoNotes !== undefined && (!clean.memoNotes || typeof clean.memoNotes !== 'object' || Array.isArray(clean.memoNotes)))
      throw new Error('笔记记录结构异常');
    if (clean.memoFlow !== undefined) {
      const f = clean.memoFlow;
      if (f.settlements.some(x => !x || typeof x !== 'object') ||
          Object.values(f.copies).some(x => x == null || typeof x !== 'object'))
        throw new Error('新流程子记录异常');
    }
    if (clean.memoSchedule !== undefined) {
      const x = clean.memoSchedule;
      if (x.items.some(p => !p.ref || typeof p.ref !== 'object') ||
          x.sessions.some(e => !e.ref || typeof e.ref !== 'object'))
        throw new Error('时间线关联结构异常');
    }
    if (clean.memoHabitPenalties !== undefined &&
        (!Array.isArray(clean.memoHabitPenalties) || clean.memoHabitPenalties.some(x => !x ||
          typeof x.habitId !== 'string' || typeof x.day !== 'string' ||
          !['penalized','refunded'].includes(x.status) ||
          !Number.isSafeInteger(x.amount) || x.amount < 0 || !Array.isArray(x.entries)))) {
      throw new Error('习惯扣分流水结构异常');
    }
    (clean.checkins || []).forEach(it => {
      if (!it || typeof it !== 'object') throw new Error('打卡项结构异常');
      if (it.memoPenaltyStops !== undefined &&
          (!Array.isArray(it.memoPenaltyStops) || it.memoPenaltyStops.some(x => !x ||
            typeof x.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.from) ||
            (x.until !== null && x.until !== undefined && (typeof x.until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.until)))))) {
        throw new Error('习惯停用区间异常');
      }
      const policies = it.memoPenaltyPolicies;
      if (policies !== undefined && (!Array.isArray(policies) || policies.some(p => !p ||
          !['reward','miss','punch'].includes(p.mode) ||
          !Number.isSafeInteger(p.amount) || p.amount < 0 || p.amount > 10000 ||
          !Number.isSafeInteger(p.target) || p.target < 0 || p.target > 10000 ||
          typeof p.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.from) ||
          (p.until && (typeof p.until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.until)))))) {
        throw new Error('习惯奖惩设置结构异常');
      }
    });
    if (clean.memoEconomy !== undefined) {
      const b=clean.memoEconomy;
      if (!b || b.version!==1 || !Number.isFinite(Date.parse(b.enabledAt)) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(b.startedDay) ||
          !Number.isFinite(b.openingBalance) ||
          (b.initialAtIds!==undefined && (!Array.isArray(b.initialAtIds) ||
            b.initialAtIds.some(id=>typeof id!=='string'))) ||
          !Number.isFinite(b.positiveRate) ||
          !Number.isFinite(b.negativeRate) || b.positiveRate<0 || b.positiveRate>1 ||
          b.negativeRate<0 || b.negativeRate>1 || !Array.isArray(b.settlements) ||
          b.settlements.some(r=>!r || typeof r.month!=='string' || !/^\d{4}-\d{2}$/.test(r.month) ||
            !Number.isFinite(r.positive) || !Number.isFinite(r.negative) ||
            !Number.isFinite(Date.parse(r.effectiveAt)) || !Number.isFinite(Date.parse(r.postedAt))) ||
          new Set(b.settlements.map(r=>r.month)).size!==b.settlements.length)
        throw new Error('积分银行记录结构异常');
    }
    if(d.memoIdealDefaultVersion!==1){
      const oldDefault=Number.isFinite(Number(d.settings.idealPoints))&&d.settings.idealPoints!=null?Number(d.settings.idealPoints):10;
      Object.values(clean.days).forEach(day=>(day.tasks.ideal||[]).forEach(t=>{if(t.points==null&&!t.fromQueue&&!t.fromDaily&&!t.memoProjectId)t.points=oldDefault;}));
      if(d.settings.idealPoints==null||Number(d.settings.idealPoints)===10)clean.settings.idealPoints=1;
      clean.memoIdealDefaultVersion=1;
    }
    return clean;
  }
  async function load() {
    let local = null, mirror = null, localError = null, mirrorError = null;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw !== null) { recovery.local = raw; local = JSON.parse(raw); }
    } catch (e) { localError = e; }
    try { mirror = await idbGet(); if (mirror) recovery.mirror = mirror; } catch (e) { mirrorError = e; }
    if ((local && local.version !== 1) || (mirror && mirror.version !== 1)) {
      return stop('检测到不受支持的数据版本。原记录已保留，请使用匹配的程序版本；可以先导出原始数据。');
    }
    localStamp = stamp(local); mirrorStamp = stamp(mirror);
    if (local && mirror && (+local._storageRevision || 0) === (+mirror._storageRevision || 0)
        && local._storageCommit && mirror._storageCommit && local._storageCommit !== mirror._storageCommit)
      return stop('两份存储的版本标识冲突，请先导出原始记录。');
    const choices = [local, mirror].filter(valid).sort(function (a, b) { return (+b._storageRevision || 0) - (+a._storageRevision || 0); });
    if (choices.length) {
      try { data = normalise(choices[0]); } catch (e) { return stop('记录结构异常，已停止写入并保留原始数据。'); }
      revision = +data._storageRevision || 0;
      loaded = true;
      ensureDay(todayKey());
      report((localError || mirrorError) ? 'warning' : 'saved', (localError || mirrorError) ? '记录已读取，部分存储不可用；建议导出完整备份' : '记录已读取');
      return true;
    }
    if (recovery.local !== undefined || mirror || localError) return stop('现有记录未能完整读取，已保留原始数据；请先导出后排查。');
    // 两份记录均确认为空才新建。数据库不可读时不把它当作没有旧记录。
    if (mirrorError) return stop('无法确认旧记录是否存在，已停止新建；请检查浏览器存储权限后重试。');
    data = defaultData(); loaded = true; ensureDay(todayKey());
    return save();
  }
  function save() {
    if (!loaded || blocked || !data) return Promise.resolve(false);
    let snapshot;
    try { snapshot = JSON.parse(JSON.stringify(data)); }
    catch (error) { report('error', '记录无法序列化，请立即导出并停止更新'); return Promise.resolve(false); }
    const epoch = ++saveEpoch;
    report('saving', '正在保存');
    // Capture the operation now, persist snapshots sequentially. Revision only
    // advances after a durable commit; failed retries never replay the operation.
    pending = pending.then(async function () {
      if (blocked) return false;
      try {
        const other = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (stamp(other) !== localStamp) return stop('其他页面改变了记录，本页停止写入；请先导出本页内容。');
      } catch (error) { /* The transactional database remains authoritative. */ }
      snapshot._storageRevision = revision + 1;
      snapshot._storageCommit = uid();
      try { await idbPut(snapshot, mirrorStamp); }
      catch (error) {
        if (error.conflict) return stop(error.message);
        // Without reading the database we cannot exclude a newer database-only
        // write from another tab. Do not silently create a divergent local copy.
        if (epoch === saveEpoch) report('error', '无法确认数据库已安全保存，请下载本页完整备份，暂勿刷新；恢复后可重试保存');
        return false;
      }
      revision = snapshot._storageRevision; mirrorStamp = stamp(snapshot);
      data._storageRevision = revision; data._storageCommit = snapshot._storageCommit;
      let localOK = false;
      try {
        const latest = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (stamp(latest) !== localStamp) return stop('保存期间其他页面改变了记录，请先导出本页及原始记录后排查。');
        localStorage.setItem(KEY, JSON.stringify(snapshot)); localStamp = stamp(snapshot); localOK = true;
      } catch (error) { /* IndexedDB commit has succeeded; local mirror may be full. */ }
      if (epoch === saveEpoch && !blocked) report(localOK ? 'saved' : 'warning', localOK ? '已保存到本机' : mirrorWarning);
      return !blocked;
    }).catch(function () { report('error', '保存失败，请下载本页完整备份，暂勿刷新'); return false; });
    return pending;
  }
  async function flush() {
    let current;
    do { current = pending; await current; } while (current !== pending);
    return !blocked && state.phase !== 'error' && state.phase !== 'loading';
  }
  // Manual synchronization metadata is stored as separate keys, never in
  // business exports. Staging and boot application are compare-and-swap.
  const syncKeys = { base: 'sync-v1-base', pending: 'sync-v1-pending', recovery: 'sync-v1-recovery' };
  async function syncRead(kind) {
    if (!Object.hasOwn(syncKeys,kind)) throw Error('无效的同步记录');
    const db=await idbOpen();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(DB_STORE,'readonly'), req=tx.objectStore(DB_STORE).get(syncKeys[kind]);
      tx.oncomplete=()=>{db.close();resolve(req.result??null);};
      tx.onabort=tx.onerror=()=>{db.close();reject(Error('同步状态读取失败'));};
    });
  }
  async function syncWrite(kind,value) {
    if (kind!=='base') throw Error('无效的同步记录');
    const db=await idbOpen();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(DB_STORE,'readwrite'), st=tx.objectStore(DB_STORE);
      if(value===null)st.delete(syncKeys[kind]);else st.put(value,syncKeys[kind]);
      tx.oncomplete=()=>{db.close();resolve(true);};
      tx.onabort=tx.onerror=()=>{db.close();reject(Error('同步状态保存失败'));};
    });
  }
  const withoutMeta=x=>{const d={...x};delete d._storageRevision;delete d._storageCommit;return JSON.stringify(d);};
  async function syncCommitted() {
    if (!await flush()) throw Error('本机记录尚未安全保存');
    const committed=await idbGet();
    if(!committed||!stamp(committed)||stamp(committed)!==mirrorStamp||
       withoutMeta(committed)!==withoutMeta(data)||blocked)throw Error('本机记录已变化，请重新检查同步');
    return {data:committed, stamp:stamp(committed)};
  }
  async function syncBootRead() {
    const committed=await idbGet();
    if(!committed||stamp(committed)!==mirrorStamp||stamp(data)!==stamp(committed)||blocked)throw Error('本机记录已改变');
    return {data:committed,stamp:stamp(committed)};
  }
  async function syncCancel(id) {
    const db=await idbOpen();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(DB_STORE,'readwrite'),st=tx.objectStore(DB_STORE),req=st.get(syncKeys.pending);
      req.onsuccess=()=>{if(req.result?.id===id)st.delete(syncKeys.pending);};
      tx.oncomplete=()=>{db.close();resolve(true);};
      tx.onabort=tx.onerror=()=>{db.close();reject(Error('同步准备取消失败'));};
    });
  }
  async function syncStage(expected, envelope) {
    const db=await idbOpen();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(DB_STORE,'readwrite'), st=tx.objectStore(DB_STORE);
      let reason='同步准备保存失败';
      const req=st.get(DB_KEY);
      req.onsuccess=()=>{
        if(stamp(req.result)!==expected||blocked||withoutMeta(req.result)!==withoutMeta(data)){
          reason='本机记录已变化，请重新检查同步';tx.abort();return;
        }
        const check=st.get(syncKeys.pending);
        check.onsuccess=()=>{if(check.result){reason='已有待应用的同步，请重新打开应用或取消';tx.abort();return;}
          st.put({...envelope,expected},syncKeys.pending);
        };
      };
      tx.oncomplete=()=>{db.close();resolve(true);};
      tx.onabort=tx.onerror=()=>{db.close();reject(Error(reason));};
    });
  }
  // Only called before normal business initialization on a fresh page.
  async function syncApplyBoot(envelope, candidate, recoveryPack) {
    if(blocked||!loaded||!valid(candidate)||!envelope?.expected||!recoveryPack)throw Error('同步恢复条件不满足');
    const next=normalise(JSON.parse(JSON.stringify(candidate)));
    next._storageRevision=revision+1;next._storageCommit=uid();
    const db=await idbOpen();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(DB_STORE,'readwrite'), st=tx.objectStore(DB_STORE);
      let reason='同步恢复未写入';
      const current=st.get(DB_KEY);
      current.onsuccess=()=>{
        if(stamp(current.result)!==envelope.expected||stamp(current.result)!==mirrorStamp||stamp(data)!==envelope.expected||blocked){reason='本机记录已改变，未覆盖';tx.abort();return;}
        const req=st.get(syncKeys.pending);
        req.onsuccess=()=>{
          if(req.result?.id!==envelope.id){reason='同步恢复已取消或更换';tx.abort();return;}
          // Previous complete backup, new main record, confirmed baseline and
          // consumed stage are committed together or none of them is changed.
          st.put(recoveryPack,syncKeys.recovery);
          st.put(next,DB_KEY);st.put({...envelope.base,at:Date.now()},syncKeys.base);st.delete(syncKeys.pending);
        };
      };
      tx.oncomplete=()=>{db.close();resolve(true);};
      tx.onabort=tx.onerror=()=>{db.close();reject(Error(reason));};
    });
    data=next;revision=next._storageRevision;mirrorStamp=stamp(next);
    let localOK=false;
    try{
      const other=JSON.parse(localStorage.getItem(KEY)||'null');
      if(stamp(other)!==localStamp){stop('云端记录已写入数据库，但其他页面改变了备用副本，请重新打开或导出同步前备份');return true;}
      localStorage.setItem(KEY,JSON.stringify(next));localStamp=stamp(next);localOK=true;
    }catch(e){if(blocked)throw e;}
    report(localOK?'saved':'warning',localOK?'已保存到本机':mirrorWarning);
    return true;
  }
  // A transaction may still be pending when the user closes or reloads a tab.
  // Browsers only show this prompt after user interaction; it cannot protect
  // against an operating-system kill, so the saving status remains essential.
  if (window.addEventListener) window.addEventListener('beforeunload', function (event) {
    if (state.phase === 'saving' || state.phase === 'error' || (blocked && saveEpoch > 0)) {
      event.preventDefault(); event.returnValue = '';
    }
  });
  function exportRecovery() { download('focus-plan-recovery-' + todayKey() + '.json', JSON.stringify(recovery, null, 2)); }
  if (window.addEventListener) window.addEventListener('storage', function (e) {
    if (e.key !== KEY || !loaded) return;
    if (e.newValue === null) stop('网站数据已在其他页面清除。本页停止写入，请先导出当前记录。');
    else {
      try { const incoming = JSON.parse(e.newValue); if (incoming.version !== 1 || (+incoming._storageRevision || 0) > revision) stop('其他标签页已更新记录。本页停止写入，请重新打开。'); } catch (err) { stop('其他页面改变了存储内容，请先导出当前记录。'); }
    }
  });

  /* ---------- 数据访问 ---------- */
  function getDay(key) {
    if (!data.days[key]) { data.days[key] = freshDay(); }
    return data.days[key];
  }
  function ensureDay(key) { getDay(key); }
  /** 只读访问：有就返回、没有返回 null，**不会创建**。
      用于统计/复盘/渲染这类"看一眼"的场景，避免"翻一下历史就把整月每天都实体化"。 */
  function peekDay(key) { return data.days[key] || null; }
  function delDay(key) { delete data.days[key]; save(); }
  /** 批量删除若干天的记录，返回删掉的天数（清理误建的空白日用） */
  function purgeDays(keys) {
    let n = 0;
    (keys || []).forEach(function (k) { if (data.days[k]) { delete data.days[k]; n++; } });
    if (n) save();
    return n;
  }

  /* ---------- 账本 ---------- */
  function addLedger(date, type, opts) {
    opts = opts || {};
    data.ledger.push({
      id: uid(),
      date: date,
      type: type,          // earn-ideal / earn-extra / reward-base / reward-perfect / redeem / adjust
      points: opts.points || 0,
      leisure: opts.leisure || 0, // 休闲时间变动（分钟）
      note: opts.note || '',
      taskId: opts.taskId || '',   // 关联任务（取消打勾时按它精确撤销对应那一笔）
      at: nowIso()
    });
    save();
  }
  function pointsTotal() {
    return Number(data.ledger.reduce(function (s, e) { return s + (e.points || 0); }, 0).toFixed(8));
  }
  function leisureTotal() {
    return data.ledger.reduce(function (s, e) { return s + (e.leisure || 0); }, 0);
  }
  /** 撤销最近一条账本事件（用于"重新选择"） */
  function undoLastLedger(id) {
    const idx = data.ledger.findIndex(function (e) { return e.id === id; });
    if (idx >= 0) {
      const source=data.ledger[idx];
      if (App.memoEconomy?.state()) {
        const operationId='legacy-undo:'+id;
        if(data.ledger.some(x=>x.operationId===operationId))return false;
        const at=new Date().toISOString();
        data.ledger.push({id:uid(),operationId,date:App.memoCore.userDay(at),at,
          type:'reverse-'+source.type,points:-(Number(source.points)||0),
          leisure:-(Number(source.leisure)||0),taskId:source.taskId||'',
          refundOf:id,note:'旧版操作冲正：'+(source.note||source.type)});
      } else data.ledger.splice(idx,1);
      save();return true;
    }
    return false;
  }

  /* ---------- 顺延 ---------- */
  function rolloverTasks(fromKey, toKey) {
    const src = getDay(fromKey), dst = getDay(toKey);
    const add = function (listKey, text, points) {
      if (!text) return;
      const list = dst.tasks[listKey];
      if (!list.some(function (t) { return t.text === text; })) {
        const t = { id: uid(), text: text };
        if (points != null) t.points = points; // 保留单独定价
        list.push(t);
      }
    };
    // 📋 v82：队列副本不参与顺延 —— 它的「本体」在队列里，天然不会丢
    src.tasks.required.filter(function (t) { return !t.done && !t.fromQueue && !t.fromDaily; }).forEach(function (t) { add('required', t.text, t.points); });
    src.tasks.ideal.filter(function (t) { return !t.done && !t.fromQueue && !t.fromDaily; }).forEach(function (t) { add('ideal', t.text, t.points); });
    src.tasks.extra.filter(function (t) { return !t.done && !t.fromQueue && !t.fromDaily; }).forEach(function (t) { add('extra', t.text, t.points); });
    save();
  }

  /* ---------- 导出 / 导入 ---------- */
  function download(name, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }
  function csvCell(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
  function exportJSON() {
    download('focus-plan-backup-' + todayKey() + '.json', JSON.stringify(data, null, 2));
  }
  function exportCSV() {
    const rows = [['日期', '开始', '结束', '时长(分钟)', '内容', '分类', '计入学习', '来源', '关联任务', '总结']];
    Object.keys(data.days).sort().forEach(function (k) {
      data.days[k].timeline.forEach(function (r) {
        rows.push([k, hhmmOf(r.start), hhmmOf(r.end), r.minutes, r.content, r.category, r.countAsStudy ? '是' : '否', r.auto ? '自动' : '手动', r.taskText || '', r.note || '']);
      });
    });
    download('focus-plan-timeline-' + todayKey() + '.csv', '\ufeff' + (App.framework ? App.framework.csv(rows) : rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n')));
    const rows2 = [['日期', '类型', '积分变动', '休闲变动(分钟)', '说明']];
    data.ledger.forEach(function (e) {
      rows2.push([e.date, e.type, e.points || 0, e.leisure || 0, e.note || '']);
    });
    download('focus-plan-ledger-' + todayKey() + '.csv', '\ufeff' + (App.framework ? App.framework.csv(rows2) : rows2.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n')));
  }
  /** 💾 v113：用一份备份/导出的 JSON **把本地数据整个换掉**。
   *  ⚠️ 老的 importJSON 只搬了 settings / days / ledger ——
   *     队列、已完成、今天的基础任务、设问卡、打卡、回收站、学科这些**会悄悄丢**，
   *     于是"恢复备份"反而变成丢数据。这里改成：以 defaultData() 打底，逐键覆盖。 */
  function restoreFrom(obj) {
    if (blocked || !loaded || !valid(obj)) return false;
    try {
      const merged = defaultData();
      merged.createdAt = obj.createdAt || nowIso();
      merged.settings = Object.assign(defaultSettings(), obj.settings || {});
      const keys = {};
      Object.keys(merged).forEach(function (k) { keys[k] = 1; });
      Object.keys(obj).forEach(function (k) { keys[k] = 1; });
      Object.keys(keys).forEach(function (k) {
        if (k === 'version' || k === 'settings' || k === 'createdAt') return;
        const v = obj[k];
        if (v === undefined || v === null) return;
        merged[k] = JSON.parse(JSON.stringify(v));
      });
      if(obj.memoIdealDefaultVersion===undefined)delete merged.memoIdealDefaultVersion;
      data = normalise(merged);
      data._storageRevision = revision;
      ensureDay(todayKey());
      save();
      return true;
    } catch (e) { return false; }
  }

  function importJSON(text) {
    try { return restoreFrom(JSON.parse(text)); } catch (e) { return false; }
  }
  function reset() {
    data = defaultData();
    ensureDay(todayKey());
    save();
  }

  // Explicit zero means optional. Missing legacy fields retain their old meaning.
  function habitRules(it = {}) {
    const integer = (v, fallback) => v == null || v === '' || !Number.isFinite(Number(v)) ? fallback : Math.min(10000, Math.max(0, Math.floor(Number(v))));
    const target = integer(it.target, 1);
    return { target, optional: target === 0, rewardLimit: integer(it.rewardLimit, Math.max(1, target)) };
  }
  App.store = {
    habitRules: habitRules,
    load: load, save: save, flush: flush,
    syncRead, syncWrite, syncCommitted, syncBootRead, syncCancel, syncStage, syncApplyBoot,
    status: function () { return Object.assign({}, state); },
    exportRecovery: exportRecovery,
    validate: function (obj) { try { return valid(obj) && !!normalise(JSON.parse(JSON.stringify(obj))); } catch (e) { return false; } },
    getDay: getDay, ensureDay: ensureDay, delDay: delDay,
    peekDay: peekDay, purgeDays: purgeDays,
    addLedger: addLedger, undoLastLedger: undoLastLedger,
    pointsTotal: pointsTotal, leisureTotal: leisureTotal,
    rolloverTasks: rolloverTasks,
    exportJSON: exportJSON, exportCSV: exportCSV, importJSON: importJSON,
    restoreFrom: restoreFrom,     // 💾 v113：全量替换（自动备份恢复 / 导入都走它）
    reset: reset,
    uid: uid, esc: esc, pad2: pad,
    dateKey: dateKey, todayKey: todayKey, tomorrowKey: tomorrowKey,
    keyToDate: keyToDate, minOfDay: minOfDay, hhmmOf: hhmmOf,
    fmtDur: fmtDur, fmtClock: fmtClock, fmtDateCN: fmtDateCN, shortDateCN: shortDateCN,
    settings: function () { return data.settings; },
    data: function () { return data; },
    ledger: function () { return data.ledger; }
  };
})();

