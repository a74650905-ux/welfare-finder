/* 숨은 지원금 찾기 — 화면 로직
   · 지원금 목록은 내장 스냅샷(data/services.json)으로 즉시 그리고, Worker(/api/services)가
     살아 있으면 최신 목록으로 조용히 바꿔 끼웁니다. 필터링은 브라우저에서 합니다.
   · 상세는 Worker(/api/detail)에서 30일 캐시로 받아 오고, 실패하면 목록 정보 + 복지로 링크로 안내합니다. */

const WORKER_BASE = 'https://welfare-finder-proxy.incheon-airport-helper.workers.dev';
// 응답 규격을 바꿀 때 올립니다(예전 응답이 CDN·브라우저에 남아 있지 않도록 주소에 붙입니다).
const WORKER_VERSION = '2';

/* 제휴·채널 슬롯: 주소가 정해지면 여기에 넣으면 푸터에 나타납니다. */
const SITE = {
  blog: 'https://m.blog.naver.com/cherry0426_',
  partner: {
    href: 'https://m.blog.naver.com/cherry0426_',
    title: '여행·생활 정보 모아 보기',
    desc: '이 앱을 만든 사람이 정리한 블로그입니다.',
  },
};

const LIFE = [
  { code: '001', name: '영유아', from: 0, to: 6 },
  { code: '002', name: '아동', from: 7, to: 12 },
  { code: '003', name: '청소년', from: 13, to: 18 },
  { code: '004', name: '청년', from: 19, to: 34 },
  { code: '005', name: '중장년', from: 35, to: 64 },
  { code: '006', name: '노년', from: 65, to: 120 },
  { code: '007', name: '임신·출산' },
];

const HOUSE = ['저소득', '한부모·조손', '장애인', '다자녀', '다문화·탈북민', '보훈대상자'];

const THEME = [
  '일자리', '주거', '서민금융', '생활지원', '신체건강', '정신건강', '교육', '보육',
  '보호·돌봄', '문화·여가', '안전·위기', '임신·출산', '법률', '입양·위탁', '에너지', '관계개선',
];

const AGE_BANDS_NOTE = '만 나이를 넣으면 생애주기를 자동으로 골라드려요.';

const state = {
  items: [],
  source: 'snapshot', // snapshot | live
  age: null,
  life: new Set(),
  house: new Set(),
  theme: new Set(),
  onlineOnly: false,
  q: '',
  sort: 'popular',
  page: 1,
  themeOpen: false,
  view: 'find',
  saved: new Set(),
  recent: [],
  openId: null,
};

const PAGE_SIZE = 20;

const norm = (s) => String(s || '').replace(/[\s·▪・ㆍ]/g, '');
const $ = (sel) => document.querySelector(sel);

const STORE = {
  saved: 'welfarefinder.saved.v1',
  recent: 'welfarefinder.recent.v1',
  detail: 'welfarefinder.detail.v3.',
};

/* ── 작은 DOM 도우미 ─────────────────────────────── */
function el(tag, props, children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children || []) {
    if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

const svgIcon = (paths, size = 16) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const ICON_CHECK = svgIcon('<path d="M4 12.5l5 5L20 6.5"/>', 14);
const ICON_CHEV = svgIcon('<path d="M9 6l6 6-6 6"/>', 16);
const ICON_ARROW = svgIcon('<path d="M5 12h14M13 6l6 6-6 6"/>', 16);

/* ── 저장소 ──────────────────────────────────────── */
function loadStore() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE.saved) || '[]');
    if (Array.isArray(saved)) state.saved = new Set(saved.filter((x) => typeof x === 'string'));
  } catch (_) { /* 무시 */ }
  try {
    const recent = JSON.parse(localStorage.getItem(STORE.recent) || '[]');
    if (Array.isArray(recent)) state.recent = recent.filter((x) => typeof x === 'string').slice(0, 8);
  } catch (_) { /* 무시 */ }
}

function persistSaved() {
  try { localStorage.setItem(STORE.saved, JSON.stringify([...state.saved])); } catch (_) { /* 무시 */ }
}
function persistRecent() {
  try { localStorage.setItem(STORE.recent, JSON.stringify(state.recent)); } catch (_) { /* 무시 */ }
}

