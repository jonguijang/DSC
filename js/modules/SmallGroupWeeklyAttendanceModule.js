// SmallGroupWeeklyAttendanceModule.js - 소그룹반별 리더/부리더 주차별 반원 출석 등록·조회 모듈
import { ROLE_LEVEL } from '../core/config.js';
import { state, sanitizeMemberName, getViewMode } from '../core/state.js';
import { callApi } from '../core/api.js';
import { BaseModule } from '../core/BaseModule.js';
import { loadSmallGroupList, getSmallGroupListSync, renderSmallGroupSelectHtml } from './SmallGroupSelectModule.js';

const ATTENDANCE_STATUS_OPTIONS = ['출석', '결석', '지각'];
const ABSENTEE_SHEET_NAME = 'Absentee_Care';
const MAX_BACKDATE_DAYS = 7; // 직전 안식일(7일)까지만 일반 허용

let isSavingWeeklyAttendance = false;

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

function diffDaysYmd(fromYmd, toYmd) {
  const d1 = parseYmdToDate(fromYmd);
  const d2 = parseYmdToDate(toYmd);
  if (!d1 || !d2) return 0;
  const utc1 = Date.UTC(d1.getFullYear(), d1.getMonth(), d1.getDate());
  const utc2 = Date.UTC(d2.getFullYear(), d2.getMonth(), d2.getDate());
  return Math.floor((utc2 - utc1) / 86400000);
}

