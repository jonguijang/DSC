// HubNoticesModule.js - Notices Filtering & Modal Helpers (split build)
import { callApi } from '../core/api.js';

export function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

export function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function parseNoticeDateRange(rawRange) {
  const txt = String(rawRange || '').trim();
  if (!txt) return null;

  const parts = txt.split(/~|–|—|−/).map(s => s.trim()).filter(Boolean);
  if (parts.length < 2) return null;

  const parseOne = (token, fallbackYear = 2026) => {
    const clean = token.replace(/\([^)]*\)/g, '').trim();

    let m = clean.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));

    m = clean.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));

    m = clean.match(/^(\d{1,2})\s*월\s*(\d{1,2})\s*일?$/);
    if (m) return new Date(fallbackYear, Number(m[1]) - 1, Number(m[2]));

    m = clean.match(/^(\d{1,2})[./-](\d{1,2})$/);
    if (m) return new Date(fallbackYear, Number(m[1]) - 1, Number(m[2]));

    return null;
  };

  const now = new Date();
  const defaultYear = now.getFullYear();
  const startDt = parseOne(parts[0], defaultYear);
  if (!startDt || isNaN(startDt.getTime())) return null;

  let endDt = parts[1] ? parseOne(parts[1], startDt.getFullYear()) : new Date(startDt.getTime());
  if (!endDt || isNaN(endDt.getTime())) endDt = new Date(startDt.getTime());

  if (endDt < startDt && !/^\d{4}/.test(parts[1] || '')) {
    endDt.setFullYear(startDt.getFullYear() + 1);
  }

  const startDay = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate(), 0, 0, 0, 0);
  const endDay = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate(), 23, 59, 59, 999);
  return { startDay, endDay, label: txt };
}

export function isNoticeActiveToday(rawRange, refDate = new Date()) {
  const range = parseNoticeDateRange(rawRange);
  if (!range) return true;
  const t = refDate.getTime();
  return t >= range.startDay.getTime() && t <= range.endDay.getTime();
}

function isNoticeVisibleFlag(rawFlag) {
  const v = String(rawFlag ?? 'Y').trim().toUpperCase();
  if (!v) return true;
  return !['N', 'NO', 'FALSE', '0', '숨김', '비노출'].includes(v);
}

function normalizeSiteNoticeRow(r) {
  const category = String(r['구분'] || r['Category'] || r['Type'] || '').trim();
  const visibleFlag = r['노출여부'] ?? r['Visible'] ?? 'Y';
  if (category && category !== '공지사항' && category !== '공지') return null;
  if (!isNoticeVisibleFlag(visibleFlag)) return null;

  const period = String(
    r['노출기간'] || r['노출범위'] || r['기간'] || r['게시기간'] || r['노출일'] || r['성경구절_출처'] || ''
  ).trim();

  if (!isNoticeActiveToday(period)) return null;

  const title = String(r['제목'] || r['Title'] || r['Content_Key'] || '공지사항').trim();
  const body = String(r['본문내용'] || r['내용'] || r['Content'] || r['설명'] || '').trim();
  const linkUrl = String(r['연결URL'] || r['URL'] || r['링크'] || '').trim();
  const updated = String(r['수정일시'] || r['등록일'] || r['일자'] || '').trim();

  return {
    id: String(r['Content_Key'] || title).trim(),
    title,
    body: body || (linkUrl ? `관련 링크: ${linkUrl}` : '상세 안내가 등록되었습니다.'),
    linkUrl,
    period,
    meta: period || (updated ? updated.slice(0, 10) : '공지')
  };
}

export function getNoticesPreviewList(hubCache) {
  const list = [];
  const siteRows = Array.isArray(hubCache?.siteContents)
    ? hubCache.siteContents
    : (Array.isArray(hubCache?.Site_Contents) ? hubCache.Site_Contents : []);

  siteRows.forEach(r => {
    const item = normalizeSiteNoticeRow(r);
    if (item) list.push(item);
  });

  if (!siteRows.length && !list.length) {
    list.push(
      {
        id: 'notice-fallback-1',
        title: '[안내] 2026 제직수련회 (12/19~20)',
        body: '2027년도 부서별 사업계획 공유 및 통합 홈페이지·다락방 실전 교육이 진행됩니다.',
        linkUrl: '',
        period: '12월 19일(토) 16:00 입소',
        meta: '12/19~20'
      },
      {
        id: 'notice-fallback-2',
        title: '[오픈] 12/25 금요저녁예배 공식 런칭',
        body: '금요저녁예배 설교 시연과 함께 전 성도 공식 오픈을 진행합니다.',
        linkUrl: '',
        period: '12월 25일(금) 19:30 본당',
        meta: '12/25'
      }
    );
  }

  return list;
}

