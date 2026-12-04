// QuickApplyListModule.js - Quick_Apply_Links 시트 기반 바로가기신청 리스트 모듈 (1단계: 전체 공개)
import { callApi } from '../core/api.js';

export const QUICK_APPLY_SHEET_NAME = 'Quick_Apply_Links';

export const DEFAULT_QUICK_APPLY_LINKS = [
  {
    Link_ID: 'QAL_DONATION',
    항목명: '전자신청_기부금영수증',
    간략설명: '기부금영수증 발급 신청',
    외부링크URL: '',
    허용권한: '전체',
    사용여부: 'Y',
    정렬순서: 10
  },
  {
    Link_ID: 'QAL_MONTHLY_OFFERING',
    항목명: '전자신청_월정헌금서약서',
    간략설명: '월정헌금 서약 신청',
    외부링크URL: '',
    허용권한: '전체',
    사용여부: 'Y',
    정렬순서: 20
  },
  {
    Link_ID: 'QAL_SUGGESTION',
    항목명: '전자신청_제안함',
    간략설명: '교회 제안 및 건의 제출',
    외부링크URL: '',
    허용권한: '전체',
    사용여부: 'Y',
    정렬순서: 30
  },
  {
    Link_ID: 'QAL_BOOK',
    항목명: '전자신청_서적(교과/지남)',
    간략설명: '교과 및 지남 서적 신청',
    외부링크URL: '',
    허용권한: '전체',
    사용여부: 'Y',
    정렬순서: 40
  },
  {
    Link_ID: 'QAL_VOUCHER',
    항목명: '전자결재_지불결의서',
    간략설명: '지불결의서 작성 및 결재',
    외부링크URL: '',
    허용권한: '전체',
    사용여부: 'Y',
    정렬순서: 50
  }
];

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
  const source = Array.isArray(rows) && rows.length ? rows : DEFAULT_QUICK_APPLY_LINKS;

  return source
    .filter(r => r && typeof r === 'object')
    .filter(r => isActiveFlag(r['사용여부']))
    .map((r, idx) => {
      const rawUrl = String(r['외부링크URL'] ?? '').trim();
      const safeUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
      const rawName = String(r['항목명'] ?? r['메뉴명'] ?? '').trim();
      return {
        id: String(r['Link_ID'] ?? `QAL_${idx + 1}`).trim(),
        name: rawName,
        desc: String(r['간략설명'] ?? '').trim(),
        url: safeUrl,
        role: String(r['허용권한'] ?? '전체').trim(),
        order: Number(r['정렬순서'] ?? (idx + 1) * 10)
      };
    })
    .filter(item => item.name.length > 0)
    .sort((a, b) => a.order - b.order);
}

export async function fetchQuickApplyLinks(state, forceReload = false) {
  if (!forceReload && Array.isArray(state?.hubCache?.quickApplyLinks) && state.hubCache.quickApplyLinks.length) {
    return normalizeQuickApplyRows(state.hubCache.quickApplyLinks);
  }

  if (state?.currentIdToken) {
    try {
      const res = await callApi('querySheet', { sheetName: QUICK_APPLY_SHEET_NAME });
      if (res && res.ok && Array.isArray(res.rows) && res.rows.length) {
        state.hubCache = state.hubCache || {};
        state.hubCache.quickApplyLinks = res.rows;
        return normalizeQuickApplyRows(res.rows);
      }
    } catch (e) {}
  }

  return normalizeQuickApplyRows(DEFAULT_QUICK_APPLY_LINKS);
}

export function handleQuickApplyClick(item, showToast) {
  if (!item) return;
  if (item.url) {
    window.open(item.url, '_blank', 'noopener,noreferrer');
    return;
  }
  showToast?.(`'${item.name}' 링크가 아직 등록되지 않았습니다. (${QUICK_APPLY_SHEET_NAME} 시트 확인)`);
}

export async function openQuickApplyListModal(state, showToast) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  const iconEl = document.getElementById('modal-icon');
  const titleEl = document.getElementById('modal-title');
  const subEl = document.getElementById('modal-subtitle');
  if (iconEl) iconEl.textContent = '🔗';
  if (titleEl) titleEl.textContent = '바로가기 메뉴 관리';
  if (subEl) subEl.textContent = `${QUICK_APPLY_SHEET_NAME} 시트 연동 · 현재 전체 공개`;

  body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500 dark:text-slate-400">바로가기 메뉴 목록을 불러오는 중...</div>`;
  modal.classList.remove('hidden');

  const items = await fetchQuickApplyLinks(state, true);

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