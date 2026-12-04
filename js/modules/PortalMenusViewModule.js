// PortalMenusViewModule.js - Portal_Menus 시트 기반 전체메뉴 렌더링 로직 (1단계: 전체 공개)
import { callApi } from '../core/api.js';
import { escapeAttr, showToast } from './PortalShellModule.js';
import { openQuickApplyListModal } from './QuickApplyListModule.js';

const FALLBACK_PORTAL_MENUS = [
  {
    Menu_ID: 'HUB_QUICK_APPLY',
    영역구분: '신청허브',
    메뉴명: '바로가기 메뉴 관리',
    간략설명: '기부금영수증·월정헌금·제안함·서적·지불결의서',
    아이콘: '🔗',
    모듈클래스명: 'QuickApplyListModule',
    외부링크URL: '',
    허용권한: '전체',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 10
  },
  {
    Menu_ID: 'HUB_VOUCHER',
    영역구분: '신청허브',
    메뉴명: '전자결재_지불결의서',
    간략설명: '부서 지출결의서 기안 및 결재',
    아이콘: '🧾',
    모듈클래스명: 'QuickLinkHubModule',
    외부링크URL: 'https://script.google.com/macros/s/AKfycbzj1IsZgQrvbtET2bPos8NoBWJL77Zu5gkib-niYrKa0zKOV1Dx3_51pCorx9ipn01xQw/exec',
    허용권한: '직원',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 20
  },
  {
    Menu_ID: 'HUB_SUGGEST',
    영역구분: '신청허브',
    메뉴명: '전자신청_제안함',
    간략설명: '교회 발전 및 시설 개선 건의',
    아이콘: '📮',
    모듈클래스명: 'QuickLinkHubModule',
    외부링크URL: 'https://drive.google.com',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 30
  },
  {
    Menu_ID: 'HUB_VOTE',
    영역구분: '신청허브',
    메뉴명: '전자투표_직원회안건',
    간략설명: '정기·임시 직원회 안건 온라인 투표',
    아이콘: '🗳️',
    모듈클래스명: 'QuickLinkHubModule',
    외부링크URL: 'https://drive.google.com',
    허용권한: '직원',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 40
  },
  {
    Menu_ID: 'MOD_WORSHIP',
    영역구분: '대외',
    메뉴명: '온라인예배·묵상',
    간략설명: '@sda5239 설교 및 갓모닝 새벽묵상',
    아이콘: '▶️',
    모듈클래스명: 'WorshipMediaModule',
    외부링크URL: '',
    허용권한: '외부인',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 100
  },
  {
    Menu_ID: 'MOD_BULLETIN',
    영역구분: '대외',
    메뉴명: '예배주보·활동사진',
    간략설명: '금주 주보 PDF 및 행사 갤러리',
    아이콘: '📰',
    모듈클래스명: 'BulletinGalleryModule',
    외부링크URL: '',
    허용권한: '외부인',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 110
  },
  {
    Menu_ID: 'MOD_GUIDE',
    영역구분: '대외',
    메뉴명: '헌금·패스파인더 안내',
    간략설명: '7대 헌금설명 및 청소년·어린이 클럽',
    아이콘: '⛺',
    모듈클래스명: 'PublicGuideModule',
    외부링크URL: '',
    허용권한: '외부인',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 120
  },
  {
    Menu_ID: 'MOD_ATTEND',
    영역구분: '신앙',
    메뉴명: '출석현황 (화/금/안)',
    간략설명: '모바일 출석체크 및 통계 조회',
    아이콘: '✅',
    모듈클래스명: 'AttendanceModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 200
  },
  {
    Menu_ID: 'MOD_TALENT',
    영역구분: '신앙',
    메뉴명: '달란트 관리',
    간략설명: '신앙생활 달란트 등록 및 현황판',
    아이콘: '⭐',
    모듈클래스명: 'TalentModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 210
  },
  {
    Menu_ID: 'MOD_SMALLGRP',
    영역구분: '신앙',
    메뉴명: '소그룹반 (9개반)',
    간략설명: '안식일학교 반별 교과·기도제목',
    아이콘: '👥',
    모듈클래스명: 'SmallGroupModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 220
  },
  {
    Menu_ID: 'MOD_OFFERING',
    영역구분: '신앙',
    메뉴명: '헌금내역 조회',
    간략설명: '본인 전용 헌금 내역 및 누계',
    아이콘: '🔒',
    모듈클래스명: 'OfferingSelfModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 230
  },
  {
    Menu_ID: 'MOD_DARAKBANG',
    영역구분: '신앙',
    메뉴명: '다락방 ID·서적신청',
    간략설명: '다락방 계정 요청 및 도서 신청',
    아이콘: '📚',
    모듈클래스명: 'DarakbangModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 240
  },
  {
    Menu_ID: 'MOD_CHECKLIST',
    영역구분: '봉사',
    메뉴명: '4대 현장 체크리스트',
    간략설명: '시무장로·집사·식사당번·교회안전',
    아이콘: '📋',
    모듈클래스명: 'Checklist4Module',
    외부링크URL: '',
    허용권한: '직원',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 300
  },
  {
    Menu_ID: 'MOD_FINANCE',
    영역구분: '행정',
    메뉴명: '지불결의서·부서예산',
    간략설명: '결재 현황 트래킹 및 예산 집행률',
    아이콘: '💰',
    모듈클래스명: 'FinanceBudgetModule',
    외부링크URL: '',
    허용권한: '직원',
    PC노출: 'Y',
    모바일노출: 'N',
    사용여부: 'Y',
    정렬순서: 400
  },
  {
    Menu_ID: 'MOD_PROJECTS',
    영역구분: '행정',
    메뉴명: '2027 주요사업과제',
    간략설명: '부서별 사업계획 진척 및 리스크',
    아이콘: '📊',
    모듈클래스명: 'KeyProjectsModule',
    외부링크URL: '',
    허용권한: '직원',
    PC노출: 'Y',
    모바일노출: 'N',
    사용여부: 'Y',
    정렬순서: 410
  },
  {
    Menu_ID: 'MOD_WIKI',
    영역구분: '행정',
    메뉴명: '다산교회 Wiki·회의록',
    간략설명: '행정 내규, 순서자 매뉴얼, 회의록',
    아이콘: '📖',
    모듈클래스명: 'WikiMinutesModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 420
  }
];

