import { ROLE_DEFS, ROLE_LEVEL, getRoleNameByLevel } from '../core/config.js';
import { state, getViewMode, getDefaultWorshipByDate } from '../core/state.js';
import { callApi, resolveGroupByMemberName } from '../core/api.js';
import {
  validateAttendanceDateAndService,
  normalizeDateYMD,
  AttendanceCheckModule,
  AttendanceInquiryModule,
  AttendanceModule
} from './AttendanceModule.js';
import { SmallGroupWeeklyAttendanceModule } from './SmallGroupWeeklyAttendanceModule.js';
import { AbsenteeCareModule } from './AbsenteeCareModule.js';
import { WeeklyDutyModule } from './WeeklyDutyModule.js';
import { DarakbangModule } from './DarakbangModule.js';
import { OfferingsModule } from './OfferingsModule.js';
import { BookRequestModule } from './BookRequestModule.js';
import { TalentModule } from './TalentModule.js';
import { BgmAdminModule } from './BgmAdminModule.js';
import { getUpcomingWorshipSlots } from './HomeHubModule.js';
import { EApprovalVoucherModule } from './EApprovalVoucherModule.js';
import { BirthdayManageModule } from './BirthdayManageModule.js';

const PORTAL_PROGRAMS_CACHE_KEY = 'dsc_portal_programs_cache_v1';

const ROLE_CODE_TO_MIN_LEVEL = {
  GUEST: 1,
  MEMBER: 2,
  LEADER: 3,
  STAFF: 4,
  ADMIN: 5
};

const PROGRAM_ICON_MAP = {
  PGM_PROG_AUTH: '🛡️',
  PGM_USER_ADMIN: '👥',
  PGM_SYS_LOGS: '📜',
  PGM_WORSHIP_RES: '🎟️',
  PGM_FORECAST: '📊',
  PGM_WOR_ATT: '✅',
  PGM_ATTENDANCE: '✅',
  PGM_ATTENDANCE_INQUIRY: '📊',
  PGM_SMALLGROUP_ATTENDANCE: '📝',
  PGM_ABSENTEE_CARE: '🩺',
  PGM_WEEKLY_DUTY: '📋',
  PGM_BULLETIN: '📰',
  PGM_CALENDAR: '🗓️',
  PGM_TALENT: '🪙',
  PGM_OFFERINGS: '🔒',
  PGM_BOOK_REQ: '📚',
  PGM_SMALLGROUP: '🕊️',
  PGM_PRAYER: '🙏',
  PGM_E_RECEIPT: '🧾',
  PGM_E_VOUCHER: '📑',
  HUB_VOUCHER: '📑',
  PGM_BGM_ADMIN: '🎵',
  PGM_MEDIA_QT: '▶️',
  PGM_BIRTHDAY_MANAGE: '🎂',
  PGM_CHURCH_INFO: '⛪'
};

const PROGRAM_MODULE_KEY_MAP = {
  PGM_WOR_ATT: 'attendanceCheck',
  PGM_ATTENDANCE: 'attendanceCheck',
  PGM_ATTENDANCE_INQUIRY: 'attendanceInquiry',
  PGM_SMALLGROUP_ATTENDANCE: 'smallGroupWeeklyAttendance',
  PGM_ABSENTEE_CARE: 'absenteeCare',
  PGM_WEEKLY_DUTY: 'weeklyDuty',
  PGM_TALENT: 'talent',
  PGM_OFFERINGS: 'offerings',
  PGM_BOOK_REQ: 'bookRequest',
  PGM_DARAKBANG: 'darakbang',
  PGM_BGM_ADMIN: 'bgmAdmin',
  PGM_E_VOUCHER: 'eVoucher',
  PGM_BIRTHDAY_MANAGE: 'birthdayManage',
  HUB_VOUCHER: 'eVoucher'
};

function buildDailyDedupKey(rawDate, rawUserId, rawName, rawGroup = '') {
  const ymd = normalizeDateYMD(rawDate);
  const userId = String(rawUserId || '').trim().toLowerCase();
  if (userId) return `${ymd}|uid:${userId}`;
  const name = String(rawName || '').trim();
  const group = String(rawGroup || '').trim();
  return `${ymd}|name:${name}|grp:${group}`;
}

