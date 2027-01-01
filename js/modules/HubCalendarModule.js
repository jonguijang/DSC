// HubCalendarModule.js - Dasan Church Calendar & Weekly Duty View (split build)
import { callApi } from '../core/api.js';
import { escapeHtmlAttr } from './HubNoticesModule.js';
import { openWeeklyDutyAdminModal } from './HubDutyAdminModule.js';

export const DASAN_CALENDAR_ID = 'c_f495d64ea418bd98b7751aeb4e8748ae2c2da0f47dd3b630866f1043024426fe@group.calendar.google.com';
export const DASAN_CALENDAR_EMBED_URL = 'https://calendar.google.com/calendar/embed?src=c_f495d64ea418bd98b7751aeb4e8748ae2c2da0f47dd3b630866f1043024426fe%40group.calendar.google.com&ctz=Asia%2FSeoul';
export const DASAN_CALENDAR_PUBLIC_URL = 'https://calendar.google.com/calendar/u/0/r';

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

function parseDutyDateParts(input) {
  if (!input) return null;
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return { y: input.getFullYear(), m: input.getMonth() + 1, d: input.getDate() };
  }
  const str = String(input).trim();
  const ymd = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymd) {
    return { y: Number(ymd[1]), m: Number(ymd[2]), d: Number(ymd[3]) };
  }
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return null;
  return { y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate() };
}

