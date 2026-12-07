import { callApi } from '../core/api.js';

const NOTICE_CACHE_STORAGE_KEY = 'dsc_public_site_notices_v1';

function readCachedNoticesFromStorage() {
  try {
    const raw = localStorage.getItem(NOTICE_CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.rows) ? parsed.rows : [];
  } catch (e) {
    return [];
  }
}

function writeCachedNoticesToStorage(rows) {
  try {
    localStorage.setItem(NOTICE_CACHE_STORAGE_KEY, JSON.stringify({
      savedAt: Date.now(),
      rows: Array.isArray(rows) ? rows : []
    }));
  } catch (e) {}
}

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

function parseSingleDate_(rawVal) {
  if (!rawVal) return null;
  if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
    return new Date(rawVal.getFullYear(), rawVal.getMonth(), rawVal.getDate());
  }

  const txt = String(rawVal).trim();
  if (!txt) return null;

  const clean = txt.replace(/\([^)]*\)/g, '').trim();

  let m = clean.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(dt.getTime()) ? null : dt;
  }

  m = clean.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?/);
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(dt.getTime()) ? null : dt;
  }

  const now = new Date();
  m = clean.match(/^(\d{1,2})\s*월\s*(\d{1,2})\s*일?/);
  if (m) {
    const dt = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]));
    return isNaN(dt.getTime()) ? null : dt;
  }

  m = clean.match(/^(\d{1,2})[./-](\d{1,2})$/);
  if (m) {
    const dt = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]));
    return isNaN(dt.getTime()) ? null : dt;
  }

  return null;
}

export function parseNoticeDateRange(rawRange) {
  if (!rawRange) return null;

  if (rawRange instanceof Date && !isNaN(rawRange.getTime())) {
    const d = new Date(rawRange.getFullYear(), rawRange.getMonth(), rawRange.getDate());
    return {
      startDay: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0),
      endDay: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999),
      label: formatDateKey_(d)
    };
  }

  const txt = String(rawRange).trim();
  if (!txt) return null;

  const parts = txt.split(/~|–|—|−/).map(s => s.trim()).filter(Boolean);
  const startDt = parseSingleDate_(parts[0]);
  if (!startDt) return null;

  let endDt = parts[1] ? parseSingleDate_(parts[1]) : new Date(startDt.getTime());
  if (!endDt) endDt = new Date(startDt.getTime());

  if (endDt < startDt && parts[1] && !/^\d{4}/.test(parts[1].replace(/\([^)]*\)/g, '').trim())) {
    endDt.setFullYear(startDt.getFullYear() + 1);
  }

  const startDay = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate(), 0, 0, 0, 0);
  const endDay = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate(), 23, 59, 59, 999);
  return { startDay, endDay, label: txt };
}

function formatDateKey_(dt) {
  if (!(dt instanceof Date) || isNaN(dt.getTime())) return '9999-12-31';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isNoticeActiveToday(rawRange, refDate = new Date()) {
  const range = parseNoticeDateRange(rawRange);
  if (!range) return true;
  const nowDay = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 12, 0, 0, 0);
  const t = nowDay.getTime();
  return t >= range.startDay.getTime() && t <= range.endDay.getTime();
}

function isWithinExposurePeriod_(row, refDate = new Date()) {
  const rawStart = row['노출시작일자'] ?? row['노출시작'] ?? '';
  const rawEnd = row['노출종료일자'] ?? row['노출종료'] ?? '';

  const startDt = parseSingleDate_(rawStart);
  const endDt = parseSingleDate_(rawEnd);

  if (!startDt && !endDt) return true;

  const todayStart = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 0, 0, 0, 0).getTime();
  const todayEnd = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 23, 59, 59, 999).getTime();

  if (startDt) {
    const sTime = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate(), 0, 0, 0, 0).getTime();
    if (todayEnd < sTime) return false;
  }

  if (endDt) {
    const eTime = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate(), 23, 59, 59, 999).getTime();
    if (todayStart > eTime) return false;
  }

  return true;
}

