import {
  CONFIG,
  ROLE_DEFS,
  ROLE_LEVEL,
  SERVICES,
  normalizeRoleName,
  getRoleNameByLevel
} from './core/config.js';
import {
  state,
  getViewMode,
  sanitizeMemberName,
  initTheme,
  toggleTheme,
  getSmallGroupNames,
  getDefaultWorshipByDate,
  renderWorshipOptionsHtml
} from './core/state.js';
import {
  callApi,
  loadSmallGroupMaster,
  resolveGroupByMemberName,
  fetchPublicHubData
} from './core/api.js';
import { WeeklyDutyModule } from './modules/WeeklyDutyModule.js';
import { DarakbangModule } from './modules/DarakbangModule.js';
import { OfferingsModule } from './modules/OfferingsModule.js';
import { BookRequestModule } from './modules/BookRequestModule.js';
import {
  AttendanceModule,
  validateAttendanceDateAndService,
  filterAttendanceRecords,
  resetAttendanceSearch
} from './modules/AttendanceModule.js';
import { TalentModule } from './modules/TalentModule.js';

const SESSION_KEY = 'dsc_portal_session_v4';
const QUICK_FAV_KEY = 'dsc_quick_favorites_v1';
const HUB_CACHE_KEY = 'dsc_public_hub_cache_v1';
const HUB_CACHE_TTL_MS = 10 * 60 * 1000;
const ALBUM_BGM_VIDEO_ID = 'aWzWjHUfpvU';
const SESSION_MS = 10 * 60 * 1000;
let sessionTimerHandle = null;
let allMenuExpanded = false; // 기본값: false (기본 화면에는 업무별 전체 메뉴 숨김)
let myTabSubMode = 'favorites'; // 'favorites' | 'hub3' (우측 하단 즐겨찾기메뉴 재클릭 토글 상태)
let gisInitialized = false;

function saveSession(role, profile = null, idToken = '') {
  if (!role || role === '외부인') { localStorage.removeItem(SESSION_KEY); return; }
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    role, profile, idToken, expiresAt: Date.now() + SESSION_MS
  }));
}

function loadSession() {
  try {
    const d = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!d || Date.now() >= d.expiresAt) { localStorage.removeItem(SESSION_KEY); return null; }
    return d;
  } catch (e) { return null; }
}

function extendSession() {
  const d = loadSession();
  if (!d) return false;
  d.expiresAt = Date.now() + SESSION_MS;
  localStorage.setItem(SESSION_KEY, JSON.stringify(d));
  return true;
}

