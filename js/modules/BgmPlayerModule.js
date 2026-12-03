import { ROLE_LEVEL } from '../core/config.js';
import { state, getViewMode } from '../core/state.js';
import { callApi } from '../core/api.js';
import { smoothVerticalSlider } from './HomeHubModule.js';
import {
  BgmAdminModule,
  DEFAULT_BGM_TRACKS,
  extractYouTubeVideoId,
  sortTracksByPriorityAsc,
  loadLocalBgmState,
  saveLocalBgmState,
  fetchBgmTracksUnified
} from './BgmAdminModule.js';

const GALLERY_MOTION_CYCLE = ['up', 'down', 'stop'];
const BGM_REPEAT_MODE_STORAGE_KEY = 'dsc_bgm_repeat_mode_v1'; // 'one' | 'all'

let bgmTracks = [];
let activeBgmTrackId = '';
let bgmPlaying = false;
let videoStageVisible = false;
let galleryMotionIndex = 0;
let bgmRepeatMode = 'all'; // 'one' (1: 현재 곡 반복) | 'all' (A: 다음 곡/전체 순환 재생)

let ytApiReady = false;
let ytApiLoading = false;
let ytPlayerInstance = null;
let ytPlayerVideoId = '';
let ytMessageListenerBound = false;
let trackEndMonitorHandle = null;
let lastHandledEndedVideoId = '';
let lastHandledEndedAt = 0;

let hooks = {
  showToast: null
};

export function configureBgmPlayer(nextHooks = {}) {
  hooks = { ...hooks, ...nextHooks };
}

function toast(msg) {
  hooks.showToast?.(msg);
}

function isBgmAdminLv5() {
  return (ROLE_LEVEL[state.currentRole] || 1) >= 5;
}

function requireBgmAdminLv5(actionName = 'BGM 추가/수정/삭제') {
  if (isBgmAdminLv5()) return true;
  toast(`🔒 ${actionName}는 Lv.5(관리자) 권한에서만 가능합니다.`);
  return false;
}

function loadSavedBgmRepeatMode() {
  try {
    const saved = localStorage.getItem(BGM_REPEAT_MODE_STORAGE_KEY);
    return saved === 'one' ? 'one' : 'all';
  } catch (e) {
    return 'all';
  }
}

function saveBgmRepeatMode(mode) {
  try {
    localStorage.setItem(BGM_REPEAT_MODE_STORAGE_KEY, mode === 'one' ? 'one' : 'all');
  } catch (e) {}
}

export function getBgmRepeatMode() {
  return bgmRepeatMode;
}

export function getOrderedBgmTracks() {
  bgmTracks = sortTracksByPriorityAsc(bgmTracks);
  return bgmTracks;
}

export function getActiveBgmTrack() {
  const ordered = getOrderedBgmTracks();
  return ordered.find(t => t.id === activeBgmTrackId) || ordered[0] || DEFAULT_BGM_TRACKS[0];
}

function ensureRepeatModeButton() {
  const bgmBtn = document.getElementById('bgm-toggle-btn');
  if (!bgmBtn || !bgmBtn.parentNode) return null;

  let modeBtn = document.getElementById('bgm-repeat-mode-btn');
  if (!modeBtn) {
    modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.id = 'bgm-repeat-mode-btn';
    modeBtn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      toggleBgmRepeatMode();
    });
    bgmBtn.parentNode.insertBefore(modeBtn, bgmBtn);
  } else if (modeBtn.nextElementSibling !== bgmBtn) {
    bgmBtn.parentNode.insertBefore(modeBtn, bgmBtn);
  }

  return modeBtn;
}

function syncRepeatModeButtonUI() {
  const modeBtn = ensureRepeatModeButton();
  if (!modeBtn) return;

  const isOne = bgmRepeatMode === 'one';
  modeBtn.textContent = isOne ? '1' : 'A';
  modeBtn.title = isOne
    ? '1: 현재 실행되는 곡 반복 재생 (클릭 시 전체 순환 A로 전환)'
    : 'A: 한 곡 끝나면 다음 곡 재생 · 끝까지 재생 후 첫 곡부터 재생 (클릭 시 1곡 반복으로 전환)';
  modeBtn.setAttribute('aria-label', modeBtn.title);
  modeBtn.setAttribute('aria-pressed', isOne ? 'true' : 'false');

  modeBtn.className = isOne
    ? 'w-7 h-7 sm:w-8 sm:h-8 rounded-full border-2 border-amber-500 dark:border-gold bg-amber-500 text-white dark:bg-gold dark:text-navyDark font-extrabold text-xs inline-flex items-center justify-center shrink-0 transition shadow-sm'
    : 'w-7 h-7 sm:w-8 sm:h-8 rounded-full border border-navy/40 dark:border-gold/60 bg-white dark:bg-slate-800 text-navy dark:text-gold font-extrabold text-xs inline-flex items-center justify-center shrink-0 transition hover:bg-skyBg dark:hover:bg-slate-700';
}

