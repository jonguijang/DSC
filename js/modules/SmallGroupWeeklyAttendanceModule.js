// SmallGroupWeeklyAttendanceModule.js - 소그룹반별 리더/부리더 주차별 반원 출석 등록·조회 모듈
import { ROLE_LEVEL } from '../core/config.js';
import { state, sanitizeMemberName, getViewMode } from '../core/state.js';
import { callApi } from '../core/api.js';
import { BaseModule } from '../core/BaseModule.js';
import { loadSmallGroupList, getSmallGroupListSync, renderSmallGroupSelectHtml } from './SmallGroupSelectModule.js';

const ATTENDANCE_STATUS_OPTIONS = ['출석', '결석', '지각'];
const ABSENTEE_SHEET_NAME = 'Absentee_Care';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatYmdFromDate(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseYmdToDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
  return dt;
}

function getTodayYmdLocal() {
  return formatYmdFromDate(new Date());
}

export function normalizeDateYMD(rawDate) {
  const str = String(rawDate || '').trim();
  if (!str || str === '-') return '';
  const ymdOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (ymdOnly) {
    return `${ymdOnly[1]}-${ymdOnly[2]}-${ymdOnly[3]}`;
  }
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return formatYmdFromDate(parsed);
  }
  return str.slice(0, 10);
}

/**
 * 선택한 날짜 기준으로 안식일(토요일)을 반환합니다.
 * - 토요일(day === 6)이면 해당 날짜 유지
 * - 그 외 요일이면 다가오는 토요일로 스냅 (예: 12/7 월 -> 12/12 토, 12/13 일 -> 12/19 토)
 */
export function snapToSabbathYMD(rawDate) {
  const baseStr = normalizeDateYMD(rawDate) || getTodayYmdLocal();
  const dt = parseYmdToDate(baseStr) || new Date();
  const day = dt.getDay();
  const diffToSat = day === 6 ? 0 : (6 - day);
  const sabbathDt = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + diffToSat);
  return formatYmdFromDate(sabbathDt);
}

/**
 * 분기(1~3월: 1기, 4~6월: 2기, 7~9월: 3기, 10~12월: 4기) 및 기별 주차 라벨 반환
 * 예: 10월3일 -> 4기1주차, 10월31일 -> 4기5주차
 */
export function getQuarterAndWeekLabel(dateStr) {
  const ymd = snapToSabbathYMD(dateStr);
  const dt = parseYmdToDate(ymd) || new Date();
  const year = dt.getFullYear();
  const month = dt.getMonth() + 1;
  const quarter = Math.floor((month - 1) / 3) + 1;
  const quarterStart = new Date(year, (quarter - 1) * 3, 1);
  const current = new Date(year, dt.getMonth(), dt.getDate());
  const diffDays = Math.max(0, Math.floor((current - quarterStart) / 86400000));
  const weekNo = Math.floor(diffDays / 7) + 1;
  return `${quarter}기${weekNo}주차`;
}

export function formatSabbathShortLabel(dateStr) {
  const ymd = snapToSabbathYMD(dateStr);
  const [, mStr, dStr] = ymd.split('-');
  return `${Number(mStr)}월${Number(dStr)}일(안)`;
}

function normalizeGroupName(val) {
  const s = String(val || '').trim();
  if (!s || s === '-' || s === '미지정') return '';
  return s;
}

function normalizeAttendanceStatus(rawStatus) {
  const s = String(rawStatus || '').trim();
  if (s === '결석') return '결석';
  if (s === '지각') return '지각';
  return '출석';
}

window._sgWeeklyState = window._sgWeeklyState || {
  groupName: '소망반',
  dateStr: snapToSabbathYMD(getTodayYmdLocal()),
  leaderName: '',
  members: [],
  logs: [],
  absenteeLogs: [],
  rows: []
};

function findLeaderForGroup(groupName, groupItems = [], usersRows = []) {
  const cleanGroup = normalizeGroupName(groupName);
  const matchedGroup = (groupItems || []).find(g => normalizeGroupName(g.name) === cleanGroup);

  // 1순위: SmallGroup_Master의 '리더' 컬럼
  if (matchedGroup && String(matchedGroup.leader || '').trim()) {
    return String(matchedGroup.leader).trim();
  }

  // 2순위: SmallGroup_Master의 '부리더1/2' 중 첫 번째
  if (matchedGroup && Array.isArray(matchedGroup.subLeaders) && matchedGroup.subLeaders.length > 0) {
    return String(matchedGroup.subLeaders[0]).trim();
  }

  // 3순위: Users_Master에서 해당 반의 리더/반장 검색
  const leaderCandidate = (usersRows || []).find(u => {
    const uGroup = normalizeGroupName(u['소속반(1~9반)'] || u['소속반'] || u['소그룹반'] || u.groupName || '');
    if (uGroup !== cleanGroup) return false;
    const roleText = `${u['직분'] || ''} ${u['세부역할태그'] || ''} ${u['권한등급'] || ''}`;
    return /반장|리더|LEADER/i.test(roleText);
  });

  if (leaderCandidate) {
    return sanitizeMemberName(leaderCandidate['성명'] || leaderCandidate['이름'] || '').trim();
  }

  const profileGroup = normalizeGroupName(state?.currentUserProfile?.groupName || state?.currentUserProfile?.소속반 || '');
  if (profileGroup === cleanGroup && ROLE_LEVEL[state?.currentRole] >= 3) {
    return sanitizeMemberName(state?.currentUserProfile?.name || '').trim();
  }

  return '-';
}

