// BirthdayManageModule.js - 회원 생일자 관리 (Member_Birthdays · Lv.2 본인수정 / Lv.3+ 전체관리)
import { ROLE_LEVEL } from '../core/config.js';
import { state, sanitizeMemberName, getViewMode } from '../core/state.js';
import { callApi } from '../core/api.js';
import { BaseModule } from '../core/BaseModule.js';
import { loadSmallGroupList, getSmallGroupListSync, renderSmallGroupSelectHtml } from './SmallGroupSelectModule.js';

const BIRTHDAY_SHEET_NAME = 'Member_Birthdays';

window._birthdayState = window._birthdayState || {
  items: [],
  users: [],
  groupFilter: '',
  calendarFilter: 'ALL',
  editingId: '',
  isLive: false
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getUserLevel() {
  return ROLE_LEVEL[state?.currentRole] || 1;
}

function canManageAllBirthdays() {
  return getUserLevel() >= 3;
}

function isOwnBirthdayItem(item) {
  const myId = String(state?.currentUserProfile?.userId || '').trim().toLowerCase();
  const myName = sanitizeMemberName(state?.currentUserProfile?.name || '').trim().toLowerCase();
  const itemId = String(item?.userId || '').trim().toLowerCase();
  const itemName = sanitizeMemberName(item?.member || '').trim().toLowerCase();
  if (myId && itemId && myId === itemId) return true;
  if (myName && itemName && myName === itemName) return true;
  return false;
}

function canEditBirthdayItem(item) {
  const lv = getUserLevel();
  if (lv >= 3) return true;
  if (lv === 2) return isOwnBirthdayItem(item);
  return false;
}

function getTodayMd() {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${m}-${d}`;
}

function normalizeMd(raw) {
  const s = String(raw || '').trim();
  const full = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (full) return `${full[2]}-${full[3]}`;
  const short = /^(\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (short) return `${String(short[1]).padStart(2, '0')}-${String(short[2]).padStart(2, '0')}`;
  return '';
}

function mdToDayKey(md) {
  const m = /^(\d{2})-(\d{2})$/.exec(normalizeMd(md));
  if (!m) return 9999;
  return Number(m[1]) * 100 + Number(m[2]);
}

function sortByAnnualDate(items = []) {
  return [...items].sort((a, b) => {
    const ka = mdToDayKey(a.solarMd || a.birthMd);
    const kb = mdToDayKey(b.solarMd || b.birthMd);
    if (ka !== kb) return ka - kb;
    return String(a.member || '').localeCompare(String(b.member || ''), 'ko');
  });
}

function findAnchorIndexAroundToday(items = []) {
  if (!items.length) return -1;
  const todayKey = mdToDayKey(getTodayMd());
  let bestIdx = 0;
  let bestDiff = Infinity;
  items.forEach((item, idx) => {
    const k = mdToDayKey(item.solarMd || item.birthMd);
    const rawDiff = Math.abs(k - todayKey);
    const wrapDiff = Math.min(rawDiff, 1231 - rawDiff);
    if (wrapDiff < bestDiff) {
      bestDiff = wrapDiff;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

async function fetchBirthdayData() {
  await loadSmallGroupList(true);

  let users = [];
  let items = [];
  let isLive = false;

  if (state?.currentIdToken) {
    try {
      const [usersRes, bdayRes] = await Promise.all([
        callApi('querySheet', { sheetName: 'Users_Master' }),
        callApi('querySheet', { sheetName: BIRTHDAY_SHEET_NAME })
      ]);

      if (usersRes?.ok && Array.isArray(usersRes.rows)) {
        users = usersRes.rows.map(r => ({
          userId: String(r['User_ID'] || r['userId'] || '').trim(),
          member: sanitizeMemberName(r['성명'] || r['이름'] || '').trim(),
          groupName: String(r['소속반(1~9반)'] || r['소속반'] || '미지정').trim()
        })).filter(u => u.member);
      }

      if (bdayRes?.ok && Array.isArray(bdayRes.rows)) {
        isLive = true;
        items = bdayRes.rows.map((r, idx) => {
          const birthMd = normalizeMd(r['생일_입력값'] || r['생일'] || r['birthMd'] || '');
          const solarMd = normalizeMd(r['올해_양력생일'] || r['양력생일'] || '') || birthMd;
          return {
            id: String(r['Birthday_ID'] || r['User_ID'] || `BD-${idx + 1}`).trim(),
            userId: String(r['User_ID'] || '').trim(),
            member: sanitizeMemberName(r['성명'] || r['이름'] || '성도').trim(),
            groupName: String(r['소속반'] || '미지정').trim(),
            calendarType: String(r['달력구분'] || 'SOLAR').trim().toUpperCase() === 'LUNAR' ? 'LUNAR' : 'SOLAR',
            isLeapMonth: ['Y', 'TRUE', '1', '윤달'].includes(String(r['윤달여부'] || '').trim().toUpperCase()),
            birthMd,
            solarMd,
            notifyOptIn: !['N', 'FALSE', '0'].includes(String(r['알림수신동의'] || 'Y').trim().toUpperCase())
          };
        }).filter(x => x.birthMd);
      }
    } catch (err) {
      console.warn('[BirthdayManageModule] 조회 폴백:', err);
    }
  }

  /*  샘플데이터 주석처리
  if (!items.length) {
    const todayMd = getTodayMd();
    items = [
      { id: 'BD-1', userId: 'm1', member: '김은혜', groupName: '은혜반', calendarType: 'SOLAR', isLeapMonth: false, birthMd: '12-20', solarMd: '12-20', notifyOptIn: true },
      { id: 'BD-2', userId: state?.currentUserProfile?.userId || 'm2', member: state?.currentUserProfile?.name || '박믿음', groupName: '믿음반', calendarType: 'LUNAR', isLeapMonth: false, birthMd: '11-28', solarMd: todayMd, notifyOptIn: true },
      { id: 'BD-3', userId: 'm3', member: '이소망', groupName: '소망반', calendarType: 'SOLAR', isLeapMonth: false, birthMd: '01-09', solarMd: '01-09', notifyOptIn: true }
    ];
  }
*/

  window._birthdayState.users = users;
  window._birthdayState.items = sortByAnnualDate(items);
  window._birthdayState.isLive = isLive;
  return window._birthdayState;
}

export function scrollBirthdayListToToday() {
  const anchor = document.querySelector('#bday-list-container [data-today-anchor="true"]');
  if (anchor) anchor.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function openBirthdayFormModal(itemId = '') {
  const form = document.getElementById('bday-form');
  const modal = document.getElementById('bday-add-modal');
  const titleEl = document.getElementById('bday-form-title');
  if (!form || !modal) return;

  const isAll = canManageAllBirthdays();
  if (itemId) {
    const target = (window._birthdayState.items || []).find(x => x.id === itemId);
    if (!target || !canEditBirthdayItem(target)) {
      alert('본인 생일만 수정할 수 있습니다. (전체 관리는 Lv.3 이상)');
      return;
    }
    window._birthdayState.editingId = target.id;
    if (titleEl) titleEl.textContent = '회원 생일 수정';
    form['Birthday_ID'].value = target.id;
    form['User_ID'].value = target.userId || '';
    form['성명'].value = target.member || '';
    form['소속반'].value = target.groupName || '미지정';
    form['생일'].value = target.birthMd || '';
    form['달력구분'].value = target.calendarType || 'SOLAR';
    form['윤달여부'].checked = Boolean(target.isLeapMonth);
    form['알림수신동의'].checked = Boolean(target.notifyOptIn);
    form['성명'].readOnly = !isAll;
    form['소속반'].readOnly = !isAll;
    modal.classList.remove('hidden');
    return;
  }

  if (!isAll) {
    alert('신규 추가등록은 리더/관리자(Lv.3+)만 가능합니다. 일반 회원은 본인 생일만 수정할 수 있습니다.');
    return;
  }

  window._birthdayState.editingId = '';
  if (titleEl) titleEl.textContent = '회원 생일 추가등록';
  form.reset();
  form['Birthday_ID'].value = '';
  form['알림수신동의'].checked = true;
  form['성명'].readOnly = false;
  form['소속반'].readOnly = false;
  modal.classList.remove('hidden');
}

export function closeBirthdayFormModal() {
  window._birthdayState.editingId = '';
  document.getElementById('bday-add-modal')?.classList.add('hidden');
}

export function filterBirthdayList() {
  const groupVal = (document.getElementById('bday-group-filter')?.value || '').trim();
  const calVal = (document.getElementById('bday-cal-filter')?.value || 'ALL').trim();
  window._birthdayState.groupFilter = groupVal === 'ALL' ? '' : groupVal;
  window._birthdayState.calendarFilter = calVal;

  const listEl = document.getElementById('bday-list-container');
  if (listEl) {
    listEl.innerHTML = renderBirthdayRowsHtml(window._birthdayState.items || []);
    setTimeout(scrollBirthdayListToToday, 60);
  }
}

function renderBirthdayRowsHtml(allItems = []) {
  const groupFilter = window._birthdayState.groupFilter || '';
  const calFilter = window._birthdayState.calendarFilter || 'ALL';
  const todayMd = getTodayMd();

  const filtered = allItems.filter(item => {
    if (groupFilter && item.groupName !== groupFilter) return false;
    if (calFilter !== 'ALL' && item.calendarType !== calFilter) return false;
    return true;
  });

  if (!filtered.length) {
    return `<div class="p-6 text-center text-xs text-gray-500 border border-dashed rounded-xl">등록된 회원 생일 데이터가 없습니다.</div>`;
  }

  const anchorIdx = findAnchorIndexAroundToday(filtered);

  return `
    <div class="divide-y divide-gray-200 dark:divide-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
      ${filtered.map((item, idx) => {
        const displayMd = item.solarMd || item.birthMd;
        const isToday = displayMd === todayMd;
        const isAnchor = idx === anchorIdx;
        const editable = canEditBirthdayItem(item);
        const calBadge = item.calendarType === 'LUNAR'
          ? `음력 ${item.birthMd}${item.isLeapMonth ? '(윤)' : ''} → 양력 ${item.solarMd}`
          : `양력 ${item.birthMd}`;
        return `
          <div ${isAnchor ? 'data-today-anchor="true"' : ''}
            class="px-3 py-2.5 flex items-center justify-between gap-2 text-xs ${isToday ? 'bg-amber-50 dark:bg-amber-950/40 ring-1 ring-inset ring-amber-400' : ''}">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 font-bold text-navy dark:text-white">
                <span class="font-mono text-amber-700 dark:text-gold shrink-0">${escapeHtml(displayMd)}</span>
                <span class="truncate">${escapeHtml(item.member)}</span>
                <span class="text-[10px] text-gray-500 dark:text-slate-400 shrink-0">[${escapeHtml(item.groupName)}]</span>
                ${isToday ? '<span class="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-bold">오늘</span>' : ''}
              </div>
              <div class="text-[10px] text-gray-500 dark:text-slate-400">${escapeHtml(calBadge)}</div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[10px] px-2 py-0.5 rounded-full border border-gray-200 dark:border-slate-700">
                ${item.notifyOptIn ? '알림 ON' : '알림 OFF'}
              </span>
              ${editable ? `
                <button type="button" onclick="openBirthdayFormModal('${escapeHtml(item.id)}')"
                  class="px-2 py-0.5 rounded-md border border-navy/30 dark:border-gold/50 text-[10px] font-bold text-navy dark:text-gold">
                  수정
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export async function handleBirthdayFormSubmit(e) {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const editingId = String(fd['Birthday_ID'] || window._birthdayState.editingId || '').trim();
  const isEdit = Boolean(editingId);
  const existingItem = isEdit ? (window._birthdayState.items || []).find(x => x.id === editingId) : null;

  if (isEdit && (!existingItem || !canEditBirthdayItem(existingItem))) {
    alert('본인 생일만 수정할 수 있습니다.');
    return;
  }
  if (!isEdit && !canManageAllBirthdays()) {
    alert('전체 추가등록은 리더/관리자(Lv.3+)만 가능합니다.');
    return;
  }

  const member = sanitizeMemberName(fd['성명'] || existingItem?.member || '').trim();
  const birthMd = normalizeMd(fd['생일'] || '');
  const calendarType = fd['달력구분'] === 'LUNAR' ? 'LUNAR' : 'SOLAR';
  const isLeapMonth = Boolean(fd['윤달여부']);
  const groupName = String(fd['소속반'] || existingItem?.groupName || '미지정').trim();
  const userId = String(fd['User_ID'] || existingItem?.userId || '').trim();
  const notifyOptIn = Boolean(fd['알림수신동의']);

  if (!member || !birthMd) {
    alert('성명과 생일(MM-DD 또는 YYYY-MM-DD)을 확인해 주세요.');
    return;
  }

  const birthdayId = editingId || `BD-${Date.now()}`;
  const record = {
    Birthday_ID: birthdayId,
    User_ID: userId,
    '성명': member,
    '소속반': groupName,
    '생일_입력값': birthMd,
    '달력구분': calendarType,
    '윤달여부': isLeapMonth ? 'Y' : 'N',
    '올해_양력생일': calendarType === 'SOLAR' ? birthMd : (existingItem?.solarMd || ''),
    '알림수신동의': notifyOptIn ? 'Y' : 'N'
  };

  if (state?.currentIdToken) {
    const res = isEdit
      ? await callApi('updateRow', { sheetName: BIRTHDAY_SHEET_NAME, keyField: 'Birthday_ID', keyValue: birthdayId, updates: record })
      : await callApi('insertRow', { sheetName: BIRTHDAY_SHEET_NAME, record });
    if (!res?.ok) {
      alert('저장 오류: ' + (res?.error || '권한을 확인해 주세요.'));
      return;
    }
  }

  const nextItem = {
    id: birthdayId,
    userId,
    member,
    groupName,
    calendarType,
    isLeapMonth,
    birthMd,
    solarMd: record['올해_양력생일'] || birthMd,
    notifyOptIn
  };

  const baseList = (window._birthdayState.items || []).filter(x => x.id !== birthdayId);
  window._birthdayState.items = sortByAnnualDate([...baseList, nextItem]);

  closeBirthdayFormModal();
  filterBirthdayList();
  alert(isEdit ? '✅ 회원 생일이 수정되었습니다.' : '✅ 회원 생일이 등록되었습니다.');
}

if (typeof window !== 'undefined') {
  window.scrollBirthdayListToToday = scrollBirthdayListToToday;
  window.openBirthdayFormModal = openBirthdayFormModal;
  window.closeBirthdayFormModal = closeBirthdayFormModal;
  window.filterBirthdayList = filterBirthdayList;
  window.handleBirthdayFormSubmit = handleBirthdayFormSubmit;
}

export class BirthdayManageModule extends BaseModule {
  constructor(opts = {}) {
    super({
      menuId: opts.menuId || 'PGM_BIRTHDAY_MANAGE',
      title: opts.title || '회원 생일자 관리',
      minRole: opts.minRole || 2,
      viewMode: opts.viewMode || getViewMode(),
      container: opts.container || null
    });
  }

  async fetchData() {
    return fetchBirthdayData();
  }

  renderDesktop(data) {
    return this.renderView(data);
  }

  renderMobile(data) {
    return this.renderView(data);
  }

  renderView(data) {
    const isAll = canManageAllBirthdays();
    const extraGroups = getSmallGroupListSync([]).map(g => g.name);
    const groupSelectHtml = renderSmallGroupSelectHtml({
      id: 'bday-group-filter',
      includeAllOption: true,
      allLabel: '전체 소그룹',
      extraGroups,
      onchange: 'filterBirthdayList()',
      className: 'h-[30px] px-2 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs'
    });

    const userOptions = (data.users || [])
      .map(u => `<option value="${escapeHtml(u.userId)}" data-name="${escapeHtml(u.member)}" data-group="${escapeHtml(u.groupName)}">${escapeHtml(u.member)} (${escapeHtml(u.groupName)})</option>`)
      .join('');

    return `
      <div class="space-y-2.5">
        <div class="sticky top-0 z-10 p-2 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-1.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${groupSelectHtml}
            <select id="bday-cal-filter" onchange="filterBirthdayList()"
              class="h-[30px] px-2 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs">
              <option value="ALL">양력/음력 전체</option>
              <option value="SOLAR">양력</option>
              <option value="LUNAR">음력</option>
            </select>
            <button type="button" onclick="scrollBirthdayListToToday()"
              class="h-[30px] px-2.5 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold">
              오늘 위치
            </button>
          </div>
          ${isAll ? `
            <button type="button" onclick="openBirthdayFormModal('')"
              class="h-[30px] px-3 rounded-lg bg-navy dark:bg-gold text-white dark:text-navyDark text-xs font-bold">
              + 추가등록
            </button>
          ` : `
            <span class="text-[10px] text-gray-500 dark:text-slate-400">Lv.2 본인 생일만 수정 가능</span>
          `}
        </div>

        <div id="bday-add-modal" class="hidden p-3.5 rounded-xl border border-amber-300 dark:border-gold/60 bg-amber-50/70 dark:bg-slate-800/90 space-y-2.5 text-xs">
          <div class="flex items-center justify-between font-bold text-navy dark:text-gold">
            <span id="bday-form-title">회원 생일 추가등록</span>
            <button type="button" onclick="closeBirthdayFormModal()" class="text-gray-500">닫기</button>
          </div>
          <form id="bday-form" onsubmit="handleBirthdayFormSubmit(event)" class="space-y-2">
            <input type="hidden" name="Birthday_ID" value="" />
            <input type="hidden" name="User_ID" value="" />
            ${isAll && userOptions ? `
              <div>
                <label class="block text-[11px] font-semibold mb-1">회원 빠른 선택 (선택)</label>
                <select onchange="const opt=this.selectedOptions[0]; if(opt?.dataset?.name){ this.form['성명'].value=opt.dataset.name; this.form['User_ID'].value=this.value; this.form['소속반'].value=opt.dataset.group||'미지정'; }"
                  class="w-full h-[30px] px-2 rounded-lg border bg-white dark:bg-slate-900">
                  <option value="">직접 입력</option>
                  ${userOptions}
                </select>
              </div>
            ` : ''}
            <div class="grid grid-cols-2 gap-2">
              <input name="성명" required placeholder="성명" class="h-[30px] px-2.5 rounded-lg border bg-white dark:bg-slate-900" />
              <input name="소속반" placeholder="소속반 (예: 은혜반)" class="h-[30px] px-2.5 rounded-lg border bg-white dark:bg-slate-900" />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <input name="생일" required placeholder="생일 (MM-DD 또는 YYYY-MM-DD)" class="h-[30px] px-2.5 rounded-lg border bg-white dark:bg-slate-900" />
              <select name="달력구분" class="h-[30px] px-2.5 rounded-lg border bg-white dark:bg-slate-900">
                <option value="SOLAR">양력</option>
                <option value="LUNAR">음력</option>
              </select>
            </div>
            <div class="flex items-center justify-between pt-1">
              <div class="flex items-center gap-3">
                <label class="inline-flex items-center gap-1"><input type="checkbox" name="윤달여부" /> 윤달</label>
                <label class="inline-flex items-center gap-1"><input type="checkbox" name="알림수신동의" checked /> 알림 수신</label>
              </div>
              <button type="submit" class="px-3.5 py-1.5 rounded-lg bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">저장</button>
            </div>
          </form>
        </div>

        <div id="bday-list-container" class="max-h-[62vh] overflow-y-auto">
          ${renderBirthdayRowsHtml(data.items || [])}
        </div>
      </div>
    `;
  }
}