function startSessionLoop(onTick, onExpire) {
  if (sessionTimerHandle) clearInterval(sessionTimerHandle);
  const tick = () => {
    const d = loadSession();
    if (!d) { clearInterval(sessionTimerHandle); onExpire(); return; }
    const sec = Math.max(0, Math.floor((d.expiresAt - Date.now()) / 1000));
    onTick(`${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
    if (sec <= 0) { clearInterval(sessionTimerHandle); onExpire(); }
  };
  tick();
  sessionTimerHandle = setInterval(tick, 1000);
}

function showToast(msg) {
  const el = document.getElementById('portal-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__dscToast);
  window.__dscToast = setTimeout(() => el.classList.add('hidden'), 2500);
}

function readCachedHub() {
  try {
    const raw = localStorage.getItem(HUB_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.data || !parsed.savedAt) return null;
    if (Date.now() - parsed.savedAt > HUB_CACHE_TTL_MS) return null;
    return parsed.data;
  } catch (e) {
    return null;
  }
}

function writeCachedHub(data) {
  try {
    localStorage.setItem(HUB_CACHE_KEY, JSON.stringify({
      savedAt: Date.now(),
      data
    }));
  } catch (e) {}
}

// 즐겨찾기메뉴 관리
function getQuickFavorites() {
  try {
    const saved = JSON.parse(localStorage.getItem(QUICK_FAV_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch (e) {}
  return SERVICES.filter(s => s.active).slice(0, 6).map(s => s.id);
}

function toggleQuickFavorite(serviceId) {
  const current = getQuickFavorites();
  const exists = current.includes(serviceId);
  const next = exists ? current.filter(id => id !== serviceId) : [...current, serviceId];
  localStorage.setItem(QUICK_FAV_KEY, JSON.stringify(next));
  showToast(exists ? '즐겨찾기에서 해제했습니다.' : '⭐ 즐겨찾기메뉴에 추가했습니다.');
  if (state.currentTab === 'my') renderMyTab();
}

function makeSlideSvg(title, sub, c1, c2) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'>
    <defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0%' stop-color='${c1}'/><stop offset='100%' stop-color='${c2}'/></linearGradient></defs>
    <rect width='800' height='600' fill='url(#g)'/>
    <circle cx='680' cy='110' r='140' fill='rgba(212,175,55,0.16)'/>
    <text x='50%' y='46%' text-anchor='middle' fill='#d4af37' font-size='44' font-family='sans-serif' font-weight='bold'>${title}</text>
    <text x='50%' y='57%' text-anchor='middle' fill='#ffffff' font-size='22' font-family='sans-serif' opacity='0.9'>${sub}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}

const DEFAULT_SLIDES = [
  { thumb: makeSlideSvg('다산교회 안식일예배', '매주 토요일 오전 10:00 · 본당', '#1a252f', '#2c3e50'), title: '안식일학교 및 대예배', sub: '매주 토요일 09:30 / 10:00 · 다산교회 본당' },
  { thumb: makeSlideSvg('화요 · 금요 저녁예배', '말씀과 중보기도로 세워가는 공동체', '#1d3557', '#1a252f'), title: '화요 · 금요 저녁예배', sub: '매주 화·금 저녁 19:30 · 함께 기도해요' },
  { thumb: makeSlideSvg('함께 섬기는 다산교회', '소그룹 · 패스파인더 · 어드벤처러', '#263849', '#141d26'), title: '다산교회 활동앨범', sub: '천천히 이어지는 상하 슬라이드' }
];

function isValidImageSrc(url) {
  const s = String(url || '').trim();
  return s.startsWith('https://') || s.startsWith('http://') || s.startsWith('data:image/');
}

// 기본 위로(-1) 천천히 흐르는 상하 슬라이더 (다음 1장만 미리 로드)
const smoothVerticalSlider = {
  items: DEFAULT_SLIDES.slice(),
  index: 0,
  direction: -1,
  rafId: null,
  lastTick: 0,
  intervalMs: 7500,
  slideMs: 1400,
  transitioning: false,
  activeSlot: 'a',
  preloadedCache: new Map(),

  getSlots() {
    const a = document.getElementById('hero-gallery-img-a');
    const b = document.getElementById('hero-gallery-img-b');
    if (!a || !b) return null;
    return this.activeSlot === 'a' ? { curr: a, next: b } : { curr: b, next: a };
  },

  setItems(albums) {
    const flat = [];
    (albums || []).forEach(alb => (alb.photos || []).forEach(p => {
      const candidate = p && (p.thumb || p.url || p.src);
      if (isValidImageSrc(candidate)) {
        flat.push({
          thumb: candidate.trim(),
          title: alb.title || '다산교회 활동사진',
          sub: p.name || '함께 예배하고 섬기는 다산교회 공동체'
        });
      }
    }));
    this.items = flat.length ? flat.slice(0, 96) : DEFAULT_SLIDES.slice();
    this.index = 0;
    this.preloadedCache.clear();
    this.renderImmediate();
    this.preloadNextItem();
    this.startLoop();
  },

  preloadImage(src) {
    if (!src) return Promise.resolve(false);
    if (this.preloadedCache.has(src)) {
      return Promise.resolve(this.preloadedCache.get(src));
    }
    return new Promise(resolve => {
      const probe = new Image();
      probe.decoding = 'async';
      probe.loading = 'eager';
      probe.onload = () => {
        this.preloadedCache.set(src, true);
        resolve(true);
      };
      probe.onerror = () => {
        this.preloadedCache.set(src, false);
        resolve(false);
      };
      probe.src = src;
    });
  },

  preloadNextItem() {
    if (!this.items.length) return;
    const stepDir = this.direction === 0 ? -1 : this.direction;
    const peekIdx = (this.index + stepDir + this.items.length) % this.items.length;
    const peekItem = this.items[peekIdx];
    if (peekItem && peekItem.thumb) {
      this.preloadImage(peekItem.thumb);
    }
  },

  async step(delta) {
    if (!this.items.length || this.transitioning) return;
    const slots = this.getSlots();
    if (!slots) return;

    this.transitioning = true;
    try {
      const dirSign = delta >= 0 ? 1 : -1;
      const nextIdx = (this.index + delta + this.items.length) % this.items.length;
      const candidate = this.items[nextIdx] || DEFAULT_SLIDES[0];
      const loaded = await this.preloadImage(candidate.thumb);
      const targetItem = loaded ? candidate : DEFAULT_SLIDES[nextIdx % DEFAULT_SLIDES.length];

      const { curr, next } = slots;
      const calmEase = `transform ${this.slideMs}ms cubic-bezier(0.25, 0.8, 0.25, 1)`;

      next.style.transition = 'none';
      next.src = targetItem.thumb;
      next.style.transform = `translateY(${dirSign < 0 ? '100%' : '-100%'})`;

      curr.style.transition = 'none';
      curr.style.transform = 'translateY(0%)';

      void next.offsetHeight;

      curr.style.transition = calmEase;
      next.style.transition = calmEase;
      curr.style.transform = `translateY(${dirSign < 0 ? '-100%' : '100%'})`;
      next.style.transform = 'translateY(0%)';

      const cap = document.getElementById('hero-gallery-caption');
      const sub = document.getElementById('hero-gallery-sub');
      const cnt = document.getElementById('hero-gallery-counter');
      if (cap) cap.textContent = targetItem.title;
      if (sub) sub.textContent = targetItem.sub || '';
      if (cnt) cnt.textContent = `${nextIdx + 1} / ${this.items.length}`;

      await new Promise(r => setTimeout(r, this.slideMs + 40));

      this.index = nextIdx;
      this.activeSlot = this.activeSlot === 'a' ? 'b' : 'a';
      this.preloadNextItem();
    } finally {
      this.transitioning = false;
    }
  },

  setDirection(dir) {
    this.direction = dir;
    this.lastTick = performance.now();
    this.updateBtns();
    this.preloadNextItem();
    this.startLoop();
  },

  updateBtns() {
    const active = 'px-2 py-1 rounded-md text-[11px] font-bold bg-navy text-white dark:bg-gold dark:text-navyDark transition';
    const idle = 'px-2 py-1 rounded-md text-[11px] font-bold text-gray-600 dark:text-slate-300 transition';
    const r = document.getElementById('btn-dir-rev');
    const p = document.getElementById('btn-dir-pause');
    const f = document.getElementById('btn-dir-fwd');
    if (r) r.className = this.direction === -1 ? active : idle;
    if (p) p.className = this.direction === 0 ? active : idle;
    if (f) f.className = this.direction === 1 ? active : idle;
  },

  startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastTick = performance.now();
    const loop = now => {
      if (this.direction !== 0 && this.items.length > 1 && !this.transitioning) {
        if (now - this.lastTick >= this.intervalMs) {
          this.lastTick = now;
          this.step(this.direction);
        }
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  },

  renderImmediate() {
    const a = document.getElementById('hero-gallery-img-a');
    const b = document.getElementById('hero-gallery-img-b');
    const item = this.items[this.index] || DEFAULT_SLIDES[0];
    this.activeSlot = 'a';
    if (a) {
      a.onerror = () => {
        a.onerror = null;
        a.src = DEFAULT_SLIDES[0].thumb;
      };
      a.style.transition = 'none';
      a.src = item.thumb;
      a.style.transform = 'translateY(0%)';
    }
    if (b) {
      b.style.transition = 'none';
      b.style.transform = 'translateY(100%)';
    }
    const cap = document.getElementById('hero-gallery-caption');
    const sub = document.getElementById('hero-gallery-sub');
    const cnt = document.getElementById('hero-gallery-counter');
    if (cap) cap.textContent = item.title;
    if (sub) sub.textContent = item.sub || '';
    if (cnt) cnt.textContent = `${this.index + 1} / ${this.items.length}`;
    this.updateBtns();
  }
};

// 앨범 배경음악(BGM) 토글
let bgmPlaying = false;
function toggleAlbumBgm() {
  const bar = document.getElementById('album-bgm-player');
  const wrap = document.getElementById('bgm-iframe-wrap');
  const label = document.getElementById('bgm-label');
  bgmPlaying = !bgmPlaying;

  if (bar) bar.classList.toggle('hidden', !bgmPlaying);
  if (label) label.textContent = bgmPlaying ? 'BGM 정지' : 'BGM 재생';

  if (wrap) {
    wrap.innerHTML = bgmPlaying
      ? `<iframe width="120" height="68" src="https://www.youtube.com/embed/${ALBUM_BGM_VIDEO_ID}?autoplay=1&loop=1&playlist=${ALBUM_BGM_VIDEO_ID}" allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
      : '';
  }
  showToast(bgmPlaying ? '♪ 앨범 배경음악을 재생합니다.' : '♪ 앨범 배경음악을 정지했습니다.');
}

function getUpcomingWorshipSlots() {
  const now = new Date();
  return [
    { name: '화요예배', day: 2, hour: 19, min: 30 },
    { name: '금요저녁예배', day: 5, hour: 19, min: 30 },
    { name: '안식일예배', day: 6, hour: 10, min: 0 }
  ].map(s => {
    const target = new Date(now);
    const diffDays = (s.day - now.getDay() + 7) % 7;
    target.setDate(now.getDate() + diffDays);
    target.setHours(s.hour, s.min, 0, 0);
    if (target <= now) target.setDate(target.getDate() + 7);
    const openAt = new Date(target.getTime() - 24 * 3600 * 1000);
    const closeAt = new Date(target.getTime() - 3 * 3600 * 1000);
    const dateStr = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
    return { ...s, target, openAt, closeAt, dateStr, isOpen: now >= openAt && now <= closeAt, isClosed: now > closeAt };
  }).sort((a, b) => a.target - b.target);
}

// 나의 대시보드
function renderPersonalizedCard() {
  const card = document.getElementById('personalized-card');
  if (!card) return;
  const userLv = ROLE_LEVEL[state.currentRole] || 1;
  const p = state.currentUserProfile;
  const real = Boolean(state.currentIdToken) && Boolean(p);

  if (userLv < 2) {
    card.innerHTML = `
      <div class="bg-white dark:bg-slate-900 rounded-2xl px-3.5 py-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
        <span class="font-bold text-navy dark:text-white">나의 대시보드</span>
        <span class="text-[11px] text-gray-500 dark:text-slate-400">Lv.1 외부인</span>
      </div>`;
    return;
  }

  card.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-2xl px-3.5 py-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
      <div class="flex items-center gap-2 min-w-0">
        <span class="font-bold text-navy dark:text-gold shrink-0">Lv.${userLv} ${state.currentRole}</span>
        <span class="truncate text-gray-600 dark:text-slate-300">${real ? sanitizeMemberName(p.name) : '시연 모드'} · ${real ? (p.groupName || '미배정') : '겸손반'}</span>
      </div>
      <span class="font-bold text-emerald-700 dark:text-emerald-400 shrink-0">${real ? `${Number(p.talent || 0)}T` : '120T'}</span>
    </div>`;
}

// 업무별 전체 메뉴 렌더링
function renderAllBusinessMenu() {
  const grid = document.getElementById('all-business-menu-grid');
  const badge = document.getElementById('all-menu-role-badge');
  const userLv = ROLE_LEVEL[state.currentRole] || 1;
  if (badge) badge.textContent = `Lv.${userLv} ${state.currentRole}`;
  if (!grid) return;

  const list = SERVICES.filter(s => s.active || userLv >= 5);
  grid.innerHTML = list.map(s => {
    const ok = userLv >= s.minRole && s.active;
    return `
      <button type="button" onclick="openServiceById('${s.id}')"
        class="p-3 rounded-xl border text-left transition ${ok
          ? 'bg-skyBg/70 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border-gray-200 dark:border-slate-700'
          : 'opacity-55 bg-gray-50 dark:bg-slate-800/40 border-gray-200 dark:border-slate-800'}">
        <div class="flex items-center justify-between gap-1">
          <span class="text-base">${ok ? s.icon : '🔒'}</span>
          <span class="text-[10px] font-semibold text-gray-400">Lv.${s.minRole}+</span>
        </div>
        <div class="font-bold text-xs text-navy dark:text-white mt-1 truncate">${s.title}</div>
        <div class="text-[10px] text-gray-500 dark:text-slate-400 truncate mt-0.5">${s.desc}</div>
      </button>`;
  }).join('');
}

function applyAllTabMode() {
  const galleryPanel = document.getElementById('home-gallery-panel');
  const menuPanel = document.getElementById('all-business-menu');
  if (galleryPanel) galleryPanel.classList.toggle('hidden', allMenuExpanded);
  if (menuPanel) menuPanel.classList.toggle('hidden', !allMenuExpanded);
  if (allMenuExpanded) {
    renderAllBusinessMenu();
  }
}

function toggleAllMenuExpanded(forceState = null) {
  allMenuExpanded = typeof forceState === 'boolean' ? forceState : !allMenuExpanded;
  state.currentTab = 'all';
  ['all', 'worship', 'my'].forEach(t => {
    const el = document.getElementById('tab-view-' + t);
    if (el) el.classList.toggle('hidden', t !== 'all');
  });
  document.querySelectorAll('.bottom-nav-btn').forEach(btn => {
    const active = btn.getAttribute('data-tab') === 'all';
    btn.className = active
      ? 'bottom-nav-btn flex flex-col items-center justify-center gap-0.5 text-navy dark:text-gold font-bold transition'
      : 'bottom-nav-btn flex flex-col items-center justify-center gap-0.5 text-gray-500 dark:text-slate-400 font-medium transition';
  });
  applyAllTabMode();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetToHomeView() {
  allMenuExpanded = false;
  switchBottomTab('all');
}

function switchBottomTab(tab) {
  if (tab === 'all') {
    if (state.currentTab === 'all') {
      allMenuExpanded = !allMenuExpanded;
    } else {
      allMenuExpanded = true;
    }
  } else {
    allMenuExpanded = false;
  }

  // 우측 하단 [즐겨찾기메뉴('my')] 탭 클릭 시 토글
  if (tab === 'my') {
    if (state.currentTab === 'my') {
      myTabSubMode = myTabSubMode === 'favorites' ? 'hub3' : 'favorites';
    } else {
      myTabSubMode = 'favorites';
    }
  }

  state.currentTab = tab;
  ['all', 'worship', 'my'].forEach(t => {
    const el = document.getElementById('tab-view-' + t);
    if (el) el.classList.toggle('hidden', t !== tab);
  });
  document.querySelectorAll('.bottom-nav-btn').forEach(btn => {
    const active = btn.getAttribute('data-tab') === tab;
    btn.className = active
      ? 'bottom-nav-btn flex flex-col items-center justify-center gap-0.5 text-navy dark:text-gold font-bold transition'
      : 'bottom-nav-btn flex flex-col items-center justify-center gap-0.5 text-gray-500 dark:text-slate-400 font-medium transition';
  });

  if (tab === 'all') applyAllTabMode();
  if (tab === 'worship') renderWorshipTab();
  if (tab === 'my') renderMyTab();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderWorshipTab() {
  const el = document.getElementById('tab-view-worship');
  if (!el) return;
  const slots = getUpcomingWorshipSlots();
  el.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="font-bold text-sm text-navy dark:text-white">📅 예배참석예약 및 출석</h2>
        <span class="text-[11px] font-bold text-amber-700 dark:text-gold">예약출석 달란트 1.5배</span>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" onclick="openWorshipReserveForm()"
          class="p-3 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold text-xs text-left">
          🎟️ 예배참석예약<div class="text-[10px] font-normal opacity-85 mt-0.5">24h~3h 전 예약</div>
        </button>
        <button type="button" onclick="openServiceById('PGM_WOR_ATT')"
          class="p-3 rounded-xl bg-skyBg dark:bg-slate-800 text-navy dark:text-white font-bold text-xs text-left border border-gray-200 dark:border-slate-700">
          ✅ 예배 출석체크<div class="text-[10px] font-normal text-gray-500 mt-0.5">화/금/안 출석 등록</div>
        </button>
      </div>
      <div class="space-y-1.5 pt-1">
        ${slots.map(s => `<div class="flex justify-between items-center p-2.5 rounded-xl bg-skyBg/60 dark:bg-slate-800 text-xs">
          <span class="font-bold">${s.name} (${s.dateStr})</span>
          <span class="text-[11px] font-bold ${s.isOpen ? 'text-blue-600' : 'text-gray-500'}">${s.isOpen ? '예약가능' : s.isClosed ? '마감' : '오픈전'}</span>
        </div>`).join('')}
      </div>
    </div>`;
}