function toDutyYmd(input) {
  const p = parseDutyDateParts(input);
  if (!p) return '';
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

function getDutySabbathDate(input = new Date()) {
  const p = parseDutyDateParts(input);
  if (!p) return null;
  const d = new Date(p.y, p.m - 1, p.d);
  d.setDate(d.getDate() + (6 - d.getDay())); // 일(0)~토/안식일(6) 기준 해당 주 안식일
  return d;
}

function formatDutySabbathLabel(input = new Date()) {
  const sat = getDutySabbathDate(input);
  if (!sat) return '';
  return `${sat.getFullYear()}년${sat.getMonth() + 1}월${sat.getDate()}일(안)`;
}

function toDutyYearWeek(input = new Date()) {
  const sat = getDutySabbathDate(input);
  if (!sat) return '';
  const utc = new Date(Date.UTC(sat.getFullYear(), sat.getMonth(), sat.getDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const isoYear = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${isoYear}${String(weekNo).padStart(2, '0')}주차`;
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

export function getDasanCalendarEventsList(hubCache) {
  const rawEvents = Array.isArray(hubCache?.events) && hubCache.events.length
    ? hubCache.events
    : [
        {
          title: '화요예배 (이금복/박순자/담임목사)',
          start: '2026-12-01T19:30:00+09:00',
          end: '2026-12-01T20:30:00+09:00',
          location: '다산교회 본당',
          description: ''
        },
        {
          title: '금요예배 (신승빈/장재인/새달기도회)',
          start: '2026-12-04T19:30:00+09:00',
          end: '2026-12-04T20:30:00+09:00',
          location: '다산교회 본당',
          description: ''
        },
        {
          title: '안식일예배 (유상필/정기원/담임목사)',
          start: '2026-12-05T11:00:00+09:00',
          end: '2026-12-05T12:00:00+09:00',
          location: '다산교회 본당',
          description: ''
        },
        {
          title: '27년도 예산안 조율',
          start: '2026-12-05T13:30:00+09:00',
          end: '2026-12-05T15:00:00+09:00',
          location: '3층어린이방',
          description: '담당: 예산위원회\n참석자:담임목사,재무,서기,수석장로,남여수석집사(6명)'
        }
      ];

  return rawEvents.map((ev, idx) => {
    const rawTitle = String(ev.title || ev.summary || '다산교회 일정').trim();
    const parsed = splitEventTitleAndNote(rawTitle);
    const startDt = ev.start ? new Date(ev.start) : null;
    const endDt = ev.end ? new Date(ev.end) : null;
    const isAllDay = Boolean(ev.allDay) || (typeof ev.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ev.start.trim()));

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

    return {
      index: idx,
      rawTitle,
      displayTitle: rawTitle,
      title: parsed.cleanTitle,
      note: parsed.titleNote,
      dateBadge: dateBadge || '일정',
      timeText,
      location: ev.location || '다산교회',
      description: noteText
    };
  });
}

export async function openDasanCalendarModal(state, initialEventIndex = null) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  if (state.currentIdToken) {
    try {
      const res = await callApi('getCalendarEvents', { days: 30, calendarId: DASAN_CALENDAR_ID });
      if (res && res.ok && Array.isArray(res.events)) {
        state.hubCache = state.hubCache || {};
        state.hubCache.events = res.events;
      }
    } catch (e) {}
  }

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const monthLabel = `${curYear}년 ${curMonth + 1}월`;

  const events = getDasanCalendarEventsList(state.hubCache);
  const currentMonthEvents = events.filter(ev => {
    const rawEv = Array.isArray(state.hubCache?.events) && state.hubCache.events[ev.index]
      ? state.hubCache.events[ev.index]
      : null;
    if (rawEv && rawEv.start) {
      const dt = new Date(rawEv.start);
      if (!isNaN(dt.getTime())) {
        return dt.getFullYear() === curYear && dt.getMonth() === curMonth;
      }
    }
    const mMatch = String(ev.dateBadge || '').match(/^(\d{1,2})\/(\d{1,2})/);
    if (mMatch) {
      return Number(mMatch[1]) === curMonth + 1;
    }
    return true;
  });
  const displayEvents = currentMonthEvents.length ? currentMonthEvents : events;

  const embedUrl = getDasanCalendarEmbedUrl(state.hubCache, 'MONTH');
  const openUrl = getDasanCalendarOpenUrl(state.hubCache);

  document.getElementById('modal-icon').textContent = '🗓️';
  document.getElementById('modal-title').textContent = '다산교회 통합 캘린더';
  document.getElementById('modal-subtitle').textContent = `${monthLabel} 당월 스케줄 · 일정 클릭 시 비고 보기`;

  const selectedEv = typeof initialEventIndex === 'number' && events[initialEventIndex]
    ? events[initialEventIndex]
    : null;

  body.innerHTML = `
    <div class="space-y-2.5 text-xs">
      <div class="p-2.5 rounded-xl bg-skyBg dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="font-bold text-sm text-navy dark:text-gold truncate">${escapeHtmlAttr(monthLabel)} 당월 스케줄</div>
          <div class="text-[11px] text-gray-500 dark:text-slate-400 truncate mt-0.5">당월 등록 일정 ${displayEvents.length}건</div>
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
        <div class="font-bold text-[11px] text-gray-500 dark:text-slate-400 px-0.5">${escapeHtmlAttr(monthLabel)} 당월 일정 목록 (클릭 시 비고 보기)</div>
        <div class="divide-y divide-gray-100 dark:divide-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 max-h-40 overflow-y-auto">
          ${displayEvents.map(ev => `
            <button type="button" onclick="openScheduleLeaders(${ev.index})"
              class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-skyBg/70 dark:hover:bg-slate-800 transition">
              <span class="font-bold text-navy dark:text-white truncate flex-1">${escapeHtmlAttr(ev.displayTitle)}</span>
              <span class="text-[10px] font-mono font-bold text-amber-700 dark:text-gold shrink-0">${escapeHtmlAttr(ev.dateBadge)} ${escapeHtmlAttr(ev.timeText)}</span>
            </button>`).join('')}
        </div>
      </div>
    </div>`;

  modal.classList.remove('hidden');
}

export async function openScheduleLeadersModal(state, eventIndex = 0) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  if (state.currentIdToken) {
    try {
      const res = await callApi('getCalendarEvents', { days: 30, calendarId: DASAN_CALENDAR_ID });
      if (res && res.ok && Array.isArray(res.events)) {
        state.hubCache = state.hubCache || {};
        state.hubCache.events = res.events;
      }
    } catch (e) {}
  }

  const events = getDasanCalendarEventsList(state.hubCache);
  const ev = events[eventIndex] || events[0] || {};

  document.getElementById('modal-icon').textContent = '📝';
  document.getElementById('modal-title').textContent = ev.displayTitle || '비고';
  document.getElementById('modal-subtitle').textContent = `${ev.dateBadge || ''} ${ev.timeText || ''}`.trim();

  body.innerHTML = `
    <div class="p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs leading-relaxed text-gray-800 dark:text-slate-100 whitespace-pre-line">${escapeHtmlAttr(ev.description)}</div>`;
  modal.classList.remove('hidden');
}

export function getWeeklySabbathDutyList(hubCache, refDate = new Date()) {
  const refYmd = toDutyYmd(refDate);
  const targetWeek = toDutyYearWeek(refDate);
  const targetSabbathDate = getDutySabbathDate(refDate);
  const targetSabbathYmd = toDutyYmd(targetSabbathDate);
  const fallbackLabel = formatDutySabbathLabel(targetSabbathDate || refDate);

  const rawRows = [
    ...(Array.isArray(hubCache?.weeklyDutyRows) ? hubCache.weeklyDutyRows : []),
    ...(Array.isArray(hubCache?.Weekly_Duties) ? hubCache.Weekly_Duties : [])
  ];

  // 오늘(refYmd) 이상인 가장 가까운 안식일 행 우선 선택 (일~안식일 기준 미래/돌아오는 안식일 표시)
  const normalizedRows = rawRows
    .map((r, idx) => ({
      row: r,
      idx,
      week: String(r['주차구분'] || '').trim(),
      sabbathYmd: toDutyYmd(getDutySabbathDate(r['안식일날짜'])),
      rawYmd: toDutyYmd(r['안식일날짜'])
    }))
    .filter(item => item.rawYmd || item.week);

  const upcomingRows = normalizedRows
    .filter(item => (item.rawYmd || item.sabbathYmd) >= refYmd)
    .sort((a, b) =>
      (a.rawYmd || a.sabbathYmd).localeCompare(b.rawYmd || b.sabbathYmd) || (b.idx - a.idx)
    );

  const matchedRow =
    upcomingRows[0]?.row ||
    [...normalizedRows].reverse().find(item => item.sabbathYmd === targetSabbathYmd)?.row ||
    [...normalizedRows].reverse().find(item => item.week === targetWeek)?.row ||
    [...normalizedRows].reverse().find(item => item.week === '이번주')?.row ||
    null;

  if (matchedRow) {
    const rowDate = matchedRow['안식일날짜'] || targetSabbathDate || refDate;
    const sabbathLabel = formatDutySabbathLabel(rowDate) || fallbackLabel;

    const sabbathSchool = [
      matchedRow['안교인도'] ? `인도:${matchedRow['안교인도']}` : '',
      matchedRow['안교기도'] ? `기도:${matchedRow['안교기도']}` : ''
    ].filter(Boolean).join(' / ');

    const serviceWorship = [
      matchedRow['대예배사회'] ? `사회:${matchedRow['대예배사회']}` : '',
      matchedRow['대표기도'] ? `기도:${matchedRow['대표기도']}` : ''
    ].filter(Boolean).join(' / ');

    const sermon = [
      matchedRow['설교자'] ? `말씀:${matchedRow['설교자']}` : '',
      matchedRow['설교특창'] ? `특창:${matchedRow['설교특창']}` : '',
      matchedRow['눈높이설교'] ? `눈높이:${matchedRow['눈높이설교']}` : ''
    ].filter(Boolean).join(' / ') || '미정';

    const officers = [
      matchedRow['시무장로'] ? `시무장로:${matchedRow['시무장로']}` : '',
      matchedRow['시무집사'] ? `시무집사:${matchedRow['시무집사']}` : ''
    ].filter(Boolean).join(' / ') || '미정';

    return {
      weekCode: String(matchedRow['주차구분'] || '').trim() || targetWeek,
      sabbathLabel,
      rawRow: matchedRow,
      items: [
        { roleTitle: '안교', assignee: sabbathSchool || serviceWorship || '미정' },
        { roleTitle: '설교', assignee: sermon },
        { roleTitle: '시무', assignee: officers },
        { roleTitle: '식사당번', assignee: matchedRow['식사당번'] || '미정' },
        { roleTitle: '설거지당번', assignee: matchedRow['설거지담당'] || '미정' },
        { roleTitle: '주차당번', assignee: matchedRow['주차담당'] || '미정' }
      ]
    };
  }

  return {
    weekCode: targetWeek,
    sabbathLabel: fallbackLabel,
    rawRow: null,
    items: [
      { roleTitle: '안교', assignee: '시트 데이터 대기중' },
      { roleTitle: '설교', assignee: '시트 데이터 대기중' },
      { roleTitle: '시무', assignee: '시트 데이터 대기중' },
      { roleTitle: '식사당번', assignee: '시트 데이터 대기중' },
      { roleTitle: '설거지당번', assignee: '시트 데이터 대기중' }
    ]
  };
}

export { openWeeklyDutyAdminModal };