/* ── 데이터 ──────────────────────────────────────── */
async function loadSnapshot() {
  const res = await fetch('data/services.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('snapshot ' + res.status);
  return res.json();
}

async function loadLive() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(`${WORKER_BASE}/api/services?v=${WORKER_VERSION}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error('live ' + res.status);
    const data = await res.json();
    if (!data || !data.ok || !Array.isArray(data.items) || data.items.length === 0) throw new Error('live empty');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function applyDataset(data, source) {
  state.items = data.items.map((it) => ({ ...it, nlife: it.life.map(norm), nhouse: it.house.map(norm), ntheme: it.theme.map(norm) }));
  state.source = source;
  const stamp = data.fetchedAt || data.collectedAt || '';
  const d = stamp ? new Date(stamp) : null;
  $('#data-count').textContent = String(state.items.length);
  $('#data-date').textContent = d && !Number.isNaN(d.getTime())
    ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric' }).format(d)
    : '—';
}

/* ── 칩 만들기 ───────────────────────────────────── */
function chip(label, pressed, onClick) {
  return el('button', {
    type: 'button',
    class: 'chip',
    'aria-pressed': pressed ? 'true' : 'false',
    onclick: onClick,
  }, [el('span', { html: ICON_CHECK, class: 'chip-mark', 'aria-hidden': 'true' }), el('span', { text: label })]);
}

function buildChips() {
  render.signature = null; // 데이터가 바뀌면 첫 결과부터 다시 보여줍니다.
  const lifeCount = (name) => state.items.filter((it) => it.nlife.includes(norm(name))).length;
  const houseCount = (name) => state.items.filter((it) => it.nhouse.includes(norm(name))).length;
  const themeCount = (name) => state.items.filter((it) => it.ntheme.includes(norm(name))).length;

  $('#life-chips').replaceChildren(...LIFE.filter((l) => lifeCount(l.name) > 0).map((l) => chip(l.name, state.life.has(l.name), () => {
    const next = !state.life.has(l.name);
    if (next) state.life.add(l.name); else state.life.delete(l.name);
    if (next) {
      state.age = null;
      syncAgeInput();
    }
    render();
  })));

  $('#house-chips').replaceChildren(...HOUSE.filter((h) => houseCount(h) > 0).map((h) => chip(h, state.house.has(h), () => {
    if (state.house.has(h)) state.house.delete(h); else state.house.add(h);
    render();
  })));

  $('#theme-chips').replaceChildren(
    ...THEME.filter((t) => themeCount(t) > 0)
      .filter((t, i) => state.themeOpen || i < 8 || state.theme.has(t))
      .map((t) => chip(t, state.theme.has(t), () => {
        if (state.theme.has(t)) state.theme.delete(t); else state.theme.add(t);
        render();
      })),
    el('button', {
      type: 'button',
      class: 'chip chip-more',
      'aria-expanded': state.themeOpen ? 'true' : 'false',
      text: state.themeOpen ? '접기' : `주제 ${THEME.filter((t) => themeCount(t) > 0).length - 8}개 더 보기`,
      onclick: () => { state.themeOpen = !state.themeOpen; buildChips(); syncChipsPressed(); },
    }),
  );
}

/* ── 나이 ────────────────────────────────────────── */
function lifeForAge(age) {
  if (age === null || age === undefined || Number.isNaN(age)) return null;
  return LIFE.find((l) => l.from !== undefined && age >= l.from && age <= l.to) || null;
}

function applyAge(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    state.age = null;
    $('#age-hint').textContent = AGE_BANDS_NOTE;
    return;
  }
  const age = Number(raw);
  if (!Number.isFinite(age) || age < 0 || age > 120) {
    state.age = null;
    $('#age-hint').textContent = '0~120 사이 숫자로 넣어 주세요.';
    return;
  }
  state.age = Math.floor(age);
  const band = lifeForAge(state.age);
  if (band) {
    state.life.clear();
    state.life.add(band.name);
    $('#age-hint').replaceChildren(
      el('span', { text: `만 ${state.age}세는 ` }),
      el('b', { text: `${band.name} (${band.from}~${band.to === 120 ? '이상' : band.to}세)` }),
      el('span', { text: ' 조건으로 찾습니다.' }),
    );
  } else {
    $('#age-hint').textContent = AGE_BANDS_NOTE;
  }
  syncChipsPressed();
}

function syncChipsPressed() {
  const setPressed = (box, isOn) => {
    box.querySelectorAll('.chip').forEach((btn) => {
      if (btn.classList.contains('chip-more')) return; // 펼침 버튼은 라벨 span이 없고 aria-expanded를 씁니다.
      const labelSpan = btn.querySelector('span:last-child');
      if (!labelSpan) return;
      const label = labelSpan.textContent;
      btn.setAttribute('aria-pressed', isOn(label) ? 'true' : 'false');
    });
  };
  setPressed($('#life-chips'), (n) => state.life.has(n));
  setPressed($('#house-chips'), (n) => state.house.has(n));
  setPressed($('#theme-chips'), (n) => state.theme.has(n));
}

function syncAgeInput() {
  const input = $('#age');
  input.value = state.age === null ? '' : String(state.age);
  if (state.age === null) {
    $('#age-hint').textContent = AGE_BANDS_NOTE;
  }
}

/* ── 필터 ───────────────────────────────────────── */
function filtered() {
  const q = norm(state.q);
  const lifeSel = [...state.life].map(norm);
  const houseSel = [...state.house].map(norm);
  const themeSel = [...state.theme].map(norm);

  const base = state.items.filter((it) => {
    if (state.onlineOnly && it.online !== 'Y') return false;
    if (houseSel.length && !houseSel.some((h) => it.nhouse.includes(h))) return false;
    if (themeSel.length && !themeSel.some((t) => it.ntheme.includes(t))) return false;
    if (q) {
      const hay = norm(it.nm) + norm(it.dgst) + norm(it.dept) + it.ntheme.join('') + it.nhouse.join('') + it.nlife.join('');
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const matched = lifeSel.length ? base.filter((it) => lifeSel.some((l) => it.nlife.includes(l))) : base;
  const untagged = lifeSel.length ? base.filter((it) => it.nlife.length === 0) : [];

  return { matched: sortItems(matched), untagged: sortItems(untagged) };
}

function sortItems(list) {
  const arr = [...list];
  if (state.sort === 'name') arr.sort((a, b) => a.nm.localeCompare(b.nm, 'ko'));
  else if (state.sort === 'new') arr.sort((a, b) => String(b.reg).localeCompare(String(a.reg)));
  else arr.sort((a, b) => b.views - a.views);
  return arr;
}

/* ── 결과 그리기 ─────────────────────────────────── */
function itemNode(it) {
  const tags = [];
  if (it.online === 'Y') tags.push(el('span', { class: 'tag tag-online', text: '온라인 신청' }));
  for (const t of uniqueTags(it).slice(0, 4)) tags.push(el('span', { class: 'tag', text: t }));

  return el('li', null, [
    el('button', {
      type: 'button',
      class: 'item',
      onclick: () => openDetail(it.id),
      'aria-label': `${it.nm} 상세 보기`,
    }, [
      el('span', { class: 'item-body' }, [
        el('span', { class: 'item-name', text: it.nm }),
        el('span', { class: 'item-dept', text: [it.dept, it.org].filter(Boolean).join(' · ') }),
        it.dgst ? el('span', { class: 'item-dgst', text: it.dgst }) : null,
        tags.length ? el('span', { class: 'item-tags' }, tags) : null,
      ]),
      el('span', { class: 'item-mark', html: ICON_CHEV, 'aria-hidden': 'true' }),
    ]),
  ]);
}

function render() {
  const sig = JSON.stringify([[...state.life].sort(), [...state.house].sort(), [...state.theme].sort(), state.onlineOnly, state.q, state.sort]);
  if (sig !== render.signature) {
    render.signature = sig;
    state.page = 1;
  }
  const { matched, untagged } = filtered();

  $('#result-count').textContent = String(matched.length);
  $('#ab-count').textContent = String(matched.length);
  $('#status').textContent = `조건에 맞는 지원금 ${matched.length}건`;
  render.matchCount = matched.length;
  updateActionbar();

  const list = $('#list');
  const visible = matched.slice(0, state.page * PAGE_SIZE);
  list.replaceChildren(...visible.map(itemNode));
  if (matched.length > visible.length) {
    list.appendChild(el('li', null, [el('button', {
      type: 'button',
      class: 'load-more',
      onclick: () => { state.page += 1; render(); },
      text: `더 보기 (${matched.length - visible.length}건 남음)`,
    })]));
  }
  $('#empty').hidden = matched.length !== 0;

  const note = $('#results-note');
  if (state.items.length && matched.length === state.items.length && !state.life.size && !state.house.size && !state.theme.size && !state.q && !state.onlineOnly) {
    note.textContent = '조건을 고르면 내게 해당하는 지원금만 좁혀 드려요. 지금은 전체 목록입니다.';
    note.hidden = false;
  } else {
    note.hidden = true;
  }

  syncChipsPressed();
  renderUntagged(untagged);
  renderSaved();
}

function renderUntagged(list) {
  const box = $('#untagged');
  if (!list.length) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  const details = el('details', { class: 'untagged-box' }, [
    el('summary', null, [
      el('span', { text: `생애주기 표시가 없는 지원금 ${list.length}건` }),
      el('span', { class: 'chev', html: ICON_CHEV, 'aria-hidden': 'true' }),
    ]),
    el('p', { class: 'untagged-note', text: '복지로에 생애주기 구분이 비어 있는 지원금입니다. 이 앱의 생애주기 조건으로는 걸러지지 않아 따로 모았습니다.' }),
    el('ul', { class: 'list' }, list.slice(0, 50).map(itemNode)),
  ]);
  box.replaceChildren(details);
  box.hidden = false;
}

function renderSaved() {
  $('#saved-count').textContent = String(state.saved.size);
  $('#saved-count').hidden = state.saved.size === 0;
  $('#saved-title-count').textContent = String(state.saved.size);

  const savedItems = [...state.saved]
    .map((id) => state.items.find((it) => it.id === id))
    .filter(Boolean);
  $('#saved-list').replaceChildren(...savedItems.map(itemNode));
  $('#saved-empty').hidden = savedItems.length !== 0;

  const recentItems = state.recent
    .map((id) => state.items.find((it) => it.id === id))
    .filter(Boolean);
  $('#recent-list').replaceChildren(...recentItems.map(itemNode));
  $('#recent-empty').hidden = recentItems.length !== 0;
}

/* ── 1분 맞춤 진단 ───────────────────────────────── */
/* 질문은 복지로 원문 필드에만 붙습니다.
   ① life(생애주기) ② house(가구유형) ③ theme(관심주제) — 데이터에 실제로 있는 값만 씁니다. */
const DIAG = [
  {
    key: 'life',
    title: '지금 어느 시기인가요?',
    sub: '복지로 생애주기 분류 그대로예요. 하나만 고르면 됩니다.',
  },
  {
    key: 'house',
    title: '지금 해당되는 상황이 있나요?',
    sub: '여러 개를 고를 수 있어요. 해당되는 게 없으면 건너뛰어도 됩니다.',
  },
  {
    key: 'theme',
    title: '지금 필요한 도움은 어느 쪽인가요?',
    sub: '복지로 관심주제 15가지예요. 여러 개를 고를 수 있어요.',
  },
];

const diag = {
  i: 0,
  life: new Set(),
  house: new Set(),
  theme: new Set(),
  done: false,
  page: 1,
};

const diagSel = (key) => (key === 'life' ? diag.life : key === 'house' ? diag.house : diag.theme);
const diagField = (key) => (key === 'life' ? 'nlife' : key === 'house' ? 'nhouse' : 'ntheme');

/* 데이터에 실제로 등장하는 값만 선택지로 냅니다. */
function diagOptions(key) {
  const field = diagField(key);
  const src = key === 'life' ? LIFE.map((l) => l.name) : key === 'house' ? HOUSE : THEME;
  return src.filter((name) => state.items.some((it) => it[field].includes(norm(name))));
}

/* 생애주기는 고른 것 중 하나, 가구·주제는 고른 것 중 하나라도 걸리면 통과(같은 단계 안에서는 OR).
   단계끼리는 모두 만족해야 합니다(AND). 복지로 한 건이 여러 생애주기·가구유형을 함께 갖기 때문입니다. */
function diagMatch() {
  const lifeSel = [...diag.life].map(norm);
  const houseSel = [...diag.house].map(norm);
  const themeSel = [...diag.theme].map(norm);

  const base = state.items.filter((it) => {
    if (houseSel.length && !houseSel.some((h) => it.nhouse.includes(h))) return false;
    if (themeSel.length && !themeSel.some((t) => it.ntheme.includes(t))) return false;
    return true;
  });

  const matched = lifeSel.length ? base.filter((it) => lifeSel.some((l) => it.nlife.includes(l))) : base;
  const untagged = lifeSel.length ? base.filter((it) => it.nlife.length === 0) : [];
  return { matched: sortItems(matched), untagged };
}

function renderDiag() {
  const quiz = !diag.done;
  const onDiag = state.view === 'diag';
  $('#diag-quiz').hidden = !quiz;
  $('#diag-result').hidden = quiz;
  $('#diag-bar').hidden = !(quiz && onDiag);
  if (quiz) renderQuiz(); else renderDiagResult();
}

function renderQuiz() {
  const step = DIAG[diag.i];
  const sel = diagSel(step.key);

  $('#diag-step').textContent = `${diag.i + 1}단계 / ${DIAG.length}단계`;
  document.querySelectorAll('#diag-prog .diag-prog-bar').forEach((bar, i) => {
    bar.classList.toggle('on', i <= diag.i);
  });
  $('#diag-title').textContent = step.title;
  $('#diag-sub').textContent = step.sub;

  const opts = $('#diag-opts');
  const names = diagOptions(step.key);

  if (step.key === 'life') {
    opts.className = 'diag-opts';
    opts.replaceChildren(...names.map((name) => el('button', {
      type: 'button',
      class: 'opt',
      'aria-pressed': sel.has(name) ? 'true' : 'false',
      onclick: () => {
        if (sel.has(name)) sel.delete(name);
        else { sel.clear(); sel.add(name); }
        renderQuiz();
        announceDiag();
      },
    }, [
      el('span', { class: 'opt-label', text: name }),
      el('span', { class: 'opt-mark', html: ICON_CHECK, 'aria-hidden': 'true' }),
    ])));
  } else {
    opts.className = 'diag-opts chips';
    const nodes = names.map((name) => {
      const btn = chip(name, sel.has(name), () => {
        if (sel.has(name)) sel.delete(name); else sel.add(name);
        syncDiagChips(step.key);
        announceDiag();
      });
      btn.dataset.value = name;
      return btn;
    });
    if (step.key === 'house') {
      const none = chip('해당 없음', sel.size === 0, () => {
        sel.clear();
        syncDiagChips(step.key);
        announceDiag();
      });
      none.dataset.value = '__none__';
      nodes.push(none);
    }
    opts.replaceChildren(...nodes);
  }

  $('#diag-prev').hidden = diag.i === 0;
  $('#diag-skip').hidden = diag.i === DIAG.length - 1;
  updateDiagNext();
  announceDiag();
}

function syncDiagChips(key) {
  const sel = diagSel(key);
  $('#diag-opts').querySelectorAll('.chip').forEach((btn) => {
    const v = btn.dataset.value;
    const on = v === '__none__' ? sel.size === 0 : sel.has(v);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  updateDiagNext();
}

function updateDiagNext() {
  const last = diag.i === DIAG.length - 1;
  const next = $('#diag-next');
  const live = $('#diag-live');
  if (last) {
    const n = diagMatch().matched.length;
    next.textContent = `결과 보기 (${n}건)`;
    live.replaceChildren(
      el('b', { text: `${n}건` }),
      document.createTextNode(n === 0
        ? ' — 지금 고른 조건에 모두 맞는 지원금이 없어요. 조건을 하나 줄여 보세요.'
        : ' — 지금 고른 조건에 맞는 지원금입니다.'),
    );
    live.hidden = false;
  } else {
    next.textContent = '다음';
    live.hidden = true;
    live.replaceChildren();
  }
}

function announceDiag() {
  const step = DIAG[diag.i];
  const n = diagMatch().matched.length;
  $('#diag-status').textContent = `${diag.i + 1}단계. ${step.title} 조건에 맞는 지원금 ${n}건.`;
}

function renderDiagResult() {
  const { matched, untagged } = diagMatch();
  $('#diag-count').textContent = String(matched.length);

  const chips = [];
  const addChips = (prefix, set) => {
    for (const v of set) {
      chips.push(el('span', { class: 'diag-chip' }, [
        el('span', { class: 'diag-chip-k', text: prefix }),
        el('span', { text: v }),
      ]));
    }
  };
  addChips('생애', diag.life);
  addChips('상황', diag.house);
  addChips('분야', diag.theme);
  if (!chips.length) chips.push(el('span', { class: 'diag-chip diag-chip-none', text: '고른 조건 없음 — 전체' }));
  $('#diag-chips').replaceChildren(...chips);

  const list = $('#diag-list');
  const visible = matched.slice(0, diag.page * PAGE_SIZE);
  list.replaceChildren(...visible.map(itemNode));
  if (matched.length > visible.length) {
    list.appendChild(el('li', null, [el('button', {
      type: 'button',
      class: 'load-more',
      text: `더 보기 (${matched.length - visible.length}건 남음)`,
      onclick: () => { diag.page += 1; renderDiagResult(); },
    })]));
  }
  list.hidden = matched.length === 0;
  $('#diag-empty').hidden = matched.length !== 0;

  const note = $('#diag-note');
  if (untagged.length) {
    note.replaceChildren(
      el('b', { text: `고른 조건에는 해당하지만 생애주기 표시가 없는 지원금 ${untagged.length}건은 진단에서 뺐습니다. ` }),
      el('span', { text: '복지로에 생애주기 구분이 비어 있어 해당 여부를 확인할 수 없습니다. ‘전체 검색’에서 따로 볼 수 있어요.' }),
    );
    note.hidden = false;
  } else {
    note.hidden = true;
  }

  $('#diag-status').textContent = `진단 결과. 조건에 맞는 지원금 ${matched.length}건.`;
}

function restartDiag() {
  diag.done = false;
  diag.i = 0;
  diag.page = 1;
  renderDiag();
  window.scrollTo(0, 0);
}

/* ── 상세 ────────────────────────────────────────── */
const sheet = $('#sheet');
let lastFocus = null;

function openDetail(id) {
  const item = state.items.find((it) => it.id === id);
  if (!item) return;
  state.openId = id;
  lastFocus = document.activeElement;
  $('#sheet-save').setAttribute('aria-pressed', state.saved.has(id) ? 'true' : 'false');
  $('#sheet-body').replaceChildren(renderDetailShell(item, null, 'loading'));
  if (!sheet.open) sheet.showModal();
  document.documentElement.style.overflow = 'hidden';
  try { history.replaceState(null, '', `#${id}`); } catch (_) { /* 무시 */ }

  pushRecent(id);
  loadDetail(id, item);
}

function closeDetail() {
  state.openId = null;
  if (sheet.open) sheet.close();
  document.documentElement.style.overflow = '';
  try { history.replaceState(null, '', location.pathname + location.search); } catch (_) { /* 무시 */ }
  if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
}

function pushRecent(id) {
  state.recent = [id, ...state.recent.filter((x) => x !== id)].slice(0, 8);
  persistRecent();
  renderSaved();
}

function uniqueTags(it) {
  const seen = new Set();
  const out = [];
  for (const t of [...it.life, ...it.house, ...it.theme]) {
    const k = norm(t);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

function baseTags(item) {
  const tags = [];
  if (item.online === 'Y') tags.push(el('span', { class: 'tag tag-online', text: '온라인 신청 가능' }));
  for (const t of uniqueTags(item)) tags.push(el('span', { class: 'tag', text: t }));
  return tags;
}

function renderDetailShell(item, detail, status, errorCode) {
  const frag = document.createDocumentFragment();

  const head = el('div', { class: 'd-head' }, [
    el('h2', { id: 'sheet-title', text: item.nm }),
    el('p', { class: 'd-meta', text: detail && detail.dept ? detail.dept : [item.dept, item.org].filter(Boolean).join(' · ') }),
  ]);
  frag.appendChild(head);

  const tags = baseTags(item);
  if (tags.length) frag.appendChild(el('div', { class: 'd-tags' }, tags));

  const cta = el('div', { class: 'd-cta' });
  if (item.link && /^https?:\/\//.test(item.link)) {
    cta.appendChild(el('a', {
      class: 'btn-primary',
      href: item.link,
      target: '_blank',
      rel: 'noopener',
      html: `복지로에서 보기 ${ICON_ARROW}`,
    }));
  }
  const telDigits = String(item.tel || '').replace(/[^0-9]/g, '');
  if (telDigits.length >= 3) {
    cta.appendChild(el('a', { class: 'btn-secondary', href: `tel:${telDigits}`, text: `전화 문의 ${item.tel}` }));
  }
  frag.appendChild(cta);

  if (status === 'loading') {
    frag.appendChild(el('div', { class: 'd-skeleton' }, [
      el('div', { class: 'sk w45' }), el('div', { class: 'sk' }), el('div', { class: 'sk w70' }),
      el('div', { class: 'sk w45' }), el('div', { class: 'sk' }), el('div', { class: 'sk w70' }),
    ]));
  } else if (status === 'error') {
    const msg = errorCode && /LIMITED|QUOTA|429/i.test(errorCode)
      ? '지금 상세 정보를 불러오는 요청이 잠시 몰려서, 복지로 원문으로 안내드려요.'
      : '상세 정보를 불러오지 못했어요. 복지로 원문에서 확인해 주세요.';
    frag.appendChild(el('div', { class: 'd-notice' }, [
      el('b', { text: '상세 정보를 열지 못했습니다. ' }),
      el('span', { text: msg }),
    ]));
    if (item.dgst) {
      frag.appendChild(el('section', { class: 'd-sec' }, [
        el('h3', { text: '한 줄 요약' }),
        el('p', { class: 'prose', text: item.dgst }),
      ]));
    }
  } else if (detail) {
    frag.appendChild(detailSections(detail, item));
  }

  frag.appendChild(el('p', {
    class: 'stamp',
    text: '출처: 한국사회보장정보원 중앙부처복지서비스(공공데이터포털 15090532) · 화면 내용은 복지로 안내문을 그대로 옮긴 것이며, 실제 수급 여부는 담당 기관 심사로 정해집니다.',
  }));

  return frag;
}

function detailSections(d, item) {
  const frag = document.createDocumentFragment();

  const add = (title, body) => {
    if (!body) return;
    frag.appendChild(el('section', { class: 'd-sec' }, [el('h3', { text: title }), body]));
  };

  if (d.outline) add('한 줄 요약', el('p', { class: 'prose', text: d.outline }));
  if (d.target) add('지원 대상', el('div', { class: 'prose', text: d.target }));
  if (d.criteria) add('선정 기준', el('div', { class: 'prose', text: d.criteria }));
  if (d.benefit) add('지원 내용', el('div', { class: 'prose', text: d.benefit }));

  if (d.apply && d.apply.length) {
    add('신청 방법', el('ul', { class: 'd-list' }, d.apply.map((a) => el('li', { text: a.value }))));
  }

  const kv = [];
  if (d.contact && d.contact.length) {
    kv.push(el('dt', { text: '문의처' }));
    kv.push(el('dd', null, [el('span', { text: d.contact.map((c) => [c.name, c.tel].filter(Boolean).join(' ')).join(' / ') })]));
  }
  if (d.sites && d.sites.length) {
    kv.push(el('dt', { text: '관련 사이트' }));
    kv.push(el('dd', null, d.sites.map((s, i) => el('span', null, [
      i ? document.createTextNode(' · ') : null,
      /^https?:\/\//.test(s.url)
        ? el('a', { href: s.url, target: '_blank', rel: 'noopener', text: s.name || s.url })
        : el('span', { text: s.name || s.url }),
    ]))));
  }
  if (d.forms && d.forms.length) {
    kv.push(el('dt', { text: '신청 서식' }));
    kv.push(el('dd', null, d.forms.slice(0, 4).map((f, i) => el('span', null, [
      i ? document.createTextNode(' · ') : null,
      /^https?:\/\//.test(f.url)
        ? el('a', { href: f.url, target: '_blank', rel: 'noopener', text: f.name || '서식 내려받기' })
        : el('span', { text: f.name }),
    ]))));
  }
  if (d.laws && d.laws.length) {
    kv.push(el('dt', { text: '근거 법령' }));
    kv.push(el('dd', { text: d.laws.join(', ') }));
  }
  if (d.year || d.cycle || d.ptype) {
    kv.push(el('dt', { text: '기준·주기' }));
    kv.push(el('dd', { text: [d.year ? `${d.year}년 기준` : '', d.cycle ? `지원 주기 ${d.cycle}` : '', d.ptype ? `제공 유형 ${d.ptype}` : ''].filter(Boolean).join(' · ') }));
  }
  if (kv.length) add('함께 보기', el('dl', { class: 'd-kv' }, kv));

  return frag;
}

async function loadDetail(id, item) {
  const cacheKey = STORE.detail + id;
  try {
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) {
      const detail = JSON.parse(cached);
      $('#sheet-body').replaceChildren(renderDetailShell(item, detail, 'ok'));
      return;
    }
  } catch (_) { /* 무시 */ }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    const res = await fetch(`${WORKER_BASE}/api/detail?id=${encodeURIComponent(id)}&v=${WORKER_VERSION}`, { signal: ctrl.signal });
    clearTimeout(timer);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok || !data.detail) throw Object.assign(new Error('detail'), { code: data && data.code });
    try { sessionStorage.setItem(cacheKey, JSON.stringify(data.detail)); } catch (_) { /* 무시 */ }
    if (state.openId !== id) return;
    $('#sheet-body').replaceChildren(renderDetailShell(item, data.detail, 'ok'));
  } catch (err) {
    if (state.openId !== id) return;
    $('#sheet-body').replaceChildren(renderDetailShell(item, null, 'error', err && err.code));
  }
}

