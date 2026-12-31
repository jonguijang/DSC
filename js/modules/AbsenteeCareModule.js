// AbsenteeCareModule.js - 선교회장·리더 결석생 돌봄 관리 모듈
import { ROLE_LEVEL } from '../core/config.js';
import { state, sanitizeMemberName, getViewMode } from '../core/state.js';
import { callApi } from '../core/api.js';
import { BaseModule } from '../core/BaseModule.js';
import { loadSmallGroupList, getSmallGroupListSync, renderSmallGroupSelectHtml } from './SmallGroupSelectModule.js';
import { normalizeDateYMD, getQuarterAndWeekLabel, formatSabbathShortLabel } from './SmallGroupWeeklyAttendanceModule.js';

const CARE_STATUS_OPTIONS = ['미확인', '연락완료', '방문예정', '출석전환', '완료'];
const CARE_CHANNEL_OPTIONS = [
  { key: 'contact', label: '연락', sheetCol: '연락', placeholder: '연락 내용 입력' },
  { key: 'visit', label: '방문', sheetCol: '방문', placeholder: '방문 내용 입력' },
  { key: 'memo', label: '메모', sheetCol: '메모', placeholder: '돌봄 메모 입력' }
];
const ABSENTEE_SHEET_NAME = 'Absentee_Care';
const ATTENDANCE_SHEET_NAME = 'Attendance_Log';

let isSavingAbsenteeCare = false;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getDefaultDateRange() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
  return {
    fromDate: `${y}-${m}-01`,
    toDate: `${y}-${m}-${String(lastDay).padStart(2, '0')}`
  };
}

function formatShortMonthDay(ymd) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalizeDateYMD(ymd));
  if (!match) return '';
  return `${Number(match[2])}/${Number(match[3])}`;
}

function formatWeekWithDateLabel(weekLabel, ymd) {
  const cleanWeek = String(weekLabel || '').trim();
  const md = formatShortMonthDay(ymd);
  if (cleanWeek && md) {
    if (cleanWeek.includes('(')) return cleanWeek;
    return `${cleanWeek}(${md})`;
  }
  return cleanWeek || (ymd ? formatSabbathShortLabel(ymd) : '-');
}

function normalizeGroupFilter(val) {
  const s = String(val || '').trim();
  if (!s || s === 'ALL' || s === '전체' || s === '전체반') return '';
  return s;
}

function normalizeCareStatus(rawStatus) {
  const s = String(rawStatus || '').trim();
  if (CARE_STATUS_OPTIONS.includes(s)) return s;
  return '미확인';
}

function extractCareFieldsFromRow(r = {}) {
  const contact = String(r['연락'] ?? r.contact ?? '').trim();
  const visit = String(r['방문'] ?? r.visit ?? '').trim();
  const memo = String(
    r['메모'] ??
    r['돌봄메모'] ??
    r['비고'] ??
    r.memo ??
    r.note ??
    ''
  ).trim();

  return { contact, visit, memo };
}

window._absenteeCareState = window._absenteeCareState || {
  groupFilter: '',
  careStatusFilter: 'ALL',
  weekFilter: '',
  fromDate: '',
  toDate: '',
  rows: [],
  filteredRows: [],
  selectedIds: [],
  isLive: false
};

function mapAbsenteeRows(rawRows = []) {
  const list = Array.isArray(rawRows) ? rawRows : [];
  return list
    .filter(r => r && typeof r === 'object')
    .map((r, idx) => {
      const ymd = normalizeDateYMD(r['예배일자'] || r['일자'] || r.date || '');
      const rawWeekLabel = String(r['기수주차'] || '').trim() || (ymd ? getQuarterAndWeekLabel(ymd) : '');
      const weekDateLabel = formatWeekWithDateLabel(rawWeekLabel, ymd);
      const groupName = String(r['소속반'] || r['소그룹반'] || r.groupName || '').trim() || '-';
      const member = sanitizeMemberName(r['성명'] || r['이름'] || r.member || '').trim() || '-';
      const userId = String(r['User_ID'] || r['userId'] || '').trim();
      const reason = String(r['결석사유'] || r['사유'] || r.reason || '').trim();
      const careStatus = normalizeCareStatus(r['돌봄상태'] || r['처리상태'] || r.careStatus || '미확인');
      const recorder = sanitizeMemberName(r['입력자'] || r.recorder || '').trim();
      const { contact, visit, memo } = extractCareFieldsFromRow(r);

      const rawId = String(r['Absent_ID'] || r['absentId'] || r['Record_ID'] || r['recordId'] || r['ID'] || '').trim();
      const keyField = r['Absent_ID'] !== undefined || r['absentId'] !== undefined
        ? 'Absent_ID'
        : (r['Record_ID'] !== undefined || r['recordId'] !== undefined ? 'Record_ID' : 'Absent_ID');

      return {
        idx,
        absentId: rawId || `ABS-ROW-${idx + 1}`,
        hasRealId: Boolean(rawId),
        keyField,
        rowNumber: Number(r._rowNumber || r.rowNumber || 0) || null,
        dateStr: ymd,
        dateLabel: ymd ? formatSabbathShortLabel(ymd) : '-',
        weekLabel: rawWeekLabel,
        weekDateLabel,
        groupName,
        userId,
        member,
        reason,
        careStatus,
        recorder,
        contact,
        visit,
        memo
      };
    });
}