function isFlagY(val, defaultVal = true) {
  if (val === undefined || val === null || String(val).trim() === '') return defaultVal;
  return String(val).trim().toUpperCase() === 'Y';
}

function isMobileViewport() {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

export function normalizePortalMenuRows(rows, isMobile = isMobileViewport()) {
  const source = Array.isArray(rows) && rows.length ? rows : FALLBACK_PORTAL_MENUS;

  return source
    .filter(r => r && typeof r === 'object')
    .filter(r => isFlagY(r['사용여부'], true))
    .map((r, idx) => {
      const rawUrl = String(r['외부링크URL'] ?? '').trim();
      const validUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
      return {
        id: String(r['Menu_ID'] ?? `MENU_${idx + 1}`).trim(),
        area: String(r['영역구분'] ?? '기타').trim(),
        title: String(r['메뉴명'] ?? '').trim(),
        desc: String(r['간략설명'] ?? '').trim(),
        icon: String(r['아이콘'] ?? '📌').trim(),
        moduleClass: String(r['모듈클래스명'] ?? '').trim(),
        url: validUrl,
        role: String(r['허용권한'] ?? '다산교회').trim(),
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
  if (state?.currentIdToken) {
    try {
      const res = await callApi('querySheet', { sheetName: 'Portal_Menus' });
      if (res && res.ok && Array.isArray(res.rows) && res.rows.length) {
        state.hubCache = state.hubCache || {};
        state.hubCache.portalMenus = res.rows;
        return res.rows;
      }
    } catch (e) {}
  }
  return FALLBACK_PORTAL_MENUS;
}

export function onPortalMenuCardClick(menuItem, state) {
  if (!menuItem) return;
  if (
    menuItem.id === 'HUB_QUICK_APPLY' ||
    menuItem.id === 'HUB_DONATION' ||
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

  if (options.forceReload && state?.currentIdToken) {
    try {
      const res = await callApi('querySheet', { sheetName: 'Portal_Menus' });
      if (res && res.ok && Array.isArray(res.rows) && res.rows.length) {
        state.hubCache = state.hubCache || {};
        state.hubCache.portalMenus = res.rows;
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