function buildEmbedUrl(vid, shouldAutoplay = true, mode = bgmRepeatMode) {
  const autoplayParam = shouldAutoplay ? 1 : 0;
  const loopParam = mode === 'one' ? `&loop=1&playlist=${encodeURIComponent(vid)}` : '&loop=0';
  const originParam =
    typeof window !== 'undefined' && window.location?.origin && window.location.origin.startsWith('http')
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';
  return `https://www.youtube.com/embed/${vid}?autoplay=${autoplayParam}${loopParam}&playsinline=1&rel=0&enablejsapi=1${originParam}`;
}

function notifyIframeListening() {
  const iframe = document.getElementById('dsc-continuous-media-iframe');
  if (!iframe || !iframe.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(JSON.stringify({
      event: 'listening',
      id: iframe.id || 'dsc-continuous-media-iframe',
      channel: 'widget'
    }), '*');
  } catch (e) {}
}

function handleTrackEnded(sourceVideoId = '') {
  if (!bgmPlaying) return;
  const currentTrack = getActiveBgmTrack();
  const vid = sourceVideoId || extractYouTubeVideoId(currentTrack?.videoId) || '';
  const now = Date.now();

  if (vid && vid === lastHandledEndedVideoId && now - lastHandledEndedAt < 2500) {
    return;
  }
  lastHandledEndedVideoId = vid;
  lastHandledEndedAt = now;

  if (bgmRepeatMode === 'one') {
    if (ytPlayerInstance && typeof ytPlayerInstance.seekTo === 'function') {
      try {
        ytPlayerInstance.seekTo(0, true);
        ytPlayerInstance.playVideo?.();
        return;
      } catch (e) {}
    }
    sendYouTubeCommand('seekTo', [0, true]);
    sendYouTubeCommand('playVideo');
    return;
  }

  playNextBgmTrack({ autoTriggered: true, keepOpenModal: true });
}

function ensureYouTubeIframeApiLoaded() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.YT && typeof window.YT.Player === 'function') {
    ytApiReady = true;
    return;
  }
  if (ytApiLoading) return;
  ytApiLoading = true;

  const prevReady = window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady = () => {
    ytApiReady = true;
    ytApiLoading = false;
    if (typeof prevReady === 'function') {
      try { prevReady(); } catch (e) {}
    }
    const track = getActiveBgmTrack();
    if (track) {
      mountMediaIframeForTrack(track, bgmPlaying || videoStageVisible);
    }
  };

  const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
  if (!existingScript) {
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    document.head.appendChild(script);
  }
}

function attachYtPlayer(iframe, vid, shouldAutoplay) {
  if (!iframe || !vid) return;
  ensureYouTubeIframeApiLoaded();

  if (!window.YT || typeof window.YT.Player !== 'function') {
    setTimeout(() => notifyIframeListening(), 300);
    setTimeout(() => notifyIframeListening(), 1200);
    return;
  }

  if (ytPlayerInstance && ytPlayerVideoId === vid) {
    return;
  }

  if (ytPlayerInstance && typeof ytPlayerInstance.destroy === 'function') {
    try { ytPlayerInstance.destroy(); } catch (e) {}
    ytPlayerInstance = null;
    ytPlayerVideoId = '';
  }

  try {
    ytPlayerVideoId = vid;
    ytPlayerInstance = new window.YT.Player(iframe, {
      events: {
        onReady: event => {
          notifyIframeListening();
          if (shouldAutoplay || bgmPlaying) {
            try { event.target.playVideo(); } catch (e) {}
          }
        },
        onStateChange: event => {
          if (event && event.data === 0) {
            handleTrackEnded(vid);
          } else if (event && event.data === 1) {
            bgmPlaying = true;
            syncMediaStageAndButtonUI();
          } else if (event && event.data === 2 && !videoStageVisible) {
            // 일시정지 상태 동기화
          }
        }
      }
    });
  } catch (e) {
    ytPlayerInstance = null;
    ytPlayerVideoId = '';
  }
}

