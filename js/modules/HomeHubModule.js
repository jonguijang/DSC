import { ROLE_LEVEL } from '../core/config.js';
import { callApi } from '../core/api.js';
import {
  escapeHtmlAttr,
  escapeHtmlText,
  parseNoticeDateRange,
  isNoticeActiveToday,
  getNoticesPreviewList,
  refreshSiteContentsNotices,
  openNoticesModal
} from './HubNoticesModule.js';
import {
  DASAN_CALENDAR_ID,
  DASAN_CALENDAR_EMBED_URL,
  DASAN_CALENDAR_PUBLIC_URL,
  DEFAULT_SLIDES,
  getDasanCalendarEmbedUrl,
  getDasanCalendarOpenUrl,
  getDasanCalendarEventsList,
  openDasanCalendarModal,
  openScheduleLeadersModal,
  getWeeklySabbathDutyList,
  openWeeklyDutyAdminModal
} from './HubCalendarModule.js';
import {
  smoothVerticalSlider,
  getUpcomingWorshipSlots,
  updateCountdown,
  bindVerticalSwipe
} from './HubSliderModule.js';

export {
  DASAN_CALENDAR_ID,
  DASAN_CALENDAR_EMBED_URL,
  DASAN_CALENDAR_PUBLIC_URL,
  DEFAULT_SLIDES,
  smoothVerticalSlider,
  getUpcomingWorshipSlots,
  updateCountdown,
  bindVerticalSwipe,
  parseNoticeDateRange,
  isNoticeActiveToday,
  getNoticesPreviewList,
  refreshSiteContentsNotices,
  getDasanCalendarEmbedUrl,
  getDasanCalendarOpenUrl,
  getDasanCalendarEventsList,
  openDasanCalendarModal,
  openNoticesModal,
  getWeeklySabbathDutyList,
  openScheduleLeadersModal,
  openWeeklyDutyAdminModal
};

export async function refreshWeeklyDutiesCache(state) {
  if (!state?.currentIdToken) return false;
  try {
    const res = await callApi('querySheet', { sheetName: 'Weekly_Duties' });
    if (res && res.ok && Array.isArray(res.rows)) {
      state.hubCache = state.hubCache || {};
      state.hubCache.weeklyDutyRows = res.rows;
      return true;
    }
  } catch (e) {}
  return false;
}

export async function refreshScheduleInMyTab(state, renderMyTab, showToast) {
  state.hubCache = state.hubCache || {};
  await refreshSiteContentsNotices(state);

  if (state.currentIdToken) {
    try {
      const [calRes, dutyRes] = await Promise.allSettled([
        callApi('getCalendarEvents', { days: 14, calendarId: DASAN_CALENDAR_ID }),
        callApi('querySheet', { sheetName: 'Weekly_Duties' })
      ]);
      if (calRes.status === 'fulfilled' && calRes.value?.ok && Array.isArray(calRes.value.events)) {
        state.hubCache.events = calRes.value.events;
      }
      if (dutyRes.status === 'fulfilled' && dutyRes.value?.ok && Array.isArray(dutyRes.value.rows)) {
        state.hubCache.weeklyDutyRows = dutyRes.value.rows;
      }
    } catch (e) {}
  }

  renderMyTab?.();
  if (showToast) showToast('📅 다산교회캘린더 및 공지·담당표를 갱신했습니다.');
}

