// HubDutyAdminModule.js - Weekly Duty Admin Modal (split build)
import { ROLE_LEVEL } from '../core/config.js';
import { callApi } from '../core/api.js';
import { escapeHtmlAttr } from './HubNoticesModule.js';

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
  const target = rows.find(r => String(r['주차구분'] || '').trim() === '이번주') || rows[0] || {};

  document.getElementById('modal-icon').textContent = '📋';
  document.getElementById('modal-title').textContent = '금주 봉사담당자 등록·관리';
  document.getElementById('modal-subtitle').textContent = `Weekly_Duties 시트 연동 · 현재 권한 Lv.${userLv} (${state.currentRole})`;

  body.innerHTML = `
    <form id="weekly-duty-admin-form" class="space-y-2.5 text-xs">
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">주차구분</label>
          <select name="주차구분" class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700">
            <option value="이번주" ${String(target['주차구분'] || '이번주') === '이번주' ? 'selected' : ''}>이번주</option>
            <option value="다음주" ${String(target['주차구분'] || '') === '다음주' ? 'selected' : ''}>다음주</option>
          </select>
        </div>
        <div>
          <label class="block font-bold mb-1">안식일날짜</label>
          <input type="date" name="안식일날짜" value="${escapeHtmlAttr(target['안식일날짜'] || '2026-12-05')}" required
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">대예배 사회</label>
          <input name="대예배사회" value="${escapeHtmlAttr(target['대예배사회'] || '')}" placeholder="예: 김OO 장로"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">대표 기도</label>
          <input name="대표기도" value="${escapeHtmlAttr(target['대표기도'] || '')}" placeholder="예: 이OO 집사"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">설교자</label>
          <input name="설교자" value="${escapeHtmlAttr(target['설교자'] || '')}" placeholder="예: 임영운 담임목사"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">시무장로</label>
          <input name="시무장로" value="${escapeHtmlAttr(target['시무장로'] || '')}" placeholder="예: 박OO 장로"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">시무집사</label>
          <input name="시무집사" value="${escapeHtmlAttr(target['시무집사'] || '')}" placeholder="예: 최OO·정OO 집사"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">식사당번</label>
          <input name="식사당번" value="${escapeHtmlAttr(target['식사당번'] || '')}" placeholder="예: 구은정, 정미순"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">설거지담당</label>
          <input name="설거지담당" value="${escapeHtmlAttr(target['설거지담당'] || '')}" placeholder="예: 강희철, 윤선근"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">주차담당</label>
          <input name="주차담당" value="${escapeHtmlAttr(target['주차담당'] || '')}" placeholder="예: 서OO·임OO 집사"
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
  form?.addEventListener('submit', async e => {
    e.preventDefault();
    const record = Object.fromEntries(new FormData(form).entries());
    const weekKey = String(record['주차구분'] || '이번주').trim();

    if (!state.currentIdToken) {
      state.hubCache = state.hubCache || {};
      const nextRows = Array.isArray(state.hubCache.weeklyDutyRows) ? [...state.hubCache.weeklyDutyRows] : [];
      const idx = nextRows.findIndex(r => String(r['주차구분'] || '').trim() === weekKey);
      if (idx >= 0) nextRows[idx] = { ...nextRows[idx], ...record };
      else nextRows.push(record);
      state.hubCache.weeklyDutyRows = nextRows;
      showToast?.('✅ [미리보기] 봉사담당자 정보가 반영되었습니다.');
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
      showToast?.('✅ Weekly_Duties에 저장되었습니다.');
      modal.classList.add('hidden');
      refreshCallback?.();
    } else {
      alert('저장 실패: ' + ((res && res.error) || '권한을 확인해 주세요.'));
    }
  });
}
