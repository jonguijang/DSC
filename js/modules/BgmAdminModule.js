import { ROLE_LEVEL } from '../core/config.js';
import { state, getViewMode } from '../core/state.js';
import { callApi } from '../core/api.js';
import { BaseModule } from '../core/BaseModule.js';

const BGM_LOCAL_TRACKS_KEY = 'dsc_bgm_tracks_v1';
const BGM_LOCAL_SELECTED_KEY = 'dsc_bgm_selected_id_v1';

export const DEFAULT_BGM_TRACKS = [
  { id: 'BGM-1', title: '다산교회 앨범 배경음악', videoId: 'aWzWjHUfpvU', active: 'Y', order: 1 }
];

export function extractYouTubeVideoId(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
    /[?&]v=([a-zA-Z0-9_-]{11})/
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m && m[1]) return m[1];
  }
  return '';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function sortTracksByPriorityAsc(tracks = []) {
  return [...tracks].sort((a, b) => {
    const oa = Number(a.order ?? 999);
    const ob = Number(b.order ?? 999);
    if (oa !== ob) return oa - ob;
    return String(a.id).localeCompare(String(b.id));
  });
}

export function loadLocalBgmState() {
  let tracks = DEFAULT_BGM_TRACKS.map(t => ({ ...t }));
  try {
    const saved = JSON.parse(localStorage.getItem(BGM_LOCAL_TRACKS_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) {
      const valid = saved
        .map((t, idx) => {
          const vid = extractYouTubeVideoId(t.videoId || t.url || t['YouTube_URL_또는_ID'] || '');
          if (!vid) return null;
          return {
            id: String(t.id || t['Track_ID'] || `BGM-${idx + 1}`),
            title: String(t.title || t['곡제목'] || `유튜브 BGM (${vid})`).trim(),
            videoId: vid,
            active: String(t.active ?? t['노출여부'] ?? 'Y').trim().toUpperCase(),
            order: Number(t.order ?? t['정렬순서'] ?? idx + 1) || idx + 1
          };
        })
        .filter(Boolean);
      if (valid.length) tracks = valid;
    }
  } catch (e) {}

  let selectedId = '';
  try {
    selectedId = localStorage.getItem(BGM_LOCAL_SELECTED_KEY) || '';
  } catch (e) {}

  const sorted = sortTracksByPriorityAsc(tracks);
  const activeTrack = sorted.find(t => t.id === selectedId) || sorted[0];
  return {
    tracks: sorted,
    selectedId: activeTrack ? activeTrack.id : DEFAULT_BGM_TRACKS[0].id
  };
}

export function saveLocalBgmState(tracks, selectedId) {
  try {
    localStorage.setItem(BGM_LOCAL_TRACKS_KEY, JSON.stringify(sortTracksByPriorityAsc(tracks)));
    if (selectedId) localStorage.setItem(BGM_LOCAL_SELECTED_KEY, selectedId);
  } catch (e) {}
}

export async function fetchBgmTracksUnified() {
  const localState = loadLocalBgmState();
  if (!state.currentIdToken) {
    return {
      tracks: localState.tracks,
      selectedId: localState.selectedId,
      isLive: false,
      sourceLabel: '로컬/기본 목록 (로그인 시 BGM_Tracks 시트 연동)'
    };
  }

  try {
    const res = await callApi('querySheet', { sheetName: 'BGM_Tracks' });
    if (res && res.ok && Array.isArray(res.rows)) {
      const mapped = res.rows
        .map((r, idx) => {
          const rawVid = r['YouTube_URL_또는_ID'] || r['videoId'] || r['유튜브ID'] || r['URL'] || '';
          const vid = extractYouTubeVideoId(rawVid);
          if (!vid) return null;
          return {
            id: String(r['Track_ID'] || r['id'] || `BGM-${idx + 1}`).trim(),
            title: String(r['곡제목'] || r['title'] || `유튜브 BGM (${vid})`).trim(),
            videoId: vid,
            active: String(r['노출여부'] ?? 'Y').trim().toUpperCase(),
            order: Number(r['정렬순서'] ?? idx + 1) || idx + 1
          };
        })
        .filter(t => t && t.active !== 'N');

      const sorted = sortTracksByPriorityAsc(mapped);
      if (sorted.length) {
        const validSelected = sorted.some(t => t.id === localState.selectedId)
          ? localState.selectedId
          : sorted[0].id;
        saveLocalBgmState(sorted, validSelected);
        return {
          tracks: sorted,
          selectedId: validSelected,
          isLive: true,
          sourceLabel: '통합DB (BGM_Tracks 시트)'
        };
      }
    }
  } catch (err) {
    console.warn('BGM_Tracks 조회 폴백:', err);
  }

  return {
    tracks: localState.tracks,
    selectedId: localState.selectedId,
    isLive: false,
    sourceLabel: '로컬 캐시/기본 목록'
  };
}

function renderPriorityNumberOptions(selectedOrder, maxCount = 10) {
  const currentNum = Math.max(1, Number(selectedOrder) || 1);
  const limit = Math.max(10, maxCount, currentNum);
  const options = [];
  for (let i = 1; i <= limit; i++) {
    options.push(`<option value="${i}" ${currentNum === i ? 'selected' : ''}>${i}</option>`);
  }
  return options.join('');
}

export class BgmAdminModule extends BaseModule {
  constructor(opts = {}) {
    super({
      menuId: opts.menuId || 'BGM_ADMIN',
      title: opts.title || 'BGM 관리 (Lv.5)',
      minRole: opts.minRole ?? 1,
      viewMode: opts.viewMode || getViewMode(),
      container: opts.container || null
    });
  }

  async fetchData() {
    return await fetchBgmTracksUnified();
  }

  renderBody(data) {
    const userLv = ROLE_LEVEL[state.currentRole] || 1;
    const isAdminLv5 = userLv >= 5;
    const tracks = sortTracksByPriorityAsc(data.tracks || DEFAULT_BGM_TRACKS);
    const activeTrack = tracks.find(t => t.id === data.selectedId) || tracks[0];
    const nextOrderDefault = Math.min(10, tracks.length + 1);

    return `
      <div class="space-y-4 text-xs">
        <div class="p-3 rounded-xl bg-skyBg dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="text-[11px] text-gray-500 dark:text-slate-400">
              ${escapeHtml(data.sourceLabel)} · Lv.${userLv} (${escapeHtml(state.currentRole)})
            </div>
            <div class="font-bold text-sm text-navy dark:text-white break-words mt-0.5">
              현재 선택곡: ${escapeHtml(activeTrack ? activeTrack.title : '')}
            </div>
            <div class="text-[11px] text-gray-500 truncate">
              순환: 낮은 번호 → 높은 번호 → 처음 · ID: <span class="font-mono">${escapeHtml(activeTrack ? activeTrack.videoId : '')}</span>
            </div>
          </div>
          ${isAdminLv5 ? `
            <button type="button" onclick="resetDefaultBgmTracks()"
              class="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-[11px] font-bold text-gray-600 dark:text-slate-300 shrink-0">
              기본목록 복원
            </button>
          ` : `
            <span class="px-2.5 py-1 rounded-lg bg-amber-100/80 dark:bg-amber-900/30 text-amber-900 dark:text-gold text-[11px] font-bold shrink-0">
              🔒 Lv.5 전용
            </span>
          `}
        </div>

        ${isAdminLv5 ? `
          <form onsubmit="handleAddBgmTrackSubmit(event)" class="p-3 rounded-xl border border-gold/50 bg-amber-50/40 dark:bg-amber-950/15 space-y-2">
            <div class="font-bold text-xs text-navy dark:text-gold">👑 Lv.5 관리자 BGM 곡 추가</div>
            <input type="text" id="bgm-new-title" required placeholder="곡 제목 (예: 너는 내것이라)"
              class="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
            <div class="grid grid-cols-3 gap-2">
              <input type="text" id="bgm-new-url" required placeholder="유튜브 주소 또는 영상 ID"
                class="col-span-2 w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
              <div class="flex items-center gap-1">
                <span class="text-[11px] font-bold text-gray-500 dark:text-slate-400 shrink-0">순서</span>
                <select id="bgm-new-order" aria-label="우선순위 번호"
                  class="w-full px-2 py-2 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold">
                  ${renderPriorityNumberOptions(nextOrderDefault, tracks.length + 1)}
                </select>
              </div>
            </div>
            <button type="submit"
              class="w-full py-2 rounded-xl bg-navy hover:bg-navyDark dark:bg-gold dark:hover:bg-yellow-500 text-white dark:text-navyDark font-bold text-xs transition">
              BGM 목록에 추가 및 저장
            </button>
          </form>
        ` : ''}

        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-bold text-xs text-navy dark:text-white">🎵 등록된 BGM 목록 (${tracks.length}곡)</span>
            <button type="button" onclick="playNextBgmTrack()"
              class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-skyBg dark:bg-slate-800 text-navy dark:text-gold border border-gray-200 dark:border-slate-700">
              다음 곡 ▶
            </button>
          </div>
          <div class="space-y-1.5">
            ${tracks.map(t => {
              const isSelected = activeTrack && t.id === activeTrack.id;
              return `
                <div class="p-2.5 rounded-xl border space-y-2 ${isSelected
                  ? 'bg-amber-50/80 dark:bg-amber-900/20 border-gold'
                  : 'bg-skyBg/60 dark:bg-slate-800/70 border-gray-200 dark:border-slate-700'}">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0 flex-1">
                      <div class="font-bold text-[13px] text-navy dark:text-white break-words leading-snug">
                        ${isSelected ? '▶ ' : ''}${escapeHtml(t.title)}
                      </div>
                      <div class="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">
                        순서 ${t.order} · <span class="font-mono">${escapeHtml(t.videoId)}</span>
                      </div>
                    </div>
                  </div>
                  <div class="flex items-center justify-end gap-1.5">
                    ${isAdminLv5 ? `
                      <label class="inline-flex items-center gap-1 text-[11px] text-gray-500 dark:text-slate-400 mr-auto">
                        <span>순서</span>
                        <select aria-label="우선순위 숫자 선택" onchange="updateBgmTrackOrder('${escapeHtml(t.id)}', this.value)"
                          class="px-2 py-1 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-navy dark:text-white">
                          ${renderPriorityNumberOptions(t.order, tracks.length)}
                        </select>
                      </label>
                    ` : ''}
                    <button type="button" onclick="selectAndPlayBgmTrack('${escapeHtml(t.id)}')"
                      class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-navy dark:bg-gold text-white dark:text-navyDark shrink-0">
                      선택 재생
                    </button>
                    ${isAdminLv5 ? `
                      <button type="button" onclick="deleteBgmTrack('${escapeHtml(t.id)}')"
                        class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 border border-red-200 dark:border-red-800/50 shrink-0">
                        삭제
                      </button>
                    ` : ''}
                  </div>
                </div>`;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  renderDesktop(data) {
    return this.renderBody(data);
  }

  renderMobile(data) {
    return this.renderBody(data);
  }
}