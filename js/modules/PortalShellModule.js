import { ROLE_DEFS, ROLE_LEVEL } from '../core/config.js';
import { state } from '../core/state.js';
import { fetchPublicHubData } from '../core/api.js';
import {
  extendSession,
  syncSessionUI,
  renderPersonalizedCardHtml,
  clearSessionState,
  setPreviewRole,
  triggerGoogleLoginPrompt
} from '../core/sessionAuth.js';
import {
  DASAN_CALENDAR_ID,
  DASAN_CALENDAR_EMBED_URL,
  smoothVerticalSlider,
  getUpcomingWorshipSlots,
  openNoticesModal,
  openDasanCalendarModal,
  renderHubThreeItemsView
} from './HomeHubModule.js';
import {
  PORTAL_SERVICES,
  loadPortalProgramsMenu,
  getVisiblePortalServices,
  closeServiceModal,
  openServiceById
} from './ServiceLauncherModule.js';
import { hideVideoStageIfOpen } from './BgmPlayerModule.js';

import { renderPortalMenusGrid } from './PortalMenusViewModule.js';

export async function renderAllBusinessMenu(forceReload = false) {
  await renderPortalMenusGrid(state, { forceReload });
}

const QUICK_FAV_KEY = 'dsc_quick_favorites_v1';
const HUB_CACHE_KEY = 'dsc_public_hub_cache_v1';
const HUB_CACHE_TTL_MS = 10 * 60 * 1000;
const MAIN_CHROME_COLLAPSED_KEY = 'dsc_main_chrome_collapsed_v1';

let allMenuExpanded = false;
let myTabSubMode = 'favorites';
let mainChromeCollapsed = false;
let deferredPrompt = null;
let lastCollapseTouchAt = 0;

export function escapeAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function scrollMainToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
  const mainEl = document.querySelector('main');
  if (mainEl) mainEl.scrollTo({ top: 0, behavior: 'smooth' });
}

export function showToast(msg) {
  const el = document.getElementById('portal-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__dscToast);
  window.__dscToast = setTimeout(() => el.classList.add('hidden'), 2500);
}

export function readMainChromeCollapsed() {
  try {
    return localStorage.getItem(MAIN_CHROME_COLLAPSED_KEY) === '1';
  } catch (e) {
    return false;
  }
}

function writeMainChromeCollapsed(collapsed) {
  try {
    localStorage.setItem(MAIN_CHROME_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch (e) {}
}

function setElementCollapsed(el, collapsed) {
  if (!el) return;
  el.classList.toggle('hidden', collapsed);
  el.classList.toggle('chrome-collapsed-hidden', collapsed);
  el.style.display = collapsed ? 'none' : '';
}

export function applyMainChromeCollapse(forceCollapsed = null) {
  if (typeof forceCollapsed === 'boolean') {
    mainChromeCollapsed = forceCollapsed;
  }
  const topUtilityBar = document.getElementById('top-utility-bar');
  const nextWorshipBar = document.getElementById('next-worship-bar');
  const dashboardCard = document.getElementById('personalized-card');
  const btn = document.getElementById('header-collapse-btn');
  const icon = document.getElementById('header-collapse-icon');

  [topUtilityBar, nextWorshipBar, dashboardCard].forEach(el => {
    setElementCollapsed(el, mainChromeCollapsed);
  });

  if (btn) {
    btn.setAttribute('aria-expanded', String(!mainChromeCollapsed));
    btn.title = mainChromeCollapsed
      ? '아래로 보이기 (연동됨·온라인예배·나의대시보드 표시)'
      : '위로 숨기기 (연동됨·온라인예배·나의대시보드 숨김)';
  }
  if (icon) {
    icon.textContent = mainChromeCollapsed ? '▼' : '▲';
  }
}

export function toggleMainChromeCollapse(forceState = null) {
  mainChromeCollapsed = typeof forceState === 'boolean' ? forceState : !mainChromeCollapsed;
  writeMainChromeCollapsed(mainChromeCollapsed);
  applyMainChromeCollapse();
  showToast(mainChromeCollapsed ? '▲ 상단·온라인예배·나의대시보드 라인을 숨겼습니다.' : '▼ 숨긴 라인을 다시 표시했습니다.');
}

export function bindHeaderCollapseButton() {
  const btn = document.getElementById('header-collapse-btn');
  if (!btn || btn.dataset.collapseBound === '1') return;
  btn.dataset.collapseBound = '1';

  btn.addEventListener('touchend', e => {
    e.preventDefault();
    lastCollapseTouchAt = Date.now();
    toggleMainChromeCollapse();
  }, { passive: false });

  btn.addEventListener('click', () => {
    if (Date.now() - lastCollapseTouchAt < 400) return;
    toggleMainChromeCollapse();
  });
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
    localStorage.setItem(HUB_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data }));
  } catch (e) {}
}

