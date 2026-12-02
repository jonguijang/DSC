import { ROLE_DEFS, ROLE_LEVEL } from './core/config.js';
import { state, initTheme, toggleTheme, renderWorshipOptionsHtml, getViewMode } from './core/state.js';
import { callApi, fetchPublicHubData } from './core/api.js';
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
  DASAN_CALENDAR_ID,
  DASAN_CALENDAR_EMBED_URL,
  smoothVerticalSlider,
  getUpcomingWorshipSlots,
  updateCountdown,
  bindVerticalSwipe,
  openNoticesModal,
  openDasanCalendarModal,
  openScheduleLeadersModal,
  openWeeklyDutyAdminModal,
  refreshScheduleInMyTab,
  renderHubThreeItemsView
} from './modules/HomeHubModule.js';
import {
  PORTAL_SERVICES,
  loadPortalProgramsMenu,
  getVisiblePortalServices,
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
import {
  BgmAdminModule,
  DEFAULT_BGM_TRACKS,
  extractYouTubeVideoId,
  sortTracksByPriorityAsc,
  loadLocalBgmState,
  saveLocalBgmState,
  fetchBgmTracksUnified
} from './modules/BgmAdminModule.js';

const QUICK_FAV_KEY = 'dsc_quick_favorites_v1';
const HUB_CACHE_KEY = 'dsc_public_hub_cache_v1';
const HUB_CACHE_TTL_MS = 10 * 60 * 1000;
const MAIN_CHROME_COLLAPSED_KEY = 'dsc_main_chrome_collapsed_v1';

let allMenuExpanded = false;
let myTabSubMode = 'favorites';
let mainChromeCollapsed = false;

let bgmTracks = [];
let activeBgmTrackId = '';
let bgmPlaying = false;
let videoStageVisible = false;

const GALLERY_MOTION_CYCLE = ['up', 'down', 'stop'];
let galleryMotionIndex = 0;

let deferredPrompt = null;
let lastCollapseTouchAt = 0;

function escapeAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function scrollMainToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
  const mainEl = document.querySelector('main');
  if (mainEl) mainEl.scrollTo({ top: 0, behavior: 'smooth' });
}