function setMyTabSubMode(mode) {
  myTabSubMode = mode === 'hub3' ? 'hub3' : 'favorites';
  state.currentTab = 'my';
  renderMyTab();
}

function focusHub3Section(sec) {
  if (sec === 'notice') {
    openNoticesModal();
    return;
  }
  if (sec === 'duty') {
    openServiceById('PGM_SVC_DUTY');
    return;
  }
  if (sec === 'schedule') {
    refreshScheduleInMyTab();
  }
}

function getNoticesPreviewList() {
  const list = [];
  (state.hubCache?.bulletins || []).forEach(b => {
    list.push({
      title: b.name || '예배주보',
      meta: b.updated ? String(b.updated).slice(0, 10) : '주보',
      content: b.url || '교회 주보 및 안내 자료'
    });
  });
  if (!list.length) {
    list.push(
      { title: '안식일학교 및 대예배 안내', meta: '매주 토요일', content: '안식일학교 09:30 / 대예배 10:00 · 다산교회 본당' },
      { title: '화요·금요 저녁예배 안내', meta: '매주 화·금', content: '저녁 19:30 · 말씀과 중보기도 모임' }
    );
  }
  return list.slice(0, 4);
}

async function openNoticesModal() {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  document.getElementById('modal-icon').textContent = '📢';
  document.getElementById('modal-title').textContent = '공지사항';
  document.getElementById('modal-subtitle').textContent = '교회 주요 공지 및 주보·안내';
  body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500">⏳ 공지사항을 불러오는 중...</div>`;
  modal.classList.remove('hidden');

  const notices = [];
  if (state.currentIdToken) {
    try {
      const res = await callApi('querySheet', { sheetName: 'Site_Contents' });
      if (res && res.ok && Array.isArray(res.rows)) {
        res.rows.forEach(r => {
          const title = r['제목'] || r['Title'] || r['Content_Key'] || r['구분'] || '';
          const content = r['내용'] || r['Content'] || r['설명'] || r['값'] || '';
          if (title || content) {
            notices.push({
              title: String(title || '공지'),
              meta: String(r['등록일'] || r['일자'] || r['수정일'] || '안내'),
              content: String(content || '')
            });
          }
        });
      }
    } catch (e) {}
  }

  getNoticesPreviewList().forEach(n => {
    notices.push({
      title: n.title,
      meta: n.meta,
      content: n.content.startsWith('http')
        ? `<a href="${n.content}" target="_blank" rel="noopener noreferrer" class="text-navy dark:text-gold underline font-semibold">주보 열기 →</a>`
        : n.content
    });
  });

  body.innerHTML = `<div class="space-y-2.5">` + notices.slice(0, 12).map(n => `
    <div class="p-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-skyBg/60 dark:bg-slate-800/70 space-y-1">
      <div class="flex items-center justify-between gap-2">
        <div class="font-bold text-xs text-navy dark:text-gold">${n.title}</div>
        <span class="text-[10px] text-gray-400 shrink-0">${n.meta}</span>
      </div>
      <div class="text-xs text-gray-700 dark:text-slate-200 whitespace-pre-line">${n.content}</div>
    </div>
  `).join('') + `</div>`;
}