function applyAbsenteeFilters(
  allRows,
  { groupFilter = '', careStatusFilter = 'ALL', weekFilter = '', fromDate = '', toDate = '' } = {}
) {
  const cleanGroup = normalizeGroupFilter(groupFilter);
  const cleanStatus = String(careStatusFilter || 'ALL').trim();
  const cleanWeek = String(weekFilter || '').trim().toLowerCase();
  const cleanFrom = normalizeDateYMD(fromDate);
  const cleanTo = normalizeDateYMD(toDate);

  return (Array.isArray(allRows) ? allRows : []).filter(row => {
    if (cleanGroup && row.groupName !== cleanGroup) return false;
    if (cleanStatus && cleanStatus !== 'ALL' && row.careStatus !== cleanStatus) return false;
    if (cleanFrom && row.dateStr && row.dateStr < cleanFrom) return false;
    if (cleanTo && row.dateStr && row.dateStr > cleanTo) return false;
    if (cleanWeek) {
      const hay = `${row.weekLabel} ${row.weekDateLabel} ${row.dateStr} ${row.dateLabel}`.toLowerCase();
      if (!hay.includes(cleanWeek)) return false;
    }
    return true;
  });
}

async function fetchAbsenteeCareData({ groupFilter, careStatusFilter, weekFilter, fromDate, toDate } = {}) {
  await loadSmallGroupList(true);

  const defaults = getDefaultDateRange();
  const userLv = ROLE_LEVEL[state?.currentRole] || 1;
  const profileGroup = normalizeGroupFilter(state?.currentUserProfile?.groupName || state?.currentUserProfile?.소속반 || '');
  const defaultGroup = userLv >= 3 ? '' : profileGroup;

  const nextGroupFilter = groupFilter !== undefined
    ? normalizeGroupFilter(groupFilter)
    : (window._absenteeCareState.groupFilter !== undefined ? window._absenteeCareState.groupFilter : defaultGroup);
  const nextStatusFilter = careStatusFilter !== undefined
    ? String(careStatusFilter || 'ALL')
    : (window._absenteeCareState.careStatusFilter || 'ALL');
  const nextWeekFilter = weekFilter !== undefined
    ? String(weekFilter || '')
    : (window._absenteeCareState.weekFilter || '');
  const nextFromDate = fromDate !== undefined
    ? normalizeDateYMD(fromDate)
    : (window._absenteeCareState.fromDate || defaults.fromDate);
  const nextToDate = toDate !== undefined
    ? normalizeDateYMD(toDate)
    : (window._absenteeCareState.toDate || defaults.toDate);

  const sampleRows = [
    {
      Absent_ID: 'ABS-179665100',
      '예배일자': '2026-12-26',
      '기수주차': '4기13주차',
      '소속반': '은혜반',
      User_ID: 'jju',
      '성명': '장종의',
      '결석사유': '지방출장중',
      '돌봄상태': '연락완료',
      '입력자': '장종의',
      '연락': '',
      '방문': '',
      '메모': ''
    }
  ];

  if (!state?.currentIdToken) {
    const mapped = mapAbsenteeRows(window._absenteeCareState.rawRows?.length ? window._absenteeCareState.rawRows : sampleRows);
    const filtered = applyAbsenteeFilters(mapped, {
      groupFilter: nextGroupFilter,
      careStatusFilter: nextStatusFilter,
      weekFilter: nextWeekFilter,
      fromDate: nextFromDate,
      toDate: nextToDate
    });
    const nextState = {
      groupFilter: nextGroupFilter,
      careStatusFilter: nextStatusFilter,
      weekFilter: nextWeekFilter,
      fromDate: nextFromDate,
      toDate: nextToDate,
      rawRows: window._absenteeCareState.rawRows?.length ? window._absenteeCareState.rawRows : sampleRows,
      rows: mapped,
      filteredRows: filtered,
      selectedIds: [],
      isLive: false
    };
    window._absenteeCareState = nextState;
    return nextState;
  }

  let rawRows = window._absenteeCareState.rawRows || [];
  let isLive = false;

  try {
    const res = await callApi('querySheet', { sheetName: ABSENTEE_SHEET_NAME });
    if (res && res.ok && Array.isArray(res.rows)) {
      rawRows = res.rows;
      isLive = true;
    }
  } catch (err) {
    console.warn('[AbsenteeCareModule] Absentee_Care 조회 폴백:', err);
  }

  const mapped = mapAbsenteeRows(rawRows);
  const filtered = applyAbsenteeFilters(mapped, {
    groupFilter: nextGroupFilter,
    careStatusFilter: nextStatusFilter,
    weekFilter: nextWeekFilter,
    fromDate: nextFromDate,
    toDate: nextToDate
  });

  const nextState = {
    groupFilter: nextGroupFilter,
    careStatusFilter: nextStatusFilter,
    weekFilter: nextWeekFilter,
    fromDate: nextFromDate,
    toDate: nextToDate,
    rawRows,
    rows: mapped,
    filteredRows: filtered,
    selectedIds: [],
    isLive
  };
  window._absenteeCareState = nextState;
  return nextState;
}

