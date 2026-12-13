// HubAllMenusModule.js - 1단계: Portal_Menus 기반 전체메뉴 모달 (전체 공개 기본)
import { callApi } from '../core/api.js';
import { escapeHtmlAttr } from './HubNoticesModule.js';

export const DEFAULT_PORTAL_MENUS = [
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
    정렬순서: 10
  },
  {
    Menu_ID: 'HUB_DONATION',
    영역구분: '신청허브',
    메뉴명: '전자신청_기부금영수증',
    간략설명: '연말정산 기부금영수증 발급 신청',
    아이콘: '📄',
    모듈클래스명: 'QuickLinkHubModule',
    외부링크URL: 'https://script.google.com/macros/s/AKfycbw75Xeot9g54yn8Fly_joTzjfDpRaoHXgeFSdmJAIsQ5bVslQv7ieHzDnwYK8T3P7AG/exec',
    허용권한: '다산교회',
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
    메뉴명: '출석체크 등록 (화/금/안)',
    간략설명: '모바일 출석체크 및 대리 출석 등록',
    아이콘: '✅',
    모듈클래스명: 'AttendanceCheckModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 200
  },
  {
    Menu_ID: 'MOD_ATTEND_INQUIRY',
    영역구분: '신앙',
    메뉴명: '출석현황조회 (소그룹반별)',
    간략설명: '소그룹반·예배구분·기간별 출석 현황 조회',
    아이콘: '📊',
    모듈클래스명: 'AttendanceInquiryModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 205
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
    Menu_ID: 'PGM_SMALLGROUP_ATTENDANCE',
    영역구분: '신앙',
    메뉴명: '소그룹 주차별 출석 등록·조회',
    간략설명: '소그룹반별 리더·부리더 주차별 반원 출석 및 결석사유 관리',
    아이콘: '📝',
    모듈클래스명: 'SmallGroupWeeklyAttendanceModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 225
  },
  {
    Menu_ID: 'PGM_ABSENTEE_CARE',
    영역구분: '신앙',
    메뉴명: '결석생 돌봄 관리',
    간략설명: '선교회장·리더 결석생 사유 조회 및 돌봄상태 관리',
    아이콘: '🩺',
    모듈클래스명: 'AbsenteeCareModule',
    외부링크URL: '',
    허용권한: '다산교회',
    PC노출: 'Y',
    모바일노출: 'Y',
    사용여부: 'Y',
    정렬순서: 226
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

export function getPortalMenusList(hubCache) {
  const rawRows = Array.isArray(hubCache?.portalMenus) && hubCache.portalMenus.length
    ? hubCache.portalMenus
    : Array.isArray(hubCache?.Portal_Menus) && hubCache.Portal_Menus.length
      ? hubCache.Portal_Menus
      : DEFAULT_PORTAL_MENUS;

  return rawRows
    .filter(r => isFlagY(r['사용여부'], true))
    .map((r, idx) => ({
      id: String(r['Menu_ID'] || `MENU_${idx + 1}`).trim(),
      area: String(r['영역구분'] || '기타').trim(),
      name: String(r['메뉴명'] || '').trim(),
      desc: String(r['간략설명'] || '').trim(),
      icon: String(r['아이콘'] || '📌').trim(),
      moduleClass: String(r['모듈클래스명'] || '').trim(),
      url: String(r['외부링크URL'] || '').trim(),
      role: String(r['허용권한'] || '다산교회').trim(),
      pcVisible: isFlagY(r['PC노출'], true),
      mobileVisible: isFlagY(r['모바일노출'], true),
      order: Number(r['정렬순서'] ?? (idx + 1) * 10)
    }))
    .filter(item => item.name.length > 0)
    .sort((a, b) => a.order - b.order);
}

export async function refreshPortalMenus(state) {
  if (!state || !state.currentIdToken) return false;
  try {
    const res = await callApi('querySheet', { sheetName: 'Portal_Menus' });
    if (res && res.ok && Array.isArray(res.rows) && res.rows.length) {
      state.hubCache = state.hubCache || {};
      state.hubCache.portalMenus = res.rows;
      return true;
    }
  } catch (e) {}
  return false;
}

export async function openAllMenusModal(state, showToast) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  const iconEl = document.getElementById('modal-icon');
  const titleEl = document.getElementById('modal-title');
  const subEl = document.getElementById('modal-subtitle');
  if (iconEl) iconEl.textContent = '🗂️';
  if (titleEl) titleEl.textContent = '전체메뉴';
  if (subEl) subEl.textContent = 'Portal_Menus 기준 · 현재 전체 공개 모드(누구나 이용 가능)';

  await refreshPortalMenus(state);

  const menus = getPortalMenusList(state?.hubCache);
  const grouped = new Map();
  menus.forEach(item => {
    if (!grouped.has(item.area)) grouped.set(item.area, []);
    grouped.get(item.area).push(item);
  });

  const sectionsHtml = Array.from(grouped.entries()).map(([areaName, items]) => `
    <div class="space-y-1.5">
      <div class="text-[11px] font-bold text-gray-500 dark:text-slate-400 px-0.5">${escapeHtmlAttr(areaName)} (${items.length})</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        ${items.map(item => `
          <button type="button" data-menu-id="${escapeHtmlAttr(item.id)}" data-menu-url="${escapeHtmlAttr(item.url)}"
            class="dsc-all-menu-item p-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-skyBg/70 dark:hover:bg-slate-800 flex items-start gap-2.5 text-left transition">
            <span class="text-base leading-none mt-0.5 shrink-0">${escapeHtmlAttr(item.icon)}</span>
            <span class="min-w-0 flex-1">
              <span class="block font-bold text-xs text-navy dark:text-white truncate">${escapeHtmlAttr(item.name)}</span>
              ${item.desc ? `<span class="block text-[11px] text-gray-500 dark:text-slate-400 truncate mt-0.5">${escapeHtmlAttr(item.desc)}</span>` : ''}
            </span>
          </button>`).join('')}
      </div>
    </div>`).join('');

  body.innerHTML = `<div class="space-y-3 text-xs">${sectionsHtml}</div>`;
  modal.classList.remove('hidden');

  body.querySelectorAll('.dsc-all-menu-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const menuId = btn.getAttribute('data-menu-id') || '';
      const url = btn.getAttribute('data-menu-url') || '';
      if (url && /^https?:\/\//i.test(url)) {
        let finalUrl = url;
        if (url.includes('script.google.com')) {
          try {
            const parsed = new URL(url);
            parsed.searchParams.set('hd', 'dsc.or.kr');
            finalUrl = parsed.toString();
          } catch (e) {
            finalUrl = url;
          }
        }
        window.open(finalUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      if (typeof window.openServiceById === 'function') {
        window.openServiceById(menuId);
      } else {
        showToast?.(`'${menuId}' 메뉴는 다음 단계에서 모듈 연결 예정입니다.`);
      }
    });
  });
}