function showToast(msg) {
  const el = document.getElementById('portal-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__dscToast);
  window.__dscToast = setTimeout(() => el.classList.add('hidden'), 2500);
}

function isBgmAdminLv5() {
  return (ROLE_LEVEL[state.currentRole] || 1) >= 5;
}

function requireBgmAdminLv5(actionName = 'BGM 추가/수정/삭제') {
  if (isBgmAdminLv5()) return true;
  showToast(`🔒 ${actionName}는 Lv.5(관리자) 권한에서만 가능합니다.`);
  return false;
}

function getOrderedBgmTracks() {
  bgmTracks = sortTracksByPriorityAsc(bgmTracks);
  return bgmTracks;
}

function getActiveBgmTrack() {
  const ordered = getOrderedBgmTracks();
  return ordered.find(t => t.id === activeBgmTrackId) || ordered[0] || DEFAULT_BGM_TRACKS[0];
}

function mountMediaIframeForTrack(track, shouldAutoplay = true) {
  const wrap = document.getElementById('bgm-video-frame-wrap');
  if (!wrap || !track) return null;
  const vid = extractYouTubeVideoId(track.videoId);
  if (!vid) return null;

  let iframe = document.getElementById('dsc-continuous-media-iframe');
  const nextSrc = `https://www.youtube.com/embed/${vid}?autoplay=${shouldAutoplay ? 1 : 0}&loop=1&playlist=${vid}&playsinline=1&rel=0&enablejsapi=1`;

  if (!iframe) {
    iframe = document.createElement('iframe');
    iframe.id = 'dsc-continuous-media-iframe';
    iframe.title = track.title || '다산교회 음악 및 영상';
    iframe.className = 'w-full h-full border-0 block';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.src = nextSrc;
    wrap.appendChild(iframe);
  } else if (iframe.dataset.videoId !== vid) {
    iframe.src = nextSrc;
  }

  iframe.dataset.videoId = vid;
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
  const track = getActiveBgmTrack();
  const container = document.getElementById('bgm-media-container');
  const videoHeader = document.getElementById('bgm-video-header');
  const videoTitleLabel = document.getElementById('bgm-video-title-label');
  const videoLabel = document.getElementById('video-stage-toggle-label');
  const videoBtn = document.getElementById('video-stage-toggle-btn');
  const bgmIcon = document.getElementById('bgm-icon');
  const bgmLabel = document.getElementById('bgm-label');
  const bgmBtn = document.getElementById('bgm-toggle-btn');

  if (track) {
    mountMediaIframeForTrack(track, bgmPlaying || videoStageVisible);
  }

  if (container) {
    if (videoStageVisible) {
      container.className = 'absolute inset-0 z-30 bg-black flex flex-col overflow-hidden';
    } else {
      container.className = 'fixed -left-[9999px] top-0 w-64 h-36 bg-black z-30';
    }
  }

  if (videoTitleLabel && track) {
    videoTitleLabel.textContent = `▶ ${track.title} (순서 ${track.order})`;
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

  if (bgmIcon) bgmIcon.textContent = '♪';
  if (bgmLabel) bgmLabel.textContent = bgmPlaying ? 'BGM 재생중' : 'BGM 재생';
  if (bgmBtn) {
    bgmBtn.classList.toggle('bg-navy', bgmPlaying);
    bgmBtn.classList.toggle('text-white', bgmPlaying);
    bgmBtn.classList.toggle('dark:bg-gold', bgmPlaying);
    bgmBtn.classList.toggle('dark:text-navyDark', bgmPlaying);
  }
}

function syncBgmPlaylistFromManager(nextTracks, nextSelectedId = '') {
  const ordered = sortTracksByPriorityAsc(
    Array.isArray(nextTracks) && nextTracks.length ? nextTracks : DEFAULT_BGM_TRACKS
  );
  const hasSelected = ordered.some(t => t.id === nextSelectedId);
  const currentValid = ordered.some(t => t.id === activeBgmTrackId);

  bgmTracks = ordered;
  if (hasSelected) {
    activeBgmTrackId = nextSelectedId;
  } else if (!currentValid) {
    activeBgmTrackId = ordered[0] ? ordered[0].id : '';
  }

  saveLocalBgmState(bgmTracks, activeBgmTrackId);
  const activeTrack = getActiveBgmTrack();
  if (activeTrack) {
    mountMediaIframeForTrack(activeTrack, bgmPlaying || videoStageVisible);
  }
  syncMediaStageAndButtonUI();
}

async function openBgmManagerPage() {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  document.getElementById('modal-icon').textContent = '🎵';
  document.getElementById('modal-title').textContent = 'BGM 관리 페이지';
  document.getElementById('modal-subtitle').textContent = '통합DB(BGM_Tracks) · 추가/삭제는 Lv.5 관리자 전용';
  body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500">⏳ BGM 목록을 불러오는 중...</div>`;
  modal.classList.remove('hidden');

  const synced = await fetchBgmTracksUnified();
  syncBgmPlaylistFromManager(synced.tracks, synced.selectedId);

  const mod = new BgmAdminModule({ viewMode: getViewMode() });
  body.innerHTML = await mod.renderHtml();
  if (typeof mod.bindEvents === 'function') {
    mod.bindEvents(body);
  }
}

function toggleBgmPlayback() {
  const track = getActiveBgmTrack();
  mountMediaIframeForTrack(track, true);

  if (!bgmPlaying) {
    bgmPlaying = true;
    sendYouTubeCommand('playVideo');
    syncMediaStageAndButtonUI();
    showToast(`♪ '${track ? track.title : 'BGM'}' 재생을 시작합니다.`);
  } else {
    bgmPlaying = false;
    sendYouTubeCommand('pauseVideo');
    syncMediaStageAndButtonUI();
    showToast('BGM을 일시정지했습니다.');
  }
}

async function playNextBgmTrack() {
  const ordered = getOrderedBgmTracks();
  if (!ordered.length) return;

  const currentIdx = ordered.findIndex(t => t.id === activeBgmTrackId);
  const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % ordered.length : 0;
  const nextTrack = ordered[nextIdx];
  const wrappedAround = currentIdx >= 0 && nextIdx === 0;

  activeBgmTrackId = nextTrack.id;
  bgmPlaying = true;
  saveLocalBgmState(ordered, activeBgmTrackId);
  mountMediaIframeForTrack(nextTrack, true);
  sendYouTubeCommand('playVideo');
  syncMediaStageAndButtonUI();

  const modalVisible = !document.getElementById('service-modal')?.classList.contains('hidden');
  if (modalVisible) {
    await openBgmManagerPage();
  }

  showToast(
    wrappedAround
      ? `↻ 첫 곡(순서 ${nextTrack.order})으로 순환 재생: '${nextTrack.title}'`
      : `▶ 다음 곡(순서 ${nextTrack.order}): '${nextTrack.title}'`
  );
}

function setVideoStageVisible(visible) {
  videoStageVisible = Boolean(visible);
  const track = getActiveBgmTrack();
  mountMediaIframeForTrack(track, true);
  if (videoStageVisible) {
    bgmPlaying = true;
    sendYouTubeCommand('playVideo');
  }
  syncMediaStageAndButtonUI();
}

function toggleVideoStageVisibility() {
  setVideoStageVisible(!videoStageVisible);
  showToast(
    videoStageVisible
      ? '보이기: 유튜브 영상 화면이 표시됩니다.'
      : '숨기기: 사진 화면으로 전환합니다 (재생 위치 유지).'
  );
}

function syncGalleryMotionCycleUI() {
  const mode = GALLERY_MOTION_CYCLE[galleryMotionIndex % GALLERY_MOTION_CYCLE.length];
  const labelEl = document.getElementById('gallery-motion-cycle-label');
  const iconEl = document.getElementById('gallery-motion-cycle-icon');

  const meta = {
    up: { icon: '▲', text: '위로', dir: -1 },
    down: { icon: '▼', text: '아래로', dir: 1 },
    stop: { icon: '❚❚', text: '정지', dir: 0 }
  }[mode] || { icon: '▲', text: '위로', dir: -1 };

  if (iconEl) iconEl.textContent = meta.icon;
  if (labelEl) labelEl.textContent = meta.text;
  return meta;
}

function cycleGalleryMotionMode() {
  if (videoStageVisible) setVideoStageVisible(false);
  galleryMotionIndex = (galleryMotionIndex + 1) % GALLERY_MOTION_CYCLE.length;
  const meta = syncGalleryMotionCycleUI();
  smoothVerticalSlider.setDirection(meta.dir);
  showToast(`사진 슬라이드: ${meta.text}`);
}

async function initBgmTracksFromUnified() {
  const localInit = loadLocalBgmState();
  bgmTracks = sortTracksByPriorityAsc(localInit.tracks);
  activeBgmTrackId = localInit.selectedId || (bgmTracks[0] ? bgmTracks[0].id : '');
  syncMediaStageAndButtonUI();

  const synced = await fetchBgmTracksUnified();
  syncBgmPlaylistFromManager(synced.tracks, synced.selectedId);
}

async function handleAddBgmTrackSubmit(e) {
  e.preventDefault();
  if (!requireBgmAdminLv5('BGM 곡 추가')) return;

  const titleInput = document.getElementById('bgm-new-title');
  const urlInput = document.getElementById('bgm-new-url');
  const orderInput = document.getElementById('bgm-new-order');
  const titleVal = (titleInput ? titleInput.value : '').trim();
  const vid = extractYouTubeVideoId(urlInput ? urlInput.value : '');
  const orderVal = Number(orderInput ? orderInput.value : bgmTracks.length + 1) || (bgmTracks.length + 1);

  if (!vid) {
    showToast('올바른 유튜브 주소 또는 11자리 영상 ID를 입력해 주세요.');
    return;
  }

  const trackId = 'BGM-' + Date.now();
  const finalTitle = titleVal || `유튜브 BGM (${vid})`;
  const newTrack = { id: trackId, title: finalTitle, videoId: vid, active: 'Y', order: orderVal };

  if (state.currentIdToken) {
    const res = await callApi('insertRow', {
      sheetName: 'BGM_Tracks',
      record: {
        Track_ID: trackId,
        '곡제목': finalTitle,
        'YouTube_URL_또는_ID': vid,
        '노출여부': 'Y',
        '정렬순서': orderVal,
        '등록자': state.currentUserProfile?.name || state.currentUserProfile?.userId || 'ADMIN'
      }
    });
    if (!res || !res.ok) {
      alert('BGM_Tracks 저장 오류: ' + ((res && res.error) || '시트 권한을 확인해 주세요.'));
      return;
    }
  }

  const updated = sortTracksByPriorityAsc([...bgmTracks, newTrack]);
  activeBgmTrackId = newTrack.id;
  bgmPlaying = true;
  syncBgmPlaylistFromManager(updated, newTrack.id);
  await openBgmManagerPage();
  showToast(`♪ '${newTrack.title}' (순서 ${orderVal}) 곡을 추가했습니다.`);
}

async function updateBgmTrackOrder(trackId, nextOrderRaw) {
  if (!requireBgmAdminLv5('BGM 순서 변경')) {
    await openBgmManagerPage();
    return;
  }

  const nextOrder = Math.max(1, Number(nextOrderRaw) || 1);
  const target = bgmTracks.find(t => t.id === trackId);
  if (!target) return;

  if (state.currentIdToken) {
    const res = await callApi('updateRow', {
      sheetName: 'BGM_Tracks',
      keyField: 'Track_ID',
      keyValue: target.id,
      updates: { '정렬순서': nextOrder }
    });
    if (!res || !res.ok) {
      alert('BGM_Tracks 순서 저장 오류: ' + ((res && res.error) || '시트 권한을 확인해 주세요.'));
      await openBgmManagerPage();
      return;
    }
  }

  target.order = nextOrder;
  syncBgmPlaylistFromManager(bgmTracks, activeBgmTrackId);
  await openBgmManagerPage();
  showToast(`'${target.title}' 순서를 ${nextOrder}로 변경했습니다.`);
}

async function selectAndPlayBgmTrack(trackId) {
  const found = bgmTracks.find(t => t.id === trackId);
  if (!found) return;
  activeBgmTrackId = found.id;
  bgmPlaying = true;
  syncBgmPlaylistFromManager(bgmTracks, found.id);
  await openBgmManagerPage();
  showToast(`♪ '${found.title}'을 재생합니다.`);
}

async function deleteBgmTrack(trackId) {
  if (!requireBgmAdminLv5('BGM 곡 삭제')) return;

  const currentList = getOrderedBgmTracks();
  if (currentList.length <= 1) {
    showToast(`현재 ${currentList.length}곡만 있어 삭제할 수 없습니다 (1곡 이상 필요).`);
    return;
  }

  const target = currentList.find(t => t.id === trackId);
  if (!target) {
    showToast('삭제할 곡을 찾지 못했습니다.');
    return;
  }

  if (state.currentIdToken) {
    const res = await callApi('deleteRow', {
      sheetName: 'BGM_Tracks',
      keyField: 'Track_ID',
      keyValue: target.id
    });
    if (!res || !res.ok) {
      alert('BGM_Tracks 삭제 오류: ' + ((res && res.error) || '시트 권한 또는 키 값을 확인해 주세요.'));
      return;
    }
  }

  const remaining = sortTracksByPriorityAsc(currentList.filter(t => t.id !== trackId));
  const nextSelectedId = activeBgmTrackId === trackId ? remaining[0].id : activeBgmTrackId;
  syncBgmPlaylistFromManager(remaining, nextSelectedId);
  await openBgmManagerPage();
  showToast(`'${target.title}'을 삭제했습니다.`);
}

async function resetDefaultBgmTracks() {
  if (!requireBgmAdminLv5('기본목록 복원')) return;
  const defaults = DEFAULT_BGM_TRACKS.map(t => ({ ...t }));
  syncBgmPlaylistFromManager(defaults, defaults[0].id);
  await openBgmManagerPage();
  showToast('기본 BGM 목록으로 복원했습니다.');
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
  return PORTAL_SERVICES.filter(s => s.active).slice(0, 6).map(s => s.id);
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

async function renderAllBusinessMenu(forceReload = false) {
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

function applyAllTabMode() {
  const galleryPanel = document.getElementById('home-gallery-panel');
  const menuPanel = document.getElementById('all-business-menu');
  if (galleryPanel) galleryPanel.classList.toggle('hidden', allMenuExpanded);
  if (menuPanel) menuPanel.classList.toggle('hidden', !allMenuExpanded);
  if (allMenuExpanded) renderAllBusinessMenu(false);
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
  scrollMainToTop();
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
  scrollMainToTop();
}

function renderWorshipTab() {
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

function setMyTabSubMode(mode) {
  myTabSubMode = mode === 'hub3' ? 'hub3' : 'favorites';
  state.currentTab = 'my';
  renderMyTab();
}

function focusHub3Section(sec) {
  if (sec === 'notice') { openNoticesModal(state); return; }
  if (sec === 'duty') { openServiceById('PGM_WEEKLY_DUTY'); return; }
  if (sec === 'schedule' || sec === 'calendar') { openDasanCalendarModal(state); }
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

function refreshAuthDependentViews() {
  syncSessionUI(performLogout);
  renderPersonalizedCard();
  renderAllBusinessMenu(true);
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

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
});

Object.assign(window, {
  toggleTheme,
  toggleMainChromeCollapse,
  switchBottomTab,
  toggleAllMenuExpanded,
  resetToHomeView,
  toggleQuickFavorite,
  setMyTabSubMode,
  focusHub3Section,
  toggleDasanCalendarViewMode: () => {
    window.__dscHubCalendarViewMode = window.__dscHubCalendarViewMode === 'embed' ? 'list' : 'embed';
    renderMyTab();
  },
  openDasanCalendarModal: idx => openDasanCalendarModal(state, idx),
  toggleHubNoticeDetail: id => {
    window.__dscHubExpandedNoticeId = window.__dscHubExpandedNoticeId === id ? '' : id;
    renderMyTab();
  },
  closeHubNoticeDetail: () => {
    window.__dscHubExpandedNoticeId = '';
    renderMyTab();
  },
  openNoticesModal: () => openNoticesModal(state),
  openScheduleLeaders: idx => openScheduleLeadersModal(state, idx),
  openWeeklyDutyAdmin: () => openWeeklyDutyAdminModal(state, () => {
    if (state.currentTab === 'my') renderMyTab();
  }, showToast),
  refreshScheduleInMyTab: () => refreshScheduleInMyTab(state, renderMyTab, showToast),
  toggleBgmPlayback,
  playNextBgmTrack,
  toggleVideoStageVisibility,
  setVideoStageVisible,
  openBgmManagerModal: openBgmManagerPage,
  handleAddBgmTrackSubmit,
  updateBgmTrackOrder,
  selectAndPlayBgmTrack,
  deleteBgmTrack,
  resetDefaultBgmTracks,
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
  cycleGalleryMotionMode,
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

async function init() {
  initTheme();
  bindHeaderCollapseButton();
  mainChromeCollapsed = readMainChromeCollapsed();
  applyMainChromeCollapse();
  bgmPlaying = false;
  videoStageVisible = false;
  galleryMotionIndex = 0;
  syncGalleryMotionCycleUI();
  await initBgmTracksFromUnified();
  await loadPortalProgramsMenu();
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
