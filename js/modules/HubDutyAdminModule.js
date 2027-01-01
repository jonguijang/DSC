import { ROLE_LEVEL } from '../core/config.js';
import { state, sanitizeMemberName } from '../core/state.js';
import { BaseModule } from '../core/BaseModule.js';

function parseDateParts(input) {
  if (!input) return null;
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return { y: input.getFullYear(), m: input.getMonth() + 1, d: input.getDate() };
  }
  const str = String(input).trim();
  const ymd = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymd) {
    return { y: Number(ymd[1]), m: Number(ymd[2]), d: Number(ymd[3]) };
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return { y: parsed.getFullYear(), m: parsed.getMonth() + 1, d: parsed.getDate() };
}

export function normalizeDateYmd(input) {
  const p = parseDateParts(input);
  if (!p) return '';
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/**
 * 기준일(또는 안식일날짜)이 속한 '일요일 ~ 안식일(토요일)' 구간의 안식일 날짜를 반환합니다.
 * 예: 2026-12-27 ~ 2027-01-02 -> 2027-01-02
 *     2027-01-03 ~ 2027-01-09 -> 2027-01-09
 */
export function getSabbathDateForWeek(input = new Date()) {
  const p = parseDateParts(input);
  if (!p) return null;
  const date = new Date(p.y, p.m - 1, p.d);
  const dow = date.getDay(); // 0=일, 1=월, ..., 6=토(안식일)
  const diffToSabbath = 6 - dow;
  date.setDate(date.getDate() + diffToSabbath);
  return date;
}

export function formatKoreanSabbathDate(input = new Date()) {
  const sabbath = getSabbathDateForWeek(input);
  if (!sabbath) return '';
  return `${sabbath.getFullYear()}년${sabbath.getMonth() + 1}월${sabbath.getDate()}일(안)`;
}

export function toYearWeekLabel(dateStr) {
  const sabbath = getSabbathDateForWeek(dateStr);
  if (!sabbath) return '';
  const utc = new Date(Date.UTC(sabbath.getFullYear(), sabbath.getMonth(), sabbath.getDate()));
  const day = utc.getUTCDay() || 7; // Mon=1 .. Sun=7
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const isoYear = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${isoYear}${String(weekNo).padStart(2, '0')}주차`;
}

export function getCurrentYearWeekLabel(now = new Date()) {
  return toYearWeekLabel(normalizeDateYmd(now));
}

export function pickCurrentWeekDutyRow(rows = [], now = new Date()) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const targetSabbathYmd = normalizeDateYmd(getSabbathDateForWeek(now));
  const targetWeek = getCurrentYearWeekLabel(now);

  const bySabbath = rows.find(
    r => normalizeDateYmd(getSabbathDateForWeek(r['안식일날짜'])) === targetSabbathYmd
  );
  if (bySabbath) return bySabbath;

  const byWeek = rows.find(r => String(r['주차구분'] || '').trim() === targetWeek);
  if (byWeek) return byWeek;

  return [...rows].sort((a, b) =>
    normalizeDateYmd(b['안식일날짜']).localeCompare(normalizeDateYmd(a['안식일날짜']))
  )[0] || null;
}

function normalizeDutyRowsFromSheet(sheetRows) {
  const out = [];
  for (const r of sheetRows) {
    const sabbathText = formatKoreanSabbathDate(r['안식일날짜'] || new Date());
    const week =
      String(r['주차구분'] || '').trim() ||
      toYearWeekLabel(r['안식일날짜']) ||
      getCurrentYearWeekLabel();
    const weekLabel = sabbathText ? `${week} · ${sabbathText}` : week;

    const worship = [
      r['대예배사회'] && `사회:${r['대예배사회']}`,
      r['대표기도'] && `기도:${r['대표기도']}`,
      r['설교자'] && `설교:${r['설교자']}`,
      r['설교특창'] && `특창:${r['설교특창']}`,
      r['눈높이설교'] && `눈높이:${r['눈높이설교']}`
    ].filter(Boolean).join(' / ');

    const officers = [
      r['시무장로'] && `장로:${r['시무장로']}`,
      r['시무집사'] && `집사:${r['시무집사']}`
    ].filter(Boolean).join(' / ');

    const service = [
      r['식사당번'] && `식사:${r['식사당번']}`,
      r['설거지담당'] && `설거지:${r['설거지담당']}`,
      r['주차담당'] && `주차:${r['주차담당']}`
    ].filter(Boolean).join(' / ');

    const sabbathSchool = [
      r['안교인도'] && `인도:${r['안교인도']}`,
      r['안교기도'] && `기도:${r['안교기도']}`
    ].filter(Boolean).join(' / ');

    if (worship) out.push({ week, sabbathText, period: weekLabel, role: '대예배 · 설교', member: worship });
    if (sabbathSchool) out.push({ week, sabbathText, period: weekLabel, role: '안식일학교', member: sabbathSchool });
    if (officers) out.push({ week, sabbathText, period: weekLabel, role: '시무장로 · 시무집사', member: officers });
    if (service) out.push({ week, sabbathText, period: weekLabel, role: '식사 · 설거지 · 주차', member: service });
  }
  return out;
}

export class WeeklyDutyModule extends BaseModule {
  constructor(opts = {}) {
    super({
      menuId: opts.menuId || 'WEEKLY_DUTY',
      title: opts.title || '년도주차별 담당표',
      minRole: opts.minRole ?? 2,
      viewMode: opts.viewMode,
      container: opts.container
    });
  }

  async fetchData() {
    const currentWeek = getCurrentYearWeekLabel();
    const currentSabbath = formatKoreanSabbathDate(new Date());
    const sheetRows = Array.isArray(state.hubCache?.weeklyDutyRows)
      ? state.hubCache.weeklyDutyRows
      : [];

    let rows = [];
    if (sheetRows.length) {
      rows = normalizeDutyRowsFromSheet(sheetRows);
    } else if (Array.isArray(state.hubCache?.duties) && state.hubCache.duties.length) {
      rows = state.hubCache.duties.map(r => {
        const week = String(r['주차구분'] || r.week || r.period || currentWeek).trim();
        return {
          week,
          sabbathText: currentSabbath,
          period: `${week} · ${currentSabbath}`,
          role: r.role || '담당 영역',
          member: r.member || ''
        };
      });
    } else {
      rows = [
        { week: currentWeek, sabbathText: currentSabbath, period: `${currentWeek} · ${currentSabbath}`, role: '대예배 · 설교', member: '안식일 순서자' },
        { week: currentWeek, sabbathText: currentSabbath, period: `${currentWeek} · ${currentSabbath}`, role: '시무장로 · 시무집사', member: '당번 장로·집사' },
        { week: currentWeek, sabbathText: currentSabbath, period: `${currentWeek} · ${currentSabbath}`, role: '식사 · 설거지 · 주차', member: '애찬·주차 봉사조' }
      ];
    }

    return rows.map(r => ({
      week: r.week || currentWeek,
      sabbathText: r.sabbathText || currentSabbath,
      period: r.period || `${r.week || currentWeek} · ${currentSabbath}`,
      role: r.role || '담당 영역',
      member: sanitizeMemberName(r.member)
    }));
  }

  renderBlocked() {
    const sabbathText = formatKoreanSabbathDate(new Date());
    return `
      <div class="flex items-center justify-between mb-3">
        <h2 class="font-bold text-base text-navy dark:text-white">📋 금주봉사담당자 : ${sabbathText}</h2>
        <span class="text-[11px] font-bold px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300">
          실명 보호 차단중
        </span>
      </div>
      <div class="p-4 rounded-xl bg-skyBg/70 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 space-y-2">
        <p class="text-xs sm:text-sm font-semibold text-navy dark:text-gold">
          외부인(비로그인) 접근 시 성도 실명 노출이 원천 차단됩니다.
        </p>
        <p class="text-xs text-gray-600 dark:text-slate-300">
          예배·시무·식사·설거지·주차 담당표 상세 열람은 다산교회 성도 계정 로그인 후 이용하실 수 있습니다.
        </p>
      </div>`;
  }

  renderDesktop(rows) {
    const sabbathText = formatKoreanSabbathDate(new Date());
    const hasVerifiedSession = Boolean(state.currentIdToken) && ROLE_LEVEL[state.currentRole] >= 2;
    return `
      <div class="flex items-center justify-between mb-3">
        <h2 class="font-bold text-base text-navy dark:text-white">📋 금주봉사담당자 : ${sabbathText} (PC_DETAIL)</h2>
        <span class="text-[11px] px-2 py-0.5 rounded ${hasVerifiedSession ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'} font-semibold">
          ${hasVerifiedSession ? '실명 열람 인증됨' : '미인증: 성명 마스킹 적용'}
        </span>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-xs border-collapse">
          <thead>
            <tr class="bg-skyBg dark:bg-slate-800 text-navy dark:text-slate-200 border-b border-gray-200 dark:border-slate-700">
              <th class="p-2.5 text-left font-bold">주차구분</th>
              <th class="p-2.5 text-left font-bold">담당 영역 (예배·안교·시무·식사·설거지·주차)</th>
              <th class="p-2.5 text-left font-bold">담당자</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr class="border-b border-gray-100 dark:border-slate-800 last:border-none">
                <td class="p-2.5 font-semibold text-navy dark:text-gold whitespace-nowrap">${r.period}</td>
                <td class="p-2.5 text-gray-700 dark:text-slate-300">${r.role}</td>
                <td class="p-2.5 font-medium text-gray-900 dark:text-slate-100">${r.member}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>`;
  }

  renderMobile(rows) {
    const currentWeek = getCurrentYearWeekLabel();
    const sabbathText = formatKoreanSabbathDate(new Date());
    const targetWeek = rows.some(r => r.week === currentWeek)
      ? currentWeek
      : (rows[0]?.week || currentWeek);
    const weekRows = rows.filter(r => r.week === targetWeek).slice(0, 4);

    return `
      <div class="flex items-center justify-between mb-3">
        <h2 class="font-bold text-sm text-navy dark:text-white">📋 금주봉사담당자 : ${sabbathText} (${targetWeek})</h2>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded bg-skyBg dark:bg-slate-800 text-navy dark:text-gold">간략뷰</span>
      </div>
      <div class="space-y-2">
        ${weekRows.map(r => `
          <div class="p-3 rounded-xl bg-skyBg/70 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <div class="text-xs font-bold text-navy dark:text-slate-100">${r.role}</div>
            <div class="text-xs text-gray-600 dark:text-slate-300 text-right">${r.member}</div>
          </div>
        `).join('')}
      </div>`;
  }
}