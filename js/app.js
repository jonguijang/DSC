import { ROLE_DEFS, ROLE_LEVEL, SERVICES } from './core/config.js';
import { state, initTheme, toggleTheme, renderWorshipOptionsHtml } from './core/state.js';
import { fetchPublicHubData } from './core/api.js';
import {
  extendSession,
  restoreSavedSession,
  syncSessionUI,
  renderPersonalizedCardHtml,
  clearSessionState,
  setPreviewRole,
  completeGoogleCredentialLogin,
  triggerGoogleLoginPrompt,
  openDscAccountGuideModal,
  closeDscAccountGuideModal
} from './core/sessionAuth.js';
import {
  filterAttendanceRecords,
  resetAttendanceSearch
} from './modules/AttendanceModule.js';
import {
  smoothVerticalSlider,
  getUpcomingWorshipSlots,
  updateCountdown,
  bindVerticalSwipe,
  openNoticesModal,
  refreshScheduleInMyTab,
  renderHubThreeItemsView
} from './modules/HomeHubModule.js';
import {
  closeServiceModal,
  openWorshipReserveForm,
  handleWorshipReserveSubmit,
  handleTalentSubmit,
  handlePrayerSubmit,
  openServiceById,
  openIdPasswordModal,
  handlePublicIdResetSubmit,
  openRoleDemoModal,
  handleAttendanceSubmit
} from './modules/ServiceLauncherModule.js';

const QUICK_FAV_KEY = 'dsc_quick_favorites_v1';
const HUB_CACHE_KEY = 'dsc_public_hub_cache_v1';
const HUB_CACHE_TTL_MS = 10 * 60 * 1000;
const MAIN_CHROME_COLLAPSED_KEY = 'dsc_main_chrome_collapsed_v1';
const ALBUM_BGM_VIDEO_ID = 'aWzWjHUfpvU';

let allMenuExpanded = false;
let myTabSubMode = 'favorites';
let mainChromeCollapsed = false;

// BGM 재생 기본 ON (단일 iframe으로 유지해 숨기기/보이기 전환 시에도 이어짐)
let bgmEnabled = true;
// 유튜브 영상 화면 '숨기기(사진보임)' 기본 ON (true일 때 유튜브 영상 보임)
let videoStageVisible = false;

let deferredPrompt = null;
let lastCollapseTouchAt = 0;