function getCareBadgeClass(status) {
  if (status === '완료') return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
  if (status === '출석전환') return 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300';
  if (status === '연락완료') return 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';
  if (status === '방문예정') return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-gold';
  return 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300';
}

export function markAbsenteeRowChecked(idx) {
  const chk = document.querySelector(`.abs-care-check[data-abs-index="${idx}"]`);
  if (chk && !chk.checked) {
    chk.checked = true;
  }
  syncSelectAllCheckboxState();
}

export function onAbsenteeFieldInputChange(idx, channelKey, val) {
  if (window._absenteeCareState?.filteredRows?.[idx]) {
    window._absenteeCareState.filteredRows[idx][channelKey] = val;
  }
  markAbsenteeRowChecked(idx);
}

export function toggleSelectAllAbsenteeRows(checked) {
  const isChecked = Boolean(checked);
  document.querySelectorAll('.abs-care-check').forEach(chk => {
    chk.checked = isChecked;
  });
  updateSelectedCountText();
}

export function syncSelectAllCheckboxState() {
  const allChecks = Array.from(document.querySelectorAll('.abs-care-check'));
  const selectAll = document.getElementById('abs-care-check-all');
  if (!selectAll) return;
  if (!allChecks.length) {
    selectAll.checked = false;
    selectAll.indeterminate = false;
  } else {
    const checkedCount = allChecks.filter(c => c.checked).length;
    selectAll.checked = checkedCount === allChecks.length;
    selectAll.indeterminate = checkedCount > 0 && checkedCount < allChecks.length;
  }
  updateSelectedCountText();
}

function updateSelectedCountText() {
  const selectedEl = document.getElementById('abs-care-selected-count');
  if (!selectedEl) return;
  const checkedCount = document.querySelectorAll('.abs-care-check:checked').length;
  selectedEl.textContent = `선택 ${checkedCount}건 저장대상`;
}