function isNoticeVisibleY(rawFlag) {
  return String(rawFlag ?? '').trim().toUpperCase() === 'Y';
}

function normalizeSiteNoticeRow(r) {
  if (!r || typeof r !== 'object') return null;

  const contentKey = String(r['Content_Key'] ?? r['content_key'] ?? '').trim();
  const category = String(r['구분'] ?? r['Category'] ?? r['Type'] ?? '').trim();
  const visibleFlag = r['노출여부'] ?? r['Visible'] ?? '';

  if (category !== '공지사항') return null;
  if (!isNoticeVisibleY(visibleFlag)) return null;
  if (!isWithinExposurePeriod_(r)) return null;

  const title = String(r['제목'] ?? r['Title'] ?? contentKey ?? '공지사항').trim();
  const body = String(r['본문내용'] ?? r['내용'] ?? r['Content'] ?? r['설명'] ?? '').trim();
  const linkUrl = String(r['연결URL'] ?? r['URL'] ?? r['링크'] ?? '').trim();
  const scheduleText = String(r['성경구절_출처'] ?? '').trim();
  const updated = String(r['수정일시'] ?? r['등록일'] ?? r['일자'] ?? '').trim();
  const eventDateObj = parseSingleDate_(r['행사일자'] ?? '');
  const eventDateKey = eventDateObj ? formatDateKey_(eventDateObj) : '9999-12-31';

  return {
    id: contentKey || title,
    contentKey,
    title,
    body: body || (linkUrl ? `관련 링크: ${linkUrl}` : '상세 안내가 등록되었습니다.'),
    linkUrl,
    period: scheduleText,
    eventDateKey,
    meta: scheduleText || (updated ? updated.slice(0, 10) : '공지사항')
  };
}

function extractSiteContentsRows(hubCache) {
  if (hubCache && typeof hubCache === 'object') {
    if (Array.isArray(hubCache.siteContents) && hubCache.siteContents.length) return hubCache.siteContents;
    if (Array.isArray(hubCache.Site_Contents) && hubCache.Site_Contents.length) return hubCache.Site_Contents;
    if (Array.isArray(hubCache.siteNotices) && hubCache.siteNotices.length) return hubCache.siteNotices;
    if (Array.isArray(hubCache.notices) && hubCache.notices.length) return hubCache.notices;
    if (Array.isArray(hubCache.announcements) && hubCache.announcements.length) return hubCache.announcements;
  }
  return readCachedNoticesFromStorage();
}

function compareEventDateAsc(a, b) {
  const dateCmp = String(a.eventDateKey || '9999-12-31').localeCompare(String(b.eventDateKey || '9999-12-31'));
  if (dateCmp !== 0) return dateCmp;
  return String(a.contentKey || a.id || '').localeCompare(
    String(b.contentKey || b.id || ''),
    undefined,
    { numeric: true, sensitivity: 'base' }
  );
}

export function getNoticesPreviewList(hubCache, limit = 5) {
  const siteRows = extractSiteContentsRows(hubCache);
  const list = [];

  siteRows.forEach(r => {
    const item = normalizeSiteNoticeRow(r);
    if (item) list.push(item);
  });

  const sorted = list.sort(compareEventDateAsc);
  return typeof limit === 'number' && limit > 0 ? sorted.slice(0, limit) : sorted;
}