/* ── 화면 전환 ───────────────────────────────────── */
function updateActionbar() {
  const show = state.view === 'find' && (render.matchCount || 0) > 0 && !state.resultsVisible;
  $('#actionbar').hidden = !show;
}

function setView(view) {
  state.view = view;
  const isFind = view === 'find';
  const isDiag = view === 'diag';
  const isSaved = view === 'saved';
  $('#view-find').hidden = !isFind;
  $('#view-diag').hidden = !isDiag;
  $('#view-saved').hidden = !isSaved;
  $('#tab-find').setAttribute('aria-selected', isFind ? 'true' : 'false');
  $('#tab-diag').setAttribute('aria-selected', isDiag ? 'true' : 'false');
  $('#tab-saved').setAttribute('aria-selected', isSaved ? 'true' : 'false');
  if (isDiag) renderDiag();
  else $('#diag-bar').hidden = true;
  updateActionbar();
  window.scrollTo(0, 0);
}

/* ── 초기화 ──────────────────────────────────────── */
function bind() {
  $('#tab-find').addEventListener('click', () => setView('find'));
  $('#tab-diag').addEventListener('click', () => setView('diag'));
  $('#tab-saved').addEventListener('click', () => setView('saved'));
  $('#go-find').addEventListener('click', () => setView('find'));

  /* 진단 */
  $('#diag-entry').addEventListener('click', () => setView('diag'));
  $('#diag-prev').addEventListener('click', () => {
    if (diag.i > 0) { diag.i -= 1; renderQuiz(); window.scrollTo(0, 0); }
  });
  $('#diag-skip').addEventListener('click', () => {
    if (diag.i < DIAG.length - 1) { diag.i += 1; renderQuiz(); window.scrollTo(0, 0); }
  });
  $('#diag-next').addEventListener('click', () => {
    if (diag.i < DIAG.length - 1) {
      diag.i += 1;
      renderQuiz();
      window.scrollTo(0, 0);
    } else {
      diag.done = true;
      diag.page = 1;
      renderDiag();
      window.scrollTo(0, 0);
    }
  });
  $('#diag-restart').addEventListener('click', restartDiag);

  $('#age').addEventListener('input', (e) => {
    applyAge(e.target.value);
    render();
  });

  const onlineSwitch = $('#online-only');
  onlineSwitch.addEventListener('click', () => {
    state.onlineOnly = !state.onlineOnly;
    onlineSwitch.setAttribute('aria-checked', state.onlineOnly ? 'true' : 'false');
    render();
  });

  let qTimer = null;
  $('#q').addEventListener('input', (e) => {
    const v = e.target.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { state.q = v; render(); }, 140);
  });

  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });

  const reset = () => {
    state.age = null;
    state.life.clear();
    state.house.clear();
    state.theme.clear();
    state.onlineOnly = false;
    state.q = '';
    state.themeOpen = false;
    $('#q').value = '';
    $('#age').value = '';
    $('#age-hint').textContent = AGE_BANDS_NOTE;
    onlineSwitch.setAttribute('aria-checked', 'false');
    syncChipsPressed();
    render();
  };
  $('#reset').addEventListener('click', reset);
  $('#empty-reset').addEventListener('click', reset);

  $('#ab-go').addEventListener('click', () => {
    const box = document.querySelector('.results');
    if (box) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('#sheet-close').addEventListener('click', closeDetail);
  $('#sheet-save').addEventListener('click', () => {
    const id = state.openId;
    if (!id) return;
    if (state.saved.has(id)) state.saved.delete(id); else state.saved.add(id);
    persistSaved();
    $('#sheet-save').setAttribute('aria-pressed', state.saved.has(id) ? 'true' : 'false');
    renderSaved();
  });

  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeDetail(); });
  sheet.addEventListener('cancel', (e) => { e.preventDefault(); closeDetail(); });

  $('#clear-recent').addEventListener('click', () => {
    state.recent = [];
    persistRecent();
    renderSaved();
  });

  // 결과 목록이 화면에 보이면 하단 띠는 접힐니다(목록을 가리지 않게).
  state.resultsVisible = false;
  const resultsEl = document.querySelector('.results');
  if (resultsEl && 'IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      state.resultsVisible = entries[0].isIntersecting;
      updateActionbar();
    }, { rootMargin: '0px', threshold: 0 }).observe(resultsEl);
  }

  // 공유 링크(#WLF00001138)로 열면 그 지원금을 바로 띄웁니다.
  window.addEventListener('hashchange', () => {
    const id = location.hash.replace('#', '').trim();
    if (/^WLF\d{6,12}$/.test(id)) openDetail(id);
  });
}