async function refreshScheduleInMyTab() {
  if (state.currentIdToken) {
    try {
      const res = await callApi('getCalendarEvents', { days: 14 });
      if (res && res.ok && Array.isArray(res.events)) {
        state.hubCache.events = res.events;
      }
    } catch (e) {}
  }
  renderMyTab();
  showToast('📅 다산교회 일정을 갱신했습니다.');
}

function renderHubThreeItemsView(el) {
  const notices = getNoticesPreviewList();
  const events = Array.isArray(state.hubCache?.events) ? state.hubCache.events.slice(0, 4) : [];

  const formatEvDate = ev => {
    const dt = ev.start ? new Date(ev.start) : null;
    if (!dt || isNaN(dt.getTime())) return '';
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  };

  el.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h2 class="font-bold text-sm text-navy dark:text-white">📌 교회 주요 안내</h2>
          <p class="text-[11px] text-gray-500 dark:text-slate-400">즐겨찾기메뉴를 한 번 더 누르면 즐겨찾기메뉴로 돌아갑니다</p>
        </div>
        <button type="button" onclick="setMyTabSubMode('favorites')"
          class="px-2.5 py-1 rounded-lg bg-skyBg dark:bg-slate-800 text-[11px] font-bold text-navy dark:text-gold border border-gray-200 dark:border-slate-700 shrink-0">
          ⭐ 즐겨찾기보기
        </button>
      </div>

      <div class="grid grid-cols-3 gap-2.5">
        <button type="button" onclick="focusHub3Section('notice')"
          class="p-3 rounded-xl border bg-skyBg/70 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border-gray-200 dark:border-slate-700 text-left transition min-w-0">
          <div class="text-base">📢</div>
          <div class="font-bold text-xs text-navy dark:text-white mt-1 truncate">공지사항</div>
          <div class="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5 truncate">주요 공지 및 주보</div>
        </button>

        <button type="button" onclick="focusHub3Section('duty')"
          class="p-3 rounded-xl border bg-skyBg/70 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border-gray-200 dark:border-slate-700 text-left transition min-w-0">
          <div class="text-base">📋</div>
          <div class="font-bold text-xs text-navy dark:text-white mt-1 truncate">주간예배담당표</div>
          <div class="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5 truncate">안식일·화요·금요</div>
        </button>

        <button type="button" onclick="focusHub3Section('schedule')"
          class="p-3 rounded-xl border bg-skyBg/70 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border-gray-200 dark:border-slate-700 text-left transition min-w-0">
          <div class="text-base">🗓️</div>
          <div class="font-bold text-xs text-navy dark:text-white mt-1 truncate">다산교회일정(스케줄)</div>
          <div class="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5 truncate">예배 및 교회 일정</div>
        </button>
      </div>
    </div>

    <div class="grid grid-cols-3 gap-2.5">
      <div class="bg-white dark:bg-slate-900 rounded-2xl p-3 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2 min-w-0">
        <div class="font-bold text-xs text-navy dark:text-gold truncate">📢 공지사항</div>
        <div class="space-y-1.5">
          ${notices.map(n => `
            <div class="p-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 text-[11px] space-y-0.5">
              <div class="font-bold text-navy dark:text-white truncate">${n.title}</div>
              <div class="text-[10px] text-gray-500 dark:text-slate-400 line-clamp-2">${n.content.startsWith('http') ? '주보 자료 확인' : n.content}</div>
            </div>`).join('')}
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-2xl p-3 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2 min-w-0">
        <div class="font-bold text-xs text-navy dark:text-gold truncate">📋 주간예배담당표</div>
        <div class="space-y-1.5 text-[11px]">
          <div class="p-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700">
            <div class="font-bold text-navy dark:text-white">안식일예배</div>
            <div class="text-[10px] text-gray-500 dark:text-slate-400">매주 토요일 10:00</div>
          </div>
          <div class="p-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700">
            <div class="font-bold text-navy dark:text-white">화요기도·말씀예배</div>
            <div class="text-[10px] text-gray-500 dark:text-slate-400">매주 화요일 19:30</div>
          </div>
          <div class="p-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700">
            <div class="font-bold text-navy dark:text-white">금요저녁예배</div>
            <div class="text-[10px] text-gray-500 dark:text-slate-400">매주 금요일 19:30</div>
          </div>
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-2xl p-3 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2 min-w-0">
        <div class="flex items-center justify-between gap-1">
          <div class="font-bold text-xs text-navy dark:text-gold truncate">🗓️ 다산교회일정(스케줄)</div>
          <button type="button" onclick="refreshScheduleInMyTab()" class="text-[10px] font-bold text-navy dark:text-gold shrink-0">↻</button>
        </div>
        <div class="space-y-1.5">
          ${events.length ? events.map(ev => `
            <div class="p-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 text-[11px] space-y-0.5">
              <div class="font-bold text-navy dark:text-white truncate">${ev.title || '교회 일정'}</div>
              <div class="text-[10px] text-amber-700 dark:text-gold truncate">${formatEvDate(ev)}</div>
            </div>`).join('') : `
            <div class="p-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 text-[11px] space-y-0.5">
              <div class="font-bold text-navy dark:text-white truncate">안식일학교 및 대예배</div>
              <div class="text-[10px] text-gray-500 dark:text-slate-400 truncate">매주 토요일</div>
            </div>
            <div class="p-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 text-[11px] space-y-0.5">
              <div class="font-bold text-navy dark:text-white truncate">화요기도·말씀예배</div>
              <div class="text-[10px] text-gray-500 dark:text-slate-400 truncate">매주 화요일</div>
            </div>
            <div class="p-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 text-[11px] space-y-0.5">
              <div class="font-bold text-navy dark:text-white truncate">금요저녁예배</div>
              <div class="text-[10px] text-gray-500 dark:text-slate-400 truncate">매주 금요일</div>
            </div>`}
        </div>
      </div>
    </div>`;
}

// [즐겨찾기메뉴] (첫 클릭: 즐겨찾기메뉴 / 재클릭 토글: 공지사항·주간예배담당표·다산교회일정(스케줄))
function renderMyTab() {
  const el = document.getElementById('tab-view-my');
  if (!el) return;
  const userLv = ROLE_LEVEL[state.currentRole] || 1;

  if (myTabSubMode === 'hub3') {
    renderHubThreeItemsView(el);
    return;
  }

  const favIds = getQuickFavorites();
  const favServices = SERVICES.filter(s => favIds.includes(s.id) && (s.active || userLv >= 5));

  el.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-3">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="font-bold text-sm text-navy dark:text-white">⭐ 즐겨찾기메뉴</h2>
          <p class="text-[11px] text-gray-500 dark:text-slate-400">자주 쓰는 메뉴를 빠르게 실행하세요 · 한 번 더 누르면 공지/담당표/일정 전환</p>
        </div>
        <button type="button" onclick="handleAuthClick()" class="bg-navy dark:bg-gold text-white dark:text-navyDark text-xs font-bold px-3 py-1.5 rounded-xl">
          ${userLv >= 2 ? '로그아웃' : '로그인'}
        </button>
      </div>

      ${favServices.length ? `
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
          ${favServices.map(s => {
            const ok = userLv >= s.minRole && s.active;
            return `
              <div class="relative p-3 rounded-xl border bg-skyBg/70 dark:bg-slate-800 border-gray-200 dark:border-slate-700 flex flex-col justify-between gap-2">
                <button type="button" onclick="openServiceById('${s.id}')" class="text-left ${ok ? '' : 'opacity-60'}">
                  <div class="text-base">${ok ? s.icon : '🔒'}</div>
                  <div class="font-bold text-xs text-navy dark:text-white mt-1">${s.title}</div>
                  <div class="text-[10px] text-gray-500 truncate">${s.desc}</div>
                </button>
                <button type="button" onclick="toggleQuickFavorite('${s.id}')"
                  class="self-end text-[10px] font-bold text-amber-600 dark:text-gold hover:underline">
                  ★ 즐겨찾기 해제
                </button>
              </div>`;
          }).join('')}
        </div>` : `<div class="text-center py-4 text-xs text-gray-500">등록된 즐겨찾기 메뉴가 없습니다. 아래에서 추가해 주세요.</div>`}
    </div>

    <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2">
      <div class="font-bold text-xs text-navy dark:text-white">➕ 즐겨찾기 편집</div>
      <div class="flex flex-wrap gap-1.5">
        ${SERVICES.filter(s => s.active || userLv >= 5).map(s => {
          const isFav = favIds.includes(s.id);
          return `<button type="button" onclick="toggleQuickFavorite('${s.id}')"
            class="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${isFav ? 'bg-gold/20 border-gold text-navy dark:text-gold' : 'bg-skyBg/60 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300'}">
            ${isFav ? '★' : '☆'} ${s.title}
          </button>`;
        }).join('')}
      </div>
    </div>

    <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2">
      <div class="font-bold text-xs text-navy dark:text-white">🎭 5단계 권한 시연 (현재: Lv.${userLv} ${state.currentRole})</div>
      <div class="grid grid-cols-1 gap-1.5">
        ${ROLE_DEFS.map(r => `<button type="button" onclick="changePreviewRole('${r.key}')"
          class="flex justify-between px-3 py-2 rounded-xl border text-xs font-bold ${state.currentRole === r.key ? 'bg-navy text-white border-navy dark:bg-gold dark:text-navyDark' : 'bg-skyBg/60 dark:bg-slate-800 border-gray-200 dark:border-slate-700'}">
          <span>${r.label}</span><span>${state.currentRole === r.key ? '● 현재' : '전환'}</span>
        </button>`).join('')}
      </div>
    </div>`;
}