export async function openNoticesModal(state, initialNoticeId = '') {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  document.getElementById('modal-icon').textContent = '📢';
  document.getElementById('modal-title').textContent = '공지사항';
  document.getElementById('modal-subtitle').textContent = '제목을 누르면 본문내용이 열리고, 닫기를 누르면 목록으로 돌아갑니다';
  body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500">⏳ 공지사항을 불러오는 중...</div>`;
  modal.classList.remove('hidden');

  if (state.currentIdToken) {
    try {
      const res = await callApi('querySheet', { sheetName: 'Site_Contents' });
      if (res && res.ok && Array.isArray(res.rows)) {
        state.hubCache = state.hubCache || {};
        state.hubCache.siteContents = res.rows;
      }
    } catch (e) {}
  }

  const notices = getNoticesPreviewList(state.hubCache);
  window.__dscActiveNotices = notices;
  window.__dscModalNoticeDetailId = initialNoticeId || '';

  const renderModalContent = () => {
    const selectedId = window.__dscModalNoticeDetailId;
    if (selectedId) {
      const item = notices.find(n => n.id === selectedId);
      if (item) {
        const bodyHtml = escapeHtmlText(item.body);
        body.innerHTML = `
          <div class="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-skyBg/60 dark:bg-slate-800/80 space-y-3">
            <div class="flex items-start justify-between gap-2 border-b border-gray-200/80 dark:border-slate-700 pb-2.5">
              <div class="space-y-1">
                <div class="font-bold text-sm text-navy dark:text-gold">${escapeHtmlAttr(item.title)}</div>
                <div class="text-[11px] text-gray-500 dark:text-slate-400">${escapeHtmlAttr(item.meta)}</div>
              </div>
              <button type="button" onclick="closeNoticeDetailInModal()"
                class="px-2.5 py-1 rounded-lg bg-navy dark:bg-gold text-white dark:text-navyDark text-xs font-bold shrink-0">
                ✕ 닫기
              </button>
            </div>
            <div class="text-xs leading-relaxed text-gray-700 dark:text-slate-200">${bodyHtml}</div>
            ${item.linkUrl ? `
              <div class="pt-1">
                <a href="${escapeHtmlAttr(item.linkUrl)}" target="_blank" rel="noopener noreferrer"
                  class="inline-flex items-center gap-1 text-xs font-bold text-navy dark:text-gold underline">
                  바로가기 링크 열기 →
                </a>
              </div>` : ''}
            <div class="pt-2 flex justify-end">
              <button type="button" onclick="closeNoticeDetailInModal()"
                class="px-3 py-1.5 rounded-xl border border-gray-300 dark:border-slate-600 text-xs font-bold text-navy dark:text-white">
                목록으로 돌아가기
              </button>
            </div>
          </div>`;
        return;
      }
    }

    body.innerHTML = `
      <div class="space-y-2">
        ${notices.map(n => `
          <button type="button" onclick="openNoticeDetailInModal('${escapeHtmlAttr(n.id)}')"
            class="w-full p-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-skyBg/60 hover:bg-skyBg dark:bg-slate-800/70 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left transition">
            <span class="font-bold text-xs text-navy dark:text-white truncate">${escapeHtmlAttr(n.title)}</span>
            <span class="text-[10px] text-gray-400 shrink-0">${escapeHtmlAttr(n.meta)}</span>
          </button>`).join('')}
      </div>`;
  };

  window.openNoticeDetailInModal = id => {
    window.__dscModalNoticeDetailId = id;
    renderModalContent();
  };

  window.closeNoticeDetailInModal = () => {
    window.__dscModalNoticeDetailId = '';
    renderModalContent();
  };

  renderModalContent();
}