function makeUniqueRecordId(prefix, no) {
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${Date.now()}-${no}-${rand}`;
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

function isStaffOrAbove() {
  return (ROLE_LEVEL[state?.currentRole] || 1) >= 3;
}

/**
 * 저장 가능 여부 및 사유 계산
 */
export function evaluateSavePermission({ targetSabbathYmd, hasSavedRecords, isCurrentOrUpcomingSabbath }) {
  const anchorSabbath = snapToSabbathYMD(getTodayYmdLocal());
  const targetSabbath = snapToSabbathYMD(targetSabbathYmd);
  const daysOlderThanAnchor = diffDaysYmd(targetSabbath, anchorSabbath);
  const staff = isStaffOrAbove();

  if (daysOlderThanAnchor < 0) {
    if (!staff) {
      return {
        allowed: false,
        requiresStaffOverride: false,
        reason: `미래 안식일(${targetSabbath}) 출석은 등록할 수 없습니다.`
      };
    }
    return {
      allowed: true,
      requiresStaffOverride: true,
      reason: `직원 권한 미래일자(${targetSabbath}) 등록`
    };
  }

  if (daysOlderThanAnchor > MAX_BACKDATE_DAYS) {
    if (!staff) {
      return {
        allowed: false,
        requiresStaffOverride: false,
        reason: `직전 안식일(${MAX_BACKDATE_DAYS}일 이내)이 지난 일자(${targetSabbath})는 마감되었습니다. 직원(Lv.3+) 이상만 처리할 수 있습니다.`
      };
    }
    return {
      allowed: true,
      requiresStaffOverride: true,
      reason: `직원 권한 마감일(${targetSabbath}) 초과 소급 저장`
    };
  }

  if (!isCurrentOrUpcomingSabbath && hasSavedRecords && !staff) {
    return {
      allowed: false,
      requiresStaffOverride: false,
      reason: `이미 저장된 과거 안식일(${targetSabbath}) 기록 수정은 직원(Lv.3+) 이상만 가능합니다.`
    };
  }

  return {
    allowed: true,
    requiresStaffOverride: false,
    reason: ''
  };
}

window._sgWeeklyState = window._sgWeeklyState || {
  groupName: '소망반',
  dateStr: snapToSabbathYMD(getTodayYmdLocal()),
  leaderName: '',
  members: [],
  logs: [],
  absenteeLogs: [],
  rows: [],
  hasSavedRecords: false,
  savedRecordCount: 0,
  lastRecorder: ''
};

function findLeaderForGroup(groupName, groupItems = [], usersRows = []) {
  const cleanGroup = normalizeGroupName(groupName);
  const matchedGroup = (groupItems || []).find(g => normalizeGroupName(g.name) === cleanGroup);

  if (matchedGroup && String(matchedGroup.leader || '').trim()) {
    return String(matchedGroup.leader).trim();
  }

  if (matchedGroup && Array.isArray(matchedGroup.subLeaders) && matchedGroup.subLeaders.length > 0) {
    return String(matchedGroup.subLeaders[0]).trim();
  }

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

  const groupDateLogs = dateLogs.filter(r => {
    const rGroup = normalizeGroupName(r['소속반'] || r['소그룹반'] || r['반'] || r.groupNo || '');
    return !rGroup || rGroup === targetGroup;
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
  let lastRecorder = '';

  groupDateLogs.forEach(r => {
    const uid = String(r['User_ID'] || r['userId'] || '').trim().toLowerCase();
    const mName = sanitizeMemberName(r['성명'] || r['이름'] || r.member || '').trim();
    const recorder = sanitizeMemberName(r['입력자'] || r.enteredBy || '').trim();
    if (recorder) lastRecorder = recorder;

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
      member: mName,
      isSaved: true
    };
    if (uid) logByUserId.set(uid, entry);
    if (mName) logByName.set(mName, entry);
  });

  let rows;
  if (members.length) {
    rows = members.map((m, idx) => {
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
        recordId: matchedLog?.recordId || '',
        isSaved: Boolean(matchedLog)
      };
    });
  } else {
    rows = groupDateLogs.map((r, idx) => {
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
        recordId: String(r['Record_ID'] || r['recordId'] || '').trim(),
        isSaved: true
      };
    });
  }

  const savedRecordCount = rows.filter(r => r.isSaved).length || groupDateLogs.length;
  return {
    rows,
    hasSavedRecords: savedRecordCount > 0,
    savedRecordCount,
    lastRecorder
  };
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
    { Record_ID: 'ATT-SAMPLE-1', 예배일자: selectedDate, User_ID: 'u_hong', 성명: '홍길동', 소속반: '소망반', 출석상태: '출석', 결석사유: '', 입력자: '리더샘플' },
    { Record_ID: 'ATT-SAMPLE-2', 예배일자: selectedDate, User_ID: 'u_yu', 성명: '유관순', 소속반: '소망반', 출석상태: '결석', 결석사유: '', 입력자: '리더샘플' },
    { Record_ID: 'ATT-SAMPLE-3', 예배일자: selectedDate, User_ID: 'u_kang', 성명: '강감찬', 소속반: '소망반', 출석상태: '지각', 결석사유: '', 입력자: '리더샘플' }
  ];

  if (!state?.currentIdToken) {
    const leaderName = findLeaderForGroup(selectedGroup, groups, sampleUsers);
    const built = buildWeeklyAttendanceRows({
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
      rows: built.rows,
      hasSavedRecords: built.hasSavedRecords,
      savedRecordCount: built.savedRecordCount,
      lastRecorder: built.lastRecorder,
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
  const built = buildWeeklyAttendanceRows({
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
    rows: built.rows,
    hasSavedRecords: built.hasSavedRecords,
    savedRecordCount: built.savedRecordCount,
    lastRecorder: built.lastRecorder,
    isLive
  };
  window._sgWeeklyState = nextState;
  return nextState;
}

function renderWorkStatusBadgeHtml(data) {
  const hasSaved = Boolean(data?.hasSavedRecords);
  const count = Number(data?.savedRecordCount || 0);
  const recorder = String(data?.lastRecorder || '').trim();
  const titleAttr = recorder ? ` title="최근 입력자: ${escapeHtml(recorder)}"` : '';

  if (hasSaved) {
    return `
      <span id="sg-weekly-work-badge"${titleAttr}
        class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap shrink-0 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-800">
        ✓ 완료 (${count}건)
      </span>
    `;
  }
  return `
    <span id="sg-weekly-work-badge"
      class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap shrink-0 bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-gold border border-amber-300/70 dark:border-amber-800">
      • 미등록
    </span>
  `;
}

function updateSelectedAttendanceCountText() {
  const el = document.getElementById('sg-weekly-selected-count');
  if (!el) return;
  const checkedCount = document.querySelectorAll('.sg-att-check:checked').length;
  el.textContent = `선택 ${checkedCount}명 저장대상`;
}

export function syncSmallGroupSelectAllState() {
  const allChecks = Array.from(document.querySelectorAll('.sg-att-check'));
  const selectAll = document.getElementById('sg-att-check-all');
  if (selectAll) {
    if (!allChecks.length) {
      selectAll.checked = false;
      selectAll.indeterminate = false;
    } else {
      const checkedCount = allChecks.filter(c => c.checked).length;
      selectAll.checked = checkedCount === allChecks.length;
      selectAll.indeterminate = checkedCount > 0 && checkedCount < allChecks.length;
    }
  }
  updateSelectedAttendanceCountText();
}

export function toggleSelectAllSmallGroupRows(checked) {
  const isChecked = Boolean(checked);
  document.querySelectorAll('.sg-att-check').forEach(chk => {
    chk.checked = isChecked;
  });
  syncSmallGroupSelectAllState();
}

export function markSmallGroupRowChecked(idx) {
  const chk = document.querySelector(`.sg-att-check[data-row-index="${idx}"]`);
  if (chk && !chk.checked) {
    chk.checked = true;
  }
  syncSmallGroupSelectAllState();
}

export function onSmallGroupStatusChange(idx, newStatus) {
  const status = normalizeAttendanceStatus(newStatus);
  const isAbsent = status === '결석';
  const reasonEl = document.querySelector(`.sg-att-reason[data-row-index="${idx}"]`);
  if (reasonEl) {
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
  markSmallGroupRowChecked(idx);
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

  const renderRowCheckbox = (idx) => `
    <input type="checkbox" data-row-index="${idx}"
      onchange="syncSmallGroupSelectAllState()"
      class="sg-att-check w-3.5 h-3.5 accent-amber-600 dark:accent-amber-400 cursor-pointer rounded shrink-0" />
  `;

  const renderRowStateTag = (row) => {
    if (row.isSaved) {
      return `<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">기저장</span>`;
    }
    return `<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700">신규</span>`;
  };

  const renderStatusSelect = (row, idx, compact = false) => `
    <select data-row-index="${idx}" name="status_${idx}"
      onchange="onSmallGroupStatusChange(${idx}, this.value)"
      class="sg-att-status w-full ${compact ? 'h-[26px] px-1 text-[10px]' : 'h-[28px] px-2 text-xs'} rounded border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold">
      ${ATTENDANCE_STATUS_OPTIONS.map(opt =>
        `<option value="${escapeHtml(opt)}" ${row.status === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`
      ).join('')}
    </select>
  `;

  const renderReasonInput = (row, idx, compact = false) => {
    const isAbsent = row.status === '결석';
    const heightCls = compact ? 'h-[26px] text-[10px]' : 'h-[28px] text-xs';
    const activeCls = isAbsent
      ? `sg-att-reason w-full ${heightCls} px-2 rounded border border-amber-400 dark:border-gold bg-white dark:bg-slate-900 text-navy dark:text-white focus:outline-none`
      : `sg-att-reason w-full ${heightCls} px-2 rounded border border-gray-200 dark:border-slate-700 bg-gray-100/80 dark:bg-slate-800/60 text-gray-400 dark:text-slate-500 cursor-not-allowed`;
    return `
      <input data-row-index="${idx}" name="reason_${idx}" type="text"
        value="${escapeHtml(isAbsent ? (row.reason || '') : '')}"
        ${isAbsent ? '' : 'disabled'}
        placeholder="${isAbsent ? '결석사유 입력' : '결석 선택 시 입력'}"
        oninput="markSmallGroupRowChecked(${idx})"
        class="${activeCls}" />
    `;
  };

  if (isMobile) {
    return `
      <div class="border border-gray-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
        <div class="grid grid-cols-12 items-center gap-1 px-2 py-1.5 bg-gray-200/90 dark:bg-slate-800 border-b border-gray-300 dark:border-slate-700 text-[10px] font-bold text-navy dark:text-white">
          <div class="col-span-5 flex items-center gap-1 truncate">
            <input id="sg-att-check-all" type="checkbox" onchange="toggleSelectAllSmallGroupRows(this.checked)"
              title="전체 선택" class="w-3.5 h-3.5 accent-amber-600 dark:accent-amber-400 cursor-pointer rounded shrink-0" />
            <span class="truncate">반원</span>
          </div>
          <div class="col-span-3 text-center">출석여부</div>
          <div class="col-span-4 pl-1">결석사유</div>
        </div>
        <div class="divide-y divide-gray-200/80 dark:divide-slate-800">
          ${list.map((r, idx) => `
            <div class="grid grid-cols-12 items-center gap-1 px-2 py-1 text-[11px] ${r.isSaved ? 'bg-emerald-50/25 dark:bg-emerald-950/10' : ''}">
              <div class="col-span-5 flex items-center gap-1 font-semibold text-navy dark:text-white truncate">
                ${renderRowCheckbox(idx)}
                <span class="text-gray-400 text-[10px]">${r.no}.</span>
                <span class="truncate">${escapeHtml(r.member)}</span>${renderRowStateTag(r)}
              </div>
              <div class="col-span-3">${renderStatusSelect(r, idx, true)}</div>
              <div class="col-span-4">${renderReasonInput(r, idx, true)}</div>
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
            <th class="p-2 text-center font-bold w-10 border-r border-gray-300/70 dark:border-slate-700">
              <input id="sg-att-check-all" type="checkbox" onchange="toggleSelectAllSmallGroupRows(this.checked)"
                title="전체 선택" class="w-3.5 h-3.5 accent-amber-600 dark:accent-amber-400 cursor-pointer rounded" />
            </th>
            <th class="p-2 text-center font-bold w-12 border-r border-gray-300/70 dark:border-slate-700">NO</th>
            <th class="p-2 text-left font-bold w-44 border-r border-gray-300/70 dark:border-slate-700">성명</th>
            <th class="p-2 text-center font-bold w-32 border-r border-gray-300/70 dark:border-slate-700">출석여부</th>
            <th class="p-2 text-left font-bold">결석사유</th>
          </tr>
        </thead>
        <tbody>
          ${list.map((r, idx) => `
            <tr class="border-b border-gray-200/80 dark:border-slate-800 ${r.isSaved ? 'bg-emerald-50/25 dark:bg-emerald-950/10' : 'bg-white dark:bg-slate-900'}">
              <td class="p-1.5 text-center border-r border-gray-200/70 dark:border-slate-800">${renderRowCheckbox(idx)}</td>
              <td class="p-1.5 text-center font-mono border-r border-gray-200/70 dark:border-slate-800">${r.no}</td>
              <td class="p-1.5 font-semibold border-r border-gray-200/70 dark:border-slate-800 whitespace-nowrap">${escapeHtml(r.member)}${renderRowStateTag(r)}</td>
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
  const extraGroups = getSmallGroupListSync([]).map(g => g.name);

  const anchorSabbath = snapToSabbathYMD(getTodayYmdLocal());
  const isCurrentOrUpcoming = diffDaysYmd(sabbathYmd, anchorSabbath) <= 0;
  const perm = evaluateSavePermission({
    targetSabbathYmd: sabbathYmd,
    hasSavedRecords: Boolean(data?.hasSavedRecords),
    isCurrentOrUpcomingSabbath: isCurrentOrUpcoming
  });

  const groupSelectHtml = renderSmallGroupSelectHtml({
    id: 'sg-weekly-group-select',
    selectedValue: groupName,
    includeAllOption: false,
    extraGroups,
    onchange: 'querySmallGroupWeeklyAttendance()',
    className: 'h-[26px] px-1.5 rounded-lg border border-gray-300 dark:border-slate-600 bg-gray-100 dark:bg-slate-800 text-[11px] font-bold text-navy dark:text-gold max-w-[96px]'
  });

  return `
    <div id="sg-weekly-attendance-root" class="space-y-2">
      <div class="p-2 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 space-y-1.5">
        <div class="flex items-center justify-between gap-1">
          <div class="flex items-center gap-1 min-w-0">
            <span class="px-1.5 py-0.5 rounded-md bg-gray-200/90 dark:bg-slate-700 text-[11px] font-bold text-navy dark:text-white shrink-0">소그룹</span>
            ${groupSelectHtml}
            ${renderWorkStatusBadgeHtml(data)}
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="querySmallGroupWeeklyAttendance()"
              class="h-[26px] px-2 rounded-md bg-gray-200 hover:bg-gray-300 dark:bg-slate-700 dark:hover:bg-slate-600 border border-gray-300 dark:border-slate-600 text-[11px] font-bold text-navy dark:text-white whitespace-nowrap transition">
              조회
            </button>
            <button type="button" onclick="saveSmallGroupWeeklyAttendance()"
              class="h-[26px] px-2 rounded-md bg-navy hover:opacity-90 dark:bg-gold text-white dark:text-navyDark border border-navy dark:border-gold text-[11px] font-bold whitespace-nowrap transition">
              선택 저장
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-1 text-[11px]">
          <div class="flex items-center gap-1">
            <span class="px-1.5 py-0.5 rounded-md bg-gray-200/90 dark:bg-slate-700 font-bold text-navy dark:text-white shrink-0">리더</span>
            <span id="sg-weekly-leader-text"
              class="inline-flex items-center h-[26px] px-2 rounded-md bg-gray-100 dark:bg-slate-800 border border-gray-300 dark:border-slate-600 font-bold text-navy dark:text-gold whitespace-nowrap">
              ${escapeHtml(leaderName)}
            </span>
            <span id="sg-weekly-week-badge"
              class="inline-flex items-center h-[26px] px-1.5 rounded-md bg-gray-200/90 dark:bg-slate-700 border border-gray-300 dark:border-slate-600 font-bold text-navy dark:text-white whitespace-nowrap">
              ${escapeHtml(weekLabel)}
            </span>
          </div>

          <input id="sg-weekly-date-input" type="date" value="${escapeHtml(sabbathYmd)}"
            onchange="onSmallGroupWeeklyDateChange(this.value)"
            class="h-[26px] px-1.5 rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] shrink-0" />
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-1 px-0.5 text-[10px] text-gray-500 dark:text-slate-400">
        <div class="flex items-center gap-2">
          <span id="sg-weekly-policy-hint">
            ${perm.allowed
              ? (perm.requiresStaffOverride ? `⚠️ ${escapeHtml(perm.reason)}` : `체크 항목만 저장 · ${ABSENTEE_SHEET_NAME} 출석전환 양방향 연동`)
              : `🔒 ${escapeHtml(perm.reason)}`}
          </span>
          <span id="sg-weekly-selected-count" class="font-bold text-navy dark:text-gold">선택 0명 저장대상</span>
        </div>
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
  if (dateInput && dateInput.value !== sabbathYmd) {
    dateInput.value = sabbathYmd;
  }
  if (weekBadge) weekBadge.textContent = getQuarterAndWeekLabel(sabbathYmd);
  if (window._sgWeeklyState) {
    window._sgWeeklyState.dateStr = sabbathYmd;
  }
  querySmallGroupWeeklyAttendance();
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
  const countEl = document.getElementById('sg-weekly-count-text');
  const badgeEl = document.getElementById('sg-weekly-work-badge');
  const hintEl = document.getElementById('sg-weekly-policy-hint');

  if (leaderEl) leaderEl.textContent = nextState.leaderName || '-';
  if (weekEl) weekEl.textContent = getQuarterAndWeekLabel(nextState.dateStr);
  if (countEl) countEl.textContent = `총 ${nextState.rows.length}명`;
  if (badgeEl) {
    const tempWrap = document.createElement('div');
    tempWrap.innerHTML = renderWorkStatusBadgeHtml(nextState);
    if (tempWrap.firstElementChild) badgeEl.replaceWith(tempWrap.firstElementChild);
  }

  const anchorSabbath = snapToSabbathYMD(getTodayYmdLocal());
  const isCurrentOrUpcoming = diffDaysYmd(nextState.dateStr, anchorSabbath) <= 0;
  const perm = evaluateSavePermission({
    targetSabbathYmd: nextState.dateStr,
    hasSavedRecords: Boolean(nextState.hasSavedRecords),
    isCurrentOrUpcomingSabbath: isCurrentOrUpcoming
  });
  if (hintEl) {
    hintEl.textContent = perm.allowed
      ? (perm.requiresStaffOverride
          ? `⚠️ ${perm.reason}`
          : `체크 항목만 저장 · ${ABSENTEE_SHEET_NAME} 출석전환 양방향 연동`)
      : `🔒 ${perm.reason}`;
  }

  if (container) {
    container.innerHTML = renderWeeklyAttendanceTableHtml(nextState.rows, getViewMode() === 'MOBILE_COMPACT');
  }
  syncSmallGroupSelectAllState();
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

async function upsertSingleMemberAttendance_({
  item,
  groupName,
  dateStr,
  weekLabel,
  actorName,
  existingAttRows,
  existingAbsRows
}) {
  const matchedAttRows = findMatchingRows(existingAttRows, dateStr, item.userId, item.member);
  const matchedAbsRows = findMatchingRows(existingAbsRows, dateStr, item.userId, item.member);
  const isConvertedInSheet = matchedAbsRows.some(r => String(r['돌봄상태'] || '').trim() === '출석전환');
  const effectiveStatus = (isConvertedInSheet && item.status === '결석') ? '출석' : item.status;

  let savedAtt = 0;
  let updatedAtt = 0;
  let skippedAtt = 0;
  let savedAbs = 0;
  let convertedAbs = 0;

  if (matchedAttRows.length > 0) {
    const primaryAtt = matchedAttRows[0];
    const attRecordId = String(primaryAtt['Record_ID'] || primaryAtt['recordId'] || item.recordId || '').trim();
    const prevStatus = normalizeAttendanceStatus(primaryAtt['출석상태'] || primaryAtt['출석여부'] || '');

    if (attRecordId && prevStatus !== effectiveStatus) {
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
      if (updAttRes && updAttRes.ok !== false) {
        updatedAtt += 1;
        primaryAtt['출석상태'] = effectiveStatus;
        primaryAtt['입력자'] = actorName;
      } else {
        skippedAtt += 1;
      }
    } else {
      skippedAtt += 1;
    }
  } else {
    const newAttId = makeUniqueRecordId('ATT', item.no);
    const res = await callApi('insertRow', {
      sheetName: 'Attendance_Log',
      record: {
        Record_ID: newAttId,
        '예배일자': dateStr,
        '예배구분(화/금/안)': '안식일예배',
        User_ID: item.userId || '',
        '성명': item.member,
        '소속반': groupName,
        '출석상태': effectiveStatus,
        '입력자': actorName
      }
    });
    if (res && res.ok !== false) {
      savedAtt += 1;
      existingAttRows.push({
        Record_ID: res.record?.Record_ID || newAttId,
        '예배일자': dateStr,
        User_ID: item.userId || '',
        '성명': item.member,
        '소속반': groupName,
        '출석상태': effectiveStatus,
        '입력자': actorName
      });
    } else {
      throw new Error(res?.error || `${item.member} 출석 저장 실패`);
    }
  }

  if (effectiveStatus === '결석') {
    if (matchedAbsRows.length === 0) {
      const newAbsId = makeUniqueRecordId('ABS', item.no);
      const absRes = await callApi('insertRow', {
        sheetName: ABSENTEE_SHEET_NAME,
        record: {
          Absent_ID: newAbsId,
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
      if (absRes && absRes.ok !== false) {
        savedAbs += 1;
        existingAbsRows.push({
          Absent_ID: absRes.record?.Absent_ID || newAbsId,
          '예배일자': dateStr,
          User_ID: item.userId || '',
          '성명': item.member,
          '결석사유': item.reason,
          '돌봄상태': '미확인'
        });
      }
    } else {
      const primaryAbs = matchedAbsRows[0];
      const absId = String(primaryAbs['Absent_ID'] || primaryAbs['absentId'] || '').trim();
      const updates = {};
      if (item.reason && item.reason !== String(primaryAbs['결석사유'] || '').trim()) {
        updates['결석사유'] = item.reason;
      }
      if (absId && Object.keys(updates).length > 0) {
        await callApi('updateRow', {
          sheetName: ABSENTEE_SHEET_NAME,
          keyField: 'Absent_ID',
          keyValue: absId,
          rowNumber: primaryAbs._rowNumber || undefined,
          updates
        });
        Object.assign(primaryAbs, updates);
      }
    }
  } else if (matchedAbsRows.length > 0) {
    for (const absRow of matchedAbsRows) {
      const absId = String(absRow['Absent_ID'] || absRow['absentId'] || '').trim();
      const currentCare = String(absRow['돌봄상태'] || '').trim();
      if (!absId || currentCare === '출석전환') continue;
      const convRes = await callApi('updateRow', {
        sheetName: ABSENTEE_SHEET_NAME,
        keyField: 'Absent_ID',
        keyValue: absId,
        rowNumber: absRow._rowNumber || undefined,
        updates: {
          '돌봄상태': '출석전환'
        }
      });
      if (convRes && convRes.ok !== false) {
        convertedAbs += 1;
        absRow['돌봄상태'] = '출석전환';
      }
    }
  }

  return { savedAtt, updatedAtt, skippedAtt, savedAbs, convertedAbs };
}

function collectCheckedAttendanceItems(currentRows = []) {
  const checkedIndices = new Set(
    Array.from(document.querySelectorAll('.sg-att-check:checked')).map(chk => Number(chk.dataset.rowIndex))
  );

  const selected = [];
  currentRows.forEach((row, idx) => {
    if (!checkedIndices.has(idx)) return;
    const statusEl = document.querySelector(`.sg-att-status[data-row-index="${idx}"]`);
    const reasonEl = document.querySelector(`.sg-att-reason[data-row-index="${idx}"]`);
    const status = normalizeAttendanceStatus(statusEl?.value || row.status);
    const reason = status === '결석' ? String(reasonEl?.value ?? row.reason ?? '').trim() : '';

    selected.push({
      ...row,
      status,
      reason
    });
  });

  return selected;
}

export async function saveSmallGroupWeeklyAttendance() {
  if (isSavingWeeklyAttendance) {
    alert('현재 출석 저장을 처리 중입니다. 잠시만 기다려 주세요.');
    return;
  }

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

  const payloadItems = collectCheckedAttendanceItems(currentRows).map(item => ({
    ...item,
    groupName,
    dateStr,
    weekLabel
  }));

  if (!payloadItems.length) {
    alert('저장할 반원의 체크박스를 먼저 선택해 주세요.');
    return;
  }

  const anchorSabbath = snapToSabbathYMD(getTodayYmdLocal());
  const isCurrentOrUpcoming = diffDaysYmd(dateStr, anchorSabbath) <= 0;
  const perm = evaluateSavePermission({
    targetSabbathYmd: dateStr,
    hasSavedRecords: Boolean(window._sgWeeklyState?.hasSavedRecords),
    isCurrentOrUpcomingSabbath: isCurrentOrUpcoming
  });

  if (!perm.allowed) {
    alert(`⛔ ${perm.reason}`);
    return;
  }

  if (perm.requiresStaffOverride) {
    const confirmed = confirm(`⚠️ ${perm.reason}\n직원 권한으로 저장을 진행하시겠습니까?`);
    if (!confirmed) return;
  }

  if (!state?.currentIdToken) {
    const byMember = new Map(payloadItems.map(i => [i.member, i]));
    window._sgWeeklyState.rows = currentRows.map(r => {
      const hit = byMember.get(r.member);
      return hit ? { ...r, ...hit, isSaved: true } : r;
    });
    window._sgWeeklyState.hasSavedRecords = true;
    window._sgWeeklyState.savedRecordCount = window._sgWeeklyState.rows.filter(r => r.isSaved).length;
    window._sgWeeklyState.lastRecorder = '시연작성자';
    const absCount = payloadItems.filter(i => i.status === '결석').length;
    alert(`✅ [시연] ${groupName} (${formatSabbathShortLabel(dateStr)}) 선택 ${payloadItems.length}명 반영 (결석생 ${absCount}명)`);
    await querySmallGroupWeeklyAttendance();
    return;
  }

  isSavingWeeklyAttendance = true;
  const saveBtn = document.querySelector('#sg-weekly-attendance-root button[onclick*="saveSmallGroupWeeklyAttendance"]');
  const origBtnText = saveBtn ? saveBtn.textContent : '선택 저장';
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = '저장 중...';
  }

  let savedAttCount = 0;
  let updatedAttCount = 0;
  let skippedAttCount = 0;
  let savedAbsCount = 0;
  let convertedAbsCount = 0;
  const failedMembers = [];

  try {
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

    const chunkSize = 2;
    for (let i = 0; i < payloadItems.length; i += chunkSize) {
      const chunk = payloadItems.slice(i, i + chunkSize);
      if (saveBtn) {
        saveBtn.textContent = `저장 중 (${Math.min(i + chunk.length, payloadItems.length)}/${payloadItems.length})`;
      }

      const results = await Promise.all(
        chunk.map(async (item) => {
          try {
            const r = await upsertSingleMemberAttendance_({
              item,
              groupName,
              dateStr,
              weekLabel,
              actorName,
              existingAttRows,
              existingAbsRows
            });
            return { ok: true, r };
          } catch (err) {
            console.warn(`[SmallGroupWeeklyAttendanceModule] ${item.member} 저장 실패:`, err);
            return { ok: false, member: item.member, error: err?.message || String(err) };
          }
        })
      );

      for (const resItem of results) {
        if (resItem.ok) {
          savedAttCount += resItem.r.savedAtt;
          updatedAttCount += resItem.r.updatedAtt;
          skippedAttCount += resItem.r.skippedAtt;
          savedAbsCount += resItem.r.savedAbs;
          convertedAbsCount += resItem.r.convertedAbs;
        } else {
          failedMembers.push(resItem.member);
        }
      }
    }

    alert(
      `✅ ${groupName} (${formatSabbathShortLabel(dateStr)}) 선택 ${payloadItems.length}명 저장 완료\n` +
      `- 출석 신규 ${savedAttCount}건 · 변경 ${updatedAttCount}건 · 유지 ${skippedAttCount}건\n` +
      `- 결석생 신규 ${savedAbsCount}건 · 출석전환 ${convertedAbsCount}건` +
      (failedMembers.length ? `\n⚠️ 재확인 필요(${failedMembers.length}명): ${failedMembers.join(', ')}` : '')
    );
    await querySmallGroupWeeklyAttendance();
  } catch (fatalErr) {
    alert(`저장 처리 중 오류가 발생했습니다: ${fatalErr?.message || fatalErr}`);
  } finally {
    isSavingWeeklyAttendance = false;
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = origBtnText;
    }
  }
}

if (typeof window !== 'undefined') {
  window.querySmallGroupWeeklyAttendance = querySmallGroupWeeklyAttendance;
  window.saveSmallGroupWeeklyAttendance = saveSmallGroupWeeklyAttendance;
  window.onSmallGroupWeeklyDateChange = onSmallGroupWeeklyDateChange;
  window.onSmallGroupStatusChange = onSmallGroupStatusChange;
  window.toggleSelectAllSmallGroupRows = toggleSelectAllSmallGroupRows;
  window.syncSmallGroupSelectAllState = syncSmallGroupSelectAllState;
  window.markSmallGroupRowChecked = markSmallGroupRowChecked;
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