function startTrackEndMonitor() {
  if (trackEndMonitorHandle) return;
  trackEndMonitorHandle = setInterval(() => {
    if (!bgmPlaying) return;
    notifyIframeListening();

    if (
      ytPlayerInstance &&
      typeof ytPlayerInstance.getPlayerState === 'function' &&
      typeof ytPlayerInstance.getCurrentTime === 'function' &&
      typeof ytPlayerInstance.getDuration === 'function'
    ) {
      try {
        const playerState = ytPlayerInstance.getPlayerState();
        if (playerState === 0) {
          handleTrackEnded(ytPlayerVideoId);
          return;
        }
        const duration = Number(ytPlayerInstance.getDuration() || 0);
        const current = Number(ytPlayerInstance.getCurrentTime() || 0);
        if (duration > 5 && current >= duration - 0.8 && playerState !== 1) {
          handleTrackEnded(ytPlayerVideoId);
        }
      } catch (e) {}
    }
  }, 1500);
}

export function mountMediaIframeForTrack(track, shouldAutoplay = true) {
  const wrap = document.getElementById('bgm-video-frame-wrap');
  if (!wrap || !track) return null;
  const vid = extractYouTubeVideoId(track.videoId);
  if (!vid) return null;

  let iframe = document.getElementById('dsc-continuous-media-iframe');
  const nextSrc = buildEmbedUrl(vid, shouldAutoplay, bgmRepeatMode);

  if (!iframe) {
    iframe = document.createElement('iframe');
    iframe.id = 'dsc-continuous-media-iframe';
    iframe.title = track.title || '다산교회 음악 및 영상';
    iframe.className = 'w-full h-full border-0 block';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.dataset.videoId = vid;
    iframe.dataset.repeatMode = bgmRepeatMode;
    iframe.addEventListener('load', () => {
      notifyIframeListening();
      attachYtPlayer(iframe, vid, shouldAutoplay || bgmPlaying);
    });
    iframe.src = nextSrc;
    wrap.appendChild(iframe);
  } else if (iframe.dataset.videoId !== vid || iframe.dataset.repeatMode !== bgmRepeatMode) {
    if (ytPlayerInstance && typeof ytPlayerInstance.destroy === 'function') {
      try { ytPlayerInstance.destroy(); } catch (e) {}
      ytPlayerInstance = null;
      ytPlayerVideoId = '';
    }
    lastHandledEndedVideoId = '';
    lastHandledEndedAt = 0;
    iframe.dataset.videoId = vid;
    iframe.dataset.repeatMode = bgmRepeatMode;
    iframe.src = nextSrc;
  }

  attachYtPlayer(iframe, vid, shouldAutoplay || bgmPlaying);
  return iframe;
}

export function sendYouTubeCommand(func, args = []) {
  const iframe = document.getElementById('dsc-continuous-media-iframe');
  if (!iframe || !iframe.contentWindow) return;
  try {
    notifyIframeListening();
    iframe.contentWindow.postMessage(JSON.stringify({
      event: 'command',
      func,
      args
    }), '*');
  } catch (e) {}
}

function bindYouTubePlayerEvents() {
  ensureYouTubeIframeApiLoaded();
  startTrackEndMonitor();

  if (ytMessageListenerBound || typeof window === 'undefined') return;
  ytMessageListenerBound = true;

  window.addEventListener('message', event => {
    if (!event || !event.data) return;
    let payload = event.data;
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch (e) {
        return;
      }
    }
    if (!payload || typeof payload !== 'object') return;

    const stateCode =
      payload.event === 'onStateChange'
        ? payload.info
        : (payload.info && typeof payload.info.playerState === 'number' ? payload.info.playerState : null);

    if (stateCode === 0 && bgmPlaying) {
      handleTrackEnded(ytPlayerVideoId);
    }
  });
}