function getQuickFavorites() {
  try {
    const saved = JSON.parse(localStorage.getItem(QUICK_FAV_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch (e) {}
  return PORTAL_SERVICES.filter(s => s.active).slice(0, 6).map(s => s.id);
}

export function toggleQuickFavorite(serviceId) {
  const current = getQuickFavorites();
  const exists = current.includes(serviceId);
  const next = exists ? current.filter(id => id !== serviceId) : [...current, serviceId];
  localStorage.setItem(QUICK_FAV_KEY, JSON.stringify(next));
  showToast(exists ? '즐겨찾기에서 해제했습니다.' : '⭐ 즐겨찾기메뉴에 추가했습니다.');
  if (state.currentTab === 'my') renderMyTab();
}

export function renderPersonalizedCard() {
  const card = document.getElementById('personalized-card');
  if (card) card.innerHTML = renderPersonalizedCardHtml();
  applyMainChromeCollapse();
}

/*
export async function renderAllBusinessMenu(forceReload = false) {
  const grid = document.getElementById('all-business-menu-grid');
  const badge = document.getElementById('all-menu-role-badge');
  const userLv = ROLE_LEVEL[state.currentRole] || 1;
  if (badge) badge.textContent = `Lv.${userLv} ${state.currentRole}`;
  if (!grid) return;

  if (forceReload || !Array.isArray(state.portalPrograms) || !state.portalPrograms.length) {
    await loadPortalProgramsMenu();
  }

  const list = getVisiblePortalServices(state.currentRole);
  grid.innerHTML = list.map(s => {
    const ok = userLv >= (s.minRole || 1) && s.active !== false;
    return `
      <button type="button" onclick="openServiceById('${escapeAttr(s.id)}')"
        class="p-3 rounded-xl border text-left transition ${ok
          ? 'bg-skyBg/70 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border-gray-200 dark:border-slate-700'
          : 'opacity-55 bg-gray-50 dark:bg-slate-800/40 border-gray-200 dark:border-slate-800'}">
        <div class="flex items-center justify-between gap-1">
          <span class="text-base">${ok ? (s.icon || '📌') : '🔒'}</span>
          <span class="text-[10px] font-semibold text-gray-400">Lv.${s.minRole || 1}+</span>
        </div>
        <div class="font-bold text-xs text-navy dark:text-white mt-1 truncate">${escapeAttr(s.title)}</div>
        <div class="text-[10px] text-gray-500 dark:text-slate-400 truncate mt-0.5">${escapeAttr(s.desc)}</div>
      </button>`;
  }).join('');
}
*/

export function applyAllTabMode() {
  const galleryPanel = document.getElementById('home-gallery-panel');
  const menuPanel = document.getElementById('all-business-menu');
  if (galleryPanel) galleryPanel.classList.toggle('hidden', allMenuExpanded);
  if (menuPanel) menuPanel.classList.toggle('hidden', !allMenuExpanded);
  if (allMenuExpanded) renderAllBusinessMenu(false);
}

export function setInitialAllTabMode() {
  allMenuExpanded = false;
  applyAllTabMode();
}

export function toggleAllMenuExpanded(forceState = null) {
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
  scrollMainToTop();
}

export function resetToHomeView() {
  allMenuExpanded = false;
  switchBottomTab('all');
}

export function switchBottomTab(tab) {
  if (tab !== 'all') {
    hideVideoStageIfOpen();
  }
  allMenuExpanded = tab === 'all' ? (state.currentTab === 'all' ? !allMenuExpanded : true) : false;
  if (tab === 'my') {
    myTabSubMode = state.currentTab === 'my' ? (myTabSubMode === 'favorites' ? 'hub3' : 'favorites') : 'favorites';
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
  scrollMainToTop();
}

export function renderWorshipTab() {
  const el = document.getElementById('tab-view-worship');
  if (!el) return;
  const slots = getUpcomingWorshipSlots();
  const bulletins = Array.isArray(state.hubCache?.bulletins) ? state.hubCache.bulletins : [];

  el.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-3">
      <div class="p-3 rounded-xl bg-skyBg/70 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="font-bold text-xs text-navy dark:text-gold">📄 예배주보</span>
          <span class="text-[10px] text-gray-500 dark:text-slate-400">01_예배주보_PDF</span>
        </div>
        ${bulletins.length ? bulletins.map(b => {
          const safeUrl = b.url && /^https?:\/\//i.test(String(b.url)) ? String(b.url) : '#';
          return `
            <a href="${escapeAttr(safeUrl)}" target="_blank" rel="noopener noreferrer"
              class="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-gray-200/80 dark:border-slate-700 text-xs hover:border-gold transition">
              <span class="font-bold text-navy dark:text-white truncate">${escapeAttr(b.name || '예배주보.pdf')}</span>
              <span class="text-[10px] text-amber-700 dark:text-gold shrink-0 ml-2">열기 ↗</span>
            </a>`;
        }).join('') : `<div class="text-[11px] text-gray-500">주보 목록을 불러오면 여기에 표시됩니다.</div>`}
      </div>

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
          <span class="font-bold">${escapeAttr(s.name)} (${escapeAttr(s.dateStr)})</span>
          <span class="text-[11px] font-bold ${s.isOpen ? 'text-blue-600' : 'text-gray-500'}">${s.isOpen ? '예약가능' : s.isClosed ? '마감' : '오픈전'}</span>
        </div>`).join('')}
      </div>
    </div>`;
}

export function setMyTabSubMode(mode) {
  myTabSubMode = mode === 'hub3' ? 'hub3' : 'favorites';
  state.currentTab = 'my';
  renderMyTab();
}

export function focusHub3Section(sec) {
  if (sec === 'notice') { openNoticesModal(state); return; }
  if (sec === 'duty') { openServiceById('PGM_WEEKLY_DUTY'); return; }
  if (sec === 'schedule' || sec === 'calendar') { openDasanCalendarModal(state); }
}

export function renderMyTab() {
  const el = document.getElementById('tab-view-my');
  if (!el) return;
  const userLv = ROLE_LEVEL[state.currentRole] || 1;

  if (myTabSubMode === 'hub3') {
    renderHubThreeItemsView(el, state);
    return;
  }

  const favIds = getQuickFavorites();
  const favServices = PORTAL_SERVICES.filter(s => favIds.includes(s.id) && (s.active || userLv >= 5));

  el.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-3">
      <div>
        <h2 class="font-bold text-sm text-navy dark:text-white">⭐ 즐겨찾기메뉴</h2>
        <p class="text-[11px] text-gray-500 dark:text-slate-400">자주 쓰는 메뉴를 빠르게 실행하세요 · 한 번 더 누르면 공지/다산교회캘린더/담당표 전환</p>
      </div>

      ${favServices.length ? `
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
          ${favServices.map(s => {
            const ok = userLv >= s.minRole && s.active;
            return `
              <div class="relative p-3 rounded-xl border bg-skyBg/70 dark:bg-slate-800 border-gray-200 dark:border-slate-700 flex flex-col justify-between gap-2">
                <button type="button" onclick="openServiceById('${escapeAttr(s.id)}')" class="text-left ${ok ? '' : 'opacity-60'}">
                  <div class="text-base">${ok ? s.icon : '🔒'}</div>
                  <div class="font-bold text-xs text-navy dark:text-white mt-1">${escapeAttr(s.title)}</div>
                  <div class="text-[10px] text-gray-500 truncate">${escapeAttr(s.desc)}</div>
                </button>
                <button type="button" onclick="toggleQuickFavorite('${escapeAttr(s.id)}')"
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
        ${PORTAL_SERVICES.filter(s => s.active || userLv >= 5).map(s => {
          const isFav = favIds.includes(s.id);
          return `<button type="button" onclick="toggleQuickFavorite('${escapeAttr(s.id)}')"
            class="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${isFav ? 'bg-gold/20 border-gold text-navy dark:text-gold' : 'bg-skyBg/60 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300'}">
            ${isFav ? '★' : '☆'} ${escapeAttr(s.title)}
          </button>`;
        }).join('')}
      </div>
    </div>

    <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2">
      <div class="font-bold text-xs text-navy dark:text-white">🎭 5단계 권한 시연 (현재: Lv.${userLv} ${escapeAttr(state.currentRole)})</div>
      <div class="grid grid-cols-1 gap-1.5">
        ${ROLE_DEFS.map(r => `<button type="button" onclick="changePreviewRole('${escapeAttr(r.key)}')"
          class="flex justify-between px-3 py-2 rounded-xl border text-xs font-bold ${state.currentRole === r.key ? 'bg-navy text-white border-navy dark:bg-gold dark:text-navyDark' : 'bg-skyBg/60 dark:bg-slate-800 border-gray-200 dark:border-slate-700'}">
          <span>${escapeAttr(r.label)}</span><span>${state.currentRole === r.key ? '● 현재' : '전환'}</span>
        </button>`).join('')}
      </div>
    </div>`;
}

export function performLogout(expired = false) {
  clearSessionState();
  refreshAuthDependentViews();
  showToast(expired ? '⏱ 세션이 만료되어 로그아웃되었습니다.' : '로그아웃되었습니다.');
}

export function refreshAuthDependentViews() {
  syncSessionUI(performLogout);
  renderPersonalizedCard();
  renderAllBusinessMenu(true);
  if (state.currentTab === 'my') renderMyTab();
}

export function handleExtendSession() {
  if (extendSession()) {
    syncSessionUI(performLogout);
    showToast('✅ 10분 연장되었습니다.');
  }
}

export function changePreviewRole(raw) {
  setPreviewRole(raw);
  refreshAuthDependentViews();
}

export function handleAuthClick() {
  if ((ROLE_LEVEL[state.currentRole] || 1) >= 2 || state.currentIdToken) {
    performLogout(false);
    return;
  }
  triggerGoogleLoginPrompt({
    onDemoLogin: role => changePreviewRole(role),
    onSuccess: (profile, role) => {
      refreshAuthDependentViews();
      closeServiceModal();
      showToast(`✅ ${profile.name || '성도'}님 환영합니다 (${role})`);
    },
    onFail: errMsg => {
      refreshAuthDependentViews();
      alert(errMsg);
    }
  });
}

export async function triggerInstallShortcut() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    return;
  }
  showToast('브라우저 메뉴에서 [홈 화면에 추가]를 선택하세요.');
}

export function bindInstallPromptListener() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
  });
}

export async function loadHub() {
  const dot = document.getElementById('api-status-dot');
  const cached = readCachedHub();
  if (cached) {
    state.hubCache = {
      ...cached,
      churchCalendarId: cached.churchCalendarId || DASAN_CALENDAR_ID,
      churchCalendarEmbedUrl: cached.churchCalendarEmbedUrl || DASAN_CALENDAR_EMBED_URL
    };
    smoothVerticalSlider.setItems(state.hubCache.galleries);
  }
  const r = await fetchPublicHubData();
  state.hubCache = {
    ...(r.data || {}),
    churchCalendarId: r.data?.churchCalendarId || DASAN_CALENDAR_ID,
    churchCalendarEmbedUrl: r.data?.churchCalendarEmbedUrl || DASAN_CALENDAR_EMBED_URL
  };
  if (r.status === 'live') writeCachedHub(state.hubCache);
  if (dot) {
    dot.innerHTML = r.status === 'live' ? '🟢 실시간 연동됨' : '🟡 기본 허브 모드';
    dot.className = r.status === 'live'
      ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 whitespace-nowrap'
      : 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 whitespace-nowrap';
  }
  smoothVerticalSlider.setItems(state.hubCache.galleries);
  if (state.currentTab === 'my' && myTabSubMode === 'hub3') {
    renderMyTab();
  }
}