export async function refreshSiteContentsNotices(state) {
  const safeState = state || {};
  safeState.hubCache = safeState.hubCache || {};

  // 1) 비로그인 상태에서도 공개 API로 공지사항 우선 조회
  try {
    const pubRes = await callApi('getPublicNotices', {});
    const pubRows = Array.isArray(pubRes?.rows)
      ? pubRes.rows
      : (Array.isArray(pubRes?.siteNotices) ? pubRes.siteNotices : null);
    if (pubRes && pubRes.ok !== false && Array.isArray(pubRows)) {
      safeState.hubCache.siteNotices = pubRows;
      writeCachedNoticesToStorage(pubRows);
      return true;
    }
  } catch (e) {}

  try {
    const hubRes = await callApi('getPublicHubData', {});
    if (hubRes && hubRes.ok !== false && Array.isArray(hubRes.siteNotices)) {
      safeState.hubCache.siteNotices = hubRes.siteNotices;
      writeCachedNoticesToStorage(hubRes.siteNotices);
      return true;
    }
  } catch (e) {}

  // 2) 로그인 토큰이 있는 경우 querySheet로 Site_Contents 조회
  if (safeState.currentIdToken) {
    try {
      const res = await callApi('querySheet', {
        sheetName: 'Site_Contents',
        idToken: safeState.currentIdToken
      });
      if (res && res.ok && Array.isArray(res.rows)) {
        safeState.hubCache.siteContents = res.rows;
        writeCachedNoticesToStorage(res.rows);
        return true;
      }
    } catch (e) {}
  }

  return false;
}

export async function openNoticesModal(state, initialNoticeId = '') {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  document.getElementById('modal-icon').textContent = '📢';
  document.getElementById('modal-title').textContent = '공지사항';
  document.getElementById('modal-subtitle').textContent = '제목을 누르면 본문내용이 열리고, 닫기를 누르면 목록으로 돌아갑니다';
  body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500">⏳ 공지사항을 불러오는 중...</div>`;
  modal.classList.remove('hidden');

  await refreshSiteContentsNotices(state);

  const notices = getNoticesPreviewList(state?.hubCache, 0);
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
        ${notices.length ? notices.map(n => `
          <button type="button" onclick="openNoticeDetailInModal('${escapeHtmlAttr(n.id)}')"
            class="w-full p-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-skyBg/60 hover:bg-skyBg dark:bg-slate-800/70 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left transition">
            <span class="font-bold text-xs text-navy dark:text-white truncate">${escapeHtmlAttr(n.title)}</span>
            <span class="text-[10px] text-gray-400 shrink-0">${escapeHtmlAttr(n.meta)}</span>
          </button>`).join('')
          : `<div class="py-6 text-center text-xs text-gray-500 dark:text-slate-400">현재 노출 중인 공지사항이 없습니다.</div>`}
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

export function renderNoticesPreviewSection(containerEl, state, onSelectNotice = null) {
  if (!containerEl) return;

  const paint = () => {
    const notices = getNoticesPreviewList(state?.hubCache, 5);
    window.__dscActiveNotices = notices;

    if (!notices.length) {
      containerEl.innerHTML = `
        <div class="py-3 text-center text-xs text-gray-500 dark:text-slate-400">
          현재 노출 중인 공지사항이 없습니다.
        </div>`;
      return;
    }

    containerEl.innerHTML = `
      <div class="space-y-1.5">
        ${notices.map(n => `
          <button type="button" data-notice-id="${escapeHtmlAttr(n.id)}"
            class="dsc-hub-notice-item w-full px-3 py-2.5 rounded-xl border border-gray-200/80 dark:border-slate-700/80 bg-skyBg/60 hover:bg-skyBg dark:bg-slate-800/70 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left transition">
            <span class="font-bold text-xs text-navy dark:text-white truncate">${escapeHtmlAttr(n.title)}</span>
            <span class="text-[11px] text-gray-500 dark:text-slate-400 shrink-0">${escapeHtmlAttr(n.meta)}</span>
          </button>`).join('')}
      </div>`;

    containerEl.querySelectorAll('.dsc-hub-notice-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const noticeId = btn.getAttribute('data-notice-id') || '';
        if (typeof onSelectNotice === 'function') {
          onSelectNotice(noticeId);
        } else {
          openNoticesModal(state, noticeId);
        }
      });
    });
  };

  paint();

  const hasCached = extractSiteContentsRows(state?.hubCache).length > 0;
  if (!hasCached) {
    refreshSiteContentsNotices(state).then(updated => {
      if (updated) paint();
    });
  }
}