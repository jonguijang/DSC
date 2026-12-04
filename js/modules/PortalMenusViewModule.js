// PortalMenusViewModule.js - Portal_Menus 시트 기반 전체메뉴 렌더링 로직 (1단계: 전체 공개)
import { callApi } from '../core/api.js';
import { escapeAttr, showToast } from './PortalShellModule.js';
import { openQuickApplyListModal } from './QuickApplyListModule.js';

function isFlagY(val, defaultVal = true) {
  if (val === undefined || val === null || String(val).trim() === '') return defaultVal;
  return String(val).trim().toUpperCase() === 'Y';
}

function isMobileViewport() {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

export function normalizePortalMenuRows(rows, isMobile = isMobileViewport()) {
  const source = Array.isArray(rows) ? rows : [];

  return source
    .filter(r => r && typeof r === 'object')
    .filter(r => isFlagY(r['사용여부'], true))
    .map((r, idx) => {
      const rawUrl = String(r['외부링크URL'] ?? '').trim();
      const validUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
      return {
        id: String(r['Menu_ID'] ?? `MENU_${idx + 1}`).trim(),
        area: String(r['영역구분'] ?? '').trim(),
        title: String(r['메뉴명'] ?? '').trim(),
        desc: String(r['간략설명'] ?? '').trim(),
        icon: String(r['아이콘'] ?? '📌').trim(),
        moduleClass: String(r['모듈클래스명'] ?? '').trim(),
        url: validUrl,
        role: String(r['허용권한'] ?? '').trim(),
        pcVisible: isFlagY(r['PC노출'], true),
        mobileVisible: isFlagY(r['모바일노출'], true),
        order: Number(r['정렬순서'] ?? (idx + 1) * 10)
      };
    })
    .filter(item => item.title.length > 0)
    .filter(item => (isMobile ? item.mobileVisible : item.pcVisible))
    .sort((a, b) => a.order - b.order);
}

export async function fetchPortalMenusSheetRows(state) {
  if (Array.isArray(state?.hubCache?.portalMenus) && state.hubCache.portalMenus.length) {
    return state.hubCache.portalMenus;
  }
  if (Array.isArray(state?.hubCache?.Portal_Menus) && state.hubCache.Portal_Menus.length) {
    return state.hubCache.Portal_Menus;
  }
  try {
    const payload = { sheetName: 'Portal_Menus' };
    if (state?.currentIdToken) payload.idToken = state.currentIdToken;
    const res = await callApi('querySheet', payload);
    const rows = Array.isArray(res?.rows) ? res.rows : (Array.isArray(res?.data) ? res.data : null);
    if (res && res.ok !== false && Array.isArray(rows) && rows.length) {
      state.hubCache = state.hubCache || {};
      state.hubCache.portalMenus = rows;
      return rows;
    }
  } catch (e) {}
  return [];
}

export function onPortalMenuCardClick(menuItem, state) {
  if (!menuItem) return;
  if (
    menuItem.moduleClass === 'QuickApplyListModule' ||
    menuItem.title === '바로가기 메뉴 관리' ||
    menuItem.title === '바로가기신청'
  ) {
    openQuickApplyListModal(state, showToast);
    return;
  }
  if (menuItem.url) {
    window.open(menuItem.url, '_blank', 'noopener,noreferrer');
    return;
  }
  if (typeof window.openServiceById === 'function') {
    window.openServiceById(menuItem.id);
  }
}

export async function renderPortalMenusGrid(state, options = {}) {
  const grid = document.getElementById('all-business-menu-grid');
  const badge = document.getElementById('all-menu-role-badge');
  if (!grid) return;

  if (badge) {
    badge.textContent = '전체 공개';
  }

  if (options.forceReload) {
    try {
      const payload = { sheetName: 'Portal_Menus' };
      if (state?.currentIdToken) payload.idToken = state.currentIdToken;
      const res = await callApi('querySheet', payload);
      const rows = Array.isArray(res?.rows) ? res.rows : (Array.isArray(res?.data) ? res.data : null);
      if (res && res.ok !== false && Array.isArray(rows) && rows.length) {
        state.hubCache = state.hubCache || {};
        state.hubCache.portalMenus = rows;
      }
    } catch (e) {}
  }

  const rawRows = await fetchPortalMenusSheetRows(state);
  const items = normalizePortalMenuRows(rawRows);

  grid.innerHTML = items.map(item => `
    <button type="button" data-portal-menu-id="${escapeAttr(item.id)}"
      class="portal-sheet-menu-card p-3 rounded-xl border text-left transition bg-skyBg/70 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border-gray-200 dark:border-slate-700">
      <div class="flex items-center justify-between gap-1">
        <span class="text-base">${escapeAttr(item.icon)}</span>
        <span class="text-[10px] font-semibold text-gray-500 dark:text-slate-400">${escapeAttr(item.area)}</span>
      </div>
      <div class="font-bold text-xs text-navy dark:text-white mt-1 truncate">${escapeAttr(item.title)}</div>
      <div class="text-[10px] text-gray-500 dark:text-slate-400 truncate mt-0.5">${escapeAttr(item.desc)}</div>
    </button>`).join('');

  const byId = new Map(items.map(it => [it.id, it]));
  grid.querySelectorAll('.portal-sheet-menu-card').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-portal-menu-id') || '';
      onPortalMenuCardClick(byId.get(id), state);
    });
  });
}