function showToast(msg) {
  const el = document.getElementById('portal-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__dscToast);
  window.__dscToast = setTimeout(() => el.classList.add('hidden'), 2500);
}

// iframe을 한 번만 생성해 DOM에서 제거하지 않고 유지 -> 숨기기/보이기 전환 시 재생 위치가 이어짐
function ensureMediaIframeMounted(shouldAutoplay = true) {
  const wrap = document.getElementById('bgm-video-frame-wrap');
  if (!wrap) return null;
  let iframe = document.getElementById('dsc-continuous-media-iframe');
  if (!iframe) {
    iframe = document.createElement('iframe');
    iframe.id = 'dsc-continuous-media-iframe';
    iframe.title = '다산교회 음악 및 영상';
    iframe.className = 'w-full h-full border-0';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    iframe.allowFullscreen = true;
    const ap = shouldAutoplay ? 1 : 0;
    iframe.src = `https://www.youtube.com/embed/${ALBUM_BGM_VIDEO_ID}?autoplay=${ap}&loop=1&playlist=${ALBUM_BGM_VIDEO_ID}&playsinline=1&rel=0`;
    wrap.appendChild(iframe);
  }
  return iframe;
}

function sendYouTubeCommand(func) {
  const iframe = document.getElementById('dsc-continuous-media-iframe');
  if (!iframe || !iframe.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(JSON.stringify({
      event: 'command',
      func,
      args: []
    }), '*');
  } catch (e) {}
}

function syncMediaStageAndButtonUI() {
  const container = document.getElementById('bgm-media-container');
  const videoHeader = document.getElementById('bgm-video-header');
  const videoLabel = document.getElementById('video-stage-toggle-label');
  const videoBtn = document.getElementById('video-stage-toggle-btn');
  const bgmIcon = document.getElementById('bgm-icon');
  const bgmLabel = document.getElementById('bgm-label');
  const bgmBtn = document.getElementById('bgm-toggle-btn');

  // BGM이 켜져 있거나 영상 화면이 보이는 상태면 iframe을 유지(새로고침/재시작 안 함)
  if (bgmEnabled || videoStageVisible) {
    ensureMediaIframeMounted(true);
  }

  if (container) {
    if (videoStageVisible) {
      // 보이기: 사진 슬라이더를 덮는 전면 영상 화면으로 표시
      container.className = 'absolute inset-0 z-30 bg-black flex flex-col';
    } else {
      // 숨기기: 사진 화면이 보이고, 플레이어 컨테이너는 작게 숨겨 재생을 계속 이어감
      container.className = 'w-1 h-1 opacity-0 pointer-events-none overflow-hidden bg-black z-30';
    }
  }

  if (videoHeader) {
    videoHeader.classList.toggle('hidden', !videoStageVisible);
    videoHeader.classList.toggle('flex', videoStageVisible);
  }

  if (videoLabel) {
    videoLabel.textContent = videoStageVisible ? '보이기' : '숨기기';
  }
  if (videoBtn) {
    if (videoStageVisible) {
      videoBtn.classList.add('bg-navy', 'text-white', 'dark:bg-gold', 'dark:text-navyDark');
      videoBtn.classList.remove('bg-white', 'dark:bg-slate-800', 'text-navy', 'dark:text-slate-200');
    } else {
      videoBtn.classList.remove('bg-navy', 'text-white', 'dark:bg-gold', 'dark:text-navyDark');
      videoBtn.classList.add('bg-white', 'dark:bg-slate-800', 'text-navy', 'dark:text-slate-200');
    }
  }

  const isPlaying = bgmEnabled || videoStageVisible;
  if (bgmIcon) bgmIcon.textContent = '♪';
  if (bgmLabel) bgmLabel.textContent = isPlaying ? 'BGM 재생중' : 'BGM 재생';
  if (bgmBtn) {
    bgmBtn.classList.toggle('bg-navy', isPlaying);
    bgmBtn.classList.toggle('text-white', isPlaying);
    bgmBtn.classList.toggle('dark:bg-gold', isPlaying);
    bgmBtn.classList.toggle('dark:text-navyDark', isPlaying);
  }
}

function toggleBgmPlayback() {
  if (videoStageVisible) {
    // 영상 화면이 보이는 중에는 영상이 계속 이어지도록 유지
    showToast('유튜브 영상 화면이 재생 중입니다.');
    return;
  }

  bgmEnabled = !bgmEnabled;
  if (bgmEnabled) {
    ensureMediaIframeMounted(true);
    sendYouTubeCommand('playVideo');
    showToast('♪ BGM을 이어서 재생합니다.');
  } else {
    sendYouTubeCommand('pauseVideo');
    showToast('BGM을 일시정지했습니다.');
  }
  syncMediaStageAndButtonUI();
}

function setVideoStageVisible(visible) {
  videoStageVisible = Boolean(visible);
  if (videoStageVisible) {
    bgmEnabled = true;
    ensureMediaIframeMounted(true);
    sendYouTubeCommand('playVideo');
  }
  syncMediaStageAndButtonUI();
}

function toggleVideoStageVisibility() {
  setVideoStageVisible(!videoStageVisible);
  showToast(
    videoStageVisible
      ? '보이기: 유튜브 영상 화면으로 전환합니다 (재생 유지).'
      : '숨기기: 사진 화면으로 전환합니다 (음악 계속 이어짐).'
  );
}

function readMainChromeCollapsed() {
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

function applyMainChromeCollapse() {
  const topUtilityBar = document.getElementById('top-utility-bar');
  const nextWorshipBar = document.getElementById('next-worship-bar');
  const dashboardCard = document.getElementById('personalized-card');
  const btn = document.getElementById('header-collapse-btn');
  const icon = document.getElementById('header-collapse-icon');

  // '연동됨' 상단 유틸 라인, '온라인예배' 라인, '나의 대시보드' 라인만 접고/펼침
  // (#session-timer-box 세션 타이머/연장은 그대로 유지)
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

function toggleMainChromeCollapse(forceState = null) {
  mainChromeCollapsed = typeof forceState === 'boolean' ? forceState : !mainChromeCollapsed;
  writeMainChromeCollapsed(mainChromeCollapsed);
  applyMainChromeCollapse();
  showToast(mainChromeCollapsed ? '▲ 상단·온라인예배·나의대시보드 라인을 숨겼습니다.' : '▼ 숨긴 라인을 다시 표시했습니다.');
}

function bindHeaderCollapseButton() {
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

function renderPersonalizedCard() {
  const card = document.getElementById('personalized-card');
  if (card) card.innerHTML = renderPersonalizedCardHtml();
  applyMainChromeCollapse();
}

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
  if (allMenuExpanded) renderAllBusinessMenu();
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
  if (tab !== 'all' && videoStageVisible) {
    videoStageVisible = false;
    syncMediaStageAndButtonUI();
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
  if (sec === 'notice') { openNoticesModal(state); return; }
  if (sec === 'duty') { openServiceById('PGM_SVC_DUTY'); return; }
  if (sec === 'schedule') { refreshScheduleInMyTab(state, renderMyTab, showToast); }
}

function renderMyTab() {
  const el = document.getElementById('tab-view-my');
  if (!el) return;
  const userLv = ROLE_LEVEL[state.currentRole] || 1;

  if (myTabSubMode === 'hub3') {
    renderHubThreeItemsView(el, state);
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

function refreshAuthDependentViews() {
  syncSessionUI(performLogout);
  renderPersonalizedCard();
  renderAllBusinessMenu();
  if (state.currentTab === 'my') renderMyTab();
}

function performLogout(expired = false) {
  clearSessionState();
  refreshAuthDependentViews();
  showToast(expired ? '⏱ 세션이 만료되어 로그아웃되었습니다.' : '로그아웃되었습니다.');
}

function handleExtendSession() {
  if (extendSession()) {
    syncSessionUI(performLogout);
    showToast('✅ 10분 연장되었습니다.');
  }
}

function changePreviewRole(raw) {
  setPreviewRole(raw);
  refreshAuthDependentViews();
}

function handleAuthClick() {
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

async function triggerInstallShortcut() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    return;
  }
  showToast('브라우저 메뉴에서 [홈 화면에 추가]를 선택하세요.');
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
  if (r.status === 'live') writeCachedHub(r.data);
  if (dot) {
    dot.innerHTML = r.status === 'live' ? '🟢 실시간 연동됨' : '🟡 기본 허브 모드';
    dot.className = r.status === 'live'
      ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 whitespace-nowrap'
      : 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 whitespace-nowrap';
  }
  smoothVerticalSlider.setItems(state.hubCache.galleries);
}

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
});

window.addEventListener('pointerdown', () => {
  if (bgmEnabled || videoStageVisible) {
    ensureMediaIframeMounted(true);
    sendYouTubeCommand('playVideo');
  }
}, { once: true });

Object.assign(window, {
  toggleTheme,
  toggleMainChromeCollapse,
  switchBottomTab,
  toggleAllMenuExpanded,
  resetToHomeView,
  toggleQuickFavorite,
  setMyTabSubMode,
  focusHub3Section,
  toggleHubNoticeDetail: id => {
    window.__dscHubExpandedNoticeId = window.__dscHubExpandedNoticeId === id ? '' : id;
    renderMyTab();
  },
  closeHubNoticeDetail: () => {
    window.__dscHubExpandedNoticeId = '';
    renderMyTab();
  },
  openNoticesModal: () => openNoticesModal(state),
  refreshScheduleInMyTab: () => refreshScheduleInMyTab(state, renderMyTab, showToast),
  toggleBgmPlayback,
  toggleVideoStageVisibility,
  setVideoStageVisible,
  openWorshipReserveForm,
  handleWorshipReserveSubmit: e => handleWorshipReserveSubmit(e, showToast),
  handleTalentSubmit: e => handleTalentSubmit(e, showToast),
  handlePrayerSubmit: e => handlePrayerSubmit(e, showToast),
  openServiceById,
  closeServiceModal,
  openIdPasswordModal,
  handlePublicIdResetSubmit: e => handlePublicIdResetSubmit(e, showToast),
  triggerInstallShortcut,
  openRoleDemoModal,
  changePreviewRole,
  handleAuthClick,
  handleExtendSession,
  handleAttendanceSubmit,
  filterAttendanceRecords,
  resetAttendanceSearch,
  stepGallerySlide: d => {
    if (videoStageVisible) setVideoStageVisible(false);
    smoothVerticalSlider.step(d);
  },
  setGalleryDirection: d => {
    if (videoStageVisible && d !== 0) setVideoStageVisible(false);
    smoothVerticalSlider.setDirection(d);
  },
  syncWorshipTypeByDate: dateStr => {
    const sel = document.getElementById('att-service-select');
    if (sel) sel.innerHTML = renderWorshipOptionsHtml(dateStr);
  },
  openDscAccountGuideModal,
  closeDscAccountGuideModal
});

function init() {
  initTheme();
  bindHeaderCollapseButton();
  mainChromeCollapsed = readMainChromeCollapsed();
  applyMainChromeCollapse();
  bgmEnabled = true;
  videoStageVisible = false;
  syncMediaStageAndButtonUI();
  allMenuExpanded = false;
  applyAllTabMode();
  smoothVerticalSlider.renderImmediate();
  smoothVerticalSlider.preloadNextItem();
  smoothVerticalSlider.startLoop();
  bindVerticalSwipe();
  restoreSavedSession();
  refreshAuthDependentViews();
  updateCountdown();
  setInterval(updateCountdown, 1000);
  loadHub();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();