function renderHubThreeItemsMarkup(state) {
  const notices = getNoticesPreviewList(state?.hubCache, 5);
  const calendarEvents = getDasanCalendarEventsList(state?.hubCache).slice(0, 4);
  const embedUrl = getDasanCalendarEmbedUrl(state?.hubCache, 'MONTH');
  const dutyData = getWeeklySabbathDutyList(state?.hubCache);
  const canManageDuty = (ROLE_LEVEL[state?.currentRole] || 1) >= 3;

  window.__dscHubExpandedNoticeId = window.__dscHubExpandedNoticeId || '';
  window.__dscHubCalendarViewMode = window.__dscHubCalendarViewMode || 'list';

  return `
    <div class="space-y-2">
      <div class="bg-white dark:bg-slate-900 rounded-xl px-3 py-1.5 shadow-sm border border-gray-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <h2 class="font-bold text-xs sm:text-sm text-navy dark:text-white shrink-0">📌 교회 주요 안내</h2>
          <span class="text-[10px] text-gray-500 dark:text-slate-400 truncate">즐겨찾기메뉴 재클릭 시 복귀</span>
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-xl p-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <button type="button" onclick="focusHub3Section('notice')" class="flex items-center gap-1.5 text-left min-w-0">
            <span class="text-sm">📢</span>
            <span class="font-bold text-xs sm:text-sm text-navy dark:text-gold truncate">공지사항</span>
            <span class="text-[10px] text-gray-500 dark:text-slate-400 truncate">제목 클릭 시 본문 보기</span>
          </button>
          <button type="button" onclick="focusHub3Section('notice')" class="text-[11px] font-bold text-navy dark:text-gold shrink-0">
            전체보기 →
          </button>
        </div>

        <div class="space-y-1">
          ${notices.length ? notices.map(n => {
            const isOpen = window.__dscHubExpandedNoticeId === n.id;
            const bodyText = escapeHtmlText(n.body);

            if (isOpen) {
              return `
                <div class="p-2.5 rounded-lg bg-skyBg/80 dark:bg-slate-800 border border-navy/30 dark:border-gold/40 space-y-1.5 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" onclick="toggleHubNoticeDetail('${escapeHtmlAttr(n.id)}')" class="font-bold text-navy dark:text-gold text-left">
                      ${escapeHtmlAttr(n.title)}
                    </button>
                    <button type="button" onclick="closeHubNoticeDetail()"
                      class="px-2 py-0.5 rounded bg-navy dark:bg-gold text-white dark:text-navyDark text-[10px] font-bold shrink-0">
                      닫기
                    </button>
                  </div>
                  <div class="text-[11px] leading-snug text-gray-700 dark:text-slate-200">${bodyText}</div>
                  ${n.linkUrl ? `
                    <div>
                      <a href="${escapeHtmlAttr(n.linkUrl)}" target="_blank" rel="noopener noreferrer"
                        class="text-[11px] font-bold text-navy dark:text-gold underline">
                        링크 열기 →
                      </a>
                    </div>` : ''}
                </div>`;
            }

            return `
              <button type="button" onclick="toggleHubNoticeDetail('${escapeHtmlAttr(n.id)}')"
                class="w-full px-2.5 py-1.5 rounded-lg bg-skyBg/60 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs text-left transition">
                <span class="font-bold text-navy dark:text-white truncate flex-1">${escapeHtmlAttr(n.title)}</span>
                <span class="text-[10px] text-gray-400 shrink-0">${escapeHtmlAttr(n.meta)}</span>
              </button>`;
          }).join('')
          : `<div class="px-2.5 py-2 rounded-lg bg-skyBg/40 dark:bg-slate-800/50 text-[11px] text-gray-500 dark:text-slate-400 text-center">
              현재 노출 중인 공지사항이 없습니다.
            </div>`}
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-xl p-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <button type="button" onclick="openDasanCalendarModal()" class="flex items-center gap-1.5 text-left min-w-0">
            <span class="text-sm">🗓️</span>
            <span class="font-bold text-xs sm:text-sm text-navy dark:text-gold truncate">다산교회캘린더</span>
            <span class="text-[10px] text-gray-500 dark:text-slate-400 truncate">항목 클릭 시 비고 보기</span>
          </button>
          <div class="flex items-center gap-2 shrink-0">
            <button type="button" onclick="toggleDasanCalendarViewMode()"
              class="text-[11px] font-bold text-navy dark:text-gold">
              ${window.__dscHubCalendarViewMode === 'embed' ? '목록보기' : '달력보기'}
            </button>
            <button type="button" onclick="refreshScheduleInMyTab()" class="text-[11px] font-bold text-navy dark:text-gold">
              ↻ 새로고침
            </button>
          </div>
        </div>

        ${window.__dscHubCalendarViewMode === 'embed' ? `
          <div class="rounded-lg overflow-hidden border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <iframe src="${escapeHtmlAttr(embedUrl)}" title="다산교회캘린더"
              class="w-full h-56 border-0 block" loading="lazy"></iframe>
          </div>` : `
          <div class="space-y-1">
            ${calendarEvents.map(ev => `
              <button type="button" onclick="openScheduleLeaders(${ev.index})"
                class="w-full px-2.5 py-1.5 rounded-lg bg-skyBg/60 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs text-left transition">
                <span class="font-bold text-navy dark:text-white truncate flex-1">${escapeHtmlAttr(ev.displayTitle)}</span>
                <span class="text-[10px] font-mono font-semibold text-amber-700 dark:text-gold shrink-0">${escapeHtmlAttr(ev.dateBadge)} ${escapeHtmlAttr(ev.timeText)}</span>
              </button>`).join('')}
          </div>`}
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-xl p-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-sm">📋</span>
            <span class="font-bold text-xs sm:text-sm text-navy dark:text-gold truncate">금주봉사담당자 : ${escapeHtmlAttr(dutyData.sabbathLabel)}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            ${canManageDuty ? `
              <button type="button" onclick="openWeeklyDutyAdmin()"
                class="px-2 py-0.5 rounded bg-navy dark:bg-gold text-white dark:text-navyDark text-[10px] font-bold">
                + 등록/관리
              </button>` : ''}
            <button type="button" onclick="focusHub3Section('duty')" class="text-[11px] font-bold text-navy dark:text-gold">
              담당표 →
            </button>
          </div>
        </div>
        <div class="space-y-1 text-xs">
          ${dutyData.items.map(item => `
            <div class="px-2.5 py-1 rounded-lg bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center gap-2">
              <span class="font-bold text-navy dark:text-gold shrink-0 text-[11px]">${escapeHtmlAttr(item.roleTitle)}</span>
              <span class="text-gray-700 dark:text-slate-200 truncate text-[11px]">${escapeHtmlAttr(item.assignee)}</span>
            </div>`).join('')}
        </div>
      </div>
    </div>`;
}

export function renderHubThreeItemsView(el, state) {
  if (!el) return;
  el.innerHTML = renderHubThreeItemsMarkup(state);

  const cache = state?.hubCache;
  const hasNoticeRows = Boolean(
    cache && (
      Array.isArray(cache.siteContents) ||
      Array.isArray(cache.Site_Contents) ||
      Array.isArray(cache.siteNotices) ||
      Array.isArray(cache.notices) ||
      Array.isArray(cache.announcements)
    )
  );
  const hasDutyRows = Boolean(
    cache && (
      (Array.isArray(cache.weeklyDutyRows) && cache.weeklyDutyRows.length) ||
      (Array.isArray(cache.Weekly_Duties) && cache.Weekly_Duties.length)
    )
  );

  const tasks = [];
  if (!hasNoticeRows) tasks.push(refreshSiteContentsNotices(state));
  if (!hasDutyRows && state?.currentIdToken) tasks.push(refreshWeeklyDutiesCache(state));

  if (tasks.length) {
    Promise.allSettled(tasks).then(results => {
      const anyUpdated = results.some(r => r.status === 'fulfilled' && r.value);
      if (anyUpdated && el.isConnected) {
        el.innerHTML = renderHubThreeItemsMarkup(state);
      }
    });
  }
}