async function boot() {
  loadStore();
  bind();

  let data = null;
  try {
    data = await loadSnapshot();
    applyDataset(data, 'snapshot');
  } catch (err) {
    $('#list').replaceChildren(el('li', null, [el('div', { class: 'empty' }, [
      el('p', { class: 'empty-title', text: '목록을 불러오지 못했어요' }),
      el('p', { class: 'empty-body', text: '새로고침해 주세요. 계속 안 되면 복지로에서 직접 확인해 주세요.' }),
    ])]));
    return;
  }

  buildChips();
  render();

  const id = location.hash.replace('#', '').trim();
  if (/^WLF\d{6,12}$/.test(id)) openDetail(id);

  // 최신 목록이 있으면 조용히 갈아 끼웁니다(실패하면 내장 스냅샷 유지).
  try {
    const live = await loadLive();
    if (live.items.length >= state.items.length * 0.9) {
      applyDataset(live, 'live');
      buildChips();
      render();
      if (state.view === 'diag') renderDiag();
    }
  } catch (_) { /* 스냅샷 유지 */ }

  if (SITE.partner) {
    const slot = $('#partner-slot');
    slot.replaceChildren(
      el('p', { text: SITE.partner.desc || '' }),
      el('a', { href: SITE.partner.href, target: '_blank', rel: 'noopener', text: SITE.partner.title || '더 보기' }),
    );
    slot.hidden = false;
  }
}

boot();