function renderStatusSelect(row, idx, compact = false) {
  return `
    <select data-abs-index="${idx}" name="care_status_${idx}"
      onchange="markAbsenteeRowChecked(${idx})"
      class="abs-care-status ${compact ? 'h-[24px] px-1.5 text-[10px] shrink-0' : 'w-full h-[28px] px-1.5 text-[11px]'} rounded border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold text-navy dark:text-white">
      ${CARE_STATUS_OPTIONS.map(opt =>
        `<option value="${escapeHtml(opt)}" ${row.careStatus === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`
      ).join('')}
    </select>
  `;
}

function renderAllChannelInputsHtml(row, idx, compact = false) {
  const hCls = compact ? 'h-[24px] text-[10px]' : 'h-[26px] text-[11px]';
  return `
    <div class="space-y-1 w-full">
      ${CARE_CHANNEL_OPTIONS.map(opt => {
        const val = row[opt.key] || '';
        const hasValCls = val
          ? 'border-amber-400/80 dark:border-gold/70 bg-amber-50/30 dark:bg-amber-950/15'
          : 'border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900';
        return `
          <div class="flex items-center gap-1.5 w-full">
            <span class="w-7 shrink-0 text-[10px] font-bold text-gray-600 dark:text-slate-300">${escapeHtml(opt.label)}</span>
            <input data-abs-index="${idx}" data-channel="${opt.key}" type="text"
              value="${escapeHtml(val)}"
              placeholder="${escapeHtml(opt.placeholder)}"
              oninput="onAbsenteeFieldInputChange(${idx}, '${opt.key}', this.value)"
              class="abs-care-field flex-1 min-w-0 ${hCls} px-2 rounded border ${hasValCls} text-navy dark:text-white focus:outline-none focus:border-amber-500 dark:focus:border-gold" />
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderAbsenteeCareListHtml(rows = [], isMobile = false) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) {
    return `
      <div class="p-6 text-center text-xs text-gray-500 dark:text-slate-400 border border-dashed border-gray-300 dark:border-slate-700 rounded-xl">
        조건에 맞는 결석생 내역이 없습니다.
      </div>
    `;
  }

  const renderCheckbox = (row, idx, isSelected = false) => `
    <input type="checkbox" data-abs-index="${idx}" data-absent-id="${escapeHtml(row.absentId)}"
      ${isSelected ? 'checked' : ''}
      onchange="syncSelectAllCheckboxState()"
      class="abs-care-check w-3.5 h-3.5 accent-amber-600 dark:accent-amber-400 cursor-pointer rounded shrink-0" />
  `;

  if (isMobile) {
    return `
      <div class="space-y-1.5">
        ${list.map((r, idx) => `
          <div class="p-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] space-y-1">
            <div class="flex items-center justify-between gap-1.5">
              <div class="flex items-center gap-1 font-bold text-navy dark:text-white truncate">
                ${renderCheckbox(r, idx, false)}
                <span class="text-gray-400">${idx + 1}.</span>
                <span class="truncate">${escapeHtml(r.member)}</span>
                <span class="text-[10px] font-semibold text-navy dark:text-gold shrink-0">[${escapeHtml(r.groupName)}]</span>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <span class="text-[10px] text-gray-500 dark:text-slate-400">${escapeHtml(r.weekDateLabel || r.dateLabel)}</span>
                <span class="px-1.5 py-0.5 rounded-full text-[9px] font-bold ${getCareBadgeClass(r.careStatus)}">
                  ${escapeHtml(r.careStatus)}
                </span>
              </div>
            </div>

            <div class="flex items-center justify-between gap-1.5 text-[10px]">
              <div class="truncate text-gray-700 dark:text-slate-200">
                <span class="text-gray-400">사유:</span> ${escapeHtml(r.reason || '-')}
              </div>
              ${renderStatusSelect(r, idx, true)}
            </div>

            <div class="pt-0.5">
              ${renderAllChannelInputsHtml(r, idx, true)}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  return `
    <div class="overflow-x-auto border border-gray-200 dark:border-slate-700 rounded-xl">
      <table class="w-full text-xs border-collapse">
        <thead>
          <tr class="bg-gray-200/90 dark:bg-slate-800 border-b border-gray-300 dark:border-slate-700 text-navy dark:text-white">
            <th class="p-2 text-center font-bold w-10 border-r border-gray-300/70 dark:border-slate-700">
              <input id="abs-care-check-all" type="checkbox" onchange="toggleSelectAllAbsenteeRows(this.checked)"
                title="전체 선택" class="w-3.5 h-3.5 accent-amber-600 dark:accent-amber-400 cursor-pointer" />
            </th>
            <th class="p-2 text-center font-bold w-12 border-r border-gray-300/70 dark:border-slate-700">NO</th>
            <th class="p-2 text-left font-bold w-24 border-r border-gray-300/70 dark:border-slate-700">소그룹</th>
            <th class="p-2 text-left font-bold w-24 border-r border-gray-300/70 dark:border-slate-700">성명</th>
            <th class="p-2 text-center font-bold w-32 border-r border-gray-300/70 dark:border-slate-700">기수주차</th>
            <th class="p-2 text-left font-bold w-32 border-r border-gray-300/70 dark:border-slate-700">결석사유</th>
            <th class="p-2 text-center font-bold w-28 border-r border-gray-300/70 dark:border-slate-700">돌봄상태</th>
            <th class="p-2 text-left font-bold">연락 · 방문 · 메모</th>
          </tr>
        </thead>
        <tbody>
          ${list.map((r, idx) => `
            <tr class="border-b border-gray-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 align-middle">
              <td class="p-1.5 text-center border-r border-gray-200/70 dark:border-slate-800">${renderCheckbox(r, idx, false)}</td>
              <td class="p-1.5 text-center font-mono border-r border-gray-200/70 dark:border-slate-800">${idx + 1}</td>
              <td class="p-1.5 font-semibold border-r border-gray-200/70 dark:border-slate-800 whitespace-nowrap">${escapeHtml(r.groupName)}</td>
              <td class="p-1.5 font-semibold border-r border-gray-200/70 dark:border-slate-800 whitespace-nowrap">${escapeHtml(r.member)}</td>
              <td class="p-1.5 text-center border-r border-gray-200/70 dark:border-slate-800 whitespace-nowrap">${escapeHtml(r.weekDateLabel || r.dateLabel)}</td>
              <td class="p-1.5 border-r border-gray-200/70 dark:border-slate-800">${escapeHtml(r.reason || '-')}</td>
              <td class="p-1 text-center border-r border-gray-200/70 dark:border-slate-800">${renderStatusSelect(r, idx, false)}</td>
              <td class="p-1.5">${renderAllChannelInputsHtml(r, idx, false)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderAbsenteeCareViewHtml(data, isMobile = false) {
  const defaults = getDefaultDateRange();
  const groupFilter = normalizeGroupFilter(data?.groupFilter || '');
  const careStatusFilter = String(data?.careStatusFilter || 'ALL');
  const weekFilter = String(data?.weekFilter || '');
  const fromDate = normalizeDateYMD(data?.fromDate || defaults.fromDate);
  const toDate = normalizeDateYMD(data?.toDate || defaults.toDate);
  const filteredRows = Array.isArray(data?.filteredRows) ? data.filteredRows : [];
  const extraGroups = getSmallGroupListSync([]).map(g => g.name);

  const pendingCount = filteredRows.filter(r => r.careStatus === '미확인').length;
  const doneCount = filteredRows.filter(r => r.careStatus === '완료' || r.careStatus === '출석전환').length;

  const groupSelectHtml = renderSmallGroupSelectHtml({
    id: 'abs-care-group-select',
    selectedValue: groupFilter || 'ALL',
    includeAllOption: true,
    allLabel: '전체 소그룹',
    extraGroups,
    onchange: 'queryAbsenteeCareList()',
    className: 'h-[28px] px-2 rounded-lg border border-gray-300 dark:border-slate-600 bg-gray-100 dark:bg-slate-800 text-[11px] font-bold text-navy dark:text-gold'
  });

  return `
    <div id="absentee-care-root" class="space-y-2">
      <div class="p-2 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 space-y-1.5">
        <div class="flex items-center gap-1.5 flex-nowrap text-[11px] min-w-0">
          <span class="font-semibold text-gray-600 dark:text-slate-300 shrink-0 whitespace-nowrap">기간</span>
          <input id="abs-care-from-date" type="date" value="${escapeHtml(fromDate)}"
            onchange="queryAbsenteeCareList()"
            class="h-[28px] flex-1 min-w-0 px-1.5 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[10px] sm:text-[11px]" />
          <span class="text-gray-400 shrink-0">~</span>
          <input id="abs-care-to-date" type="date" value="${escapeHtml(toDate)}"
            onchange="queryAbsenteeCareList()"
            class="h-[28px] flex-1 min-w-0 px-1.5 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[10px] sm:text-[11px]" />
        </div>

        <div class="flex flex-wrap items-center justify-between gap-1.5">
          <div class="flex flex-wrap items-center gap-1 min-w-0 flex-1">
            ${groupSelectHtml}
            <select id="abs-care-status-filter" onchange="queryAbsenteeCareList()"
              class="h-[28px] px-2 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-semibold">
              <option value="ALL" ${careStatusFilter === 'ALL' ? 'selected' : ''}>전체 상태</option>
              ${CARE_STATUS_OPTIONS.map(opt =>
                `<option value="${escapeHtml(opt)}" ${careStatusFilter === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`
              ).join('')}
            </select>
            <input id="abs-care-week-filter" type="text" value="${escapeHtml(weekFilter)}"
              placeholder="주차·일자 (예: 4기13주차)"
              onkeydown="if(event.key==='Enter'){event.preventDefault();queryAbsenteeCareList();}"
              class="h-[28px] px-2 flex-1 min-w-[110px] rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px]" />
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="queryAbsenteeCareList()"
              class="h-[28px] px-2.5 rounded-md bg-gray-200 hover:bg-gray-300 dark:bg-slate-700 dark:hover:bg-slate-600 border border-gray-300 dark:border-slate-600 text-[11px] font-bold text-navy dark:text-white transition">
              조회
            </button>
            <button type="button" onclick="resetAbsenteeCareFilters()"
              class="h-[28px] px-2 rounded-md bg-white hover:bg-gray-100 dark:bg-slate-900 dark:hover:bg-slate-800 border border-gray-300 dark:border-slate-600 text-[11px] font-semibold text-gray-600 dark:text-slate-300 transition">
              초기화
            </button>
            <button type="button" onclick="saveAbsenteeCareUpdates()"
              class="h-[28px] px-2.5 rounded-md bg-navy hover:opacity-90 dark:bg-gold text-white dark:text-navyDark border border-navy dark:border-gold text-[11px] font-bold transition">
              선택 저장
            </button>
          </div>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-1 px-0.5 text-[10px] text-gray-500 dark:text-slate-400">
        <div class="flex items-center gap-2">
          <span>체크된 항목만 저장 · 출석전환 시 출석부 반영</span>
          <span id="abs-care-selected-count" class="font-bold text-navy dark:text-gold">선택 0건 저장대상</span>
        </div>
        <span id="abs-care-summary-text" class="font-semibold">
          총 ${filteredRows.length}명 (미확인 ${pendingCount} · 완료/전환 ${doneCount})
        </span>
      </div>

      <div id="abs-care-list-container">
        ${renderAbsenteeCareListHtml(filteredRows, isMobile)}
      </div>
    </div>
  `;
}

export async function resetAbsenteeCareFilters() {
  const defaults = getDefaultDateRange();
  const groupEl = document.getElementById('abs-care-group-select');
  const statusEl = document.getElementById('abs-care-status-filter');
  const weekEl = document.getElementById('abs-care-week-filter');
  const fromEl = document.getElementById('abs-care-from-date');
  const toEl = document.getElementById('abs-care-to-date');

  if (groupEl) groupEl.value = 'ALL';
  if (statusEl) statusEl.value = 'ALL';
  if (weekEl) weekEl.value = '';
  if (fromEl) fromEl.value = defaults.fromDate;
  if (toEl) toEl.value = defaults.toDate;

  await queryAbsenteeCareList();
}

export async function queryAbsenteeCareList() {
  const groupVal = document.getElementById('abs-care-group-select')?.value ?? window._absenteeCareState.groupFilter ?? '';
  const statusVal = document.getElementById('abs-care-status-filter')?.value ?? window._absenteeCareState.careStatusFilter ?? 'ALL';
  const weekVal = document.getElementById('abs-care-week-filter')?.value ?? window._absenteeCareState.weekFilter ?? '';
  const fromVal = document.getElementById('abs-care-from-date')?.value ?? window._absenteeCareState.fromDate ?? '';
  const toVal = document.getElementById('abs-care-to-date')?.value ?? window._absenteeCareState.toDate ?? '';

  const container = document.getElementById('abs-care-list-container');
  if (container) {
    container.innerHTML = `<div class="py-5 text-center text-xs text-gray-500">⏳ 결석생 돌봄 목록을 불러오는 중...</div>`;
  }

  const nextState = await fetchAbsenteeCareData({
    groupFilter: groupVal,
    careStatusFilter: statusVal,
    weekFilter: weekVal,
    fromDate: fromVal,
    toDate: toVal
  });

  const filtered = nextState.filteredRows || [];
  const pendingCount = filtered.filter(r => r.careStatus === '미확인').length;
  const doneCount = filtered.filter(r => r.careStatus === '완료' || r.careStatus === '출석전환').length;
  const summaryEl = document.getElementById('abs-care-summary-text');
  if (summaryEl) {
    summaryEl.textContent = `총 ${filtered.length}명 (미확인 ${pendingCount} · 완료/전환 ${doneCount})`;
  }
  if (container) {
    container.innerHTML = renderAbsenteeCareListHtml(filtered, getViewMode() === 'MOBILE_COMPACT');
  }
  syncSelectAllCheckboxState();
}

async function syncAttendanceLogToPresent_(convertedItems = []) {
  if (!convertedItems.length) return 0;
  let attRows = [];
  try {
    const res = await callApi('querySheet', { sheetName: ATTENDANCE_SHEET_NAME });
    if (res && res.ok && Array.isArray(res.rows)) {
      attRows = res.rows;
    }
  } catch (e) {
    return 0;
  }

  let synced = 0;
  for (const item of convertedItems) {
    const targetDate = normalizeDateYMD(item.dateStr);
    const targetUid = String(item.userId || '').trim().toLowerCase();
    const targetName = sanitizeMemberName(item.member || '').trim().toLowerCase();
    if (!targetDate) continue;

    const matches = attRows.filter(r => {
      const rDate = normalizeDateYMD(r['예배일자'] || r['일자'] || r.date || '');
      if (rDate !== targetDate) return false;
      const rUid = String(r['User_ID'] || r['userId'] || '').trim().toLowerCase();
      const rName = sanitizeMemberName(r['성명'] || r['이름'] || r.member || '').trim().toLowerCase();
      return (targetUid && rUid === targetUid) || (targetName && rName === targetName);
    });

    for (const mRow of matches) {
      const recId = String(mRow['Record_ID'] || mRow['recordId'] || '').trim();
      const curStatus = String(mRow['출석상태'] || mRow['출석여부'] || '').trim();
      if (!recId || curStatus === '출석') continue;
      try {
        const upd = await callApi('updateRow', {
          sheetName: ATTENDANCE_SHEET_NAME,
          keyField: 'Record_ID',
          keyValue: recId,
          rowNumber: mRow._rowNumber || undefined,
          updates: {
            '출석상태': '출석'
          }
        });
        if (upd && upd.ok !== false) {
          synced += 1;
          mRow['출석상태'] = '출석';
        }
      } catch (e) {}
    }
  }
  return synced;
}

function collectCheckedAbsenteeItems(currentFiltered = []) {
  const checkedIndices = new Set(
    Array.from(document.querySelectorAll('.abs-care-check:checked')).map(chk => Number(chk.dataset.absIndex))
  );

  const selectedItems = [];
  currentFiltered.forEach((row, idx) => {
    if (!checkedIndices.has(idx)) return;

    const statusEl = document.querySelector(`.abs-care-status[data-abs-index="${idx}"]`);
    const contactEl = document.querySelector(`.abs-care-field[data-abs-index="${idx}"][data-channel="contact"]`);
    const visitEl = document.querySelector(`.abs-care-field[data-abs-index="${idx}"][data-channel="visit"]`);
    const memoEl = document.querySelector(`.abs-care-field[data-abs-index="${idx}"][data-channel="memo"]`);

    selectedItems.push({
      ...row,
      careStatus: normalizeCareStatus(statusEl?.value ?? row.careStatus),
      contact: String(contactEl?.value ?? row.contact ?? '').trim(),
      visit: String(visitEl?.value ?? row.visit ?? '').trim(),
      memo: String(memoEl?.value ?? row.memo ?? '').trim()
    });
  });

  return selectedItems;
}

export async function saveAbsenteeCareUpdates() {
  if (isSavingAbsenteeCare) {
    alert('현재 돌봄 내역을 저장 중입니다. 잠시만 기다려 주세요.');
    return;
  }

  const currentFiltered = window._absenteeCareState?.filteredRows || [];
  if (!currentFiltered.length) {
    alert('저장할 결석생 내역이 없습니다.');
    return;
  }

  const selectedItems = collectCheckedAbsenteeItems(currentFiltered);
  if (!selectedItems.length) {
    alert('저장할 항목의 체크박스를 먼저 선택해 주세요.');
    return;
  }

  if (!state?.currentIdToken) {
    const byId = new Map(selectedItems.map(item => [item.absentId, item]));
    window._absenteeCareState.rawRows = (window._absenteeCareState.rawRows || []).map(r => {
      const id = String(r['Absent_ID'] || r['absentId'] || r['Record_ID'] || r['recordId'] || '').trim();
      const hit = byId.get(id);
      if (!hit) return r;
      return {
        ...r,
        '돌봄상태': hit.careStatus,
        '연락': hit.contact,
        '방문': hit.visit,
        '메모': hit.memo
      };
    });
    window._absenteeCareState.rows = (window._absenteeCareState.rows || []).map(r => byId.get(r.absentId) || r);
    alert(`✅ [시연] 선택된 결석생 ${selectedItems.length}건이 반영되었습니다.`);
    await queryAbsenteeCareList();
    return;
  }

  isSavingAbsenteeCare = true;
  const saveBtn = document.querySelector('#absentee-care-root button[onclick*="saveAbsenteeCareUpdates"]');
  const origBtnText = saveBtn ? saveBtn.textContent : '선택 저장';
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = `저장 중 (${selectedItems.length}건)`;
  }

  let savedCount = 0;
  let failedCount = 0;
  const convertedItems = [];

  try {
    const chunkSize = 2;
    for (let i = 0; i < selectedItems.length; i += chunkSize) {
      const chunk = selectedItems.slice(i, i + chunkSize);
      const results = await Promise.all(
        chunk.map(async (item) => {
          const updatesPayload = {
            '돌봄상태': item.careStatus,
            '연락': item.contact,
            '방문': item.visit,
            '메모': item.memo
          };

          try {
            const res = await callApi('updateRow', {
              sheetName: ABSENTEE_SHEET_NAME,
              keyField: item.keyField || 'Absent_ID',
              keyValue: item.absentId,
              rowNumber: item.rowNumber || undefined,
              updates: updatesPayload
            });
            if (res && res.ok !== false) {
              return { ok: true, item };
            }
            return { ok: false, item, error: res?.error || '저장 실패' };
          } catch (err) {
            return { ok: false, item, error: err?.message || String(err) };
          }
        })
      );

      for (const r of results) {
        if (r.ok) {
          savedCount += 1;
          if (r.item.careStatus === '출석전환') {
            convertedItems.push(r.item);
          }
        } else {
          failedCount += 1;
          console.warn(`[AbsenteeCareModule] ${r.item.member} 저장 실패:`, r.error);
        }
      }
    }

    const attSyncedCount = await syncAttendanceLogToPresent_(convertedItems);

    const updatedMap = new Map(selectedItems.map(i => [i.absentId, i]));
    window._absenteeCareState.rawRows = (window._absenteeCareState.rawRows || []).map(r => {
      const id = String(r['Absent_ID'] || r['absentId'] || r['Record_ID'] || r['recordId'] || '').trim();
      const matched = updatedMap.get(id);
      if (!matched) return r;
      return {
        ...r,
        '돌봄상태': matched.careStatus,
        '연락': matched.contact,
        '방문': matched.visit,
        '메모': matched.memo
      };
    });

    alert(
      `✅ 선택된 결석생 ${savedCount}건이 저장되었습니다.` +
      (failedCount > 0 ? `\n⚠️ 저장 실패 ${failedCount}건` : '') +
      (attSyncedCount > 0 ? `\n- 출석부(Attendance_Log) '출석' 반영: ${attSyncedCount}건` : '')
    );
    await queryAbsenteeCareList();
  } catch (err) {
    alert(`돌봄 내역 저장 중 오류가 발생했습니다: ${err?.message || err}`);
  } finally {
    isSavingAbsenteeCare = false;
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = origBtnText;
    }
  }
}

if (typeof window !== 'undefined') {
  window.queryAbsenteeCareList = queryAbsenteeCareList;
  window.resetAbsenteeCareFilters = resetAbsenteeCareFilters;
  window.saveAbsenteeCareUpdates = saveAbsenteeCareUpdates;
  window.markAbsenteeRowChecked = markAbsenteeRowChecked;
  window.onAbsenteeFieldInputChange = onAbsenteeFieldInputChange;
  window.toggleSelectAllAbsenteeRows = toggleSelectAllAbsenteeRows;
  window.syncSelectAllCheckboxState = syncSelectAllCheckboxState;
}

export class AbsenteeCareModule extends BaseModule {
  constructor(opts = {}) {
    super({
      menuId: opts.menuId || 'PGM_ABSENTEE_CARE',
      title: opts.title || '결석생 돌봄 관리',
      minRole: opts.minRole || 2,
      viewMode: opts.viewMode || getViewMode(),
      container: opts.container || null
    });
  }

  async fetchData() {
    return fetchAbsenteeCareData();
  }

  renderDesktop(data) {
    return renderAbsenteeCareViewHtml(data, false);
  }

  renderMobile(data) {
    return renderAbsenteeCareViewHtml(data, true);
  }
}