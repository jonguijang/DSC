// HubCalendarModule.js - Dasan Church Calendar & Weekly Duty View (split build)
import { callApi } from '../core/api.js';
import { escapeHtmlAttr } from './HubNoticesModule.js';
import { openWeeklyDutyAdminModal } from './HubDutyAdminModule.js';

export const DASAN_CALENDAR_ID = 'c_f495d64ea418bd98b7751aeb4e8748ae2c2da0f47dd3b630866f1043024426fe@group.calendar.google.com';
export const DASAN_CALENDAR_EMBED_URL = 'https://calendar.google.com/calendar/embed?src=c_f495d64ea418bd98b7751aeb4e8748ae2c2da0f47dd3b630866f1043024426fe%40group.calendar.google.com&ctz=Asia%2FSeoul';
export const DASAN_CALENDAR_PUBLIC_URL = 'https://calendar.google.com/calendar/u/0/r';

const CALENDAR_CACHE_STORAGE_KEY = 'dsc_public_calendar_events_v1';

function readCachedCalendarEvents_() {
  try {
    const raw = localStorage.getItem(CALENDAR_CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.events) ? parsed.events : [];
  } catch (e) {
    return [];
  }
}

function writeCachedCalendarEvents_(events) {
  try {
    if (!Array.isArray(events) || !events.length) return;
    localStorage.setItem(CALENDAR_CACHE_STORAGE_KEY, JSON.stringify({
      savedAt: Date.now(),
      events
    }));
  } catch (e) {}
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

export const DEFAULT_SLIDES = [
  { thumb: makeSlideSvg('다산교회 안식일예배', '매주 토요일 오전 10:00 · 본당', '#1a252f', '#2c3e50'), title: '안식일학교 및 대예배', sub: '매주 토요일 09:30 / 10:00 · 다산교회 본당' },
  { thumb: makeSlideSvg('화요 · 금요 저녁예배', '말씀과 중보기도로 세워가는 공동체', '#1d3557', '#1a252f'), title: '화요 · 금요 저녁예배', sub: '매주 화·금 저녁 19:30 · 함께 기도해요' },
  { thumb: makeSlideSvg('함께 섬기는 다산교회', '소그룹 · 패스파인더 · 어드벤처러', '#263849', '#141d26'), title: '다산교회 활동앨범', sub: '천천히 이어지는 상하 슬라이드' }
];

function splitEventTitleAndNote(rawTitle = '') {
  const txt = String(rawTitle || '').trim();
  const match = txt.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (!match) {
    return { cleanTitle: txt || '교회 일정', titleNote: '' };
  }
  return {
    cleanTitle: match[1].trim() || txt,
    titleNote: match[2].trim()
  };
}

function parseCalendarEventDate_(rawVal, isEnd = false) {
  if (!rawVal) return null;
  if (rawVal instanceof Date) {
    return isNaN(rawVal.getTime()) ? null : rawVal;
  }
  const txt = String(rawVal).trim();
  if (!txt) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(txt)) {
    const [y, m, d] = txt.split('-').map(Number);
    const dt = isEnd
      ? new Date(y, m - 1, d, 23, 59, 59, 999)
      : new Date(y, m - 1, d, 0, 0, 0, 0);
    return isNaN(dt.getTime()) ? null : dt;
  }

  const dt = new Date(txt);
  return isNaN(dt.getTime()) ? null : dt;
}