function openWorshipReserveForm() {
  const slots = getUpcomingWorshipSlots();
  const modal = document.getElementById('service-modal');
  document.getElementById('modal-icon').textContent = '🎟️';
  document.getElementById('modal-title').textContent = '예배참석 사전예약';
  document.getElementById('modal-subtitle').textContent = '예약 후 출석 시 달란트 1.5배 적립';
  document.getElementById('modal-body').innerHTML = `
    <form onsubmit="handleWorshipReserveSubmit(event)" class="space-y-3 text-xs">
      <div>
        <label class="block font-bold mb-1">대상 예배</label>
        <select name="예배선택" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700">
          ${slots.map(s => `<option value="${s.dateStr}|${s.name}">${s.name} (${s.dateStr}) ${s.isOpen ? '· 예약가능' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">참석 구분</label>
          <select name="참석유형" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700">
            <option value="대면">대면</option><option value="온라인">온라인</option>
          </select>
        </div>
        <div>
          <label class="block font-bold mb-1">동반 인원</label>
          <input type="number" name="동반인원" min="0" max="10" value="0" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">예약 신청하기</button>
    </form>`;
  modal.classList.remove('hidden');
}

async function handleWorshipReserveSubmit(e) {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const [dateStr, serviceName] = String(fd['예배선택'] || '').split('|');
  if (!state.currentIdToken) {
    showToast(`✅ [시연] ${serviceName}(${dateStr}) 예약 완료`);
    closeServiceModal();
    return;
  }
  const res = await callApi('insertRow', {
    sheetName: 'Worship_Reservations',
    record: { '예배일자': dateStr, '예배구분': serviceName, '참석유형': fd['참석유형'], '동반인원': Number(fd['동반인원'] || 0), '달란트배율': 1.5, '상태': '예약완료' }
  });
  if (res && res.ok) { showToast('✅ 예배참석예약이 등록되었습니다.'); closeServiceModal(); }
  else alert('오류: ' + ((res && res.error) || '권한 확인 필요'));
}

async function renderSheetHistory(sheetName, targetId) {
  const box = document.getElementById(targetId);
  if (!box) return;
  if (!state.currentIdToken) {
    box.innerHTML = `<div class="p-3 rounded-xl bg-gray-50 dark:bg-slate-800 text-gray-500">💡 로그인하면 실제 시트(${sheetName}) 내역이 표시됩니다.</div>`;
    return;
  }
  const res = await callApi('querySheet', { sheetName });
  if (!res || !res.ok) {
    box.innerHTML = `<div class="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300">${(res && res.error) || '조회 실패'}</div>`;
    return;
  }
  const rows = (res.rows || []).slice().reverse().slice(0, 8);
  if (!rows.length) {
    box.innerHTML = `<div class="p-3 rounded-xl bg-gray-50 dark:bg-slate-800 text-gray-500">등록된 내역이 없습니다.</div>`;
    return;
  }

  if (sheetName === 'Talent_Ledger') {
    box.innerHTML = `<div class="font-bold text-navy dark:text-white">최근 달란트 내역</div>` + rows.map(r => `
      <div class="p-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="font-bold truncate">${r['활동구분'] || '활동'} · ${Number(r['신청달란트'] || 0)}T</div>
          <div class="text-[11px] text-gray-500 truncate">${r['성명'] || ''} · ${r['증빙메모'] || ''}</div>
        </div>
        <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-gold shrink-0">
          ${r['승인여부'] || '승인대기'}
        </span>
      </div>`).join('');
    return;
  }

  box.innerHTML = `<div class="font-bold text-navy dark:text-white">최근 중보기도 제목</div>` + rows.map(r => `
    <div class="p-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-1">
      <div class="flex items-center justify-between text-[11px]">
        <span class="font-bold text-navy dark:text-gold">${r['기도구분'] || '중보기도'} · ${r['성명'] || ''}</span>
        <span class="text-gray-400">${r['공개범위'] || '전체'}</span>
      </div>
      <div class="text-xs text-gray-700 dark:text-slate-200 whitespace-pre-line">${r['기도제목'] || ''}</div>
    </div>`).join('');
}

async function handleTalentSubmit(e) {
  e.preventDefault();
  if (!state.currentIdToken) {
    showToast('✅ [시연] 달란트 신청이 접수되었습니다.');
    closeServiceModal();
    return;
  }
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const res = await callApi('insertRow', {
    sheetName: 'Talent_Ledger',
    record: {
      '활동구분': String(fd['활동구분'] || '').trim(),
      '신청달란트': Number(fd['신청달란트'] || 0),
      '증빙메모': String(fd['증빙메모'] || '').trim(),
      '승인여부': '승인대기'
    }
  });
  if (res && res.ok) {
    showToast('✅ 달란트 신청이 등록되었습니다.');
    await renderSheetHistory('Talent_Ledger', 'talent-history-box');
    e.target.reset();
  } else {
    alert('오류: ' + ((res && res.error) || '달란트 등록에 실패했습니다.'));
  }
}

async function handlePrayerSubmit(e) {
  e.preventDefault();
  if (!state.currentIdToken) {
    showToast('✅ [시연] 중보기도가 등록되었습니다.');
    closeServiceModal();
    return;
  }
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const res = await callApi('insertRow', {
    sheetName: 'Prayer_Requests',
    record: {
      '기도구분': String(fd['기도구분'] || '중보기도').trim(),
      '공개범위': String(fd['공개범위'] || '전체').trim(),
      '기도제목': String(fd['기도제목'] || '').trim()
    }
  });
  if (res && res.ok) {
    showToast('✅ 중보기도 제목이 등록되었습니다.');
    await renderSheetHistory('Prayer_Requests', 'prayer-history-box');
    e.target.reset();
  } else {
    alert('오류: ' + ((res && res.error) || '중보기도 등록에 실패했습니다.'));
  }
}

async function openServiceById(id) {
  const srv = SERVICES.find(s => s.id === id);
  if (!srv) return;
  const userLv = ROLE_LEVEL[state.currentRole] || 1;
  if (userLv < srv.minRole) { alert(`[${getRoleNameByLevel(srv.minRole)}] 등급(Lv.${srv.minRole}) 이상 이용 가능합니다.`); return; }
  if (srv.url && srv.url.startsWith('http')) { window.open(srv.url, '_blank'); return; }

  const modMap = {
    weeklyDuty: WeeklyDutyModule,
    darakbang: DarakbangModule,
    offerings: OfferingsModule,
    bookRequest: BookRequestModule,
    attendance: AttendanceModule,
    talent: TalentModule
  };
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  document.getElementById('modal-icon').textContent = srv.icon;
  document.getElementById('modal-title').textContent = srv.title;
  document.getElementById('modal-subtitle').textContent = srv.desc;

  if (srv.moduleKey && modMap[srv.moduleKey]) {
    const Mod = modMap[srv.moduleKey];
    const mod = new Mod({ viewMode: getViewMode() });
    body.innerHTML = `<div class="py-8 text-center text-xs text-gray-500">⏳ 불러오는 중...</div>`;
    modal.classList.remove('hidden');
    if (typeof mod.renderHtml === 'function') { body.innerHTML = await mod.renderHtml(); if (mod.bindEvents) mod.bindEvents(body); }
    else if (typeof mod.mount === 'function') { body.innerHTML = `<div id="mod-slot"></div>`; mod.container = '#mod-slot'; mod.mount(); }
    return;
  }

  if (srv.sheet === 'Talent_Ledger') {
    body.innerHTML = `
      <form onsubmit="handleTalentSubmit(event)" class="space-y-3 text-xs bg-skyBg/60 dark:bg-slate-800/70 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700">
        <div class="font-bold text-navy dark:text-gold">🪙 달란트 적립 신청</div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="block font-bold mb-1">활동구분</label>
            <input name="활동구분" required placeholder="예: 예배섬김, 소그룹모임"
              class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700" />
          </div>
          <div>
            <label class="block font-bold mb-1">신청달란트</label>
            <input type="number" name="신청달란트" min="1" max="500" required value="10"
              class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700" />
          </div>
        </div>
        <div>
          <label class="block font-bold mb-1">증빙메모</label>
          <input name="증빙메모" required placeholder="활동 일자 및 세부 내용"
            class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700" />
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">
          달란트 신청 등록
        </button>
      </form>
      <div id="talent-history-box" class="space-y-2 text-xs">
        <div class="text-gray-500">⏳ 달란트 내역을 불러오는 중...</div>
      </div>`;
    modal.classList.remove('hidden');
    await renderSheetHistory('Talent_Ledger', 'talent-history-box');
    return;
  }

  if (srv.sheet === 'Prayer_Requests') {
    body.innerHTML = `
      <form onsubmit="handlePrayerSubmit(event)" class="space-y-3 text-xs bg-skyBg/60 dark:bg-slate-800/70 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700">
        <div class="font-bold text-navy dark:text-gold">🙏 중보기도 제목 신청</div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="block font-bold mb-1">기도구분</label>
            <select name="기도구분" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700">
              <option value="건강·치유">건강·치유</option>
              <option value="가정·자녀">가정·자녀</option>
              <option value="신앙·사명">신앙·사명</option>
              <option value="교회·선교">교회·선교</option>
            </select>
          </div>
          <div>
            <label class="block font-bold mb-1">공개범위</label>
            <select name="공개범위" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700">
              <option value="전체">전체</option>
              <option value="비공개">비공개</option>
            </select>
          </div>
        </div>
        <div>
          <label class="block font-bold mb-1">기도제목</label>
          <textarea name="기도제목" rows="3" required placeholder="함께 나누고 기도할 제목을 적어주세요."
            class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700"></textarea>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">
          중보기도 신청하기
        </button>
      </form>
      <div id="prayer-history-box" class="space-y-2 text-xs">
        <div class="text-gray-500">⏳ 기도요청 목록을 불러오는 중...</div>
      </div>`;
    modal.classList.remove('hidden');
    await renderSheetHistory('Prayer_Requests', 'prayer-history-box');
    return;
  }

  body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500">${state.currentIdToken ? '⏳ 조회 중...' : '💡 로그인 후 실제 시트 데이터를 조회합니다.'}</div>`;
  modal.classList.remove('hidden');
  if (state.currentIdToken && srv.sheet) {
    const res = await callApi('querySheet', { sheetName: srv.sheet });
    body.innerHTML = (res && res.ok && res.rows?.length)
      ? `<pre class="text-[11px] bg-gray-100 dark:bg-slate-800 p-3 rounded-xl overflow-x-auto">${JSON.stringify(res.rows.slice(0, 10), null, 2)}</pre>`
      : `<div class="text-center text-xs text-gray-500">${(res && res.error) || '데이터가 없습니다.'}</div>`;
  }
}

function closeServiceModal() { document.getElementById('service-modal')?.classList.add('hidden'); }

function openIdPasswordModal() {
  const modal = document.getElementById('service-modal');
  document.getElementById('modal-icon').textContent = '🔑';
  document.getElementById('modal-title').textContent = '아이디 신청 / 비밀번호 초기화';
  document.getElementById('modal-subtitle').textContent = '비로그인 접수 가능';
  document.getElementById('modal-body').innerHTML = `
    <form onsubmit="handlePublicIdResetSubmit(event)" class="space-y-3 text-xs">
      <select name="요청구분(신규발급/비번초기화)" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700">
        <option value="아이디 신규신청">아이디 신규 신청</option><option value="비밀번호 초기화">비밀번호 초기화</option>
      </select>
      <input name="성명" required placeholder="성명" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
      <input name="연락처" required placeholder="연락처 (010-0000-0000)" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
      <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">접수하기</button>
    </form>`;
  modal.classList.remove('hidden');
}

async function handlePublicIdResetSubmit(e) {
  e.preventDefault();
  const record = Object.fromEntries(new FormData(e.target).entries());
  const res = await callApi('submitPublicDarakbang', { record });
  if (res && res.ok) { showToast('✅ 접수되었습니다.'); closeServiceModal(); }
  else alert('접수 오류: ' + ((res && res.error) || '다시 시도해 주세요.'));
}

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; });
async function triggerInstallShortcut() {
  if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; return; }
  showToast('브라우저 메뉴에서 [홈 화면에 추가]를 선택하세요.');
}

