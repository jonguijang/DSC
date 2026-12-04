// QuickApplyListModule.js - Quick_Apply_Links 시트 기반 바로가기신청 리스트 모듈 (비로그인/외부인 공개)
import { callApi } from '../core/api.js';

export const QUICK_APPLY_SHEET_NAME = 'Quick_Apply_Links';

function escapeText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(str) {
  return escapeText(str).replace(/"/g, '&quot;');
}

function isActiveFlag(val) {
  if (val === undefined || val === null || String(val).trim() === '') return true;
  return String(val).trim().toUpperCase() === 'Y';
}

export function normalizeQuickApplyRows(rows) {
  const source = Array.isArray(rows) ? rows : [];

  return source
    .filter(r => r && typeof r === 'object')
    .filter(r => isActiveFlag(r['사용여부']))
    .map((r, idx) => {
      const rawUrl = String(r['외부링크URL'] ?? '').trim();
      const safeUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
      const rawName = String(r['항목명'] ?? r['메뉴명'] ?? '').trim();
      const rawId = String(r['Link_ID'] ?? '').trim();
      return {
        id: rawId || `ROW_${idx + 1}`,
        name: rawName,
        desc: String(r['간략설명'] ?? '').trim(),
        url: safeUrl,
        role: String(r['허용권한'] ?? '').trim(),
        order: Number(r['정렬순서'] ?? (idx + 1) * 10)
      };
    })
    .filter(item => item.name.length > 0)
    .sort((a, b) => a.order - b.order);
}

export async function fetchQuickApplyLinks(state, forceReload = false) {
  if (!forceReload && Array.isArray(state?.hubCache?.quickApplyLinks)) {
    return {
      items: normalizeQuickApplyRows(state.hubCache.quickApplyLinks),
      loaded: true
    };
  }

  // 1) 비로그인 상태에서도 동작하는 공개 엔드포인트 우선 조회
  try {
    const pubRes = await callApi('getQuickApplyLinks', {});
    const pubRows = Array.isArray(pubRes?.rows) ? pubRes.rows : (Array.isArray(pubRes?.data) ? pubRes.data : null);
    if (pubRes && pubRes.ok !== false && Array.isArray(pubRows)) {
      state.hubCache = state.hubCache || {};
      state.hubCache.quickApplyLinks = pubRows;
      return {
        items: normalizeQuickApplyRows(pubRows),
        loaded: true
      };
    }
  } catch (e) {}

  // 2) 로그인 토큰이 있는 경우 querySheet fallback 시도
  if (state?.currentIdToken) {
    try {
      const payload = { sheetName: QUICK_APPLY_SHEET_NAME, idToken: state.currentIdToken };
      const res = await callApi('querySheet', payload);
      const rows = Array.isArray(res?.rows) ? res.rows : (Array.isArray(res?.data) ? res.data : null);
      if (res && res.ok !== false && Array.isArray(rows)) {
        state.hubCache = state.hubCache || {};
        state.hubCache.quickApplyLinks = rows;
        return {
          items: normalizeQuickApplyRows(rows),
          loaded: true
        };
      }
    } catch (e) {}
  }

  return {
    items: [],
    loaded: false
  };
}

export function handleQuickApplyClick(item, showToast) {
  if (!item) return;
  if (item.url) {
    window.open(item.url, '_blank', 'noopener,noreferrer');
    return;
  }
  showToast?.(`'${item.name}' 외부링크URL이 비어 있습니다. (${QUICK_APPLY_SHEET_NAME} 시트 확인)`);
}

function positionModalUpper(modal) {
  if (!modal) return;
  modal.classList.remove('items-end', 'sm:items-center');
  modal.classList.add('items-start', 'pt-6', 'sm:pt-10', 'px-3', 'sm:px-4');
  const dialog = modal.firstElementChild;
  if (dialog) {
    dialog.classList.remove('rounded-t-2xl');
    dialog.classList.add('rounded-2xl');
  }
}

export async function openQuickApplyListModal(state, showToast) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  positionModalUpper(modal);

  const iconEl = document.getElementById('modal-icon');
  const titleEl = document.getElementById('modal-title');
  const subEl = document.getElementById('modal-subtitle');
  if (iconEl) iconEl.textContent = '🔗';
  if (titleEl) titleEl.textContent = '바로가기 메뉴 관리';
  if (subEl) subEl.textContent = `${QUICK_APPLY_SHEET_NAME} 시트 조회 중...`;

  body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500 dark:text-slate-400">바로가기 메뉴 목록을 불러오는 중...</div>`;
  modal.classList.remove('hidden');

  const { items, loaded } = await fetchQuickApplyLinks(state, true);
  if (subEl) {
    subEl.textContent = loaded
      ? `${QUICK_APPLY_SHEET_NAME} 시트 연동 · 외부인/비로그인 공개`
      : `${QUICK_APPLY_SHEET_NAME} 시트 데이터를 불러오지 못했습니다.`;
  }

  if (!items.length) {
    body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500 dark:text-slate-400">표시할 항목이 없습니다. ${escapeText(QUICK_APPLY_SHEET_NAME)} 시트를 확인해 주세요.</div>`;
    return;
  }

  body.innerHTML = `
    <div class="divide-y divide-gray-200 dark:divide-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
      ${items.map(item => `
        <button type="button" data-qal-id="${escapeAttr(item.id)}"
          class="qal-row-btn w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-skyBg/70 dark:hover:bg-slate-800 transition">
          <div class="min-w-0">
            <div class="font-bold text-xs sm:text-sm text-navy dark:text-white truncate">• ${escapeText(item.name)}</div>
            ${item.desc ? `<div class="text-[11px] text-gray-500 dark:text-slate-400 truncate mt-0.5 pl-3">${escapeText(item.desc)}</div>` : ''}
          </div>
          <span class="text-xs font-bold shrink-0 ${item.url ? 'text-amber-700 dark:text-gold' : 'text-gray-400'}">
            ${item.url ? '열기 ↗' : '링크 미등록'}
          </span>
        </button>`).join('')}
    </div>`;

  const itemMap = new Map(items.map(it => [it.id, it]));
  body.querySelectorAll('.qal-row-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-qal-id') || '';
      handleQuickApplyClick(itemMap.get(id), showToast);
    });
  });
}