function resolveModuleKeyForService(programId, title, sheet) {
  const cleanId = String(programId || '').trim();
  const cleanTitle = String(title || '').trim();
  const cleanSheet = String(sheet || '').trim();

  if (PROGRAM_MODULE_KEY_MAP[cleanId]) {
    return PROGRAM_MODULE_KEY_MAP[cleanId];
  }
  if (
    cleanId.includes('VOUCHER') ||
    cleanTitle.includes('지불결의서') ||
    cleanSheet === 'Payment_Vouchers' ||
    cleanSheet === '결재문서'
  ) {
    return 'eVoucher';
  }
  return '';
}

export const PORTAL_SERVICES = [
  { id: 'PGM_PROG_AUTH', icon: '🛡️', title: '프로그램·RBAC 권한관리', desc: '프로그램 사용여부 및 5단계 권한 제어', minRole: 5, active: true, sheet: 'Portal_Programs' },
  { id: 'PGM_USER_ADMIN', icon: '👥', title: '회원·직분·소속반 관리', desc: '가입승인·권한등급·직분·소속반 관리', minRole: 5, active: true, sheet: 'Users_Master' },
  { id: 'PGM_SYS_LOGS', icon: '📜', title: '시스템 설정 및 감사로그', desc: '시스템 설정 및 변경/승인 감사로그', minRole: 5, active: true, sheet: 'System_Logs' },
  { id: 'PGM_FORECAST', icon: '📊', title: '참석예상인원 현황', desc: '예배별·소속반별 예약 및 출석 현황', minRole: 3, active: true, sheet: 'Worship_Reservations' },
  { id: 'PGM_WEEKLY_DUTY', icon: '📋', title: '이번 주 / 다음 주 담당표', desc: '예배·식사·설거지·주차 담당표', minRole: 2, active: true, moduleKey: 'weeklyDuty' },
  { id: 'PGM_CALENDAR', icon: '🗓️', title: '다산교회 통합 캘린더', desc: '교회 주요 일정 및 행사 캘린더', minRole: 1, active: true },
  { id: 'PGM_OFFERINGS', icon: '🔒', title: '헌금내역 조회', desc: '본인 전용 헌금내역 격리 조회', minRole: 2, active: true, moduleKey: 'offerings' },
  { id: 'PGM_BOOK_REQ', icon: '📚', title: '서적·교과책 신청조회', desc: '교과책 및 신앙서적 신청/배부', minRole: 2, active: true, moduleKey: 'bookRequest' },
  { id: 'PGM_SMALLGROUP', icon: '🕊️', title: '안식일학교 9개반 소그룹', desc: '소그룹 반별 현황 및 보고서', minRole: 2, active: true, sheet: 'SmallGroup_Master' },
  { id: 'PGM_SMALLGROUP_ATTENDANCE', icon: '📝', title: '소그룹 주차별 출석 등록·조회', desc: '소그룹반별 리더·부리더 주차별 반원 출석 및 결석사유 관리', minRole: 2, active: true, moduleKey: 'smallGroupWeeklyAttendance', sheet: 'Attendance_Log' },
  { id: 'PGM_ABSENTEE_CARE', icon: '🩺', title: '결석생 돌봄 관리', desc: '선교회장·리더 결석생 사유 조회 및 돌봄상태 관리', minRole: 2, active: true, moduleKey: 'absenteeCare', sheet: 'Absentee_Care' },
  { id: 'PGM_PRAYER', icon: '🙏', title: '중보기도신청', desc: '전체/교역자 비공개 기도제목 등록', minRole: 2, active: true, sheet: 'Prayer_Requests' },
  { id: 'PGM_E_RECEIPT', icon: '🧾', title: '전자신청_기부금영수증', desc: '기부금영수증 발급 신청 및 조회', minRole: 2, active: true, sheet: 'Donation_Receipts' },
  { id: 'PGM_E_VOUCHER', icon: '📑', title: '전자결재_지불결의서', desc: '부서 지출결의서 기안 및 결재', minRole: 4, active: true, moduleKey: 'eVoucher', sheet: 'Payment_Vouchers' },
  { id: 'PGM_BGM_ADMIN', icon: '🎵', title: 'BGM 곡 관리 (Lv.5)', desc: '통합DB BGM 곡 추가·삭제·선택', minRole: 5, active: true, moduleKey: 'bgmAdmin' },
  { id: 'PGM_MEDIA_QT', icon: '▶️', title: '온라인예배·갓모닝 새벽묵상', desc: '설교 및 갓모닝 새벽묵상 안내', minRole: 1, active: true, sheet: 'Site_Contents' },
  { id: 'PGM_CHURCH_INFO', icon: '⛪', title: '교회소개·예배안내·7대 헌금', desc: '교회 안내, 오시는 길, 헌금 설명', minRole: 1, active: true, sheet: 'Site_Contents' },
  { id: 'PGM_WOR_RES', icon: '🎟️', title: '예배참석예약', desc: '예배 24h~3h 전 예약 · 1.5배 적립', minRole: 2, active: true },
  { id: 'PGM_WOR_ATT', icon: '✅', title: '출석체크 등록 (화/금/안)', desc: '모바일 출석체크 및 대리 출석 등록', minRole: 2, active: true, moduleKey: 'attendanceCheck' },
  { id: 'PGM_ATTENDANCE_INQUIRY', icon: '📊', title: '출석현황조회 (소그룹반별)', desc: '소그룹반·예배구분·기간별 출석 현황 조회', minRole: 2, active: true, moduleKey: 'attendanceInquiry', sheet: 'Attendance_Log' },
  { id: 'PGM_TALENT_REQ', icon: '🪙', title: '달란트 관리', desc: '달란트 적립 신청 및 내역 조회', minRole: 2, active: true, moduleKey: 'talent', sheet: 'Talent_Ledger' },
  { id: 'PGM_BIRTHDAY_MANAGE', icon: '🎂', title: '회원 생일자 관리', desc: '양력/음력 생일 등록·수정 및 오늘 기준 조회', minRole: 2, active: true, moduleKey: 'birthdayManage', sheet: 'Member_Birthdays' },
  { id: 'PGM_DARAKBANG', icon: '🔑', title: '다락방 ID·매뉴얼', desc: '신규발급·비번초기화 및 매뉴얼', minRole: 2, active: true, moduleKey: 'darakbang' }
];