function openRoleDemoModal() {
  const modal = document.getElementById('service-modal');
  document.getElementById('modal-icon').textContent = '🎭';
  document.getElementById('modal-title').textContent = '5단계 권한 시연';
  document.getElementById('modal-subtitle').textContent = '10분 세션 유지';
  document.getElementById('modal-body').innerHTML = `<div class="space-y-2">${ROLE_DEFS.map(r =>
    `<button type="button" onclick="changePreviewRole('${r.key}'); closeServiceModal();" class="w-full text-left px-3.5 py-2.5 rounded-xl border text-xs font-bold ${state.currentRole === r.key ? 'bg-navy text-white dark:bg-gold dark:text-navyDark' : 'bg-skyBg dark:bg-slate-800'}">${r.label}</button>`
  ).join('')}</div>`;
  modal.classList.remove('hidden');
}

function syncSessionUI() {
  const box = document.getElementById('session-timer-box');
  const btn = document.getElementById('auth-btn');
  const lv = ROLE_LEVEL[state.currentRole] || 1;
  if (lv >= 2) {
    box?.classList.remove('hidden'); box?.classList.add('flex');
    if (btn) btn.textContent = '로그아웃';
    startSessionLoop(mmss => { const c = document.getElementById('session-countdown'); if (c) c.textContent = mmss; }, () => performLogout(true));
  } else {
    if (sessionTimerHandle) clearInterval(sessionTimerHandle);
    box?.classList.add('hidden'); box?.classList.remove('flex');
    if (btn) btn.textContent = '로그인';
  }
}