function extractMembersByGroup(usersRows = [], groupName = '') {
  const cleanGroup = normalizeGroupName(groupName);
  const seen = new Set();
  const list = [];

  (Array.isArray(usersRows) ? usersRows : []).forEach(u => {
    if (!u || typeof u !== 'object') return;
    const uGroup = normalizeGroupName(
      u['소속반(1~9반)'] || u['소속반'] || u['소그룹반'] || u['반명'] || u.groupName || ''
    );
    if (!cleanGroup || uGroup !== cleanGroup) return;

    const name = sanitizeMemberName(u['성명'] || u['이름'] || u['name'] || '').trim();
    if (!name || name === '성도') return;

    const userId = String(u['User_ID'] || u['userId'] || '').trim();
    const email = String(u['Google_Email'] || u['email'] || '').trim();
    const key = `${userId.toLowerCase()}|${name}`;
    if (seen.has(key)) return;
    seen.add(key);

    list.push({
      userId: userId || (email.includes('@') ? email.split('@')[0].trim() : ''),
      name,
      groupName: uGroup
    });
  });

  return list.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

function buildWeeklyAttendanceRows({ groupName, dateStr, usersRows, logRows, absenteeRows = [] }) {
  const targetGroup = normalizeGroupName(groupName) || '소망반';
  const targetDate = snapToSabbathYMD(dateStr);
  const members = extractMembersByGroup(usersRows, targetGroup);

  const dateLogs = (Array.isArray(logRows) ? logRows : []).filter(r => {
    const rDate = normalizeDateYMD(r['예배일자'] || r['일자'] || r['출석일'] || r.date || '');
    return rDate === targetDate;
  });

  const dateAbsentees = (Array.isArray(absenteeRows) ? absenteeRows : []).filter(r => {
    const rDate = normalizeDateYMD(r['예배일자'] || r['일자'] || r.date || '');
    return rDate === targetDate;
  });

  const absenteeByUserId = new Map();
  const absenteeByName = new Map();
  dateAbsentees.forEach(r => {
    const uid = String(r['User_ID'] || r['userId'] || '').trim().toLowerCase();
    const mName = sanitizeMemberName(r['성명'] || r['이름'] || r.member || '').trim();
    const entry = {
      reason: String(r['결석사유'] || r['사유'] || r['비고'] || r.reason || '').trim(),
      careStatus: String(r['돌봄상태'] || r['처리상태'] || r.careStatus || '').trim()
    };
    if (uid) absenteeByUserId.set(uid, entry);
    if (mName) absenteeByName.set(mName, entry);
  });

  const logByUserId = new Map();
  const logByName = new Map();

  dateLogs.forEach(r => {
    const uid = String(r['User_ID'] || r['userId'] || '').trim().toLowerCase();
    const mName = sanitizeMemberName(r['성명'] || r['이름'] || r.member || '').trim();
    const absInfo = (uid && absenteeByUserId.get(uid)) || absenteeByName.get(mName) || null;
    const isConvertedToPresent = absInfo && absInfo.careStatus === '출석전환';

    const rawStatus = normalizeAttendanceStatus(r['출석상태'] || r['출석여부'] || r.status || '출석');
    const status = isConvertedToPresent ? '출석' : rawStatus;
    const rawReason = String(
      r['결석사유'] ||
      r['사유'] ||
      absInfo?.reason ||
      r.reason ||
      ''
    ).trim();

    const entry = {
      recordId: String(r['Record_ID'] || r['recordId'] || '').trim(),
      status,
      reason: status === '결석' ? rawReason : '',
      careStatus: absInfo?.careStatus || '',
      userId: String(r['User_ID'] || r['userId'] || '').trim(),
      member: mName
    };
    if (uid) logByUserId.set(uid, entry);
    if (mName) logByName.set(mName, entry);
  });

  if (members.length) {
    return members.map((m, idx) => {
      const uidKey = String(m.userId || '').trim().toLowerCase();
      const matchedLog = (uidKey && logByUserId.get(uidKey)) || logByName.get(m.name) || null;
      const absInfo = (uidKey && absenteeByUserId.get(uidKey)) || absenteeByName.get(m.name) || null;
      const isConvertedToPresent = absInfo && absInfo.careStatus === '출석전환';

      const status = isConvertedToPresent ? '출석' : (matchedLog ? matchedLog.status : '출석');
      return {
        no: idx + 1,
        userId: m.userId || matchedLog?.userId || '',
        member: m.name,
        groupName: targetGroup,
        status,
        reason: status === '결석' ? (matchedLog?.reason || absInfo?.reason || '') : '',
        careStatus: absInfo?.careStatus || matchedLog?.careStatus || '',
        recordId: matchedLog?.recordId || ''
      };
    });
  }

  const groupMatchedLogs = dateLogs.filter(r => {
    const rGroup = normalizeGroupName(r['소속반'] || r['소그룹반'] || r['반'] || r.groupNo || '');
    return !rGroup || rGroup === targetGroup;
  });

  return groupMatchedLogs.map((r, idx) => {
    const uidKey = String(r['User_ID'] || r['userId'] || '').trim().toLowerCase();
    const mName = sanitizeMemberName(r['성명'] || r['이름'] || r.member || '').trim() || `반원${idx + 1}`;
    const absInfo = (uidKey && absenteeByUserId.get(uidKey)) || absenteeByName.get(mName) || null;
    const isConvertedToPresent = absInfo && absInfo.careStatus === '출석전환';

    const status = isConvertedToPresent
      ? '출석'
      : normalizeAttendanceStatus(r['출석상태'] || r['출석여부'] || r.status || '출석');
    const reason = String(
      r['결석사유'] ||
      r['사유'] ||
      absInfo?.reason ||
      ''
    ).trim();

    return {
      no: idx + 1,
      userId: String(r['User_ID'] || r['userId'] || '').trim(),
      member: mName,
      groupName: targetGroup,
      status,
      reason: status === '결석' ? reason : '',
      careStatus: absInfo?.careStatus || '',
      recordId: String(r['Record_ID'] || r['recordId'] || '').trim()
    };
  });
}

async function fetchWeeklyAttendanceData({ groupName, dateStr } = {}) {
  const groups = await loadSmallGroupList(true);
  const profileGroup = normalizeGroupName(state?.currentUserProfile?.groupName || state?.currentUserProfile?.소속반 || '');
  const selectedGroup = normalizeGroupName(groupName) || window._sgWeeklyState.groupName || profileGroup || '소망반';
  const selectedDate = snapToSabbathYMD(dateStr || window._sgWeeklyState.dateStr || getTodayYmdLocal());

  const sampleUsers = [
    { User_ID: 'u_hong', 성명: '홍길동', 소속반: '소망반', 직분: '집사' },
    { User_ID: 'u_yu', 성명: '유관순', 소속반: '소망반', 직분: '성도' },
    { User_ID: 'u_kang', 성명: '강감찬', 소속반: '소망반', 직분: '성도' }
  ];

  const sampleLogs = [
    { Record_ID: 'ATT-SAMPLE-1', 예배일자: selectedDate, User_ID: 'u_hong', 성명: '홍길동', 소속반: '소망반', 출석상태: '출석', 결석사유: '' },
    { Record_ID: 'ATT-SAMPLE-2', 예배일자: selectedDate, User_ID: 'u_yu', 성명: '유관순', 소속반: '소망반', 출석상태: '결석', 결석사유: '' },
    { Record_ID: 'ATT-SAMPLE-3', 예배일자: selectedDate, User_ID: 'u_kang', 성명: '강감찬', 소속반: '소망반', 출석상태: '지각', 결석사유: '' }
  ];

  if (!state?.currentIdToken) {
    const leaderName = findLeaderForGroup(selectedGroup, groups, sampleUsers);
    const rows = buildWeeklyAttendanceRows({
      groupName: selectedGroup,
      dateStr: selectedDate,
      usersRows: sampleUsers,
      logRows: sampleLogs,
      absenteeRows: []
    });
    const nextState = {
      groupName: selectedGroup,
      dateStr: selectedDate,
      leaderName,
      users: sampleUsers,
      logs: sampleLogs,
      absenteeLogs: [],
      rows,
      isLive: false
    };
    window._sgWeeklyState = nextState;
    return nextState;
  }

  let usersRows = window._sgWeeklyState.users || [];
  let logRows = window._sgWeeklyState.logs || [];
  let absenteeRows = window._sgWeeklyState.absenteeLogs || [];
  let isLive = false;

  try {
    const [usersRes, logsRes, absRes] = await Promise.all([
      callApi('querySheet', { sheetName: 'Users_Master' }),
      callApi('querySheet', { sheetName: 'Attendance_Log' }),
      callApi('querySheet', { sheetName: ABSENTEE_SHEET_NAME }).catch(() => null)
    ]);

    if (usersRes && usersRes.ok && Array.isArray(usersRes.rows)) {
      usersRows = usersRes.rows;
    }
    if (logsRes && logsRes.ok && Array.isArray(logsRes.rows)) {
      logRows = logsRes.rows;
      isLive = true;
    }
    if (absRes && absRes.ok && Array.isArray(absRes.rows)) {
      absenteeRows = absRes.rows;
    }
  } catch (err) {
    console.warn('[SmallGroupWeeklyAttendanceModule] 데이터 조회 폴백:', err);
  }

  const leaderName = findLeaderForGroup(selectedGroup, groups, usersRows);
  const rows = buildWeeklyAttendanceRows({
    groupName: selectedGroup,
    dateStr: selectedDate,
    usersRows,
    logRows,
    absenteeRows
  });

  const nextState = {
    groupName: selectedGroup,
    dateStr: selectedDate,
    leaderName,
    users: usersRows,
    logs: logRows,
    absenteeLogs: absenteeRows,
    rows,
    isLive
  };
  window._sgWeeklyState = nextState;
  return nextState;
}

export function onSmallGroupStatusChange(idx, newStatus) {
  const status = normalizeAttendanceStatus(newStatus);
  const isAbsent = status === '결석';
  const reasonEl = document.querySelector(`.sg-att-reason[data-row-index="${idx}"]`);
  if (!reasonEl) return;

  reasonEl.disabled = !isAbsent;
  if (!isAbsent) {
    reasonEl.value = '';
    reasonEl.placeholder = '결석 선택 시 입력';
    reasonEl.className = 'sg-att-reason w-full h-[26px] px-2 rounded border border-gray-200 dark:border-slate-700 bg-gray-100/80 dark:bg-slate-800/60 text-gray-400 dark:text-slate-500 text-[11px] cursor-not-allowed';
  } else {
    reasonEl.placeholder = '결석사유 입력';
    reasonEl.className = 'sg-att-reason w-full h-[26px] px-2 rounded border border-amber-400 dark:border-gold bg-white dark:bg-slate-900 text-navy dark:text-white text-[11px] focus:outline-none';
    reasonEl.focus();
  }
}

export function renderWeeklyAttendanceTableHtml(rows = [], isMobile = false) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) {
    return `
      <div class="p-4 text-center text-xs text-gray-500 dark:text-slate-400 border border-dashed border-gray-300 dark:border-slate-700 rounded-xl">
        선택한 소그룹반에 등록된 반원 명단이 없습니다.
      </div>
    `;
  }

  const renderStatusSelect = (row, idx, compact = false) => `
    <select data-row-index="${idx}" name="status_${idx}"
      onchange="onSmallGroupStatusChange(${idx}, this.value)"
      class="sg-att-status w-full ${compact ? 'h-[26px] px-1.5 text-[11px]' : 'h-[28px] px-2 text-xs'} rounded border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold">
      ${ATTENDANCE_STATUS_OPTIONS.map(opt =>
        `<option value="${escapeHtml(opt)}" ${row.status === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`
      ).join('')}
    </select>
  `;

  const renderReasonInput = (row, idx, compact = false) => {
    const isAbsent = row.status === '결석';
    const heightCls = compact ? 'h-[26px] text-[11px]' : 'h-[28px] text-xs';
    const activeCls = isAbsent
      ? `sg-att-reason w-full ${heightCls} px-2 rounded border border-amber-400 dark:border-gold bg-white dark:bg-slate-900 text-navy dark:text-white focus:outline-none`
      : `sg-att-reason w-full ${heightCls} px-2 rounded border border-gray-200 dark:border-slate-700 bg-gray-100/80 dark:bg-slate-800/60 text-gray-400 dark:text-slate-500 cursor-not-allowed`;
    return `
      <input data-row-index="${idx}" name="reason_${idx}" type="text"
        value="${escapeHtml(isAbsent ? (row.reason || '') : '')}"
        ${isAbsent ? '' : 'disabled'}
        placeholder="${isAbsent ? '결석사유 입력' : '결석 선택 시 입력'}"
        class="${activeCls}" />
    `;
  };

  if (isMobile) {
    return `
      <div class="border border-gray-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
        <div class="grid grid-cols-12 items-center px-2 py-1.5 bg-gray-200/90 dark:bg-slate-800 border-b border-gray-300 dark:border-slate-700 text-[11px] font-bold text-navy dark:text-white">
          <div class="col-span-4 truncate">반원</div>
          <div class="col-span-3 text-center">출석여부</div>
          <div class="col-span-5 pl-1.5">결석사유</div>
        </div>
        <div class="divide-y divide-gray-200/80 dark:divide-slate-800">
          ${list.map((r, idx) => `
            <div class="grid grid-cols-12 items-center gap-1 px-2 py-1 text-[11px]">
              <div class="col-span-4 font-semibold text-navy dark:text-white truncate">
                <span class="text-gray-400 mr-0.5">${r.no}.</span>${escapeHtml(r.member)}
              </div>
              <div class="col-span-3">${renderStatusSelect(r, idx, true)}</div>
              <div class="col-span-5 pl-0.5">${renderReasonInput(r, idx, true)}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  return `
    <div class="overflow-x-auto border border-gray-200 dark:border-slate-700 rounded-xl">
      <table class="w-full text-xs border-collapse">
        <thead>
          <tr class="bg-gray-200/90 dark:bg-slate-800 border-b border-gray-300 dark:border-slate-700 text-navy dark:text-white">
            <th class="p-2 text-center font-bold w-14 border-r border-gray-300/70 dark:border-slate-700">NO</th>
            <th class="p-2 text-left font-bold w-36 border-r border-gray-300/70 dark:border-slate-700">성명</th>
            <th class="p-2 text-center font-bold w-32 border-r border-gray-300/70 dark:border-slate-700">출석여부</th>
            <th class="p-2 text-left font-bold">결석사유</th>
          </tr>
        </thead>
        <tbody>
          ${list.map((r, idx) => `
            <tr class="border-b border-gray-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
              <td class="p-1.5 text-center font-mono border-r border-gray-200/70 dark:border-slate-800">${r.no}</td>
              <td class="p-1.5 font-semibold border-r border-gray-200/70 dark:border-slate-800 whitespace-nowrap">${escapeHtml(r.member)}</td>
              <td class="p-1 text-center border-r border-gray-200/70 dark:border-slate-800">${renderStatusSelect(r, idx, false)}</td>
              <td class="p-1">${renderReasonInput(r, idx, false)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderWeeklyAttendanceViewHtml(data, isMobile = false) {
  const groupName = normalizeGroupName(data?.groupName) || '소망반';
  const sabbathYmd = snapToSabbathYMD(data?.dateStr || getTodayYmdLocal());
  const leaderName = String(data?.leaderName || '').trim() || '-';
  const weekLabel = getQuarterAndWeekLabel(sabbathYmd);
  const sabbathShortLabel = formatSabbathShortLabel(sabbathYmd);
  const extraGroups = getSmallGroupListSync([]).map(g => g.name);

  const groupSelectHtml = renderSmallGroupSelectHtml({
    id: 'sg-weekly-group-select',
    selectedValue: groupName,
    includeAllOption: false,
    extraGroups,
    onchange: 'querySmallGroupWeeklyAttendance()',
    className: 'h-[28px] px-2 rounded-lg border border-gray-300 dark:border-slate-600 bg-gray-100 dark:bg-slate-800 text-[11px] font-bold text-navy dark:text-gold'
  });

  return `
    <div id="sg-weekly-attendance-root" class="space-y-2">
      <div class="p-2 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 space-y-1.5">
        <div class="flex flex-wrap items-center justify-between gap-1.5">
          <div class="flex items-center gap-1">
            <span class="px-2 py-1 rounded-md bg-gray-200/90 dark:bg-slate-700 text-[11px] font-bold text-navy dark:text-white">소그룹</span>
            ${groupSelectHtml}
          </div>
          <div class="flex items-center gap-1">
            <button type="button" onclick="querySmallGroupWeeklyAttendance()"
              class="h-[28px] px-2.5 rounded-md bg-gray-200 hover:bg-gray-300 dark:bg-slate-700 dark:hover:bg-slate-600 border border-gray-300 dark:border-slate-600 text-[11px] font-bold text-navy dark:text-white transition">
              조회
            </button>
            <button type="button" onclick="saveSmallGroupWeeklyAttendance()"
              class="h-[28px] px-2.5 rounded-md bg-navy hover:opacity-90 dark:bg-gold text-white dark:text-navyDark border border-navy dark:border-gold text-[11px] font-bold transition">
              저장
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
          <div class="flex flex-wrap items-center gap-1">
            <span class="px-2 py-0.5 rounded-md bg-gray-200/90 dark:bg-slate-700 font-bold text-navy dark:text-white">리더</span>
            <span id="sg-weekly-leader-text"
              class="inline-flex items-center h-[26px] px-2 rounded-md bg-gray-100 dark:bg-slate-800 border border-gray-300 dark:border-slate-600 font-bold text-navy dark:text-gold">
              ${escapeHtml(leaderName)}
            </span>
            <span id="sg-weekly-week-badge"
              class="inline-flex items-center h-[26px] px-2 rounded-md bg-gray-200/90 dark:bg-slate-700 border border-gray-300 dark:border-slate-600 font-bold text-navy dark:text-white">
              ${escapeHtml(weekLabel)}
            </span>
          </div>

          <div class="flex items-center gap-1">
            <span id="sg-weekly-short-date"
              class="inline-flex items-center h-[26px] px-2 rounded-md bg-gray-200/90 dark:bg-slate-700 border border-gray-300 dark:border-slate-600 font-bold text-navy dark:text-white">
              ${escapeHtml(sabbathShortLabel)}
            </span>
            <input id="sg-weekly-date-input" type="date" value="${escapeHtml(sabbathYmd)}"
              onchange="onSmallGroupWeeklyDateChange(this.value)"
              class="h-[26px] px-1.5 rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px]" />
          </div>
        </div>
      </div>

      <div class="flex items-center justify-between px-0.5 text-[10px] text-gray-500 dark:text-slate-400">
        <span>안식일(토) 자동선택 · ${ABSENTEE_SHEET_NAME} 출석전환 양방향 연동</span>
        <span id="sg-weekly-count-text" class="font-semibold">총 ${(data?.rows || []).length}명</span>
      </div>

      <div id="sg-weekly-table-container">
        ${renderWeeklyAttendanceTableHtml(data?.rows || [], isMobile)}
      </div>
    </div>
  `;
}

export function onSmallGroupWeeklyDateChange(dateStr) {
  const sabbathYmd = snapToSabbathYMD(dateStr);
  const dateInput = document.getElementById('sg-weekly-date-input');
  const weekBadge = document.getElementById('sg-weekly-week-badge');
  const shortDateEl = document.getElementById('sg-weekly-short-date');
  if (dateInput && dateInput.value !== sabbathYmd) {
    dateInput.value = sabbathYmd;
  }
  if (weekBadge) weekBadge.textContent = getQuarterAndWeekLabel(sabbathYmd);
  if (shortDateEl) shortDateEl.textContent = formatSabbathShortLabel(sabbathYmd);
  if (window._sgWeeklyState) {
    window._sgWeeklyState.dateStr = sabbathYmd;
  }
}

export async function querySmallGroupWeeklyAttendance() {
  const groupVal = document.getElementById('sg-weekly-group-select')?.value || window._sgWeeklyState.groupName || '소망반';
  const rawDateVal = document.getElementById('sg-weekly-date-input')?.value || window._sgWeeklyState.dateStr || getTodayYmdLocal();
  const sabbathVal = snapToSabbathYMD(rawDateVal);

  const dateInput = document.getElementById('sg-weekly-date-input');
  if (dateInput && dateInput.value !== sabbathVal) {
    dateInput.value = sabbathVal;
  }

  const container = document.getElementById('sg-weekly-table-container');
  if (container) {
    container.innerHTML = `<div class="py-5 text-center text-xs text-gray-500">⏳ 반원 출석 현황을 불러오는 중...</div>`;
  }

  const nextState = await fetchWeeklyAttendanceData({ groupName: groupVal, dateStr: sabbathVal });
  const leaderEl = document.getElementById('sg-weekly-leader-text');
  const weekEl = document.getElementById('sg-weekly-week-badge');
  const shortDateEl = document.getElementById('sg-weekly-short-date');
  const countEl = document.getElementById('sg-weekly-count-text');

  if (leaderEl) leaderEl.textContent = nextState.leaderName || '-';
  if (weekEl) weekEl.textContent = getQuarterAndWeekLabel(nextState.dateStr);
  if (shortDateEl) shortDateEl.textContent = formatSabbathShortLabel(nextState.dateStr);
  if (countEl) countEl.textContent = `총 ${nextState.rows.length}명`;
  if (container) {
    container.innerHTML = renderWeeklyAttendanceTableHtml(nextState.rows, getViewMode() === 'MOBILE_COMPACT');
  }
}

function findMatchingRows(rows = [], dateStr, userId, memberName) {
  const dt = normalizeDateYMD(dateStr);
  const uid = String(userId || '').trim().toLowerCase();
  const name = sanitizeMemberName(memberName || '').trim().toLowerCase();
  if (!dt) return [];

  return (Array.isArray(rows) ? rows : []).filter(r => {
    const rDate = normalizeDateYMD(r['예배일자'] || r['일자'] || r.date || '');
    if (rDate !== dt) return false;
    const rUid = String(r['User_ID'] || r['userId'] || '').trim().toLowerCase();
    const rName = sanitizeMemberName(r['성명'] || r['이름'] || r.member || '').trim().toLowerCase();
    return (uid && rUid === uid) || (name && rName === name);
  });
}

export async function saveSmallGroupWeeklyAttendance() {
  const currentRows = window._sgWeeklyState?.rows || [];
  const groupName = normalizeGroupName(
    document.getElementById('sg-weekly-group-select')?.value || window._sgWeeklyState?.groupName || '소망반'
  );
  const dateStr = snapToSabbathYMD(
    document.getElementById('sg-weekly-date-input')?.value || window._sgWeeklyState?.dateStr || getTodayYmdLocal()
  );
  const weekLabel = getQuarterAndWeekLabel(dateStr);

  if (!currentRows.length) {
    alert('저장할 반원 목록이 없습니다.');
    return;
  }

  const statusEls = Array.from(document.querySelectorAll('.sg-att-status'));
  const reasonEls = Array.from(document.querySelectorAll('.sg-att-reason'));

  const payloadItems = currentRows.map((row, idx) => {
    const status = normalizeAttendanceStatus(statusEls[idx]?.value || row.status);
    const reason = status === '결석' ? String(reasonEls[idx]?.value ?? row.reason ?? '').trim() : '';
    return {
      ...row,
      groupName,
      dateStr,
      weekLabel,
      status,
      reason
    };
  });

  if (!state?.currentIdToken) {
    window._sgWeeklyState.rows = payloadItems;
    const absCount = payloadItems.filter(i => i.status === '결석').length;
    alert(`✅ [시연] ${groupName} (${formatSabbathShortLabel(dateStr)}) ${payloadItems.length}명 반영 (결석생 ${absCount}명)`);
    return;
  }

  let existingAttRows = window._sgWeeklyState?.logs || [];
  let existingAbsRows = window._sgWeeklyState?.absenteeLogs || [];
  try {
    const [latestAttRes, latestAbsRes] = await Promise.all([
      callApi('querySheet', { sheetName: 'Attendance_Log' }),
      callApi('querySheet', { sheetName: ABSENTEE_SHEET_NAME }).catch(() => null)
    ]);
    if (latestAttRes && latestAttRes.ok && Array.isArray(latestAttRes.rows)) {
      existingAttRows = latestAttRes.rows;
    }
    if (latestAbsRes && latestAbsRes.ok && Array.isArray(latestAbsRes.rows)) {
      existingAbsRows = latestAbsRes.rows;
    }
  } catch (e) {}

  const actorName = sanitizeMemberName(state?.currentUserProfile?.name || '리더');

  let savedAttCount = 0;
  let updatedAttCount = 0;
  let skippedAttCount = 0;
  let savedAbsCount = 0;
  let convertedAbsCount = 0;

  for (const item of payloadItems) {
    const matchedAttRows = findMatchingRows(existingAttRows, dateStr, item.userId, item.member);
    const matchedAbsRows = findMatchingRows(existingAbsRows, dateStr, item.userId, item.member);
    const isConvertedInSheet = matchedAbsRows.some(r => String(r['돌봄상태'] || '').trim() === '출석전환');
    const effectiveStatus = (isConvertedInSheet && item.status === '결석') ? '출석' : item.status;

    if (matchedAttRows.length > 0) {
      const primaryAtt = matchedAttRows[0];
      const attRecordId = String(primaryAtt['Record_ID'] || primaryAtt['recordId'] || item.recordId || '').trim();
      const prevStatus = normalizeAttendanceStatus(primaryAtt['출석상태'] || primaryAtt['출석여부'] || '');

      if (attRecordId && prevStatus !== effectiveStatus) {
        try {
          const updAttRes = await callApi('updateRow', {
            sheetName: 'Attendance_Log',
            keyField: 'Record_ID',
            keyValue: attRecordId,
            rowNumber: primaryAtt._rowNumber || undefined,
            updates: {
              '출석상태': effectiveStatus,
              '입력자': actorName
            }
          });
          if (updAttRes && updAttRes.ok) {
            updatedAttCount += 1;
            primaryAtt['출석상태'] = effectiveStatus;
          } else {
            skippedAttCount += 1;
          }
        } catch (e) {
          skippedAttCount += 1;
        }
      } else {
        skippedAttCount += 1;
      }
    } else {
      const res = await callApi('insertRow', {
        sheetName: 'Attendance_Log',
        record: {
          Record_ID: `ATT-${Date.now()}-${item.no}`,
          '예배일자': dateStr,
          '예배구분(화/금/안)': '안식일예배',
          User_ID: item.userId || '',
          '성명': item.member,
          '소속반': groupName,
          '출석상태': effectiveStatus,
          '입력자': actorName
        }
      });
      if (res && res.ok) {
        savedAttCount += 1;
        existingAttRows.push({
          Record_ID: res.record?.Record_ID || `ATT-${Date.now()}-${item.no}`,
          '예배일자': dateStr,
          User_ID: item.userId || '',
          '성명': item.member,
          '소속반': groupName,
          '출석상태': effectiveStatus
        });
      }
    }

    if (effectiveStatus === '결석') {
      if (matchedAbsRows.length === 0) {
        try {
          const absRes = await callApi('insertRow', {
            sheetName: ABSENTEE_SHEET_NAME,
            record: {
              Absent_ID: `ABS-${Date.now()}-${item.no}`,
              '예배일자': dateStr,
              '기수주차': weekLabel,
              '소속반': groupName,
              User_ID: item.userId || '',
              '성명': item.member,
              '결석사유': item.reason,
              '돌봄상태': '미확인',
              '입력자': actorName
            }
          });
          if (absRes && absRes.ok) {
            savedAbsCount += 1;
            existingAbsRows.push({
              Absent_ID: absRes.record?.Absent_ID || `ABS-${Date.now()}-${item.no}`,
              '예배일자': dateStr,
              User_ID: item.userId || '',
              '성명': item.member,
              '결석사유': item.reason,
              '돌봄상태': '미확인'
            });
          }
        } catch (e) {
          console.warn('[SmallGroupWeeklyAttendanceModule] Absentee_Care 저장 스킵:', e);
        }
      } else {
        const primaryAbs = matchedAbsRows[0];
        const absId = String(primaryAbs['Absent_ID'] || primaryAbs['absentId'] || '').trim();
        const updates = {};
        if (item.reason && item.reason !== String(primaryAbs['결석사유'] || '').trim()) {
          updates['결석사유'] = item.reason;
        }
        if (absId && Object.keys(updates).length > 0) {
          try {
            await callApi('updateRow', {
              sheetName: ABSENTEE_SHEET_NAME,
              keyField: 'Absent_ID',
              keyValue: absId,
              rowNumber: primaryAbs._rowNumber || undefined,
              updates
            });
            Object.assign(primaryAbs, updates);
          } catch (e) {}
        }
      }
    } else if (matchedAbsRows.length > 0) {
      for (const absRow of matchedAbsRows) {
        const absId = String(absRow['Absent_ID'] || absRow['absentId'] || '').trim();
        const currentCare = String(absRow['돌봄상태'] || '').trim();
        if (!absId || currentCare === '출석전환') continue;
        try {
          const convRes = await callApi('updateRow', {
            sheetName: ABSENTEE_SHEET_NAME,
            keyField: 'Absent_ID',
            keyValue: absId,
            rowNumber: absRow._rowNumber || undefined,
            updates: {
              '돌봄상태': '출석전환'
            }
          });
          if (convRes && convRes.ok) {
            convertedAbsCount += 1;
            absRow['돌봄상태'] = '출석전환';
          }
        } catch (e) {
          console.warn('[SmallGroupWeeklyAttendanceModule] 출석전환 갱신 스킵:', e);
        }
      }
    }
  }

  alert(
    `✅ ${groupName} (${formatSabbathShortLabel(dateStr)})\n` +
    `- 출석 신규 ${savedAttCount}건 · 변경 ${updatedAttCount}건 · 유지 ${skippedAttCount}건\n` +
    `- 결석생 신규 ${savedAbsCount}건 · 출석전환 ${convertedAbsCount}건`
  );
  await querySmallGroupWeeklyAttendance();
}

if (typeof window !== 'undefined') {
  window.querySmallGroupWeeklyAttendance = querySmallGroupWeeklyAttendance;
  window.saveSmallGroupWeeklyAttendance = saveSmallGroupWeeklyAttendance;
  window.onSmallGroupWeeklyDateChange = onSmallGroupWeeklyDateChange;
  window.onSmallGroupStatusChange = onSmallGroupStatusChange;
}

export class SmallGroupWeeklyAttendanceModule extends BaseModule {
  constructor(opts = {}) {
    super({
      menuId: opts.menuId || 'PGM_SMALLGROUP_ATTENDANCE',
      title: opts.title || '소그룹 주차별 출석 등록·조회',
      minRole: opts.minRole || 2,
      viewMode: opts.viewMode || getViewMode(),
      container: opts.container || null
    });
  }

  async fetchData() {
    return fetchWeeklyAttendanceData();
  }

  renderDesktop(data) {
    return renderWeeklyAttendanceViewHtml(data, false);
  }

  renderMobile(data) {
    return renderWeeklyAttendanceViewHtml(data, true);
  }
}