/* ことば — 应用逻辑（纯离线，进度保存在本机 localStorage） */
(function () {
'use strict';

const $ = s => document.querySelector(s);
const view = $('#view'), tabsEl = $('#tabs'), layer = $('#layer'), toastEl = $('#toast');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ja = (t, cls = '') => `<span lang="ja" class="ja ${cls}">${esc(t)}</span>`;
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const disp = w => w.j || w.k;

/* ---------- 图标 ---------- */
const svg = (p, extra = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" ${extra}>${p}</svg>`;
const ICON = {
  home: svg('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>'),
  book: svg('<path d="M2 5h7a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H2z"/><path d="M22 5h-7a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h8z"/>'),
  check: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  spk: svg('<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>'),
  chev: '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
};

/* ---------- 存储 ---------- */
const KEY = 'kotoba.v1';
const defaults = () => ({
  cards: {}, kana: {}, mistakes: {}, days: {},
  settings: { newPerDay: 10, goal: 20, romaji: true, auto: true, rate: 0.9 },
});
let S = defaults();
try {
  const raw = localStorage.getItem(KEY);
  if (raw) { const o = JSON.parse(raw), d = defaults(); S = { ...d, ...o, settings: { ...d.settings, ...(o.settings || {}) } }; }
} catch (e) { /* 忽略损坏的存档 */ }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 存储不可用 */ } }

/* ---------- 日期 / 统计 ---------- */
const pad = n => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const dayNum = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
const peekDay = (k = dayKey()) => S.days[k] || { done: 0, newc: 0, quiz: 0, ok: 0 };
function bump(f, n = 1) {
  const k = dayKey();
  const d = S.days[k] || (S.days[k] = { done: 0, newc: 0, quiz: 0, ok: 0 });
  d[f] = (d[f] || 0) + n;
}
function streak() {
  const d = new Date();
  const act = x => { const r = S.days[dayKey(x)]; return !!r && (r.done + r.quiz) > 0; };
  if (!act(d)) d.setDate(d.getDate() - 1);
  let n = 0;
  while (act(d)) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function counts() {
  const dn = dayNum();
  let due = 0, learned = 0, mastered = 0;
  for (const id in S.cards) {
    if (!WMAP[id]) continue;
    const c = S.cards[id];
    learned++;
    if (c.due <= dn) due++;
    if (c.ivl >= 21) mastered++;
  }
  const left = Math.max(0, S.settings.newPerDay - peekDay().newc);
  const unseen = WORDS.length - learned;
  return { due, learned, mastered, unseen, newAvail: Math.min(left, unseen) };
}
const kanaMastered = () => Object.keys(S.kana).filter(k => S.kana[k].streak >= 3).length;

/* ---------- 间隔复习 ---------- */
function nextIvl(c, r) {
  const reps = c ? c.reps : 0, ivl = c ? c.ivl : 0, ease = c ? c.ease : 2.5;
  if (r === 1) return reps === 0 ? 1 : reps === 1 ? 2 : Math.max(1, Math.round(ivl * 1.2));
  return reps === 0 ? 2 : reps === 1 ? 4 : Math.max(2, Math.round(ivl * ease));
}
function rateCard(id, r) {
  const dn = dayNum();
  let c = S.cards[id];
  if (!c) { c = S.cards[id] = { due: dn, ivl: 0, ease: 2.5, reps: 0, lapses: 0 }; bump('newc'); }
  if (r === 0) {
    c.lapses++; c.reps = 0; c.ivl = 0; c.ease = Math.max(1.3, c.ease - 0.2); c.due = dn;
  } else {
    const n = nextIvl(c, r);
    c.ivl = n; c.reps++; c.due = dn + n;
    c.ease = r === 2 ? Math.min(3, c.ease + 0.05) : Math.max(1.3, c.ease - 0.05);
    bump('done');
  }
  save();
}

/* ---------- 朗读 ---------- */
let voiceWarned = false;
function pickVoice() {
  if (!('speechSynthesis' in window)) return null;
  return speechSynthesis.getVoices().find(v => (v.lang || '').replace('_', '-').toLowerCase().startsWith('ja')) || null;
}
if ('speechSynthesis' in window) { try { speechSynthesis.onvoiceschanged = () => {}; speechSynthesis.getVoices(); } catch (e) { /* ignore */ } }
function speak(text) {
  if (!text) return;
  if (window.AndroidTTS) {
    let r = '';
    try { r = window.AndroidTTS.speak(text, S.settings.rate); } catch (e) { r = ''; }
    if (r === 'nolang') {
      if (!voiceWarned) {
        voiceWarned = true;
        ui.modal = { title: '需要日语语音数据', body: '系统的文字转语音引擎还没有日语语音。点击“去安装”下载后即可朗读；也可以先继续学习。', ok: '去安装', cancel: '稍后', fn: () => { try { window.AndroidTTS.installVoice(); } catch (e) { /* ignore */ } } };
        render();
      } else toast('没有日语语音数据，无法朗读');
    } else if (r === 'notready') toast('语音引擎正在启动，请稍后再试');
    return;
  }
  if ('speechSynthesis' in window) {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ja-JP'; u.rate = S.settings.rate;
      const v = pickVoice(); if (v) u.voice = v;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
      if (!v && !voiceWarned && speechSynthesis.getVoices().length) { voiceWarned = true; toast('未找到日语语音，朗读可能不可用'); }
    } catch (e) { toast('朗读失败'); }
  } else toast('当前设备不支持语音朗读');
}
let tt;
function toast(msg) {
  toastEl.textContent = msg; toastEl.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

/* ---------- 界面状态 ---------- */
const ui = {
  tab: 'home', kScript: 'h', kGroup: 'seion', vSeg: 'words', vCat: '全部', q: '', openG: -1,
  session: null, sheet: null, modal: null,
  qopt: { vdir: 'jp2zh', vscope: 'all', vn: 10, ks: 'h', kg: ['seion'], kdir: 'k2r', kn: 10 },
};
const TABS = [
  ['home', '首页', ICON.home], ['kana', '假名', '<span class="kglyph ja" lang="ja">あ</span>'],
  ['vocab', '词句', ICON.book], ['practice', '练习', ICON.check], ['me', '我的', ICON.user],
];

/* ---------- 首页 ---------- */
function greet() {
  const h = new Date().getHours();
  const hi = h < 11 ? '早上好' : h < 18 ? '下午好' : '晚上好';
  const s = streak();
  return s > 0 ? `${hi}，已连续学习 ${s} 天，继续加油` : `${hi}，今天也学一点日语吧`;
}
function homeView() {
  const t = peekDay(), c = counts(), goal = S.settings.goal, act = t.done + t.quiz;
  const R = 42, C = 2 * Math.PI * R, off = C * (1 - Math.min(1, act / goal));
  const total = c.due + c.newAvail;
  const w = WORDS[dayNum() % WORDS.length];
  const allDone = c.unseen === 0 && c.due === 0;
  const cta = total > 0
    ? `<button class="btn primary big" data-act="study" style="margin-top:14px"><span>开始学习<small>复习 ${c.due} · 新词 ${c.newAvail}</small></span></button>`
    : `<div class="card" style="margin-top:14px"><b>${allDone ? '词库已全部学完，等待下次复习' : '今天的任务完成了'}</b><div class="muted small">${allDone ? '可以去“练习”里巩固一下。' : '想继续的话，可以再学几个新词。'}</div></div>` +
      (c.unseen > 0 ? `<button class="btn" data-act="study-extra" style="margin-top:10px">再学 5 个新词</button>` : '');
  return `
  <h1>${ja('こんにちは')}</h1>
  <p class="sub">${greet()}</p>
  <div class="card hero">
    <div class="ring"><svg width="104" height="104" viewBox="0 0 104 104" aria-hidden="true">
      <circle class="track" cx="52" cy="52" r="${R}" fill="none" stroke-width="10"/>
      <circle class="val" cx="52" cy="52" r="${R}" fill="none" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg>
      <div class="mid"><b>${act}</b><span>/ ${goal}</span></div></div>
    <div class="grow"><div class="muted small">连续学习</div>
      <div style="font-size:26px;font-weight:800;line-height:1.3">${streak()} 天</div>
      <div class="muted small">今日 ${act} / ${goal} · 到期复习 ${c.due}</div></div>
  </div>
  ${cta}
  <h2>今日一词</h2>
  <div class="card wotd">
    <div class="grow"><div class="w">${ja(disp(w))}</div>
      <div class="muted small">${w.j ? ja(w.k) + ' · ' : ''}${w.r}</div>
      <div style="margin-top:4px;font-weight:600">${esc(w.m)}</div></div>
    <button class="speak" data-act="speak" data-t="${esc(w.k)}" aria-label="朗读">${ICON.spk}</button>
  </div>
  <h2>学习概况</h2>
  <div class="stats3">
    <div class="stat"><b>${c.learned}</b><span>已学单词 / ${WORDS.length}</span></div>
    <div class="stat"><b>${c.mastered}</b><span>已掌握单词</span></div>
    <div class="stat"><b>${kanaMastered()}</b><span>已掌握假名 / ${KANA.length * 2}</span></div>
  </div>
  <h2>快速练习</h2>
  <div class="quick">
    <button data-act="quick" data-q="kana"><i class="ja" lang="ja">あ</i>假名测验</button>
    <button data-act="quick" data-q="vocab"><i class="ja" lang="ja">語</i>单词测验</button>
    <button data-act="quick" data-q="listen"><i>${ICON.spk.replace('<svg ', '<svg width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ')}</i>听力练习</button>
  </div>`;
}

/* ---------- 假名 ---------- */
function kanaView() {
  const sc = ui.kScript, g = ui.kGroup;
  const cell = x => {
    if (!x) return '<div class="cell gap"></div>';
    const st = S.kana[x[sc]];
    return `<button class="cell${st && st.streak >= 3 ? ' mast' : ''}" data-act="kcell" data-h="${x.h}" aria-label="${x[sc]} ${x.r}"><span class="g ja" lang="ja">${x[sc]}</span><span class="ro">${x.r}</span></button>`;
  };
  const rows = g === 'seion' ? SEION : g === 'dakuten' ? DAKUTEN : YOUON;
  const grid = `<div class="kgrid ${g === 'youon' ? 'c3' : 'c5'}">${rows.flat().map(cell).join('')}</div>`;
  const note = g === 'dakuten' ? 'ぢ / づ 与 じ / ず 发音相同，平时很少使用，测验里不会出现。'
    : g === 'youon' ? '拗音由一个 い 段假名加小写的 や / ゆ / よ 组成，读作一个音节。'
    : '点击任意假名可以听发音；连续答对 3 次的假名会标记为已掌握。';
  return `
  <h1>五十音</h1>
  <p class="sub">${KANA.length} 个假名 · 已掌握 ${kanaMastered()} / ${KANA.length * 2}</p>
  <div class="seg" role="tablist">
    <button class="${sc === 'h' ? 'on' : ''}" data-act="kset" data-k="kScript" data-v="h">平假名</button>
    <button class="${sc === 'k' ? 'on' : ''}" data-act="kset" data-k="kScript" data-v="k">片假名</button>
  </div>
  <div class="seg" style="margin-top:8px">
    <button class="${g === 'seion' ? 'on' : ''}" data-act="kset" data-k="kGroup" data-v="seion">清音</button>
    <button class="${g === 'dakuten' ? 'on' : ''}" data-act="kset" data-k="kGroup" data-v="dakuten">浊音·半浊音</button>
    <button class="${g === 'youon' ? 'on' : ''}" data-act="kset" data-k="kGroup" data-v="youon">拗音</button>
  </div>
  ${grid}
  <p class="note">${note}</p>
  <button class="btn" style="margin-top:16px" data-act="kana-quiz-here">测验这一组</button>`;
}

/* ---------- 词句 ---------- */
function wordRow(w) {
  const c = S.cards[w.id];
  const st = !c ? '' : c.ivl >= 21 ? 'ok' : 'learn';
  return `<button class="li" data-act="word" data-id="${esc(w.id)}"><span class="dot ${st}"></span>
    <span class="grow"><div class="w">${ja(disp(w))}</div><div class="rd">${w.j ? ja(w.k) + (S.settings.romaji ? ' · ' : '') : ''}${S.settings.romaji ? w.r : ''}</div></span>
    <span class="mn">${esc(w.m)}</span></button>`;
}
function wordList() {
  const q = ui.q.trim().toLowerCase();
  const list = WORDS.filter(w => (ui.vCat === '全部' || w.c === ui.vCat) &&
    (!q || w.k.includes(q) || w.j.includes(q) || w.r.includes(q) || w.m.includes(q)));
  return list.length ? list.map(wordRow).join('') : '<p class="note">没有找到匹配的单词</p>';
}
function vocabView() {
  const seg = ui.vSeg;
  let body = '';
  if (seg === 'words') {
    const cats = ['全部', ...CAT_ORDER];
    body = `<input id="q" class="search" type="search" placeholder="搜索 假名 / 汉字 / 罗马音 / 中文" value="${esc(ui.q)}" autocomplete="off">
      <div class="chips">${cats.map(c => `<button class="chip${ui.vCat === c ? ' on' : ''}" data-act="vcat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div id="wlist">${wordList()}</div>`;
  } else if (seg === 'phrases') {
    let last = '';
    body = PHRASES.map((p, i) => {
      const head = p.c !== last ? `<div class="gh">${esc(p.c)}</div>` : '';
      last = p.c;
      return head + `<button class="phrase" data-act="phrase" data-i="${i}"><span class="grow"><div class="j">${ja(p.j)}</div>${S.settings.romaji ? `<div class="r">${esc(p.r)}</div>` : ''}<div class="m">${esc(p.m)}</div></span><span class="speak" aria-hidden="true">${ICON.spk}</span></button>`;
    }).join('');
  } else {
    body = GRAMMAR.map((g, i) => {
      const open = ui.openG === i;
      return `<div class="acc${open ? ' open' : ''}"><button data-act="acc" data-i="${i}" aria-expanded="${open}"><span><div class="t">${ja(g.t)}</div><div class="s">${esc(g.s)}</div></span>${ICON.chev}</button>
        ${open ? `<div class="bd"><div>${esc(g.body)}</div>${g.ex.map(e => `<div class="ex"><div class="j">${ja(e[0])}</div>${S.settings.romaji ? `<div class="r">${esc(e[1])}</div>` : ''}<div>${esc(e[2])}</div></div>`).join('')}</div>` : ''}</div>`;
    }).join('');
  }
  return `
  <h1>词句</h1>
  <p class="sub">${WORDS.length} 个常用单词 · ${PHRASES.length} 个实用句子 · ${GRAMMAR.length} 条基础语法</p>
  <div class="seg">
    <button class="${seg === 'words' ? 'on' : ''}" data-act="vseg" data-v="words">单词</button>
    <button class="${seg === 'phrases' ? 'on' : ''}" data-act="vseg" data-v="phrases">句子</button>
    <button class="${seg === 'grammar' ? 'on' : ''}" data-act="vseg" data-v="grammar">语法</button>
  </div>
  ${body}`;
}

/* ---------- 练习 ---------- */
const chip = (act, k, v, label, on) => `<button class="chip${on ? ' on' : ''}" data-act="${act}" data-k="${k}" data-v="${esc(v)}">${esc(label)}</button>`;
function practiceView() {
  const o = ui.qopt;
  const mist = Object.keys(S.mistakes).filter(id => WMAP[id]).length;
  const scopes = [['all', '全部单词'], ...(mist ? [['mistakes', `错题本 (${mist})`]] : []), ...CAT_ORDER.map(c => [c, c])];
  return `
  <h1>练习</h1>
  <p class="sub">答对会自动记录，答错的单词进入错题本</p>
  <div class="card">
    <b>单词测验</b>
    <div class="field"><div class="lbl">题型</div><div class="opts">
      ${chip('qo', 'vdir', 'jp2zh', '日 → 中', o.vdir === 'jp2zh')}${chip('qo', 'vdir', 'zh2jp', '中 → 日', o.vdir === 'zh2jp')}${chip('qo', 'vdir', 'listen', '听音选义', o.vdir === 'listen')}</div></div>
    <div class="field"><div class="lbl">范围</div><div class="opts">${scopes.map(([v, l]) => chip('qo', 'vscope', v, l, o.vscope === v)).join('')}</div></div>
    <div class="field"><div class="lbl">题数</div><div class="opts">${[10, 20].map(n => chip('qon', 'vn', n, n + ' 题', o.vn === n)).join('')}</div></div>
    <button class="btn primary" style="margin-top:16px" data-act="startv">开始单词测验</button>
  </div>
  <div class="card">
    <b>假名测验</b>
    <div class="field"><div class="lbl">文字</div><div class="opts">
      ${chip('qo', 'ks', 'h', '平假名', o.ks === 'h')}${chip('qo', 'ks', 'k', '片假名', o.ks === 'k')}${chip('qo', 'ks', 'hk', '混合', o.ks === 'hk')}</div></div>
    <div class="field"><div class="lbl">范围（可多选）</div><div class="opts">
      ${[['seion', '清音'], ['dakuten', '浊音·半浊音'], ['youon', '拗音']].map(([v, l]) => `<button class="chip${o.kg.includes(v) ? ' on' : ''}" data-act="qog" data-v="${v}">${l}</button>`).join('')}</div></div>
    <div class="field"><div class="lbl">题型</div><div class="opts">
      ${chip('qo', 'kdir', 'k2r', '假名 → 罗马音', o.kdir === 'k2r')}${chip('qo', 'kdir', 'r2k', '罗马音 → 假名', o.kdir === 'r2k')}${chip('qo', 'kdir', 'listen', '听音选假名', o.kdir === 'listen')}</div></div>
    <div class="field"><div class="lbl">题数</div><div class="opts">${[10, 20].map(n => chip('qon', 'kn', n, n + ' 题', o.kn === n)).join('')}</div></div>
    <button class="btn primary" style="margin-top:16px" data-act="startk">开始假名测验</button>
  </div>`;
}

/* ---------- 我的 ---------- */
function meView() {
  const s = S.settings, c = counts();
  const days = []; const d = new Date(); d.setDate(d.getDate() - 6);
  for (let i = 0; i < 7; i++) { const r = peekDay(dayKey(d)); days.push({ n: r.done + r.quiz, lbl: ['日', '一', '二', '三', '四', '五', '六'][d.getDay()], today: i === 6 }); d.setDate(d.getDate() + 1); }
  const mx = Math.max(s.goal, ...days.map(x => x.n), 1);
  const studyDays = Object.keys(S.days).filter(k => (S.days[k].done + S.days[k].quiz) > 0).length;
  const seg = (k, vals) => `<div class="seg">${vals.map(([v, l]) => `<button class="${s[k] === v ? 'on' : ''}" data-act="set" data-k="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const sw = k => `<button class="switch${s[k] ? ' on' : ''}" role="switch" aria-checked="${!!s[k]}" data-act="toggle" data-k="${k}"></button>`;
  return `
  <h1>我的</h1>
  <p class="sub">学习数据与设置</p>
  <div class="stats3">
    <div class="stat"><b>${streak()}</b><span>连续天数</span></div>
    <div class="stat"><b>${studyDays}</b><span>累计学习天数</span></div>
    <div class="stat"><b>${c.mastered}</b><span>已掌握单词</span></div>
  </div>
  <h2>最近 7 天</h2>
  <div class="card"><div class="bars">${days.map(x => `<div class="${x.today ? 'today' : ''}"><span>${x.n || ''}</span><i style="height:${Math.round(x.n / mx * 70)}px"></i><span>${x.lbl}</span></div>`).join('')}</div></div>
  <h2>设置</h2>
  <div class="card">
    <div class="setrow"><span>每日新词</span>${seg('newPerDay', [[5, '5'], [10, '10'], [15, '15'], [20, '20']])}</div>
    <div class="setrow"><span>每日目标</span>${seg('goal', [[10, '10'], [20, '20'], [30, '30'], [50, '50']])}</div>
    <div class="setrow"><span>朗读语速</span>${seg('rate', [[0.7, '慢'], [0.9, '正常'], [1.1, '快']])}</div>
    <div class="setrow"><span>显示罗马音</span>${sw('romaji')}</div>
    <div class="setrow"><span>翻卡后自动朗读</span>${sw('auto')}</div>
    <div class="setrow"><span>朗读测试</span><button class="chip" data-act="speak" data-t="こんにちは、はじめまして">试听</button></div>
  </div>
  <button class="btn ghost" style="margin-top:16px;color:var(--bad)" data-act="reset">重置全部学习进度</button>
  <p class="note" style="text-align:center">ことば 1.0 · 数据只保存在本机，无需联网</p>`;
}

/* ---------- 学习（闪卡 + 间隔复习） ---------- */
function startStudy(extra) {
  const dn = dayNum(), c = counts();
  const due = Object.keys(S.cards).filter(id => WMAP[id] && S.cards[id].due <= dn)
    .sort((a, b) => S.cards[a].due - S.cards[b].due);
  const n = extra ? 5 : c.newAvail;
  const fresh = WORDS.filter(w => !S.cards[w.id]).slice(0, n).map(w => w.id);
  const queue = [...shuffle(due).slice(0, 30), ...fresh].slice(0, 35);
  if (!queue.length) { toast('现在没有需要学习的内容'); return; }
  ui.session = { type: 'study', queue, total: queue.length, done: new Set(), revealed: false, finished: false, stats: [0, 0, 0] };
  showCard();
}
function showCard() {
  const s = ui.session;
  if (!s.queue.length) { s.finished = true; render(); return; }
  const id = s.queue[0];
  s.revealed = !S.cards[id];
  render();
  if (s.revealed && S.settings.auto) speak(WMAP[id].k);
}
function studyView(s) {
  if (s.finished) {
    const [a, b, g] = s.stats, c = counts();
    return `<div class="sess"><div class="result"><div class="score">${s.total}</div><b>张卡片完成</b>
      <p class="muted">忘了 ${a} · 模糊 ${b} · 记得 ${g}</p></div>
      <div style="flex:1"></div>
      ${c.due + c.newAvail > 0 ? `<button class="btn primary big" data-act="study">继续学习<small>还有 ${c.due} 个复习、${c.newAvail} 个新词</small></button>` : ''}
      <button class="btn" style="margin-top:10px" data-act="end">返回首页</button></div>`;
  }
  const id = s.queue[0], w = WMAP[id], c = S.cards[id], isNew = !c;
  const pct = Math.round(s.done.size / s.total * 100);
  const front = ja(disp(w));
  const back = s.revealed
    ? `${w.j ? `<div class="fl-read">${ja(w.k)}${S.settings.romaji ? `<span class="ro">${w.r}</span>` : ''}</div>` : (S.settings.romaji ? `<div class="fl-read"><span class="ro" style="margin-top:0">${w.r}</span></div>` : '')}
       <div class="fl-mean">${esc(w.m)}</div><div class="fl-cat">${esc(w.c)}${w.note ? ' · ' + esc(w.note) : ''}</div>`
    : '<div class="tap-hint">点击卡片显示答案</div>';
  const rb = (r, label, sub) => `<button class="r${r}" data-act="rate" data-r="${r}">${label}<small>${sub}</small></button>`;
  return `<div class="sess">
    <div class="sess-top"><button class="icon-btn" data-act="exit" aria-label="退出">${ICON.x}</button>
      <div class="progress"><i style="width:${pct}%"></i></div><span class="muted small">${s.done.size}/${s.total}</span></div>
    <div class="flash" ${s.revealed ? '' : 'data-act="reveal"'}>
      ${isNew ? '<span class="badge new">新词</span>' : ''}
      <button class="speak" data-act="speak" data-t="${esc(w.k)}" aria-label="朗读">${ICON.spk}</button>
      <div class="fl-word">${front}</div>${back}</div>
    ${s.revealed
      ? `<div class="rates">${rb(0, '忘了', '稍后再来')}${rb(1, '模糊', nextIvl(c || null, 1) + ' 天后')}${rb(2, '记得', nextIvl(c || null, 2) + ' 天后')}</div>`
      : '<button class="btn primary big" data-act="reveal">显示答案</button>'}
  </div>`;
}

/* ---------- 测验 ---------- */
function pickN(arr, n) { return shuffle(arr).slice(0, n); }
function buildVocabQs() {
  const o = ui.qopt;
  const pool = o.vscope === 'all' ? WORDS : o.vscope === 'mistakes' ? WORDS.filter(w => S.mistakes[w.id]) : WORDS.filter(w => w.c === o.vscope);
  return pickN(pool, Math.min(o.vn, pool.length)).map(w => {
    const label = x => o.vdir === 'zh2jp' ? ja(disp(x)) + (x.j ? `<small>${ja(x.k)}</small>` : '') : esc(x.m);
    const key = x => o.vdir === 'zh2jp' ? disp(x) : x.m;
    const same = shuffle(WORDS.filter(x => x.id !== w.id && x.c === w.c && key(x) !== key(w)));
    const rest = shuffle(WORDS.filter(x => x.id !== w.id && x.c !== w.c && key(x) !== key(w)));
    const seen = new Set([key(w)]), ds = [];
    for (const x of [...same, ...rest]) { if (ds.length >= 3) break; if (!seen.has(key(x))) { seen.add(key(x)); ds.push(x); } }
    const opts = shuffle([w, ...ds]).map(x => ({ id: x.id, html: label(x), len: (o.vdir === 'zh2jp' ? disp(x) : x.m).length }));
    return {
      mode: o.vdir, ref: w.id, correct: w.id, say: w.k, opts,
      prompt: o.vdir === 'jp2zh' ? `<div class="qp">${ja(disp(w))}</div>` :
        o.vdir === 'zh2jp' ? `<div class="qp txt">${esc(w.m)}</div>` : '',
      hint: o.vdir === 'jp2zh' ? '这个词是什么意思？' : o.vdir === 'zh2jp' ? '选出对应的日语单词' : '听发音，选出意思',
      reveal: `${ja(disp(w))}${w.j ? '（' + ja(w.k) + '）' : ''} ${w.r} — ${esc(w.m)}`,
    };
  });
}
const NOQUIZ = /[ぢづヂヅ]/;
function buildKanaQs() {
  const o = ui.qopt;
  const pool = KANA.filter(x => o.kg.includes(x.g) && !NOQUIZ.test(x.h));
  const allQ = KANA.filter(x => !NOQUIZ.test(x.h));
  return pickN(pool, Math.min(o.kn, pool.length)).map(x => {
    const sc = o.ks === 'hk' ? (Math.random() < 0.5 ? 'h' : 'k') : o.ks;
    const g = x[sc];
    const bigger = pool.length >= 8 ? pool : allQ;
    const ds = pickN(bigger.filter(y => y.r !== x.r), 12);
    const uniq = []; const seen = new Set([x.r]);
    for (const y of ds) { if (!seen.has(y.r)) { seen.add(y.r); uniq.push(y); } if (uniq.length === 3) break; }
    const all = shuffle([x, ...uniq]);
    if (o.kdir === 'k2r') {
      return { mode: 'k2r', ref: g, correct: x.r, say: x.h, opts: all.map(y => ({ id: y.r, html: esc(y.r), len: y.r.length })),
        prompt: `<div class="qp">${ja(g)}</div>`, hint: '读音是？', reveal: `${ja(g)} = ${x.r}` };
    }
    const opts = all.map(y => ({ id: y[sc], html: ja(y[sc]), len: 1 }));
    return o.kdir === 'r2k'
      ? { mode: 'r2k', ref: g, correct: g, say: x.h, opts, prompt: `<div class="qp txt">${esc(x.r)}</div>`, hint: '选出对应的假名', reveal: `${ja(g)} = ${x.r}` }
      : { mode: 'listen', ref: g, correct: g, say: x.h, opts, prompt: '', hint: '听发音，选出假名', reveal: `${ja(g)} = ${x.r}` };
  });
}
function startQuiz(kind) {
  const o = ui.qopt;
  if (kind === 'kana' && !o.kg.length) { toast('请至少选择一个范围'); return; }
  const qs = kind === 'vocab' ? buildVocabQs() : buildKanaQs();
  if (!qs.length) { toast(kind === 'vocab' && o.vscope === 'mistakes' ? '错题本是空的' : '没有可用的题目'); return; }
  ui.sheet = null;
  ui.session = { type: 'quiz', kind, qs, i: 0, score: 0, picked: null, wrong: [], done: false, timer: 0 };
  render(); afterQ();
}
function afterQ() {
  const s = ui.session;
  if (!s || s.type !== 'quiz' || s.done) return;
  const q = s.qs[s.i];
  if (q.mode === 'listen') setTimeout(() => { if (ui.session === s && s.qs[s.i] === q && s.picked === null) speak(q.say); }, 250);
}
function nextQ() {
  const s = ui.session; if (!s) return;
  clearTimeout(s.timer);
  s.i++; s.picked = null;
  if (s.i >= s.qs.length) s.done = true;
  render(); afterQ();
}
function quizView(s) {
  if (s.done) {
    const n = s.qs.length, p = Math.round(s.score / n * 100);
    const msg = p === 100 ? '全对！太棒了' : p >= 80 ? '很不错，继续保持' : p >= 50 ? '再练几次会更稳' : '别灰心，多听多看';
    return `<div class="sess"><div class="sess-top"><button class="icon-btn" data-act="end" aria-label="关闭">${ICON.x}</button></div>
      <div style="flex:1;overflow-y:auto"><div class="result"><div class="score">${s.score}<span style="font-size:28px;color:var(--muted)"> / ${n}</span></div><b>${msg}</b></div>
      ${s.wrong.length ? `<h2>需要再看看</h2>${s.wrong.map(q => `<div class="li" style="cursor:default"><span class="grow">${q.reveal}</span><button class="speak" data-act="speak" data-t="${esc(q.say)}" aria-label="朗读">${ICON.spk}</button></div>`).join('')}` : ''}</div>
      <button class="btn primary big" style="margin-top:12px" data-act="again">再来一组</button>
      <button class="btn" style="margin-top:10px" data-act="end">返回</button></div>`;
  }
  const q = s.qs[s.i], p = s.picked, ok = p === q.correct;
  const wide = q.opts.some(o => o.len > 6);
  const opts = q.opts.map(o => {
    const cls = p === null ? '' : o.id === q.correct ? 'right' : o.id === p ? 'wrong' : 'dim';
    return `<button class="opt ${cls}" data-act="pick" data-id="${esc(o.id)}">${o.html}</button>`;
  }).join('');
  const listen = q.mode === 'listen' ? `<button class="speak" data-act="speak" data-t="${esc(q.say)}" aria-label="再听一遍">${ICON.spk}</button>` : '';
  const fb = p === null ? '' : ok ? `<b style="color:var(--ok)">答对了</b><div class="muted">${q.reveal}</div>`
    : `<b style="color:var(--bad)">答错了</b><div>${q.reveal}</div>`;
  return `<div class="sess">
    <div class="sess-top"><button class="icon-btn" data-act="exit" aria-label="退出">${ICON.x}</button>
      <div class="progress"><i style="width:${Math.round(s.i / s.qs.length * 100)}%"></i></div><span class="muted small">${s.i + 1}/${s.qs.length}</span></div>
    <div class="q"><div class="qh">${q.hint}</div>${q.prompt}${listen}</div>
    <div class="optlist${wide ? '' : ' two'}">${opts}</div>
    <div class="fb">${fb}</div>
    ${p !== null ? `<button class="btn primary" data-act="next">${s.i + 1 >= s.qs.length ? '查看结果' : '下一题'}</button>` : ''}
  </div>`;
}

/* ---------- 弹层 ---------- */
function layerView() {
  let h = '';
  const sh = ui.sheet;
  if (sh && sh.type === 'kana') {
    const x = KANA.find(k => k.h === sh.h), st = S.kana[x[ui.kScript]];
    h += `<div class="mask" data-act="close-sheet"><div class="sheet" data-stop="1" role="dialog" aria-label="假名详情">
      <div class="pair"><span class="big-k ja" lang="ja">${x.h}</span><span class="big-k small2 ja" lang="ja">${x.k}</span></div>
      <div class="ro">${x.r}</div>
      <button class="speak" style="margin:0 auto 12px;width:56px;height:56px" data-act="speak" data-t="${x.h}" aria-label="朗读">${ICON.spk}</button>
      <div class="muted small">${st ? `${ui.kScript === 'h' ? '平' : '片'}假名：答对 ${st.ok} 次 · 答错 ${st.ng} 次` : '还没有测验记录'}</div></div></div>`;
  } else if (sh && sh.type === 'word') {
    const w = WMAP[sh.id], c = S.cards[w.id], dn = dayNum();
    const badge = !c ? '<span class="badge">未学习</span>' : c.ivl >= 21 ? '<span class="badge ok">已掌握</span>' : '<span class="badge learn">学习中</span>';
    const due = c ? (c.due <= dn ? '今天复习' : `${c.due - dn} 天后复习`) : '';
    h += `<div class="mask" data-act="close-sheet"><div class="sheet" data-stop="1" role="dialog" aria-label="单词详情">
      <div class="wd">${ja(disp(w))}</div>
      <div class="ro">${w.j ? ja(w.k) + '　' : ''}${w.r}</div>
      <div style="font-size:22px;font-weight:700;margin-bottom:10px">${esc(w.m)}</div>
      <div style="margin-bottom:14px">${badge} <span class="badge">${esc(w.c)}</span>${w.note ? ` <span class="badge">${esc(w.note)}</span>` : ''}</div>
      <button class="speak" style="margin:0 auto 12px;width:56px;height:56px" data-act="speak" data-t="${esc(w.k)}" aria-label="朗读">${ICON.spk}</button>
      <div class="muted small">${due}</div></div></div>`;
  }
  const m = ui.modal;
  if (m) {
    h += `<div class="mask center" data-act="modal-bg"><div class="dlg" role="alertdialog" aria-label="${esc(m.title)}"><h3>${esc(m.title)}</h3><p>${esc(m.body)}</p>
      <div class="btns"><button class="btn" data-act="modal-cancel">${esc(m.cancel || '取消')}</button><button class="btn primary" data-act="modal-ok">${esc(m.ok || '确定')}</button></div></div></div>`;
  }
  return h;
}

/* ---------- 渲染 ---------- */
let lastKey = '';
function render() {
  const s = ui.session;
  const key = ui.tab + '|' + (s ? s.type : '') + '|' + ui.vSeg + '|' + ui.kGroup;
  const keep = key === lastKey ? view.scrollTop : 0;
  lastKey = key;
  document.body.classList.toggle('in-session', !!s);
  view.innerHTML = s ? (s.type === 'study' ? studyView(s) : quizView(s))
    : ({ home: homeView, kana: kanaView, vocab: vocabView, practice: practiceView, me: meView })[ui.tab]();
  tabsEl.innerHTML = TABS.map(([id, label, icon]) =>
    `<button class="${ui.tab === id ? 'on' : ''}" data-act="tab" data-tab="${id}" aria-label="${label}" ${ui.tab === id ? 'aria-current="page"' : ''}>${icon}<span>${label}</span></button>`).join('');
  layer.innerHTML = layerView();
  view.scrollTop = keep;
}
function endSession() {
  const s = ui.session;
  if (s && s.timer) clearTimeout(s.timer);
  ui.session = null; render();
}
function confirmExit() {
  ui.modal = { title: '退出学习？', body: '已完成的进度都已保存。', ok: '退出', cancel: '继续学习', fn: endSession };
  render();
}

/* ---------- 事件 ---------- */
const A = {
  tab: el => { ui.tab = el.dataset.tab; ui.session = null; ui.sheet = null; render(); view.scrollTop = 0; },
  speak: el => speak(el.dataset.t),
  study: () => startStudy(false),
  'study-extra': () => startStudy(true),
  reveal: () => {
    const s = ui.session; if (!s || s.revealed) return;
    s.revealed = true; render();
    if (S.settings.auto) speak(WMAP[s.queue[0]].k);
  },
  rate: el => {
    const s = ui.session; if (!s || s.type !== 'study') return;
    const r = +el.dataset.r, id = s.queue.shift();
    rateCard(id, r); s.stats[r]++;
    if (r === 0) s.queue.splice(Math.min(s.queue.length, 3), 0, id); else s.done.add(id);
    showCard();
  },
  exit: () => confirmExit(),
  end: () => endSession(),
  again: () => { const k = ui.session.kind; ui.session = null; startQuiz(k); },
  next: () => nextQ(),
  pick: el => {
    const s = ui.session; if (!s || s.type !== 'quiz' || s.picked !== null) return;
    const q = s.qs[s.i]; s.picked = el.dataset.id;
    const ok = s.picked === q.correct;
    bump('quiz');
    if (ok) { s.score++; bump('ok'); } else s.wrong.push(q);
    if (s.kind === 'vocab') { if (ok) delete S.mistakes[q.ref]; else S.mistakes[q.ref] = 1; }
    else { const st = S.kana[q.ref] || (S.kana[q.ref] = { ok: 0, ng: 0, streak: 0 }); if (ok) { st.ok++; st.streak++; } else { st.ng++; st.streak = 0; } }
    save(); render();
    if (s.kind === 'vocab' && S.settings.auto && q.mode !== 'listen') speak(q.say);
    if (ok) { clearTimeout(s.timer); s.timer = setTimeout(() => { if (ui.session === s && s.picked !== null) nextQ(); }, 1100); }
  },
  quick: el => {
    const o = ui.qopt, q = el.dataset.q;
    if (q === 'kana') { o.ks = 'h'; o.kg = ['seion']; o.kdir = 'k2r'; startQuiz('kana'); }
    else { o.vdir = q === 'listen' ? 'listen' : 'jp2zh'; o.vscope = 'all'; startQuiz('vocab'); }
  },
  kset: el => { ui[el.dataset.k] = el.dataset.v; render(); },
  kcell: el => { ui.sheet = { type: 'kana', h: el.dataset.h }; render(); speak(el.dataset.h); },
  'kana-quiz-here': () => {
    const o = ui.qopt; o.ks = ui.kScript; o.kg = [ui.kGroup]; o.kdir = 'k2r'; startQuiz('kana');
  },
  word: el => { ui.sheet = { type: 'word', id: el.dataset.id }; render(); speak(WMAP[el.dataset.id].k); },
  phrase: el => speak(PHRASES[+el.dataset.i].j),
  vseg: el => { ui.vSeg = el.dataset.v; render(); view.scrollTop = 0; },
  vcat: el => { ui.vCat = el.dataset.v; render(); },
  acc: el => { const i = +el.dataset.i; ui.openG = ui.openG === i ? -1 : i; render(); },
  qo: el => { ui.qopt[el.dataset.k] = el.dataset.v; render(); },
  qon: el => { ui.qopt[el.dataset.k] = +el.dataset.v; render(); },
  qog: el => {
    const g = ui.qopt.kg, v = el.dataset.v, i = g.indexOf(v);
    if (i >= 0) { if (g.length > 1) g.splice(i, 1); else toast('至少保留一个范围'); } else g.push(v);
    render();
  },
  startv: () => startQuiz('vocab'),
  startk: () => startQuiz('kana'),
  set: el => { const v = +el.dataset.v; S.settings[el.dataset.k] = v; save(); render(); },
  toggle: el => { S.settings[el.dataset.k] = !S.settings[el.dataset.k]; save(); render(); },
  reset: () => {
    ui.modal = { title: '重置学习进度？', body: '单词进度、假名记录、错题本和学习统计都会被清除，且无法恢复。', ok: '确认重置', cancel: '取消',
      fn: () => { const keep = S.settings; S = defaults(); S.settings = keep; save(); toast('已重置'); render(); } };
    render();
  },
  'close-sheet': (el, e) => { if (e.target.closest('[data-stop]')) return; ui.sheet = null; render(); },
  'modal-bg': (el, e) => { if (e.target.closest('.dlg')) return; ui.modal = null; render(); },
  'modal-cancel': () => { ui.modal = null; render(); },
  'modal-ok': () => { const f = ui.modal && ui.modal.fn; ui.modal = null; render(); if (f) f(); },
};
document.addEventListener('click', e => {
  // 点击弹层面板内部（非按钮）不应关闭
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = A[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('input', e => {
  if (e.target && e.target.id === 'q') {
    ui.q = e.target.value;
    const l = $('#wlist'); if (l) l.innerHTML = wordList();
  }
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-act]:not(button)')) { e.preventDefault(); e.target.click(); }
});

// Android 返回键：返回 true 表示已处理
window.__back = function () {
  if (ui.modal) { ui.modal = null; render(); return true; }
  if (ui.sheet) { ui.sheet = null; render(); return true; }
  if (ui.session) {
    const s = ui.session;
    if (s.finished || s.done) endSession(); else confirmExit();
    return true;
  }
  if (ui.tab !== 'home') { ui.tab = 'home'; render(); return true; }
  return false;
};

render();
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// 供测试使用
window.__kotoba = { ui, get S() { return S; }, render };
})();