function performLogout(expired = false) {
  localStorage.removeItem(SESSION_KEY);
  state.currentIdToken = ''; state.currentUserProfile = null; state.currentRole = '외부인';
  syncSessionUI(); renderPersonalizedCard(); renderAllBusinessMenu();
  if (state.currentTab === 'my') renderMyTab();
  showToast(expired ? '⏱ 세션이 만료되어 로그아웃되었습니다.' : '로그아웃되었습니다.');
}

function handleExtendSession() {
  if (extendSession()) { syncSessionUI(); showToast('✅ 10분 연장되었습니다.'); }
}

function changePreviewRole(raw) {
  const role = normalizeRoleName(raw);
  state.currentRole = role;
  saveSession(role, state.currentUserProfile, state.currentIdToken);
  syncSessionUI(); renderPersonalizedCard(); renderAllBusinessMenu();
  if (state.currentTab === 'my') renderMyTab();
}

async function completeGoogleCredentialLogin(credential) {
  state.currentIdToken = credential || '';
  const res = await callApi('getSessionProfile');
  const profile = (res && (res.user || res.data)) || null;
  if (res && res.ok && profile) {
    state.currentUserProfile = profile;
    await loadSmallGroupMaster();
    const role = normalizeRoleName(profile.role || profile.roleCode || '외부인');
    state.currentRole = role;
    saveSession(role, profile, state.currentIdToken);
    syncSessionUI();
    renderPersonalizedCard();
    renderAllBusinessMenu();
    if (state.currentTab === 'my') renderMyTab();
    closeServiceModal();
    showToast(`✅ ${profile.name || '성도'}님 환영합니다 (${role})`);
  } else {
    performLogout(false);
    alert((res && res.error) || '로그인에 실패했습니다.');
  }
}

function ensureGisInitialized() {
  if (gisInitialized || !CONFIG.GOOGLE_CLIENT_ID || !window.google?.accounts?.id) return gisInitialized;
  window.google.accounts.id.initialize({
    client_id: CONFIG.GOOGLE_CLIENT_ID,
    use_fedcm_for_prompt: false,
    callback: async resp => {
      if (resp && resp.credential) {
        await completeGoogleCredentialLogin(resp.credential);
      }
    }
  });
  gisInitialized = true;
  return true;
}

function openGoogleButtonFallbackModal() {
  const modal = document.getElementById('service-modal');
  document.getElementById('modal-icon').textContent = '🔐';
  document.getElementById('modal-title').textContent = 'Google 계정 로그인';
  document.getElementById('modal-subtitle').textContent = '@dsc.or.kr 계정으로 로그인해 주세요';
  document.getElementById('modal-body').innerHTML = `
    <div class="space-y-4 py-2 text-center">
      <p class="text-xs text-gray-600 dark:text-slate-300">
        브라우저 프롬프트가 표시되지 않았거나 계정이 없는 상태입니다. 아래 버튼을 눌러 Google 로그인을 진행해 주세요.
      </p>
      <div id="gis-fallback-btn-wrap" class="flex justify-center min-h-[44px]"></div>
      <div class="pt-2 border-t border-gray-100 dark:border-slate-800">
        <button type="button" onclick="openDscAccountGuideModal()" class="text-[11px] text-sky-600 dark:text-sky-400 underline">
          @dsc.or.kr 계정 추가 안내 보기
        </button>
      </div>
    </div>`;
  modal.classList.remove('hidden');

  if (ensureGisInitialized() && window.google?.accounts?.id?.renderButton) {
    const wrap = document.getElementById('gis-fallback-btn-wrap');
    if (wrap) {
      wrap.innerHTML = '';
      window.google.accounts.id.renderButton(wrap, {
        theme: 'outline',
        size: 'large',
        text: 'signin_with',
        shape: 'pill',
        width: 260
      });
    }
  }
}