function toKstIso_(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:00+09:00`;
}

function buildUpcomingFallbackEvents_(refDate = new Date()) {
  const base = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 0, 0, 0, 0);
  const templates = [
    { day: 2, sh: 19, sm: 30, eh: 20, em: 30, title: '화요예배', location: '다산교회 본당', description: '매주 화요일 저녁 7시 30분 예배입니다.' },
    { day: 5, sh: 19, sm: 30, eh: 20, em: 30, title: '금요예배', location: '다산교회 본당', description: '매주 금요일 저녁 7시 30분 예배입니다.' },
    { day: 6, sh: 9, sm: 30, eh: 10, em: 50, title: '안식일학교', location: '다산교회 본당', description: '매주 안식일 오전 9시 30분 안식일학교입니다.' },
    { day: 6, sh: 11, sm: 0, eh: 12, em: 0, title: '안식일대예배', location: '다산교회 본당', description: '매주 안식일 오전 11시 대예배입니다.' }
  ];

  return templates
    .map(t => {
      const diff = (t.day - base.getDay() + 7) % 7;
      const start = new Date(base);
      start.setDate(base.getDate() + diff);
      start.setHours(t.sh, t.sm, 0, 0);
      const end = new Date(start);
      end.setHours(t.eh, t.em, 0, 0);
      return {
        title: t.title,
        start: toKstIso_(start),
        end: toKstIso_(end),
        location: t.location,
        description: t.description
      };
    })
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
}

export async function refreshDasanCalendarEvents(state, days = 30) {
  const safeState = state || {};
  safeState.hubCache = safeState.hubCache || {};

  // 1순위: 공개 허브 API에서 캘린더 일정 확인 (공지사항과 동일 패턴)
  try {
    const hubRes = await callApi('getPublicHubData', {});
    const pubEvents = Array.isArray(hubRes?.events)
      ? hubRes.events
      : (Array.isArray(hubRes?.calendarEvents) ? hubRes.calendarEvents : null);
    if (hubRes && hubRes.ok !== false && Array.isArray(pubEvents) && pubEvents.length) {
      safeState.hubCache.events = pubEvents;
      writeCachedCalendarEvents_(pubEvents);
      return true;
    }
  } catch (e) {}

  // 2순위: 전용 캘린더 API 호출 (토큰 있으면 함께 전달)
  try {
    const payload = { days, calendarId: DASAN_CALENDAR_ID };
    if (safeState.currentIdToken) {
      payload.idToken = safeState.currentIdToken;
    }
    const res = await callApi('getCalendarEvents', payload);
    if (res && res.ok !== false && Array.isArray(res.events) && res.events.length) {
      safeState.hubCache.events = res.events;
      writeCachedCalendarEvents_(res.events);
      return true;
    }
  } catch (e) {}

  return false;
}

export function getDasanCalendarEmbedUrl(hubCache, viewMode = 'MONTH') {
  const mode = String(viewMode || 'MONTH').toUpperCase();
  const raw = String(hubCache?.churchCalendarEmbedUrl || hubCache?.churchCalendarUrl || '').trim();
  let baseUrl = DASAN_CALENDAR_EMBED_URL;

  if (raw.includes('calendar.google.com/calendar/embed')) {
    baseUrl = raw;
  } else if (raw.includes('src=')) {
    const match = raw.match(/src=([^&]+)/);
    if (match && match[1]) {
      baseUrl = `https://calendar.google.com/calendar/embed?src=${match[1]}&ctz=Asia%2FSeoul`;
    }
  }

  try {
    const u = new URL(baseUrl);
    u.searchParams.set('mode', mode);
    if (!u.searchParams.get('ctz')) {
      u.searchParams.set('ctz', 'Asia/Seoul');
    }
    return u.toString();
  } catch (e) {
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}mode=${encodeURIComponent(mode)}`;
  }
}

export function getDasanCalendarOpenUrl(hubCache) {
  const raw = String(hubCache?.churchCalendarUrl || '').trim();
  if (raw && /^https?:\/\//i.test(raw)) return raw;
  return DASAN_CALENDAR_PUBLIC_URL;
}

export function getDasanCalendarEventsList(hubCache, refDate = new Date()) {
  const cachedEvents = readCachedCalendarEvents_();
  const rawEvents = Array.isArray(hubCache?.events) && hubCache.events.length
    ? hubCache.events
    : (cachedEvents.length ? cachedEvents : buildUpcomingFallbackEvents_(refDate));

  return rawEvents.map((ev, idx) => {
    const rawTitle = String(ev.title || ev.summary || '다산교회 일정').trim();
    const parsed = splitEventTitleAndNote(rawTitle);
    const isAllDay = Boolean(ev.allDay) || (typeof ev.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ev.start.trim()));
    const startDt = parseCalendarEventDate_(ev.start, false);
    const endDt = parseCalendarEventDate_(ev.end, isAllDay);

    let dateBadge = ev.scheduleMeta || '';
    let timeText = '';
    if (!dateBadge && startDt && !isNaN(startDt.getTime())) {
      const m = String(startDt.getMonth() + 1).padStart(2, '0');
      const d = String(startDt.getDate()).padStart(2, '0');
      const wk = ['일', '월', '화', '수', '목', '금', '토'][startDt.getDay()];
      dateBadge = `${m}/${d}(${wk})`;
      if (!isAllDay) {
        const sh = String(startDt.getHours()).padStart(2, '0');
        const sm = String(startDt.getMinutes()).padStart(2, '0');
        if (endDt && !isNaN(endDt.getTime())) {
          const eh = String(endDt.getHours()).padStart(2, '0');
          const em = String(endDt.getMinutes()).padStart(2, '0');
          timeText = `${sh}:${sm}~${eh}:${em}`;
        } else {
          timeText = `${sh}:${sm}`;
        }
      } else {
        timeText = '종일';
      }
    }

    const noteText = String(ev.description || '').trim();
    const startMs = startDt && !isNaN(startDt.getTime()) ? startDt.getTime() : null;
    const endMs = endDt && !isNaN(endDt.getTime()) ? endDt.getTime() : null;

    return {
      index: idx,
      rawTitle,
      displayTitle: rawTitle,
      title: parsed.cleanTitle,
      note: parsed.titleNote,
      dateBadge: dateBadge || '일정',
      timeText,
      location: ev.location || '다산교회',
      description: noteText,
      startMs,
      endMs
    };
  });
}

export function getUpcomingSortedCalendarEvents(hubCache, refDate = new Date()) {
  const events = getDasanCalendarEventsList(hubCache, refDate);
  const todayStartMs = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate(),
    0,
    0,
    0,
    0
  ).getTime();

  return events
    .filter(ev => {
      const compareMs = typeof ev.endMs === 'number'
        ? ev.endMs
        : (typeof ev.startMs === 'number' ? ev.startMs : null);
      return typeof compareMs !== 'number' || compareMs >= todayStartMs;
    })
    .sort((a, b) => {
      const aTime = typeof a.startMs === 'number' ? a.startMs : Number.MAX_SAFE_INTEGER;
      const bTime = typeof b.startMs === 'number' ? b.startMs : Number.MAX_SAFE_INTEGER;
      if (aTime !== bTime) return aTime - bTime;
      return a.index - b.index;
    });
}

export async function openDasanCalendarModal(state, initialEventIndex = null) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  await refreshDasanCalendarEvents(state, 30);

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const monthLabel = `${curYear}년 ${curMonth + 1}월`;

  const allEvents = getDasanCalendarEventsList(state.hubCache, now);
  const displayEvents = getUpcomingSortedCalendarEvents(state.hubCache, now);

  const embedUrl = getDasanCalendarEmbedUrl(state.hubCache, 'MONTH');
  const openUrl = getDasanCalendarOpenUrl(state.hubCache);

  document.getElementById('modal-icon').textContent = '🗓️';
  document.getElementById('modal-title').textContent = '다산교회 통합 캘린더';
  document.getElementById('modal-subtitle').textContent = `${monthLabel} 다가오는 일정 · 항목 클릭 시 비고 보기`;

  const selectedEv = typeof initialEventIndex === 'number' && allEvents[initialEventIndex]
    ? allEvents[initialEventIndex]
    : null;

  body.innerHTML = `
    <div class="space-y-2.5 text-xs">
      <div class="p-2.5 rounded-xl bg-skyBg dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="font-bold text-sm text-navy dark:text-gold truncate">${escapeHtmlAttr(monthLabel)} 스케줄</div>
          <div class="text-[11px] text-gray-500 dark:text-slate-400 truncate mt-0.5">오늘 이후 예정 일정 ${displayEvents.length}건</div>
        </div>
        <a href="${escapeHtmlAttr(openUrl)}" target="_blank" rel="noopener noreferrer"
          class="px-2.5 py-1.5 rounded-lg bg-navy dark:bg-gold text-white dark:text-navyDark text-[11px] font-bold shrink-0">
          구글 캘린더 열기 ↗
        </a>
      </div>

      ${selectedEv ? `
        <div class="p-3 rounded-xl border border-gold/60 bg-goldLight/35 dark:bg-slate-800/90">
          <div class="text-xs leading-relaxed text-gray-800 dark:text-slate-100 whitespace-pre-line">${escapeHtmlAttr(selectedEv.description)}</div>
        </div>` : ''}

      <div class="rounded-xl overflow-hidden border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        <iframe src="${escapeHtmlAttr(embedUrl)}" title="${escapeHtmlAttr(monthLabel)} 당월 캘린더"
          class="w-full h-[300px] sm:h-[340px] border-0 block" loading="lazy"></iframe>
      </div>

      <div class="space-y-1">
        <div class="font-bold text-[11px] text-gray-500 dark:text-slate-400 px-0.5">다가오는 일정 목록 (클릭 시 비고 보기)</div>
        <div class="divide-y divide-gray-100 dark:divide-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 max-h-40 overflow-y-auto">
          ${displayEvents.length ? displayEvents.map(ev => `
            <button type="button" onclick="openScheduleLeaders(${ev.index})"
              class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-skyBg/70 dark:hover:bg-slate-800 transition">
              <span class="font-bold text-navy dark:text-white truncate flex-1">${escapeHtmlAttr(ev.displayTitle)}</span>
              <span class="text-[10px] font-mono font-bold text-amber-700 dark:text-gold shrink-0">${escapeHtmlAttr(ev.dateBadge)} ${escapeHtmlAttr(ev.timeText)}</span>
            </button>`).join('')
          : `<div class="px-3 py-3 text-center text-[11px] text-gray-500 dark:text-slate-400">오늘 이후 예정된 일정이 없습니다.</div>`}
        </div>
      </div>
    </div>`;

  modal.classList.remove('hidden');
}

export async function openScheduleLeadersModal(state, eventIndex = 0) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  await refreshDasanCalendarEvents(state, 30);

  const events = getDasanCalendarEventsList(state.hubCache);
  const ev = events[eventIndex] || events[0] || {};

  document.getElementById('modal-icon').textContent = '📝';
  document.getElementById('modal-title').textContent = ev.displayTitle || '비고';
  document.getElementById('modal-subtitle').textContent = `${ev.dateBadge || ''} ${ev.timeText || ''}`.trim();

  body.innerHTML = `
    <div class="p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs leading-relaxed text-gray-800 dark:text-slate-100 whitespace-pre-line">${escapeHtmlAttr(ev.description || '등록된 비고가 없습니다.')}</div>`;
  modal.classList.remove('hidden');
}

export function getWeeklySabbathDutyList(hubCache, refDate = new Date()) {
  const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const diffToSat = 6 - d.getDay();
  const thisSat = new Date(d);
  thisSat.setDate(d.getDate() + diffToSat);
  const sabbathShort = `${thisSat.getMonth() + 1}/${thisSat.getDate()}(안)`;

  const rows = Array.isArray(hubCache?.weeklyDutyRows) ? hubCache.weeklyDutyRows : [];
  const thisWeekRow = rows.find(r => String(r['주차구분'] || '').trim() === '이번주') || rows[0];

  if (thisWeekRow) {
    const satDate = String(thisWeekRow['안식일날짜'] || '').trim();
    const label = satDate ? `${satDate.slice(5)}(안)` : sabbathShort;
    return {
      sabbathLabel: label,
      rawRow: thisWeekRow,
      items: [
        { roleTitle: '안교', assignee: `사회:${thisWeekRow['대예배사회'] || '미정'} / 기도:${thisWeekRow['대표기도'] || '미정'}` },
        { roleTitle: '설교', assignee: `말씀:${thisWeekRow['설교자'] || '미정'}` },
        { roleTitle: '시무', assignee: `시무장로:${thisWeekRow['시무장로'] || '미정'} / 시무집사:${thisWeekRow['시무집사'] || '미정'}` },
        { roleTitle: '식사당번', assignee: thisWeekRow['식사당번'] || '미정' },
        { roleTitle: '설거지당번', assignee: thisWeekRow['설거지담당'] || '미정' },
        { roleTitle: '주차당번', assignee: thisWeekRow['주차담당'] || '미정' }
      ]
    };
  }

  return {
    sabbathLabel: sabbathShort,
    rawRow: null,
    items: [
      { roleTitle: '안교', assignee: '인도:정미순 / 기도:서현미' },
      { roleTitle: '설교', assignee: '특창:서한민 / 눈높이:윤선근' },
      { roleTitle: '시무', assignee: '시무봉사:유상필 / 시무집사:이양순,황명순' },
      { roleTitle: '식사당번', assignee: '구은정,정미순' },
      { roleTitle: '설거지당번', assignee: '강희철,윤선근' }
    ]
  };
}

export { openWeeklyDutyAdminModal };