export function syncMediaStageAndButtonUI() {
  bindYouTubePlayerEvents();
  syncRepeatModeButtonUI();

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

export function toggleBgmRepeatMode() {
  bgmRepeatMode = bgmRepeatMode === 'one' ? 'all' : 'one';
  saveBgmRepeatMode(bgmRepeatMode);

  const track = getActiveBgmTrack();
  const iframe = document.getElementById('dsc-continuous-media-iframe');
  if (iframe && track) {
    const vid = extractYouTubeVideoId(track.videoId);
    if (vid) {
      if (ytPlayerInstance && typeof ytPlayerInstance.destroy === 'function') {
        try { ytPlayerInstance.destroy(); } catch (e) {}
        ytPlayerInstance = null;
        ytPlayerVideoId = '';
      }
      iframe.dataset.videoId = vid;
      iframe.dataset.repeatMode = bgmRepeatMode;
      iframe.src = buildEmbedUrl(vid, bgmPlaying || videoStageVisible, bgmRepeatMode);
    }
  }

  syncMediaStageAndButtonUI();

  if (bgmRepeatMode === 'one') {
    toast(`🔂 [1] 현재 곡('${track ? track.title : 'BGM'}') 반복 재생으로 전환했습니다.`);
  } else {
    toast('🔁 [A] 한 곡 끝나면 다음 곡 재생 · 끝까지 재생 후 첫 곡부터 재생으로 전환했습니다.');
  }
}

export function syncBgmPlaylistFromManager(nextTracks, nextSelectedId = '') {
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

export async function openBgmManagerPage() {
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

export function toggleBgmPlayback() {
  const track = getActiveBgmTrack();
  mountMediaIframeForTrack(track, true);

  if (!bgmPlaying) {
    bgmPlaying = true;
    lastHandledEndedVideoId = '';
    lastHandledEndedAt = 0;
    if (ytPlayerInstance && typeof ytPlayerInstance.playVideo === 'function') {
      try { ytPlayerInstance.playVideo(); } catch (e) {}
    }
    sendYouTubeCommand('playVideo');
    syncMediaStageAndButtonUI();
    toast(`♪ '${track ? track.title : 'BGM'}' 재생을 시작합니다.`);
  } else {
    bgmPlaying = false;
    if (ytPlayerInstance && typeof ytPlayerInstance.pauseVideo === 'function') {
      try { ytPlayerInstance.pauseVideo(); } catch (e) {}
    }
    sendYouTubeCommand('pauseVideo');
    syncMediaStageAndButtonUI();
    toast('BGM을 일시정지했습니다.');
  }
}

export async function playNextBgmTrack(options = {}) {
  const ordered = getOrderedBgmTracks();
  if (!ordered.length) return;

  if (options.autoTriggered && bgmRepeatMode === 'one') {
    const currentTrack = getActiveBgmTrack();
    bgmPlaying = true;
    mountMediaIframeForTrack(currentTrack, true);
    sendYouTubeCommand('seekTo', [0, true]);
    sendYouTubeCommand('playVideo');
    syncMediaStageAndButtonUI();
    return;
  }

  const currentIdx = ordered.findIndex(t => t.id === activeBgmTrackId);
  const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % ordered.length : 0;
  const nextTrack = ordered[nextIdx];
  const wrappedAround = currentIdx >= 0 && nextIdx === 0;

  activeBgmTrackId = nextTrack.id;
  bgmPlaying = true;
  lastHandledEndedVideoId = '';
  lastHandledEndedAt = 0;
  saveLocalBgmState(ordered, activeBgmTrackId);
  mountMediaIframeForTrack(nextTrack, true);

  if (ytPlayerInstance && typeof ytPlayerInstance.playVideo === 'function') {
    try { ytPlayerInstance.playVideo(); } catch (e) {}
  }
  sendYouTubeCommand('playVideo');
  syncMediaStageAndButtonUI();

  const modalVisible = !document.getElementById('service-modal')?.classList.contains('hidden');
  if (modalVisible && !options.keepOpenModal) {
    await openBgmManagerPage();
  }

  toast(
    wrappedAround
      ? `↻ 첫 곡(순서 ${nextTrack.order})부터 다시 재생: '${nextTrack.title}'`
      : `▶ 다음 곡(순서 ${nextTrack.order}): '${nextTrack.title}'`
  );
}

export function isVideoStageVisible() {
  return videoStageVisible;
}

export function hideVideoStageIfOpen() {
  if (videoStageVisible) {
    videoStageVisible = false;
    syncMediaStageAndButtonUI();
  }
}

export function setVideoStageVisible(visible) {
  videoStageVisible = Boolean(visible);
  const track = getActiveBgmTrack();
  mountMediaIframeForTrack(track, true);
  if (videoStageVisible) {
    bgmPlaying = true;
    if (ytPlayerInstance && typeof ytPlayerInstance.playVideo === 'function') {
      try { ytPlayerInstance.playVideo(); } catch (e) {}
    }
    sendYouTubeCommand('playVideo');
  }
  syncMediaStageAndButtonUI();
}

export function toggleVideoStageVisibility() {
  setVideoStageVisible(!videoStageVisible);
  toast(
    videoStageVisible
      ? '보이기: 유튜브 영상 화면이 표시됩니다.'
      : '숨기기: 사진 화면으로 전환합니다 (재생 위치 유지).'
  );
}

export function syncGalleryMotionCycleUI() {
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

export function cycleGalleryMotionMode() {
  if (videoStageVisible) setVideoStageVisible(false);
  galleryMotionIndex = (galleryMotionIndex + 1) % GALLERY_MOTION_CYCLE.length;
  const meta = syncGalleryMotionCycleUI();
  smoothVerticalSlider.setDirection(meta.dir);
  toast(`사진 슬라이드: ${meta.text}`);
}

export async function initBgmTracksFromUnified() {
  bgmRepeatMode = loadSavedBgmRepeatMode();
  bgmPlaying = false;
  videoStageVisible = false;
  galleryMotionIndex = 0;
  syncGalleryMotionCycleUI();

  const localInit = loadLocalBgmState();
  bgmTracks = sortTracksByPriorityAsc(localInit.tracks);
  activeBgmTrackId = localInit.selectedId || (bgmTracks[0] ? bgmTracks[0].id : '');
  syncMediaStageAndButtonUI();

  const synced = await fetchBgmTracksUnified();
  syncBgmPlaylistFromManager(synced.tracks, synced.selectedId);
}

export async function handleAddBgmTrackSubmit(e) {
  e.preventDefault();
  if (!requireBgmAdminLv5('BGM 곡 추가')) return;

  const titleInput = document.getElementById('bgm-new-title');
  const urlInput = document.getElementById('bgm-new-url');
  const orderInput = document.getElementById('bgm-new-order');
  const titleVal = (titleInput ? titleInput.value : '').trim();
  const vid = extractYouTubeVideoId(urlInput ? urlInput.value : '');
  const orderVal = Number(orderInput ? orderInput.value : bgmTracks.length + 1) || (bgmTracks.length + 1);

  if (!vid) {
    toast('올바른 유튜브 주소 또는 11자리 영상 ID를 입력해 주세요.');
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
  toast(`♪ '${newTrack.title}' (순서 ${orderVal}) 곡을 추가했습니다.`);
}

export async function updateBgmTrackOrder(trackId, nextOrderRaw) {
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
  toast(`'${target.title}' 순서를 ${nextOrder}로 변경했습니다.`);
}

export async function selectAndPlayBgmTrack(trackId) {
  const found = bgmTracks.find(t => t.id === trackId);
  if (!found) return;
  activeBgmTrackId = found.id;
  bgmPlaying = true;
  syncBgmPlaylistFromManager(bgmTracks, found.id);
  await openBgmManagerPage();
  toast(`♪ '${found.title}'을 재생합니다.`);
}

export async function deleteBgmTrack(trackId) {
  if (!requireBgmAdminLv5('BGM 곡 삭제')) return;

  const currentList = getOrderedBgmTracks();
  if (currentList.length <= 1) {
    toast(`현재 ${currentList.length}곡만 있어 삭제할 수 없습니다 (1곡 이상 필요).`);
    return;
  }

  const target = currentList.find(t => t.id === trackId);
  if (!target) {
    toast('삭제할 곡을 찾지 못했습니다.');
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
  toast(`'${target.title}'을 삭제했습니다.`);
}

export async function resetDefaultBgmTracks() {
  if (!requireBgmAdminLv5('기본목록 복원')) return;
  const defaults = DEFAULT_BGM_TRACKS.map(t => ({ ...t }));
  syncBgmPlaylistFromManager(defaults, defaults[0].id);
  await openBgmManagerPage();
  toast('기본 BGM 목록으로 복원했습니다.');
}
