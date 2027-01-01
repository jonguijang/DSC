// HubDutyAdminModule.js - Weekly Duty Admin Modal (split build)
import { ROLE_LEVEL } from '../core/config.js';
import { callApi } from '../core/api.js';
import { escapeHtmlAttr } from './HubNoticesModule.js';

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

function normalizeDateYmd(input) {
  const p = parseDateParts(input);
  if (!p) return '';
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

function getSabbathDateForWeek(input = new Date()) {
  const p = parseDateParts(input);
  if (!p) return null;
  const date = new Date(p.y, p.m - 1, p.d);
  const dow = date.getDay(); // 0=일 .. 6=토(안식일)
  date.setDate(date.getDate() + (6 - dow));
  return date;
}

export function toYearWeekLabel(dateStr) {
  const sabbath = getSabbathDateForWeek(dateStr);
  if (!sabbath) return '';
  const utc = new Date(Date.UTC(sabbath.getFullYear(), sabbath.getMonth(), sabbath.getDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const isoYear = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${isoYear}${String(weekNo).padStart(2, '0')}주차`;
}

export function getCurrentYearWeekLabel(now = new Date()) {
  return toYearWeekLabel(normalizeDateYmd(now));
}

function pickTargetRow(rows, preferredWeek) {
  if (!Array.isArray(rows) || !rows.length) return {};
  if (preferredWeek) {
    const exact = rows.find(r => String(r['주차구분'] || '').trim() === preferredWeek);
    if (exact) return exact;
  }
  const currentWeek = getCurrentYearWeekLabel();
  const currentMatch = rows.find(r => String(r['주차구분'] || '').trim() === currentWeek);
  if (currentMatch) return currentMatch;

  return [...rows].sort((a, b) =>
    normalizeDateYmd(b['안식일날짜']).localeCompare(normalizeDateYmd(a['안식일날짜']))
  )[0] || {};
}

export async function openWeeklyDutyAdminModal(state, refreshCallback, showToast) {
  const userLv = ROLE_LEVEL[state.currentRole] || 1;
  if (userLv < 3) {
    showToast?.('🔒 봉사담당자 등록·수정은 리더(Lv.3) 이상만 가능합니다.');
    return;
  }

  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  if (state.currentIdToken) {
    try {
      const res = await callApi('querySheet', { sheetName: 'Weekly_Duties' });
      if (res && res.ok && Array.isArray(res.rows)) {
        state.hubCache = state.hubCache || {};
        state.hubCache.weeklyDutyRows = res.rows;
      }
    } catch (e) {}
  }

  const rows = Array.isArray(state.hubCache?.weeklyDutyRows) ? state.hubCache.weeklyDutyRows : [];
  const target = pickTargetRow(rows);
  const defaultDate = normalizeDateYmd(target['안식일날짜']) || normalizeDateYmd(getSabbathDateForWeek(new Date())) || '2027-01-02';
  const defaultWeek = String(target['주차구분'] || '').trim() || toYearWeekLabel(defaultDate) || getCurrentYearWeekLabel();

  const iconEl = document.getElementById('modal-icon');
  const titleEl = document.getElementById('modal-title');
  const subEl = document.getElementById('modal-subtitle');
  if (iconEl) iconEl.textContent = '📋';
  if (titleEl) titleEl.textContent = '금주 봉사담당자 등록·관리';
  if (subEl) subEl.textContent = `Weekly_Duties 시트 연동 · 현재 권한 Lv.${userLv} (${state.currentRole})`;

  body.innerHTML = `
    <form id="weekly-duty-admin-form" class="space-y-2.5 text-xs">
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">주차구분 (자동계산)</label>
          <input type="text" name="주차구분" value="${escapeHtmlAttr(defaultWeek)}" readonly required
            list="year-week-options"
            class="w-full px-2.5 py-2 rounded-xl border bg-slate-100 dark:bg-slate-900 dark:border-slate-700 font-semibold" />
          <datalist id="year-week-options">
            ${rows.map(r => `<option value="${escapeHtmlAttr(String(r['주차구분'] || '').trim())}"></option>`).join('')}
          </datalist>
        </div>
        <div>
          <label class="block font-bold mb-1">안식일날짜</label>
          <input type="date" name="안식일날짜" value="${escapeHtmlAttr(defaultDate)}" required
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">대예배 사회</label>
          <input name="대예배사회" value="${escapeHtmlAttr(target['대예배사회'] || '')}" placeholder="예: 김형식 장로"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">대표 기도</label>
          <input name="대표기도" value="${escapeHtmlAttr(target['대표기도'] || '')}" placeholder="예: 전용수 장로"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">설교자</label>
          <input name="설교자" value="${escapeHtmlAttr(target['설교자'] || '')}" placeholder="예: 임영운 목사"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">시무장로</label>
          <input name="시무장로" value="${escapeHtmlAttr(target['시무장로'] || '')}" placeholder="예: 김형식 장로"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">시무집사</label>
          <input name="시무집사" value="${escapeHtmlAttr(target['시무집사'] || '')}" placeholder="예: 황정순집사·조성례 집사"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">식사당번</label>
          <input name="식사당번" value="${escapeHtmlAttr(target['식사당번'] || '')}" placeholder="예: 1조 (강희자,황정순)"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">설거지담당</label>
          <input name="설거지담당" value="${escapeHtmlAttr(target['설거지담당'] || '')}" placeholder="예: 임환희 김영서"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">주차담당</label>
          <input name="주차담당" value="${escapeHtmlAttr(target['주차담당'] || '')}" placeholder="예: 원남식 장로"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">안교인도</label>
          <input name="안교인도" value="${escapeHtmlAttr(target['안교인도'] || '')}" placeholder="예: 사광균"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">안교기도</label>
          <input name="안교기도" value="${escapeHtmlAttr(target['안교기도'] || '')}" placeholder="예: 전용수"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">설교특창</label>
          <input name="설교특창" value="${escapeHtmlAttr(target['설교특창'] || '')}" placeholder="예: 찬양대"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">눈높이설교</label>
          <input name="눈높이설교" value="${escapeHtmlAttr(target['눈높이설교'] || '')}" placeholder="예: 윤선근"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
      </div>
      <div>
        <label class="block font-bold mb-1">비고</label>
        <input name="비고" value="${escapeHtmlAttr(target['비고'] || '')}" placeholder="특이사항 (선택)"
          class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">
        봉사담당자 저장하기
      </button>
    </form>`;

  modal.classList.remove('hidden');

  const form = document.getElementById('weekly-duty-admin-form');
  const dateInput = form?.querySelector('input[name="안식일날짜"]');
  const weekInput = form?.querySelector('input[name="주차구분"]');

  const applyRowToForm = row => {
    if (!form || !row) return;
    const fields = [
      '안식일날짜', '대예배사회', '대표기도', '설교자',
      '시무장로', '시무집사', '식사당번', '설거지담당', '주차담당',
      '안교인도', '안교기도', '설교특창', '눈높이설교', '비고'
    ];
    for (const key of fields) {
      const el = form.elements.namedItem(key);
      if (el && row[key] !== undefined) {
        el.value = key === '안식일날짜' ? normalizeDateYmd(row[key]) : String(row[key] || '');
      }
    }
    const computed = toYearWeekLabel(dateInput?.value) || String(row['주차구분'] || '').trim();
    if (weekInput && computed) weekInput.value = computed;
  };

  dateInput?.addEventListener('change', () => {
    const computed = toYearWeekLabel(dateInput.value);
    if (!computed || !weekInput) return;
    weekInput.value = computed;
    const matched = rows.find(r => String(r['주차구분'] || '').trim() === computed);
    if (matched) applyRowToForm(matched);
  });

  form?.addEventListener('submit', async e => {
    e.preventDefault();
    const record = Object.fromEntries(new FormData(form).entries());
    record['안식일날짜'] = normalizeDateYmd(record['안식일날짜']);
    const computedWeek = toYearWeekLabel(record['안식일날짜']) || String(record['주차구분'] || '').trim();
    record['주차구분'] = computedWeek;
    const weekKey = computedWeek;

    if (!state.currentIdToken) {
      state.hubCache = state.hubCache || {};
      const nextRows = Array.isArray(state.hubCache.weeklyDutyRows) ? [...state.hubCache.weeklyDutyRows] : [];
      const idx = nextRows.findIndex(r => String(r['주차구분'] || '').trim() === weekKey);
      if (idx >= 0) nextRows[idx] = { ...nextRows[idx], ...record };
      else nextRows.push(record);
      state.hubCache.weeklyDutyRows = nextRows;
      showToast?.(`✅ [미리보기] ${weekKey} 봉사담당자 정보가 반영되었습니다.`);
      modal.classList.add('hidden');
      refreshCallback?.();
      return;
    }

    const existsInSheet = rows.some(r => String(r['주차구분'] || '').trim() === weekKey);
    const res = existsInSheet
      ? await callApi('updateRow', {
          sheetName: 'Weekly_Duties',
          keyField: '주차구분',
          keyValue: weekKey,
          updates: record
        })
      : await callApi('insertRow', {
          sheetName: 'Weekly_Duties',
          record
        });

    if (res && res.ok) {
      const q = await callApi('querySheet', { sheetName: 'Weekly_Duties' });
      if (q && q.ok && Array.isArray(q.rows)) {
        state.hubCache.weeklyDutyRows = q.rows;
      }
      showToast?.(`✅ Weekly_Duties (${weekKey})에 저장되었습니다.`);
      modal.classList.add('hidden');
      refreshCallback?.();
    } else {
      alert('저장 실패: ' + ((res && res.error) || '권한을 확인해 주세요.'));
    }
  });
}