function handleAuthClick() {
  if ((ROLE_LEVEL[state.currentRole] || 1) >= 2 || state.currentIdToken) {
    performLogout(false);
    return;
  }
  if (!CONFIG.GOOGLE_CLIENT_ID) {
    changePreviewRole('성도');
    return;
  }
  if (!window.google?.accounts?.id) {
    alert('Google 로그인 스크립트를 아직 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
    return;
  }
  ensureGisInitialized();
  try {
    window.google.accounts.id.prompt(notification => {
      if (notification && (notification.isNotDisplayed() || notification.isSkippedMoment())) {
        openGoogleButtonFallbackModal();
      }
    });
  } catch (err) {
    openGoogleButtonFallbackModal();
  }
}

async function handleAttendanceSubmit(e) {
  e.preventDefault();
  if (!state.currentIdToken) { alert('로그인 후 출석 저장이 가능합니다.'); return; }
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const serviceDate = fd['예배일자'];
  const serviceType = fd['예배구분(화/금/안)'] || getDefaultWorshipByDate(serviceDate);
  const check = validateAttendanceDateAndService(serviceDate, serviceType);
  if (!check.valid && check.hardBlock) { alert(check.message); return; }
  const actorName = state.currentUserProfile?.name || '성도';
  const matched = await resolveGroupByMemberName(fd['대상성명'] || actorName, state.currentUserProfile?.userId || '');
  const res = await callApi('insertRow', {
    sheetName: 'Attendance_Log',
    record: {
      Record_ID: 'ATT-' + Date.now(), '예배일자': serviceDate, '예배구분(화/금/안)': serviceType,
      User_ID: matched.userId, '성명': fd['대상성명'] || actorName, '소속반': matched.groupName,
      '출석상태': fd['출석상태'] || '출석', '입력자': actorName
    }
  });
  if (res && res.ok) { alert(`✅ 출석이 등록되었습니다.${res.bonusTalent ? ` (달란트 1.5배 ${res.bonusTalent}T 적립!)` : ''}`); closeServiceModal(); }
  else alert('오류: ' + ((res && res.error) || '권한 확인 필요'));
}

async function loadHub() {
  const dot = document.getElementById('api-status-dot');
  const cached = readCachedHub();

  if (cached) {
    state.hubCache = cached;
    smoothVerticalSlider.setItems(cached.galleries);
  }

  const r = await fetchPublicHubData();
  state.hubCache = r.data;
  if (r.status === 'live') {
    writeCachedHub(r.data);
  }

  if (dot) {
    dot.innerHTML = r.status === 'live' ? '🟢 실시간 연동됨' : '🟡 기본 허브 모드';
    dot.className = r.status === 'live'
      ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 whitespace-nowrap'
      : 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 whitespace-nowrap';
  }
  smoothVerticalSlider.setItems(state.hubCache.galleries);
}

function updateCountdown() {
  const s = getUpcomingWorshipSlots()[0];
  if (!s) return;
  const diff = Math.max(0, s.target - new Date());
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff / 3600000) % 24);
  const m = Math.floor((diff / 60000) % 60);
  const sec = Math.floor((diff / 1000) % 60);
  const lbl = document.getElementById('next-worship-label');
  const cd = document.getElementById('worship-countdown');
  if (lbl) lbl.textContent = `다음 ${s.name}까지`;
  if (cd) cd.textContent = `${d > 0 ? d + '일 ' : ''}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function bindVerticalSwipe() {
  const stage = document.getElementById('gallery-slider-stage');
  if (!stage) return;
  let startY = 0;
  stage.addEventListener('touchstart', e => { startY = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener('touchend', e => {
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dy) > 35) smoothVerticalSlider.step(dy < 0 ? 1 : -1);
  }, { passive: true });
}

Object.assign(window, {
  toggleTheme,
  switchBottomTab,
  toggleAllMenuExpanded,
  resetToHomeView,
  toggleQuickFavorite,
  setMyTabSubMode,
  focusHub3Section,
  openNoticesModal,
  refreshScheduleInMyTab,
  toggleAlbumBgm,
  openWorshipReserveForm,
  handleWorshipReserveSubmit,
  handleTalentSubmit,
  handlePrayerSubmit,
  openServiceById,
  closeServiceModal,
  openIdPasswordModal,
  handlePublicIdResetSubmit,
  triggerInstallShortcut,
  openRoleDemoModal,
  changePreviewRole,
  handleAuthClick,
  handleExtendSession,
  handleAttendanceSubmit,
  filterAttendanceRecords,
  resetAttendanceSearch,
  stepGallerySlide: d => smoothVerticalSlider.step(d),
  setGalleryDirection: d => smoothVerticalSlider.setDirection(d),
  syncWorshipTypeByDate: dateStr => {
    const sel = document.getElementById('att-service-select');
    if (sel) sel.innerHTML = renderWorshipOptionsHtml(dateStr);
  }
});

function init() {
  initTheme();
  allMenuExpanded = false;
  applyAllTabMode();
  smoothVerticalSlider.renderImmediate();
  smoothVerticalSlider.preloadNextItem();
  smoothVerticalSlider.startLoop();
  bindVerticalSwipe();
  const saved = loadSession();
  if (saved) {
    state.currentIdToken = saved.idToken || '';
    state.currentUserProfile = saved.profile || null;
    state.currentRole = normalizeRoleName(saved.role || '외부인');
  }
  syncSessionUI();
  renderPersonalizedCard();
  renderAllBusinessMenu();
  updateCountdown();
  setInterval(updateCountdown, 1000);
  loadHub();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

window.openDscAccountGuideModal = function () {
  const existing = document.getElementById('dsc-account-guide-modal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'dsc-account-guide-modal';
  modal.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:9999',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:16px',
    'background:rgba(15, 23, 42, 0.58)'
  ].join(';');

  modal.innerHTML = `
    <div style="width:100%;max-width:420px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 20px 45px rgba(0,0,0,0.25);font-family:inherit;">
      <div style="background:#16325c;color:#fff;padding:18px 20px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
        <div>
          <div style="font-size:17px;font-weight:700;margin-bottom:4px;">다산교회(@dsc.or.kr) 계정 안내</div>
          <div style="font-size:12.5px;line-height:1.45;color:#dbeafe;">
            개인 Gmail 대신 <strong>@dsc.or.kr</strong> 계정으로 로그인해야 성도·직분 권한이 정상 반영됩니다.
          </div>
        </div>
        <button
          type="button"
          aria-label="닫기"
          onclick="closeDscAccountGuideModal()"
          style="background:transparent;border:none;color:#fff;font-size:20px;line-height:1;cursor:pointer;padding:2px 6px;"
        >&times;</button>
      </div>

      <div style="padding:18px 20px;color:#1e293b;font-size:13.5px;line-height:1.55;">
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin-bottom:14px;">
          <div style="font-weight:700;margin-bottom:6px;color:#0f172a;">
            1. 스마트폰에 교회 계정 등록 <span style="font-size:11px;background:#e0e7ff;color:#1d4ed8;padding:2px 6px;border-radius:999px;margin-left:4px;">최초 1회</span>
          </div>
          <p style="margin:0;color:#475569;font-size:13px;">
            휴대폰에 <strong>@dsc.or.kr</strong> 계정이 등록되어 있어야 로그인 시 <strong>'외부인'</strong>으로 표시되지 않습니다.
          </p>
        </div>

        <ol style="margin:0 0 16px;padding-left:18px;color:#334155;font-size:13px;">
          <li style="margin-bottom:6px;">
            <strong>Android:</strong> 설정 → 비밀번호 및 계정(또는 계정 추가) → <strong>Google</strong>에서 <code>@dsc.or.kr</code> 계정 로그인
          </li>
          <li style="margin-bottom:6px;">
            <strong>iPhone(iOS):</strong> Safari/Chrome 또는 Gmail 앱에서 <code>@dsc.or.kr</code> Google 계정으로 먼저 로그인
          </li>
          <li>
            포털의 <strong>로그인</strong> 버튼을 누른 뒤 계정 선택 화면에서 <strong>@dsc.or.kr</strong> 계정을 선택
          </li>
        </ol>

        <div style="display:flex;gap:8px;">
          <a
            href="https://accounts.google.com/AddSession?Email=개인계정@dsc.or.kr"
            target="_blank"
            rel="noopener noreferrer"
            style="flex:1;text-align:center;text-decoration:none;background:#1d4ed8;color:#fff;font-weight:700;padding:11px 14px;border-radius:10px;font-size:13.5px;"
          >
            🔑 다산교회(@dsc.or.kr) 계정 추가하기
          </a>
          <button
            type="button"
            onclick="closeDscAccountGuideModal()"
            style="background:#e2e8f0;color:#1e293b;border:none;font-weight:600;padding:11px 14px;border-radius:10px;font-size:13.5px;cursor:pointer;"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  `;

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeDscAccountGuideModal();
  });

  document.body.appendChild(modal);
};

window.closeDscAccountGuideModal = function () {
  const modal = document.getElementById('dsc-account-guide-modal');
  if (modal) modal.remove();
};
```[cite: 39]