function isMobileViewport() {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 768 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

function parseMinRoleLevel(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (ROLE_CODE_TO_MIN_LEVEL[code]) return ROLE_CODE_TO_MIN_LEVEL[code];
  const num = Number(code);
  if (Number.isFinite(num) && num >= 1 && num <= 5) return num;
  return 2;
}

function extractSheetNameFromRef(refText = '') {
  const txt = String(refText || '').trim();
  if (!txt) return '';
  const knownSheets = [
    'Portal_Programs', 'Users_Master', 'System_Logs', 'Worship_Reservations',
    'Attendance_Log', 'Absentee_Care', 'Weekly_Duties', 'Talent_Ledger', 'Talent_Master',
    'Offerings_Log', 'Book_Requests', 'SmallGroup_Master', 'SmallGroup_Reports',
    'Prayer_Requests', 'Donation_Receipts', 'Payment_Vouchers', '결재문서', 'Site_Contents',
    'BGM_Tracks', 'Suggestions', 'Staff_Votes', 'Checklists_Log',
    'Dept_Budgets', 'Minutes_Archive', 'Key_Projects', 'Contracts_Admin', 'Member_Birthdays'
  ];
  for (const s of knownSheets) {
    if (txt.includes(s)) return s;
  }
  return '';
}

export function mapPortalProgramRowToService(row = {}, idx = 0) {
  const activeFlag = String(row['사용여부'] ?? row.active ?? 'Y').trim().toUpperCase();
  const isActive = !['N', 'NO', 'FALSE', '0', '미사용'].includes(activeFlag);
  const location = String(row['노출위치'] ?? row.location ?? 'HUB').trim().toUpperCase();
  const pcFlag = String(row['PC노출'] ?? row.pcVisible ?? 'Y').trim().toUpperCase();
  const mobileFlag = String(row['모바일노출'] ?? row.mobileVisible ?? 'Y').trim().toUpperCase();

  const programId = String(row['Program_ID'] || row.programId || row.id || `PGM_${idx + 1}`).trim();
  const fallbackMeta = PORTAL_SERVICES.find(s => s.id === programId) || {};
  const title = String(row['프로그램명'] || row.title || fallbackMeta.title || programId).trim();
  const category = String(row['기능분류'] || row.category || '').trim();
  const desc = String(
    row['권한_보안_및_개발비고'] || row['간략설명'] || row.desc || fallbackMeta.desc || category || '다산교회 포털 서비스'
  ).trim();
  const minRole = parseMinRoleLevel(row['최소권한코드'] || row.minRoleCode || '');
  const order = Number(row['정렬순서'] ?? row.order ?? (idx + 1) * 10);
  const sheet = fallbackMeta.sheet || extractSheetNameFromRef(row['연동시트_및_참조소스'] || '');
  const moduleKey =
    fallbackMeta.moduleKey ||
    resolveModuleKeyForService(programId, title, sheet);
  const icon = fallbackMeta.icon || PROGRAM_ICON_MAP[programId] || '📌';

  return {
    id: programId,
    icon,
    title,
    desc,
    category,
    minRole,
    active: isActive,
    location,
    pcVisible: pcFlag !== 'N',
    mobileVisible: mobileFlag !== 'N',
    order: Number.isFinite(order) ? order : (idx + 1) * 10,
    moduleKey,
    sheet
  };
}

function readCachedPortalPrograms() {
  try {
    const raw = localStorage.getItem(PORTAL_PROGRAMS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : null;
  } catch (e) {
    return null;
  }
}

function writeCachedPortalPrograms(items) {
  try {
    if (Array.isArray(items) && items.length) {
      localStorage.setItem(PORTAL_PROGRAMS_CACHE_KEY, JSON.stringify(items));
    }
  } catch (e) {}
}

export async function loadPortalProgramsMenu() {
  if (!state.currentIdToken) {
    const cached = readCachedPortalPrograms();
    if (cached && cached.length) {
      state.portalPrograms = cached;
      return cached;
    }
    const defaultHub = PORTAL_SERVICES
      .filter(s => s.active && (!s.location || s.location === 'HUB'))
      .map((s, i) => ({
        ...s,
        location: s.location || 'HUB',
        pcVisible: true,
        mobileVisible: true,
        order: s.order ?? (i + 1) * 10
      }))
      .sort((a, b) => a.order - b.order);
    state.portalPrograms = defaultHub;
    return defaultHub;
  }

  try {
    const res = await callApi('querySheet', { sheetName: 'Portal_Programs' });
    const rows = res && res.ok && Array.isArray(res.rows)
      ? res.rows
      : (Array.isArray(res?.data) ? res.data : []);

    if (rows.length) {
      const mapped = rows
        .map((r, idx) => mapPortalProgramRowToService(r, idx))
        .filter(item => item.active && item.location === 'HUB')
        .sort((a, b) => a.order - b.order);

      state.portalPrograms = mapped;
      writeCachedPortalPrograms(mapped);
      return mapped;
    }
  } catch (err) {
    console.warn('[ServiceLauncherModule] Portal_Programs 조회 폴백:', err);
  }

  const cached = readCachedPortalPrograms();
  if (cached && cached.length) {
    state.portalPrograms = cached;
    return cached;
  }

  const fallbackHub = PORTAL_SERVICES.filter(s => s.active && (!s.location || s.location === 'HUB'));
  state.portalPrograms = fallbackHub;
  return fallbackHub;
}

export function getVisiblePortalServices(userRole = state.currentRole) {
  const userLv = ROLE_LEVEL[userRole] || 1;
  const mobile = isMobileViewport();
  const sourceList = Array.isArray(state.portalPrograms) && state.portalPrograms.length
    ? state.portalPrograms
    : PORTAL_SERVICES.filter(s => s.active && (!s.location || s.location === 'HUB'));

  return [...sourceList]
    .filter(item => {
      if (item.active === false) return false;
      if (item.location && item.location !== 'HUB') return false;
      if (mobile && item.mobileVisible === false) return false;
      if (!mobile && item.pcVisible === false) return false;
      if (userLv < 5 && (item.minRole || 1) > userLv) return true;
      return true;
    })
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

export function closeServiceModal() {
  document.getElementById('service-modal')?.classList.add('hidden');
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

  const mod = new BgmAdminModule({ viewMode: getViewMode() });
  body.innerHTML = await mod.renderHtml();
}

export function openWorshipReserveForm() {
  const slots = getUpcomingWorshipSlots();
  const modal = document.getElementById('service-modal');
  document.getElementById('modal-icon').textContent = '🎟️';
  document.getElementById('modal-title').textContent = '예배참석 사전예약';
  document.getElementById('modal-subtitle').textContent = '예약 후 출석 시 달란트 1.5배 적립 · 하루 1건';
  document.getElementById('modal-body').innerHTML = `
    <form onsubmit="handleWorshipReserveSubmit(event)" class="space-y-3 text-xs">
      <div>
        <label class="block font-bold mb-1">대상 예배</label>
        <select name="예배선택" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700">
          ${slots.map(s => `<option value="${s.dateStr}|${s.name}">${s.name} (${s.dateStr}) ${s.isOpen ? '· 예약가능' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">참석 구분</label>
          <select name="참석유형" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700">
            <option value="대면">대면</option><option value="온라인">온라인</option>
          </select>
        </div>
        <div>
          <label class="block font-bold mb-1">동반 인원</label>
          <input type="number" name="동반인원" min="0" max="10" value="0" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">예약 신청하기</button>
    </form>`;
  modal.classList.remove('hidden');
}

export async function handleWorshipReserveSubmit(e, showToast) {
  e.preventDefault();
  const form = e.target;
  const submitBtn = form.querySelector('button[type="submit"]');
  if (submitBtn?.disabled) return;

  const fd = Object.fromEntries(new FormData(form).entries());
  const [dateStr, serviceName] = String(fd['예배선택'] || '').split('|');
  const ymd = normalizeDateYMD(dateStr);

  if (!state.currentIdToken) {
    showToast?.(`✅ [시연] ${serviceName}(${ymd}) 예약 완료`);
    closeServiceModal();
    return;
  }

  const actorId = state.currentUserProfile?.userId || '';
  const actorName = state.currentUserProfile?.name || '성도';
  const targetKey = buildDailyDedupKey(ymd, actorId, actorName);

  if (submitBtn) submitBtn.disabled = true;
  try {
    const existing = await callApi('querySheet', { sheetName: 'Worship_Reservations' });
    const rows = Array.isArray(existing?.rows) ? existing.rows : [];
    const hasDuplicate = rows.some(r => {
      const rowKey = buildDailyDedupKey(
        r['예배일자'] || r['일자'] || r['date'],
        r['User_ID'] || r['userId'],
        r['성명'] || r['이름']
      );
      return rowKey === targetKey;
    });

    if (hasDuplicate) {
      alert(`${ymd}에 이미 등록된 예배참석예약이 있습니다. 하루에 1건만 예약할 수 있습니다.`);
      return;
    }

    const res = await callApi('insertRow', {
      sheetName: 'Worship_Reservations',
      record: {
        '예배일자': ymd,
        '예배구분': serviceName,
        '참석유형': fd['참석유형'],
        '동반인원': Number(fd['동반인원'] || 0),
        '달란트배율': 1.5,
        '상태': '예약완료'
      }
    });
    if (res && res.ok) {
      showToast?.('✅ 예배참석예약이 등록되었습니다.');
      closeServiceModal();
    } else {
      alert('오류: ' + ((res && res.error) || '권한 확인 필요'));
    }
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

export async function renderSheetHistory(sheetName, targetId) {
  const box = document.getElementById(targetId);
  if (!box) return;
  if (!state.currentIdToken) {
    box.innerHTML = `<div class="p-3 rounded-xl bg-gray-50 dark:bg-slate-800 text-gray-500">💡 로그인하면 실제 시트(${sheetName}) 내역이 표시됩니다.</div>`;
    return;
  }
  const res = await callApi('querySheet', { sheetName });
  if (!res || !res.ok) {
    box.innerHTML = `<div class="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300">${(res && res.error) || '조회 실패'}</div>`;
    return;
  }
  const rows = (res.rows || []).slice().reverse().slice(0, 8);
  if (!rows.length) {
    box.innerHTML = `<div class="p-3 rounded-xl bg-gray-50 dark:bg-slate-800 text-gray-500">등록된 내역이 없습니다.</div>`;
    return;
  }

  if (sheetName === 'Talent_Ledger') {
    box.innerHTML = `<div class="font-bold text-navy dark:text-white">최근 달란트 내역</div>` + rows.map(r => `
      <div class="p-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="font-bold truncate">${r['활동구분'] || '활동'} · ${Number(r['신청달란트'] || 0)}T</div>
          <div class="text-[11px] text-gray-500 truncate">${r['성명'] || ''} · ${r['증빙메모'] || ''}</div>
        </div>
        <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-gold shrink-0">
          ${r['승인여부'] || '승인대기'}
        </span>
      </div>`).join('');
    return;
  }

  box.innerHTML = `<div class="font-bold text-navy dark:text-white">최근 중보기도 제목</div>` + rows.map(r => `
    <div class="p-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-1">
      <div class="flex items-center justify-between text-[11px]">
        <span class="font-bold text-navy dark:text-gold">${r['기도구분'] || '중보기도'} · ${r['성명'] || ''}</span>
        <span class="text-gray-400">${r['공개범위'] || '전체'}</span>
      </div>
      <div class="text-xs text-gray-700 dark:text-slate-200 whitespace-pre-line">${r['기도제목'] || ''}</div>
    </div>`).join('');
}

export async function handleTalentSubmit(e, showToast) {
  e.preventDefault();
  if (!state.currentIdToken) {
    showToast?.('✅ [시연] 달란트 신청이 접수되었습니다.');
    closeServiceModal();
    return;
  }
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const res = await callApi('insertRow', {
    sheetName: 'Talent_Ledger',
    record: {
      '활동구분': String(fd['활동구분'] || '').trim(),
      '신청달란트': Number(fd['신청달란트'] || 0),
      '증빙메모': String(fd['증빙메모'] || '').trim(),
      '승인여부': '승인대기'
    }
  });
  if (res && res.ok) {
    showToast?.('✅ 달란트 신청이 등록되었습니다.');
    await renderSheetHistory('Talent_Ledger', 'talent-history-box');
    e.target.reset();
  } else {
    alert('오류: ' + ((res && res.error) || '달란트 등록에 실패했습니다.'));
  }
}

export async function handlePrayerSubmit(e, showToast) {
  e.preventDefault();
  if (!state.currentIdToken) {
    showToast?.('✅ [시연] 중보기도가 등록되었습니다.');
    closeServiceModal();
    return;
  }
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const res = await callApi('insertRow', {
    sheetName: 'Prayer_Requests',
    record: {
      '기도구분': String(fd['기도구분'] || '중보기도').trim(),
      '공개범위': String(fd['공개범위'] || '전체').trim(),
      '기도제목': String(fd['기도제목'] || '').trim()
    }
  });
  if (res && res.ok) {
    showToast?.('✅ 중보기도 제목이 등록되었습니다.');
    await renderSheetHistory('Prayer_Requests', 'prayer-history-box');
    e.target.reset();
  } else {
    alert('오류: ' + ((res && res.error) || '중보기도 등록에 실패했습니다.'));
  }
}

export async function openServiceById(id) {
  if (id === 'PGM_BGM_ADMIN') {
    await openBgmManagerPage();
    return;
  }

  const pool = [
    ...(Array.isArray(state.portalPrograms) ? state.portalPrograms : []),
    ...PORTAL_SERVICES
  ];
  const srv = pool.find(s => s.id === id);
  if (!srv) return;

  const userLv = ROLE_LEVEL[state.currentRole] || 1;
  const minRole = srv.minRole || 1;
  if (userLv < minRole) {
    alert(`[${getRoleNameByLevel(minRole)}] 등급(Lv.${minRole}) 이상 이용 가능합니다.`);
    return;
  }
  if (srv.url && srv.url.startsWith('http')) {
    window.open(srv.url, '_blank');
    return;
  }

  const modMap = {
  weeklyDuty: WeeklyDutyModule,
  darakbang: DarakbangModule,
  offerings: OfferingsModule,
  bookRequest: BookRequestModule,
  smallGroupWeeklyAttendance: SmallGroupWeeklyAttendanceModule,
  absenteeCare: AbsenteeCareModule,
  attendanceCheck: AttendanceCheckModule,
  attendanceInquiry: AttendanceInquiryModule,
  attendance: AttendanceModule,
  talent: TalentModule,
  bgmAdmin: BgmAdminModule,
  eVoucher: EApprovalVoucherModule,
  birthdayManage: BirthdayManageModule
};
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  document.getElementById('modal-icon').textContent = srv.icon || '📌';
  document.getElementById('modal-title').textContent = srv.title;
  document.getElementById('modal-subtitle').textContent = srv.desc || '';

  const effectiveModuleKey =
    srv.moduleKey || resolveModuleKeyForService(srv.id, srv.title, srv.sheet);

  if (effectiveModuleKey && modMap[effectiveModuleKey]) {
    const Mod = modMap[effectiveModuleKey];
    const mod = new Mod({ viewMode: getViewMode() });
    body.innerHTML = `<div class="py-8 text-center text-xs text-gray-500">⏳ 불러오는 중...</div>`;
    modal.classList.remove('hidden');
    if (typeof mod.renderHtml === 'function') {
      body.innerHTML = await mod.renderHtml();
      if (mod.bindEvents) mod.bindEvents(body);
    } else if (typeof mod.mount === 'function') {
      body.innerHTML = `<div id="mod-slot"></div>`;
      mod.container = '#mod-slot';
      mod.mount();
    }
    return;
  }

  if (srv.sheet === 'Talent_Ledger') {
    body.innerHTML = `
      <form onsubmit="handleTalentSubmit(event)" class="space-y-3 text-xs bg-skyBg/60 dark:bg-slate-800/70 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700">
        <div class="font-bold text-navy dark:text-gold">🪙 달란트 적립 신청</div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="block font-bold mb-1">활동구분</label>
            <input name="활동구분" required placeholder="예: 예배섬김, 소그룹모임"
              class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700" />
          </div>
          <div>
            <label class="block font-bold mb-1">신청달란트</label>
            <input type="number" name="신청달란트" min="1" max="500" required value="10"
              class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700" />
          </div>
        </div>
        <div>
          <label class="block font-bold mb-1">증빙메모</label>
          <input name="증빙메모" required placeholder="활동 일자 및 세부 내용"
            class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700" />
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">
          달란트 신청 등록
        </button>
      </form>
      <div id="talent-history-box" class="space-y-2 text-xs">
        <div class="text-gray-500">⏳ 달란트 내역을 불러오는 중...</div>
      </div>`;
    modal.classList.remove('hidden');
    await renderSheetHistory('Talent_Ledger', 'talent-history-box');
    return;
  }

  if (srv.sheet === 'Prayer_Requests') {
    body.innerHTML = `
      <form onsubmit="handlePrayerSubmit(event)" class="space-y-3 text-xs bg-skyBg/60 dark:bg-slate-800/70 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700">
        <div class="font-bold text-navy dark:text-gold">🙏 중보기도 제목 신청</div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="block font-bold mb-1">기도구분</label>
            <select name="기도구분" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700">
              <option value="건강·치유">건강·치유</option>
              <option value="가정·자녀">가정·자녀</option>
              <option value="신앙·사명">신앙·사명</option>
              <option value="교회·선교">교회·선교</option>
            </select>
          </div>
          <div>
            <label class="block font-bold mb-1">공개범위</label>
            <select name="공개범위" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700">
              <option value="전체">전체</option>
              <option value="비공개">비공개</option>
            </select>
          </div>
        </div>
        <div>
          <label class="block font-bold mb-1">기도제목</label>
          <textarea name="기도제목" rows="3" required placeholder="함께 나누고 기도할 제목을 적어주세요."
            class="w-full px-3 py-2 rounded-xl border dark:bg-slate-900 dark:border-slate-700"></textarea>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">
          중보기도 신청하기
        </button>
      </form>
      <div id="prayer-history-box" class="space-y-2 text-xs">
        <div class="text-gray-500">⏳ 기도요청 목록을 불러오는 중...</div>
      </div>`;
    modal.classList.remove('hidden');
    await renderSheetHistory('Prayer_Requests', 'prayer-history-box');
    return;
  }

  body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500">${state.currentIdToken ? '⏳ 조회 중...' : '💡 로그인 후 실제 시트 데이터를 조회합니다.'}</div>`;
  modal.classList.remove('hidden');
  if (state.currentIdToken && srv.sheet) {
    const res = await callApi('querySheet', { sheetName: srv.sheet });
    body.innerHTML = (res && res.ok && res.rows?.length)
      ? `<pre class="text-[11px] bg-gray-100 dark:bg-slate-800 p-3 rounded-xl overflow-x-auto">${JSON.stringify(res.rows.slice(0, 10), null, 2)}</pre>`
      : `<div class="text-center text-xs text-gray-500">${(res && res.error) || '데이터가 없습니다.'}</div>`;
  }
}

export function openIdPasswordModal() {
  const modal = document.getElementById('service-modal');
  document.getElementById('modal-icon').textContent = '🔑';
  document.getElementById('modal-title').textContent = '아이디 신청 / 비밀번호 초기화';
  document.getElementById('modal-subtitle').textContent = '비로그인 접수 가능';
  document.getElementById('modal-body').innerHTML = `
    <form onsubmit="handlePublicIdResetSubmit(event)" class="space-y-3 text-xs">
      <select name="요청구분(신규발급/비번초기화)" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700">
        <option value="아이디 신규신청">아이디 신규 신청</option><option value="비밀번호 초기화">비밀번호 초기화</option>
      </select>
      <input name="성명" required placeholder="성명" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
      <input name="연락처" required placeholder="연락처 (010-0000-0000)" class="w-full px-3 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
      <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">접수하기</button>
    </form>`;
  modal.classList.remove('hidden');
}

export async function handlePublicIdResetSubmit(e, showToast) {
  e.preventDefault();
  const record = Object.fromEntries(new FormData(e.target).entries());
  const res = await callApi('submitPublicDarakbang', { record });
  if (res && res.ok) {
    showToast?.('✅ 접수되었습니다.');
    closeServiceModal();
  } else {
    alert('접수 오류: ' + ((res && res.error) || '다시 시도해 주세요.'));
  }
}

export function openRoleDemoModal() {
  const modal = document.getElementById('service-modal');
  document.getElementById('modal-icon').textContent = '🎭';
  document.getElementById('modal-title').textContent = '5단계 권한 시연';
  document.getElementById('modal-subtitle').textContent = '10분 세션 유지';
  document.getElementById('modal-body').innerHTML = `<div class="space-y-2">${ROLE_DEFS.map(r =>
    `<button type="button" onclick="changePreviewRole('${r.key}'); closeServiceModal();" class="w-full text-left px-3.5 py-2.5 rounded-xl border text-xs font-bold ${state.currentRole === r.key ? 'bg-navy text-white dark:bg-gold dark:text-navyDark' : 'bg-skyBg dark:bg-slate-800'}">${r.label}</button>`
  ).join('')}</div>`;
  modal.classList.remove('hidden');
}

export async function handleAttendanceSubmit(e) {
  e.preventDefault();
  if (!state.currentIdToken) {
    alert('로그인 후 출석 저장이 가능합니다.');
    return;
  }

  const form = e.target;
  const submitBtn = form.querySelector('button[type="submit"]');
  if (submitBtn?.disabled) return;

  const fd = Object.fromEntries(new FormData(form).entries());
  const serviceDate = normalizeDateYMD(fd['예배일자']);
  const serviceType = fd['예배구분(화/금/안)'] || getDefaultWorshipByDate(serviceDate);
  const check = validateAttendanceDateAndService(serviceDate, serviceType);
  if (!check.valid && check.hardBlock) {
    alert(check.message);
    return;
  }

  const actorName = state.currentUserProfile?.name || '성도';
  const targetName = String(fd['대상성명'] || actorName).trim();
  const explicitTargetId = String(fd['대상User_ID'] || '').trim();
  const isProxy = Boolean(String(fd['대상성명'] || '').trim() || explicitTargetId);
  const matched = await resolveGroupByMemberName(
    targetName,
    explicitTargetId || (isProxy ? '' : (state.currentUserProfile?.userId || ''))
  );
  const resolvedUserId = explicitTargetId || (isProxy ? matched.userId : (matched.userId || state.currentUserProfile?.userId || ''));
  const targetKey = buildDailyDedupKey(serviceDate, resolvedUserId, targetName, matched.groupName);

  if (submitBtn) submitBtn.disabled = true;
  try {
    const existingRes = await callApi('querySheet', { sheetName: 'Attendance_Log' });
    const rows = Array.isArray(existingRes?.rows) ? existingRes.rows : [];
    const hasDuplicate = rows.some(r => {
      const rowKey = buildDailyDedupKey(
        r['예배일자'] || r['일자'] || r['출석일'] || r['date'],
        r['User_ID'] || r['userId'],
        r['성명'] || r['이름'] || r['member'],
        r['소속반'] || r['소그룹반'] || r['반'] || r['groupNo'] || ''
      );
      return rowKey === targetKey;
    });

    if (hasDuplicate) {
      alert(`${serviceDate}에 이미 등록된 출석 기록이 있습니다. 하루에 1건만 등록됩니다.`);
      return;
    }

    const res = await callApi('insertRow', {
      sheetName: 'Attendance_Log',
      record: {
        Record_ID: 'ATT-' + Date.now(),
        '예배일자': serviceDate,
        '예배구분(화/금/안)': serviceType,
        User_ID: resolvedUserId,
        '성명': targetName,
        '소속반': matched.groupName,
        '출석상태': fd['출석상태'] || '출석',
        '입력자': actorName
      }
    });
    if (res && res.ok) {
      alert(`✅ 출석이 등록되었습니다.${res.bonusTalent ? ` (달란트 1.5배 ${res.bonusTalent}T 적립!)` : ''}`);
      closeServiceModal();
    } else {
      alert('오류: ' + ((res && res.error) || '권한 확인 필요'));
    }
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}