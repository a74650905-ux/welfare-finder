/* 돌봄 찾기 — 화면 로직 (프레임워크 없음) */
(() => {
  'use strict';

  const PAGE = 20;
  const LS = { font: 'dolbom.font', docs: 'dolbom.docs', sgg: 'dolbom.sgg' };

  const state = {
    all: [],
    sgg: '',
    q: '',
    filter: 'all',
    sort: 'name',
    loc: null,        // {lat, lng}
    shown: PAGE,
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ───────── 데이터 ───────── */
  const load = async () => {
    const res = await fetch('data/agencies.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  };

  /* ───────── 거리 ───────── */
  const toRad = (d) => (d * Math.PI) / 180;
  const distanceKm = (a, b) => {
    if (!a || !b) return null;
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const s = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  };
  const fmtDist = (km) => {
    if (km == null) return '';
    if (km < 1) return Math.max(0.1, Math.round(km * 10) / 10).toFixed(1) + 'km';
    if (km < 10) return (Math.round(km * 10) / 10).toFixed(1) + 'km';
    return Math.round(km) + 'km';
  };

  const sggCenter = (sgg) => {
    const pts = state.all.filter((a) => a.s === sgg && a.la && a.ln);
    if (!pts.length) return null;
    return {
      lat: pts.reduce((s, a) => s + a.la, 0) / pts.length,
      lng: pts.reduce((s, a) => s + a.ln, 0) / pts.length,
    };
  };

  const origin = () => {
    if (state.loc) return { point: state.loc, label: '내 위치' };
    if (state.sgg) {
      const c = sggCenter(state.sgg);
      if (c) return { point: c, label: state.sgg + ' 중심' };
    }
    return { point: null, label: '' };
  };

  /* ───────── 렌더 ───────── */
  const listEl = $('#list');
  const emptyEl = $('#empty');
  const moreEl = $('#more');
  const countEl = $('#result-count');
  const noteEl = $('#geo-note');

  const matches = (a) => {
    if (state.sgg && a.s !== state.sgg) return false;
    if (state.filter === 'bath' && !a.b) return false;
    if (state.filter === 'nurse' && !a.u) return false;
    if (state.q) {
      const hay = (a.n + ' ' + a.r + ' ' + a.s).toLowerCase();
      if (!state.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  };

  const card = (a, org) => {
    const km = a.la && a.ln && org.point ? distanceKm(org.point, { lat: a.la, lng: a.ln }) : null;
    const li = document.createElement('li');
    li.className = 'card';

    const top = document.createElement('div');
    top.className = 'card-top';
    const h = document.createElement('h3');
    h.textContent = a.n;
    top.append(h);
    if (km != null) {
      const d = document.createElement('span');
      d.className = 'dist';
      d.textContent = fmtDist(km);
      if (org.label) d.title = org.label + '에서 직선거리';
      top.append(d);
    }

    li.append(top);

    if (a.b || a.u) {
      const tags = document.createElement('div');
      tags.className = 'tags';
      if (a.b) tags.append(tag('방문목욕'));
      if (a.u) tags.append(tag('방문간호'));
      li.append(tags);
    }

    const p = document.createElement('p');
    p.className = 'addr';
    p.textContent = a.r;
    li.append(p);

    const acts = document.createElement('div');
    acts.className = 'actions';
    if (a.t) {
      const tel = document.createElement('a');
      tel.className = 'btn btn-tel';
      tel.href = 'tel:' + a.t.replace(/[^\d+]/g, '');
      tel.textContent = a.t;
      tel.setAttribute('aria-label', a.n + ' 전화 ' + a.t);
      acts.append(tel);
    }
    const map = document.createElement('a');
    map.className = 'btn';
    map.href = 'https://map.kakao.com/link/search/' + encodeURIComponent(a.r);
    map.target = '_blank';
    map.rel = 'noopener';
    map.textContent = '지도';
    acts.append(map);
    if (a.h) {
      const home = document.createElement('a');
      home.className = 'btn';
      home.href = a.h;
      home.target = '_blank';
      home.rel = 'noopener noreferrer';
      home.textContent = '홈페이지';
      acts.append(home);
    }
    li.append(acts);
    return li;
  };

  const tag = (text) => {
    const s = document.createElement('span');
    s.className = 'tag';
    s.textContent = text;
    return s;
  };

  const render = () => {
    const org = origin();
    let rows = state.all.filter(matches);

    if (state.sort === 'dist') {
      rows = rows.slice().sort((x, y) => {
        const kx = x.la && x.ln ? distanceKm(org.point, { lat: x.la, lng: x.ln }) : Infinity;
        const ky = y.la && y.ln ? distanceKm(org.point, { lat: y.la, lng: y.ln }) : Infinity;
        return kx - ky || x.n.localeCompare(y.n, 'ko');
      });
    }

    listEl.innerHTML = '';
    const slice = rows.slice(0, state.shown);
    const frag = document.createDocumentFragment();
    slice.forEach((a, i) => {
      const el = card(a, org);
      el.style.animationDelay = Math.min(i, 8) * 18 + 'ms';
      frag.append(el);
    });
    listEl.append(frag);

    emptyEl.hidden = rows.length > 0;
    moreEl.hidden = rows.length <= state.shown;
    moreEl.textContent = '기관 더 보기 (' + (rows.length - state.shown) + '곳)';

    const where = state.sgg || '경기도';
    countEl.innerHTML = where + ' <b>' + rows.length + '</b>곳';
    if (state.sort === 'dist' && org.point) countEl.innerHTML += ' · 가까운 순';

    noteEl.hidden = true;
    if (state.loc) {
      noteEl.hidden = false;
      noteEl.textContent = '지금 계신 곳에서 가까운 순서로 보여드려요. (직선거리)';
    } else if (state.sgg && state.sort === 'dist') {
      noteEl.hidden = false;
      noteEl.textContent = state.sgg + ' 중심에서 가까운 순서예요. 내 위치를 누르면 실제 거리로 바뀝니다.';
    }
  };

  /* ───────── 필터 UI ───────── */
  const setSgg = (v) => {
    state.sgg = v;
    state.shown = PAGE;
    try { localStorage.setItem(LS.sgg, v); } catch (e) { /* 저장 안 되면 무시 */ }
    render();
  };

  const syncSeg = () => {
    $$('.seg-btn').forEach((b) => {
      const on = b.dataset.sort === state.sort;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const hasOrigin = Boolean(origin().point);
    $$('.seg-btn').forEach((b) => {
      if (b.dataset.sort === 'dist') b.disabled = !hasOrigin;
    });
  };

  const bind = () => {
    $('#q').addEventListener('input', (e) => {
      state.q = e.target.value.trim();
      state.shown = PAGE;
      render();
    });

    $('#sgg').addEventListener('change', (e) => {
      setSgg(e.target.value);
      syncSeg();
    });

    $$('.chip').forEach((c) => c.addEventListener('click', () => {
      state.filter = c.dataset.filter;
      state.shown = PAGE;
      $$('.chip').forEach((x) => {
        const on = x === c;
        x.classList.toggle('is-on', on);
        x.setAttribute('aria-pressed', String(on));
      });
      render();
    }));

    $$('.seg-btn').forEach((b) => b.addEventListener('click', () => {
      if (b.disabled) return;
      state.sort = b.dataset.sort;
      state.shown = PAGE;
      syncSeg();
      render();
    }));

    moreEl.addEventListener('click', () => {
      state.shown += PAGE;
      render();
    });

    $('#reset-filter').addEventListener('click', () => {
      state.q = '';
      state.filter = 'all';
      state.shown = PAGE;
      $('#q').value = '';
      setSgg('');
      $$('.chip').forEach((x) => {
        const on = x.dataset.filter === 'all';
        x.classList.toggle('is-on', on);
        x.setAttribute('aria-pressed', String(on));
      });
      syncSeg();
    });

    $('#geo-btn').addEventListener('click', () => {
      const btn = $('#geo-btn');
      if (!navigator.geolocation) {
        noteEl.hidden = false;
        noteEl.textContent = '이 브라우저에서는 위치를 쓸 수 없어요. 시·군·구를 골라 주세요.';
        return;
      }
      btn.disabled = true;
      naviGps(btn);
    });

    window.addEventListener('scroll', () => {
      document.querySelector('.top').classList.toggle('is-scrolled', window.scrollY > 4);
    }, { passive: true });
  };

  const naviGps = (btn) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        state.sort = 'dist';
        state.shown = PAGE;
        btn.disabled = false;
        btn.classList.add('is-on');
        syncSeg();
        render();
      },
      (err) => {
        btn.disabled = false;
        noteEl.hidden = false;
        noteEl.textContent = err && err.code === 1
          ? '위치 권한을 허용하지 않으셨어요. 시·군·구를 고르면 그 중심에서 가까운 순으로 보여드려요.'
          : '위치를 확인하지 못했어요. 시·군·구를 골라 주세요.';
        syncSeg();
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
    );
  };

  /* ───────── 탭 ───────── */
  const tabs = $$('.tab');
  const views = { find: $('#view-find'), apply: $('#view-apply'), move: $('#view-move') };

  const show = (key, push) => {
    if (!views[key]) key = 'find';
    Object.entries(views).forEach(([k, el]) => { el.hidden = k !== key; });
    tabs.forEach((t) => {
      const on = t.id === 'tab-' + key;
      t.classList.toggle('is-on', on);
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    });
    if (push && location.hash !== '#' + key) history.replaceState(null, '', '#' + key);
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  };

  tabs.forEach((t) => {
    t.addEventListener('click', () => show(t.id.replace('tab-', ''), true));
  });

  /* ───────── 글씨 크기 ───────── */
  const initFont = () => {
    let large = false;
    try { large = localStorage.getItem(LS.font) === 'large'; } catch (e) { /* 무시 */ }
    document.documentElement.classList.toggle('large', large);
    $('#font-toggle').setAttribute('aria-pressed', String(large));
  };
  $('#font-toggle').addEventListener('click', () => {
    const next = !document.documentElement.classList.contains('large');
    document.documentElement.classList.toggle('large', next);
    $('#font-toggle').setAttribute('aria-pressed', String(next));
    try { localStorage.setItem(LS.font, next ? 'large' : 'normal'); } catch (e) { /* 무시 */ }
  });

  /* ───────── 서류 체크리스트 ───────── */
  const initDocs = () => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(LS.docs) || '{}') || {}; } catch (e) { saved = {}; }
    const boxes = $$('#checklist input[type="checkbox"]');
    boxes.forEach((b) => {
      b.checked = Boolean(saved[b.dataset.doc]);
      b.addEventListener('change', () => {
        const map = {};
        boxes.forEach((x) => { if (x.checked) map[x.dataset.doc] = 1; });
        try { localStorage.setItem(LS.docs, JSON.stringify(map)); } catch (e) { /* 무시 */ }
        paintProgress();
      });
    });
    $('#check-reset').addEventListener('click', () => {
      boxes.forEach((b) => { b.checked = false; });
      try { localStorage.removeItem(LS.docs); } catch (e) { /* 무시 */ }
      paintProgress();
    });
    paintProgress();
  };

  const paintProgress = () => {
    const boxes = $$('#checklist input[type="checkbox"]');
    const done = boxes.filter((b) => b.checked).length;
    $('#check-done').textContent = String(done);
    const bar = $('#progress-bar');
    bar.style.width = (done / boxes.length) * 100 + '%';
    const p = $('#progress');
    p.setAttribute('aria-valuenow', String(done));
    p.setAttribute('aria-valuemax', String(boxes.length));
  };

  /* ───────── 시작 ───────── */
  const boot = async () => {
    initFont();
    bind();

    try {
      state.all = await load();
    } catch (e) {
      countEl.textContent = '기관 목록을 불러오지 못했어요';
      noteEl.hidden = false;
      noteEl.textContent = '인터넷 연결을 확인한 뒤 새로고침해 주세요.';
      return;
    }

    // 시·군·구 목록
    const sggs = Array.from(new Set(state.all.map((a) => a.s))).sort((a, b) => a.localeCompare(b, 'ko'));
    const sel = $('#sgg');
    sggs.forEach((s) => {
      const o = document.createElement('option');
      o.value = s;
      o.textContent = s;
      sel.append(o);
    });

    let saved = '';
    try { saved = localStorage.getItem(LS.sgg) || ''; } catch (e) { saved = ''; }
    if (saved && sggs.includes(saved)) {
      sel.value = saved;
      state.sgg = saved;
    }

    render();
    syncSeg();
    initDocs();

    const foot = document.querySelector('.foot-small');
    if (foot) foot.textContent = '기관 ' + state.all.length + '곳 · 데이터 기준 2026-01-22 (누림센터) / 2026-12-03 (전자바우처)';

    const key = (location.hash || '').replace('#', '');
    show(views[key] ? key : 'find', false);
  };

  document.addEventListener('DOMContentLoaded', boot);
})();
