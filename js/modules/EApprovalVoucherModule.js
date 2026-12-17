import { ROLE_LEVEL } from '../core/config.js';
import { state, getViewMode } from '../core/state.js';

// 지불결의서 GAS 웹앱 기본 URL (4종 결재함 API, 결의/지출번호 저장 API 및 결재화면 ?docId=...&step=... 공용)
const VOUCHER_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbzj1IsZgQrvbtET2bPos8NoBWJL77Zu5gkib-niYrKa0zKOV1Dx3_51pCorx9ipn01xQw/exec';

// 새 지불결의서 신청 화면 전용 도메인 웹앱 URL (Quick 바로가기 동일 주소)
const VOUCHER_APPLY_URL =
  'https://script.google.com/a/macros/dsc.or.kr/s/AKfycbzj1IsZgQrvbtET2bPos8NoBWJL77Zu5gkib-niYrKa0zKOV1Dx3_51pCorx9ipn01xQw/exec';

const FINANCE_ADMIN_EMAILS = ['finance@dsc.or.kr', 'mng@dsc.or.kr'];

const MAILBOX_CONFIGS = [
  { key: 'pending', apiAction: 'inbox', label: '미결함', sub: '결재 대기 내역' },
  { key: 'progress', apiAction: 'inprogress', label: '진행함', sub: '결재 진행 중' },
  { key: 'completed', apiAction: 'completed', label: '완료함', sub: '결재 완료 내역' },
  { key: 'rejected', apiAction: 'rejected', label: '반려함', sub: '반려된 내역' }
];

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatKrw(amount) {
  const n = Number(String(amount ?? 0).replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(n)) return String(amount || '0원');
  return n.toLocaleString('ko-KR') + '원';
}

function normalizeVoucherExecUrl(rawUrl, fallbackUrl = VOUCHER_WEBAPP_URL) {
  const fallback = String(fallbackUrl || VOUCHER_WEBAPP_URL).trim();
  const candidate = String(rawUrl || fallback).trim() || fallback;
  try {
    const parsed = new URL(candidate);
    parsed.pathname = parsed.pathname
      .replace(/\/macros\/u\/\d+\/s\//i, '/macros/s/')
      .replace(/\/macros\/u\/\d+\//i, '/macros/');
    parsed.searchParams.delete('authuser');
    return parsed.toString();
  } catch (e) {
    return candidate
      .replace(/\/macros\/u\/\d+\/s\//i, '/macros/s/')
      .replace(/\/macros\/u\/\d+\//i, '/macros/');
  }
}

function buildMailboxApiUrl(params = {}) {
  const url = new URL(normalizeVoucherExecUrl(VOUCHER_WEBAPP_URL));
  if (params.action) url.searchParams.set('action', String(params.action).trim());
  if (params.userEmail) url.searchParams.set('userEmail', String(params.userEmail).trim().toLowerCase());
  if (params.docId) url.searchParams.set('docId', String(params.docId).trim());
  if (params.applicant) url.searchParams.set('applicant', String(params.applicant).trim());
  if (params.account) url.searchParams.set('account', String(params.account).trim());
  if (params.status) url.searchParams.set('status', String(params.status).trim());
  if (params.resolutionNo !== undefined && params.resolutionNo !== null) {
    url.searchParams.set('resolutionNo', String(params.resolutionNo).trim());
  }
  if (params.expenseNo !== undefined && params.expenseNo !== null) {
    url.searchParams.set('expenseNo', String(params.expenseNo).trim());
  }
  if (params.actorEmail) {
    url.searchParams.set('actorEmail', String(params.actorEmail).trim().toLowerCase());
  }
  if (params.limit) url.searchParams.set('limit', String(params.limit));
  url.searchParams.set('_t', String(Date.now()));
  return url.toString();
}

function fetchJsonp(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const cbName = '__dscVoucherMailboxCb_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
      if (script && script.parentNode) {
        script.parentNode.removeChild(script);
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('결재함 조회 API 응답 시간 초과'));
    }, timeoutMs);

    window[cbName] = data => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(data);
    };

    script.async = true;
    script.src = `${url}${url.includes('?') ? '&' : '?'}callback=${encodeURIComponent(cbName)}`;
    script.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      reject(new Error('결재함 조회 API 스크립트 로드 실패'));
    };

    document.body.appendChild(script);
  });
}

async function fetchVoucherApi(params = {}) {
  const baseUrl = buildMailboxApiUrl(params);

  try {
    const res = await fetch(baseUrl, { method: 'GET', cache: 'no-store' });
    const text = await res.text();
    const parsed = JSON.parse(text);
    if (parsed && (parsed.ok || parsed.status === 'SUCCESS')) return parsed;
    if (parsed && parsed.ok === false) return parsed;
  } catch (fetchErr) {
    // CORS 또는 직접 fetch 실패 시 JSONP 폴백 시도
  }

  return await fetchJsonp(baseUrl);
}

export class EApprovalVoucherModule {
  constructor(options = {}) {
    this.id = 'eVoucher';
    this.title = '전자결재 지불결의서 진행관리';
    this.sheetName = '결재문서';
    this.viewMode = options.viewMode || getViewMode();
    this.activeBox = 'pending'; // 'pending' | 'progress' | 'completed' | 'rejected'
    this.expenseFilter = 'ALL'; // 'ALL' | 'INCLUDED' | 'MISSING'
    this.records = [];
    this.matchedGroups = [];
    this.boxLists = {
      pending: [],
      progress: [],
      completed: [],
      rejected: []
    };
    this.boxCounts = {
      pending: 0,
      progress: 0,
      completed: 0,
      rejected: 0
    };
    this.selectedDocNo = '';
    this.detailOpen = false; // 리스트 항목 클릭 시 팝업 표시
    this.isLive = false;
    this.isReloading = false;
    this.lastError = '';
    this.currentLookupEmail = '';
    this.savingNumbers = false;
    this.numberSaveMsg = '';
    this.numberSaveError = false;
    this._keydownHandler = null;
    this._popupWatcher = null;
  }

  resolveUserEmail() {
    const profileEmail = String(state.currentUserProfile?.email || '').trim().toLowerCase();
    if (profileEmail) return profileEmail;
    return '';
  }

  canEditNumbers() {
    const email = this.resolveUserEmail();
    if (email && FINANCE_ADMIN_EMAILS.includes(email)) return true;
    if (Array.isArray(this.matchedGroups) && this.matchedGroups.includes('finance@dsc.or.kr')) return true;
    const roleLv = ROLE_LEVEL[state.currentRole] || 1;
    return roleLv >= 3;
  }

  extractStepFromStatus(statusRaw) {
    const m = String(statusRaw || '').match(/([1-4])차결재대기/);
    if (m) return Number(m[1]);
    return null;
  }

  normalizeStatusItem(item = {}, idx = 0) {
    const cleanBaseUrl = normalizeVoucherExecUrl(VOUCHER_WEBAPP_URL);
    const docNo = String(item.docId || item.Doc_No || `PAY-${idx + 1}`).trim();
    const draftDate = String(item.requestDate || '-').trim();
    const applicant = String(item.applicant || '-').trim();
    const account = String(item.account || '-').trim();
    const details = String(item.details || '-').trim();
    const amount = item.amountNumber ?? 0;
    const statusRaw = String(item.statusRaw || '1차결재대기').trim();
    const stageType = String(item.stageType || 'PENDING').toUpperCase();
    const currentStep = item.currentStep ? Number(item.currentStep) : this.extractStepFromStatus(statusRaw);
    const approvalToken = String(item.approvalToken || item.token || '').trim();
    const approvalUrl = String(
      item.approvalUrl ||
      (stageType === 'PENDING' && currentStep
        ? `${cleanBaseUrl}?docId=${encodeURIComponent(docNo)}&step=${currentStep}`
        : '')
    ).trim();
    const pdfUrl = String(item.pdfUrl || '').trim();
    const remarks = String(item.remarks || '').trim();
    const resolutionNo = String(item.resolutionNo ?? '').trim();
    const expenseNo = String(item.expenseNo ?? '').trim();

    return {
      Doc_No: docNo,
      '기안일자': draftDate,
      '부서명': account,
      '기안자': applicant,
      '지출항목': details,
      '청구금액': amount,
      '결재진행상태': statusRaw,
      stageType,
      currentStep,
      approvalToken,
      approvalUrl,
      pdfUrl,
      remarks,
      resolutionNo,
      expenseNo,
      box: item.box ? String(item.box).toUpperCase() : '',
      isMyTurn: Boolean(item.isMyTurn),
      involvedBy: Array.isArray(item.involvedBy) ? item.involvedBy : []
    };
  }

  async loadRecords({ preserveSelection = false } = {}) {
    const prevSelected = preserveSelection ? this.selectedDocNo : '';
    const prevDetailOpen = preserveSelection ? this.detailOpen : false;

    this.lastError = '';
    if (!preserveSelection) {
      this.detailOpen = false;
      this.numberSaveMsg = '';
      this.numberSaveError = false;
    }
    this.matchedGroups = [];
    const userEmail = this.resolveUserEmail();
    this.currentLookupEmail = userEmail;

    try {
      if (userEmail) {
        const results = await Promise.all(
          MAILBOX_CONFIGS.map(async cfg => {
            const res = await fetchVoucherApi({
              action: cfg.apiAction,
              userEmail,
              limit: 100
            });
            const items = Array.isArray(res?.items) ? res.items : [];
            const normalized = items.map((item, idx) => this.normalizeStatusItem(item, idx));
            const serverCount = typeof res?.count === 'number' ? res.count : normalized.length;
            const groups = Array.isArray(res?.matchedGroups)
              ? res.matchedGroups.map(g => String(g || '').trim().toLowerCase()).filter(Boolean)
              : [];
            return { key: cfg.key, items: normalized, count: serverCount, matchedGroups: groups };
          })
        );

        const nextLists = {
          pending: [],
          progress: [],
          completed: [],
          rejected: []
        };
        const nextCounts = {
          pending: 0,
          progress: 0,
          completed: 0,
          rejected: 0
        };
        const uniqueMap = new Map();
        const groupSet = new Set();

        for (const r of results) {
          nextLists[r.key] = r.items;
          nextCounts[r.key] = r.count;
          for (const g of r.matchedGroups) {
            groupSet.add(g);
          }
          for (const rec of r.items) {
            if (!uniqueMap.has(rec.Doc_No)) {
              uniqueMap.set(rec.Doc_No, rec);
            }
          }
        }

        this.matchedGroups = Array.from(groupSet);
        this.boxLists = nextLists;
        this.boxCounts = nextCounts;
        this.records = Array.from(uniqueMap.values());
        this.isLive = true;
      } else {
        const data = await fetchVoucherApi({ action: 'status', limit: 100 });
        const items = Array.isArray(data?.items) ? data.items : [];
        this.records = items.map((item, idx) => this.normalizeStatusItem(item, idx));
        this.rebuildFallbackBoxes();
        this.isLive = true;
      }
    } catch (err) {
      console.warn('[EApprovalVoucherModule] 결재함 조회 API 호출 실패:', err);
      this.records = [];
      this.matchedGroups = [];
      this.boxLists = { pending: [], progress: [], completed: [], rejected: [] };
      this.boxCounts = { pending: 0, progress: 0, completed: 0, rejected: 0 };
      this.isLive = false;
      this.lastError = err && err.message ? err.message : '조회 실패';
    }

    if (preserveSelection && prevSelected && this.findItemByDocNo(prevSelected)) {
      this.selectedDocNo = prevSelected;
      this.detailOpen = prevDetailOpen;
    } else {
      this.selectedDocNo = '';
      this.detailOpen = false;
    }
  }

  async reloadRecords(containerEl) {
    if (this.isReloading) return;
    this.isReloading = true;

    const initialRoot = containerEl || document.getElementById('modal-body');
    const initialBtn = initialRoot ? initialRoot.querySelector('#ev-reload-btn') : document.getElementById('ev-reload-btn');
    if (initialBtn) {
      initialBtn.disabled = true;
      initialBtn.classList.add('opacity-60', 'cursor-not-allowed');
      const initialIcon = initialBtn.querySelector('svg');
      if (initialIcon) initialIcon.classList.add('animate-spin');
    }

    try {
      await this.loadRecords({ preserveSelection: false });
      this.isReloading = false;

      const targetRoot = document.getElementById('modal-body') || containerEl;
      if (targetRoot && document.body.contains(targetRoot)) {
        this.refreshInModal(targetRoot);
      }
    } finally {
      this.isReloading = false;
      const latestRoot = document.getElementById('modal-body') || containerEl;
      const latestBtn = latestRoot ? latestRoot.querySelector('#ev-reload-btn') : document.getElementById('ev-reload-btn');
      if (latestBtn) {
        latestBtn.disabled = false;
        latestBtn.classList.remove('opacity-60', 'cursor-not-allowed');
        const latestIcon = latestBtn.querySelector('svg');
        if (latestIcon) latestIcon.classList.remove('animate-spin');
      }
    }
  }

  watchApprovalPopup(popupWin, containerEl) {
    if (!popupWin) return;
    if (this._popupWatcher) {
      clearInterval(this._popupWatcher);
      this._popupWatcher = null;
    }

    this._popupWatcher = setInterval(() => {
      if (!popupWin || popupWin.closed) {
        clearInterval(this._popupWatcher);
        this._popupWatcher = null;
        setTimeout(() => {
          const targetRoot = containerEl || document.getElementById('modal-body');
          if (targetRoot && document.body.contains(targetRoot)) {
            this.reloadRecords(targetRoot);
          }
        }, 400);
      }
    }, 600);
  }

  isRejectedStatus(item) {
    const stage = String(item?.stageType || '').toUpperCase();
    if (stage === 'REJECTED') return true;
    const s = String(item?.['결재진행상태'] || '').trim();
    return s.includes('반려');
  }

  isApprovedCompletedStatus(item) {
    if (!item || this.isRejectedStatus(item)) return false;
    const stage = String(item?.stageType || '').toUpperCase();
    if (stage === 'APPROVED') return true;
    const s = String(item?.['결재진행상태'] || '').trim();
    return s.includes('최종결재완료') || s.includes('최종승인');
  }

  isCompletedStatus(item) {
    return this.isApprovedCompletedStatus(item) || this.isRejectedStatus(item);
  }

  isPendingForMe(item) {
    if (!item || this.isCompletedStatus(item)) return false;
    const stage = String(item.stageType || '').toUpperCase();
    const status = String(item['결재진행상태'] || '').trim();
    return stage === 'PENDING' || status.includes('결재대기');
  }

  isRelatedToMe(item) {
    if (!item) return false;
    if (!state.currentIdToken) return true;
    const roleLv = ROLE_LEVEL[state.currentRole] || 1;
    if (roleLv >= 3) return true;

    const user = state.currentUserProfile || {};
    const myName = String(user.name || '').trim();
    const myEmail = String(user.email || '').trim().toLowerCase();
    const drafter = String(item['기안자'] || '').trim();
    const statusRaw = String(item['결재진행상태'] || '').toLowerCase();

    return (
      (myName && (drafter === myName || drafter.includes(myName))) ||
      (myEmail && statusRaw.includes(myEmail))
    );
  }

  rebuildFallbackBoxes() {
    const pending = this.records.filter(item => this.isPendingForMe(item));
    const progress = this.records.filter(item => this.isRelatedToMe(item) && !this.isCompletedStatus(item));
    const completed = this.records.filter(item => this.isRelatedToMe(item) && this.isApprovedCompletedStatus(item));
    const rejected = this.records.filter(item => this.isRelatedToMe(item) && this.isRejectedStatus(item));

    this.boxLists = { pending, progress, completed, rejected };
    this.boxCounts = {
      pending: pending.length,
      progress: progress.length,
      completed: completed.length,
      rejected: rejected.length
    };
  }

  getBoxCounts() {
    return {
      pending: this.boxCounts.pending ?? 0,
      progress: this.boxCounts.progress ?? 0,
      completed: this.boxCounts.completed ?? 0,
      rejected: this.boxCounts.rejected ?? 0
    };
  }

  getListByBox(boxKey = this.activeBox) {
    const rawList = Array.isArray(this.boxLists[boxKey]) ? this.boxLists[boxKey] : [];
    if (boxKey !== 'completed') return rawList;

    if (this.expenseFilter === 'INCLUDED') {
      return rawList.filter(item => Boolean(String(item.expenseNo || '').trim()));
    }
    if (this.expenseFilter === 'MISSING') {
      return rawList.filter(item => !String(item.expenseNo || '').trim());
    }
    return rawList;
  }

  updateItemNumbersInState(docNo, nextResolutionNo, nextExpenseNo, nextPdfUrl) {
    const cleanRes = nextResolutionNo !== undefined ? String(nextResolutionNo ?? '').trim() : undefined;
    const cleanExp = nextExpenseNo !== undefined ? String(nextExpenseNo ?? '').trim() : undefined;
    const cleanPdf = nextPdfUrl !== undefined ? String(nextPdfUrl ?? '').trim() : undefined;

    const patchItem = rec => {
      if (!rec || rec.Doc_No !== docNo) return;
      if (cleanRes !== undefined) rec.resolutionNo = cleanRes;
      if (cleanExp !== undefined) rec.expenseNo = cleanExp;
      if (cleanPdf !== undefined && cleanPdf) rec.pdfUrl = cleanPdf;
    };

    this.records.forEach(patchItem);
    Object.keys(this.boxLists).forEach(k => {
      (this.boxLists[k] || []).forEach(patchItem);
    });
  }

  async saveNumbers(docNo, resolutionNoInputVal, expenseNoInputVal, root) {
    const item = this.findItemByDocNo(docNo);
    if (!item || this.savingNumbers) return;

    if (!this.canEditNumbers()) {
      this.numberSaveError = true;
      this.numberSaveMsg = '결의번호/지출번호는 교회재무(관리자)만 등록·수정할 수 있습니다.';
      this.openDetailModal(docNo, root);
      return;
    }

    const nextResolutionNo = String(resolutionNoInputVal ?? '').trim();
    const nextExpenseNo = String(expenseNoInputVal ?? '').trim();
    this.savingNumbers = true;
    this.numberSaveMsg = '';
    this.numberSaveError = false;
    this.openDetailModal(docNo, root);

    try {
      const res = await fetchVoucherApi({
        action: 'set_resolution',
        docId: docNo,
        resolutionNo: nextResolutionNo,
        expenseNo: nextExpenseNo,
        actorEmail: this.resolveUserEmail()
      });

      const isOk = Boolean(res && (res.ok || res.status === 'SUCCESS'));
      if (!isOk) {
        this.numberSaveError = true;
        this.numberSaveMsg = (res && res.message) || '결의번호/지출번호 저장에 실패했습니다.';
      } else {
        const updatedItem = res.item || {};
        this.updateItemNumbersInState(
          docNo,
          updatedItem.resolutionNo !== undefined ? updatedItem.resolutionNo : nextResolutionNo,
          updatedItem.expenseNo !== undefined ? updatedItem.expenseNo : nextExpenseNo,
          updatedItem.pdfUrl || res.pdfUrl || ''
        );
        this.numberSaveError = false;
        this.numberSaveMsg = res.message || '결의번호 및 지출번호가 저장되었습니다.';
      }
    } catch (err) {
      this.numberSaveError = true;
      this.numberSaveMsg = err && err.message ? err.message : '저장 중 오류가 발생했습니다.';
    } finally {
      this.savingNumbers = false;
      const container = root || document.getElementById('modal-body');
      if (container) {
        const currentExpenseFilter = this.expenseFilter;
        const selectedNo = this.selectedDocNo;
        const wasOpen = this.detailOpen;
        this.refreshInModal(container);
        this.expenseFilter = currentExpenseFilter;
        if (wasOpen && selectedNo) {
          this.openDetailModal(selectedNo, container);
        }
      }
    }
  }

  getApplyPageUrl() {
    return VOUCHER_APPLY_URL;
  }

  async issueApprovalToken(item, step) {
    const docNo = String(item?.Doc_No || '').trim();
    const userEmail = this.resolveUserEmail();
    if (!docNo) return '';

    const existingToken = String(item?.approvalToken || item?.token || '').trim();
    if (existingToken) return existingToken;

    return '';
  }

  getApprovalPageUrl(item, approvalToken = '') {
    if (!item || this.isCompletedStatus(item)) return '';

    const docNo = String(item.Doc_No || '').trim();
    const step = Number(item.currentStep) || this.extractStepFromStatus(item['결재진행상태']) || 1;
    const token = String(approvalToken || item.approvalToken || item.token || '').trim();

    let urlObj = null;
    if (item.approvalUrl) {
      try {
        urlObj = new URL(normalizeVoucherExecUrl(item.approvalUrl));
      } catch (e) {
        urlObj = null;
      }
    }

    if (!urlObj) {
      if (!docNo) return '';
      urlObj = new URL(normalizeVoucherExecUrl(VOUCHER_WEBAPP_URL));
    }

    if (docNo && !urlObj.searchParams.get('docId')) {
      urlObj.searchParams.set('docId', docNo);
    }
    if (!urlObj.searchParams.get('step')) {
      urlObj.searchParams.set('step', String(step));
    }
    urlObj.searchParams.delete('authuser');

    if (token) {
      urlObj.searchParams.set('token', token);
    }

    return urlObj.toString();
  }

  findItemByDocNo(docNo) {
    if (!docNo) return null;
    const fromCurrent = this.getListByBox(this.activeBox).find(r => r.Doc_No === docNo);
    if (fromCurrent) return fromCurrent;
    const fromCompleted = (this.boxLists.completed || []).find(r => r.Doc_No === docNo);
    if (fromCompleted) return fromCompleted;
    return this.records.find(r => r.Doc_No === docNo) || null;
  }

  scrollModalAndPageToTop(containerEl) {
    try {
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch (e) {}

    const modalEl = document.getElementById('service-modal');
    if (modalEl) {
      modalEl.scrollTop = 0;
      modalEl.classList.remove('items-end');
      modalEl.classList.add('items-start', 'pt-3', 'sm:pt-8');
      modalEl.querySelectorAll('*').forEach(node => {
        if (node.id !== 'ev-detail-modal' && !node.closest('#ev-detail-modal') && node.scrollTop > 0) {
          node.scrollTop = 0;
        }
      });
    }

    const bodyEl = containerEl || document.getElementById('modal-body');
    if (bodyEl) bodyEl.scrollTop = 0;
  }

  renderDetailPopupHtml(item) {
    const isVisible = Boolean(this.detailOpen && item);
    const status = item ? String(item['결재진행상태'] || '1차결재대기') : '';
    const approvalUrl = item ? this.getApprovalPageUrl(item) : '';
    const canEdit = this.canEditNumbers();
    const resolutionVal = item ? String(item.resolutionNo ?? '') : '';
    const expenseVal = item ? String(item.expenseNo ?? '') : '';

    return `
      <div id="ev-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ev-detail-title"
        class="${isVisible ? 'flex' : 'hidden'} fixed inset-0 z-50 items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-[1px]">
        <div class="ev-detail-dialog w-full max-w-md rounded-2xl border border-amber-400/80 dark:border-gold/70 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden text-xs">
          <div class="flex items-start justify-between gap-2.5 px-4 py-3 border-b border-gray-200 dark:border-slate-700 bg-amber-50/70 dark:bg-slate-800/90">
            <div class="min-w-0">
              <div class="text-[10px] font-mono text-gray-500 dark:text-slate-400 truncate">
                ${item ? escapeHtml(item.Doc_No) : ''}
              </div>
              <h4 id="ev-detail-title" class="font-bold text-sm text-navy dark:text-white mt-0.5 break-words">
                ${item ? escapeHtml(item['지출항목']) : '지불결의서 상세'}
              </h4>
            </div>
            <button type="button" id="ev-detail-close-btn" aria-label="상세 팝업 닫기"
              class="w-7 h-7 inline-flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-200/70 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-700 transition font-bold text-sm shrink-0">
              ✕
            </button>
          </div>

          <div class="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
            ${item
              ? `
                <dl class="space-y-2">
                  <div class="p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200/80 dark:border-slate-700">
                    <dt class="text-[10px] text-gray-400 dark:text-slate-400">기안일자</dt>
                    <dd class="font-semibold text-xs text-navy dark:text-slate-100 mt-0.5">${escapeHtml(item['기안일자'])}</dd>
                  </div>
                  <div class="p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200/80 dark:border-slate-700">
                    <dt class="text-[10px] text-gray-400 dark:text-slate-400">청구금액</dt>
                    <dd class="font-extrabold text-xs text-amber-700 dark:text-gold mt-0.5">${escapeHtml(formatKrw(item['청구금액']))}</dd>
                  </div>
                  <div class="p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200/80 dark:border-slate-700">
                    <dt class="text-[10px] text-gray-400 dark:text-slate-400">계정과목</dt>
                    <dd class="font-semibold text-xs text-navy dark:text-slate-100 mt-0.5 break-words">${escapeHtml(item['부서명'])}</dd>
                  </div>
                  <div class="p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200/80 dark:border-slate-700">
                    <dt class="text-[10px] text-gray-400 dark:text-slate-400">청구인</dt>
                    <dd class="font-semibold text-xs text-navy dark:text-slate-100 mt-0.5 break-words">${escapeHtml(item['기안자'])}</dd>
                  </div>
                  <div class="p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200/80 dark:border-slate-700">
                    <dt class="text-[10px] text-gray-400 dark:text-slate-400">결재진행상황</dt>
                    <dd class="font-semibold text-xs text-navy dark:text-slate-100 mt-0.5 break-words leading-relaxed">${escapeHtml(status)}</dd>
                  </div>
                  <div class="p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200/80 dark:border-slate-700 space-y-2.5">
                    <div>
                      <label for="ev-resolution-no-input" class="block text-[10px] text-gray-400 dark:text-slate-400 mb-1">
                        결의번호 ${canEdit ? '<span class="text-amber-600 dark:text-gold font-semibold">(교회재무 등록·수정)</span>' : '<span class="text-gray-400">(교회재무 전용)</span>'}
                      </label>
                      <input type="text" id="ev-resolution-no-input"
                        value="${escapeHtml(resolutionVal)}"
                        placeholder="${canEdit ? '결의번호 입력' : '미등록'}"
                        ${(!canEdit || this.savingNumbers) ? 'disabled' : ''}
                        class="w-full min-w-0 px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-navy dark:text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-amber-500 dark:focus:border-gold" />
                    </div>
                    <div>
                      <label for="ev-expense-no-input" class="block text-[10px] text-gray-400 dark:text-slate-400 mb-1">
                        지출번호 ${canEdit ? '<span class="text-amber-600 dark:text-gold font-semibold">(교회재무 등록)</span>' : '<span class="text-gray-400">(교회재무 전용)</span>'}
                      </label>
                      <div class="flex items-center gap-2">
                        <input type="text" id="ev-expense-no-input"
                          value="${escapeHtml(expenseVal)}"
                          placeholder="${canEdit ? '지출번호 입력' : '미등록'}"
                          ${(!canEdit || this.savingNumbers) ? 'disabled' : ''}
                          class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-navy dark:text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-amber-500 dark:focus:border-gold" />
                        ${canEdit
                          ? `<button type="button" id="ev-number-save-btn" data-doc-no="${escapeHtml(item.Doc_No)}"
                               ${this.savingNumbers ? 'disabled' : ''}
                               class="px-3 py-1.5 rounded-lg bg-navy hover:bg-navyDark dark:bg-gold dark:hover:bg-yellow-500 text-white dark:text-navyDark font-bold text-xs shrink-0 transition disabled:opacity-60">
                               ${this.savingNumbers ? '저장 중...' : '저장'}
                             </button>`
                          : ''}
                      </div>
                    </div>
                    ${this.numberSaveMsg
                      ? `<div class="text-[11px] font-semibold ${this.numberSaveError ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}">
                           ${escapeHtml(this.numberSaveMsg)}
                         </div>`
                      : ''}
                  </div>
                </dl>

                ${item.remarks
                  ? `<div class="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300 leading-relaxed">
                       ${escapeHtml(item.remarks)}
                     </div>`
                  : ''}

                ${item.pdfUrl
                  ? `<div class="pt-0.5">
                       <a href="${escapeHtml(item.pdfUrl)}" target="_blank" rel="noopener noreferrer"
                         class="text-[11px] font-bold text-blue-600 dark:text-sky-400 underline">
                         📄 최종 결재 PDF 보기
                       </a>
                     </div>`
                  : ''}

                <div class="pt-2 border-t border-gray-200 dark:border-slate-700 flex items-center justify-between gap-2">
                  <button type="button" id="ev-detail-close-secondary"
                    class="px-3.5 py-2 rounded-xl border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-800 font-semibold text-xs transition">
                    닫기
                  </button>
                  ${approvalUrl
                    ? `<a id="ev-approval-link" data-doc-no="${escapeHtml(item.Doc_No)}" href="${escapeHtml(approvalUrl)}" target="_blank" rel="noopener noreferrer"
                         class="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-navy hover:bg-navyDark dark:bg-gold dark:hover:bg-yellow-500 text-white dark:text-navyDark font-extrabold text-xs transition shadow-sm">
                         결재이동하기 ↗
                       </a>`
                    : `<span class="text-[11px] font-semibold text-gray-500 dark:text-slate-400">
                         ${this.isCompletedStatus(item) ? '결재가 종료된 문서입니다.' : '결재 이동 링크가 없습니다.'}
                       </span>`}
                </div>
              `
              : ''}
          </div>
        </div>
      </div>
    `;
  }

  buildMarkup() {
    const counts = this.getBoxCounts();
    const currentList = this.getListByBox(this.activeBox);
    const selectedItem = this.detailOpen
      ? (this.findItemByDocNo(this.selectedDocNo) || currentList.find(r => r.Doc_No === this.selectedDocNo) || null)
      : null;
    const applyUrl = this.getApplyPageUrl();
    const activeBoxObj = [
      { key: 'pending', label: '미결함', sub: '결재 대기 내역', count: counts.pending },
      { key: 'progress', label: '진행함', sub: '결재 진행 중', count: counts.progress },
      { key: 'completed', label: '완료함', sub: '결재 완료 내역', count: counts.completed },
      { key: 'rejected', label: '반려함', sub: '반려된 내역', count: counts.rejected }
    ];

    const listHtml = currentList.length === 0
      ? `<div class="p-4 text-center text-[11px] text-gray-500 dark:text-slate-400 rounded-xl border border-dashed border-gray-300 dark:border-slate-700 leading-relaxed">
           조회된 지불결의서 내역이 없습니다.
         </div>`
      : currentList.map(item => {
          const isSelected = this.detailOpen && selectedItem && item.Doc_No === selectedItem.Doc_No;
          const resTag = item.resolutionNo
            ? `<span class="ml-1.5 text-amber-700 dark:text-gold font-semibold">· 결의번호 ${escapeHtml(item.resolutionNo)}</span>`
            : '';
          const expTag = item.expenseNo
            ? `<span class="ml-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">· 지출번호 ${escapeHtml(item.expenseNo)}</span>`
            : '';
          return `
            <button type="button" data-doc-no="${escapeHtml(item.Doc_No)}"
              class="ev-list-item w-full text-left p-2.5 sm:p-3 rounded-xl border transition ${isSelected
                ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-500 dark:border-gold'
                : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800/70'}">
              <div class="flex items-start justify-between gap-1.5">
                <span class="font-bold text-[11px] sm:text-xs text-navy dark:text-white line-clamp-2">${escapeHtml(item['지출항목'])}</span>
                <span class="text-[11px] sm:text-xs font-extrabold text-amber-700 dark:text-gold shrink-0">${escapeHtml(formatKrw(item['청구금액']))}</span>
              </div>
              <div class="text-[10px] text-gray-500 dark:text-slate-400 mt-1 break-words leading-snug">
                ${escapeHtml(item['부서명'])} · ${escapeHtml(item['기안자'])} · ${escapeHtml(item['기안일자'])}${resTag}${expTag}
              </div>
              <div class="text-[10px] font-semibold text-gray-600 dark:text-slate-300 mt-1 break-all sm:break-words leading-relaxed">
                ${escapeHtml(item['결재진행상태'])}
              </div>
            </button>`;
        }).join('');

    const statusLabel = this.isLive
      ? `🟢 4종 결재함 API 연동됨${this.currentLookupEmail ? ` (${escapeHtml(this.currentLookupEmail)})` : ''}`
      : `🟡 조회 연결 대기${this.lastError ? ` (${escapeHtml(this.lastError)})` : ''}`;

    const activeBoxLabel = activeBoxObj.find(b => b.key === this.activeBox)?.label || '리스트';
    const isCompletedBox = this.activeBox === 'completed';

    return `
      <div id="evoucher-module-root" class="space-y-2.5 text-xs">
        <div class="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-slate-400 px-0.5">
          <span class="truncate">${statusLabel}</span>
          <div class="inline-flex items-center gap-1.5 shrink-0">
            <button type="button" id="ev-reload-btn" title="결재함 목록 새로고침" aria-label="결재함 목록 새로고침"
              ${this.isReloading ? 'disabled' : ''}
              class="inline-flex items-center justify-center w-6 h-6 rounded-lg border border-gray-300/90 dark:border-slate-600 bg-white/80 dark:bg-slate-800/90 text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-700 transition disabled:opacity-60">
              <svg class="w-3.5 h-3.5 ${this.isReloading ? 'animate-spin' : ''}" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 12a9 9 0 1 1-2.64-6.36"></path>
                <polyline points="21 3 21 9 15 9"></polyline>
              </svg>
            </button>
            <span id="ev-related-count">관련 ${this.records.length}건</span>
          </div>
        </div>

        <div class="flex flex-row items-start gap-2.5 sm:gap-3">
          <nav aria-label="결재함 네비게이션" class="w-28 sm:w-44 shrink-0 space-y-2 sticky top-0">
            <a id="ev-apply-link" href="${escapeHtml(applyUrl)}" target="_blank" rel="noopener noreferrer"
              class="block w-full p-2.5 sm:p-3 rounded-xl border border-amber-500/80 dark:border-gold bg-amber-500 hover:bg-amber-600 dark:bg-gold dark:hover:bg-yellow-500 text-white dark:text-navyDark text-left transition shadow-sm">
              <div class="flex items-center justify-between gap-1">
                <span class="font-extrabold text-xs">신청</span>
                <span class="text-[10px] font-bold opacity-90">↗</span>
              </div>
              <div class="text-[10px] mt-1 leading-tight opacity-95">새 지불결의서 작성</div>
            </a>

            ${activeBoxObj.map(b => {
              const active = this.activeBox === b.key;
              return `
                <button type="button" data-box-key="${b.key}"
                  class="ev-box-btn w-full p-2.5 sm:p-3 rounded-xl border text-left transition ${active
                    ? 'bg-navy text-white border-navy dark:bg-gold dark:text-navyDark dark:border-gold shadow-sm'
                    : 'bg-gray-100/90 dark:bg-slate-800 text-navy dark:text-slate-100 border-gray-200 dark:border-slate-700 hover:bg-gray-200/70 dark:hover:bg-slate-700'}">
                  <div class="flex items-center justify-between gap-1">
                    <span class="font-bold text-xs">${b.label}</span>
                    <span class="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${active
                      ? 'bg-white/20 text-white dark:bg-navyDark/20 dark:text-navyDark'
                      : 'bg-white dark:bg-slate-900 text-amber-700 dark:text-gold'}">${b.count}</span>
                  </div>
                  <div class="text-[10px] mt-1 leading-tight ${active ? 'opacity-90' : 'text-gray-500 dark:text-slate-400'}">${b.sub}</div>
                </button>`;
            }).join('')}
          </nav>

          <!-- 우측에는 리스트만 표시 -->
          <section class="flex-1 min-w-0">
            <div class="p-2.5 sm:p-3 rounded-xl bg-gray-50/90 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 space-y-2">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <h3 class="font-bold text-xs text-navy dark:text-white">
                  ${activeBoxLabel} (${currentList.length}건)
                </h3>
                ${isCompletedBox
                  ? `<div class="flex items-center gap-1.5">
                       <label for="ev-expense-filter" class="text-[10px] font-semibold text-gray-600 dark:text-slate-300">지출번호</label>
                       <select id="ev-expense-filter"
                         class="px-2 py-1 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-semibold text-navy dark:text-slate-100 focus:outline-none focus:border-amber-500 dark:focus:border-gold">
                         <option value="ALL" ${this.expenseFilter === 'ALL' ? 'selected' : ''}>전체</option>
                         <option value="INCLUDED" ${this.expenseFilter === 'INCLUDED' ? 'selected' : ''}>포함</option>
                         <option value="MISSING" ${this.expenseFilter === 'MISSING' ? 'selected' : ''}>미포함</option>
                       </select>
                     </div>`
                  : `<span class="text-[10px] text-gray-400 dark:text-slate-500">항목 클릭 시 팝업</span>`}
              </div>
              <div class="space-y-1.5 max-h-96 overflow-y-auto pr-0.5">
                ${listHtml}
              </div>
            </div>
          </section>
        </div>

        ${this.renderDetailPopupHtml(selectedItem)}
      </div>
    `;
  }

  closeDetailModal(root) {
    this.detailOpen = false;
    this.numberSaveMsg = '';
    this.numberSaveError = false;
    const container = root || document.getElementById('modal-body');
    const modalEl = container ? container.querySelector('#ev-detail-modal') : document.getElementById('ev-detail-modal');
    if (modalEl) {
      modalEl.classList.remove('flex');
      modalEl.classList.add('hidden');
    }
    if (container) {
      container.querySelectorAll('.ev-list-item').forEach(btn => {
        btn.classList.remove('bg-amber-50/90', 'dark:bg-amber-950/30', 'border-amber-500', 'dark:border-gold');
        btn.classList.add('bg-white', 'dark:bg-slate-900', 'border-gray-200', 'dark:border-slate-700');
      });
    }
  }

  openDetailModal(docNo, root) {
    const item = this.findItemByDocNo(docNo);
    if (!item) return;
    if (this.selectedDocNo !== item.Doc_No) {
      this.numberSaveMsg = '';
      this.numberSaveError = false;
    }
    this.selectedDocNo = item.Doc_No;
    this.detailOpen = true;
    const container = root || document.getElementById('modal-body');
    if (!container) return;

    const moduleRoot = container.querySelector('#evoucher-module-root');
    if (!moduleRoot) return;

    const oldModal = moduleRoot.querySelector('#ev-detail-modal');
    const temp = document.createElement('div');
    temp.innerHTML = this.renderDetailPopupHtml(item).trim();
    const newModal = temp.firstElementChild;

    if (oldModal && newModal) {
      oldModal.replaceWith(newModal);
    } else if (newModal) {
      moduleRoot.appendChild(newModal);
    }

    moduleRoot.querySelectorAll('.ev-list-item').forEach(btn => {
      const matched = btn.dataset.docNo === item.Doc_No;
      btn.classList.toggle('bg-amber-50/90', matched);
      btn.classList.toggle('dark:bg-amber-950/30', matched);
      btn.classList.toggle('border-amber-500', matched);
      btn.classList.toggle('dark:border-gold', matched);
      btn.classList.toggle('bg-white', !matched);
      btn.classList.toggle('dark:bg-slate-900', !matched);
      btn.classList.toggle('border-gray-200', !matched);
      btn.classList.toggle('dark:border-slate-700', !matched);
    });

    this.bindPopupEvents(moduleRoot);
  }

  bindPopupEvents(moduleRoot) {
    if (!moduleRoot) return;
    const detailModal = moduleRoot.querySelector('#ev-detail-modal');
    if (!detailModal) return;

    const closeBtn = detailModal.querySelector('#ev-detail-close-btn');
    const closeSecondaryBtn = detailModal.querySelector('#ev-detail-close-secondary');
    const saveBtn = detailModal.querySelector('#ev-number-save-btn');
    const resolutionInput = detailModal.querySelector('#ev-resolution-no-input');
    const expenseInput = detailModal.querySelector('#ev-expense-no-input');
    const approvalLink = detailModal.querySelector('#ev-approval-link');

    if (closeBtn) {
      closeBtn.addEventListener('click', e => {
        e.stopPropagation();
        this.closeDetailModal(moduleRoot.parentElement);
      });
    }

    if (closeSecondaryBtn) {
      closeSecondaryBtn.addEventListener('click', e => {
        e.stopPropagation();
        this.closeDetailModal(moduleRoot.parentElement);
      });
    }

    if (saveBtn) {
      saveBtn.addEventListener('click', e => {
        e.stopPropagation();
        const targetDocNo = saveBtn.dataset.docNo || this.selectedDocNo;
        const resVal = resolutionInput ? resolutionInput.value : '';
        const expVal = expenseInput ? expenseInput.value : '';
        this.saveNumbers(targetDocNo, resVal, expVal, moduleRoot.parentElement);
      });
    }

    if (approvalLink) {
      approvalLink.addEventListener('click', async e => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const targetDocNo = approvalLink.dataset.docNo || this.selectedDocNo;
        const item = this.findItemByDocNo(targetDocNo);
        const step = Number(item?.currentStep) || this.extractStepFromStatus(item?.['결재진행상태']) || 1;

        let targetHref = approvalLink.getAttribute('href') || '';
        if (item) {
          const token = await this.issueApprovalToken(item, step);
          targetHref = this.getApprovalPageUrl(item, token) || targetHref;
        }
        if (!targetHref) return;

        const popupWin = window.open(targetHref, '_blank', 'noopener');
        if (popupWin) {
          try {
            popupWin.opener = null;
          } catch (err) {}
          this.watchApprovalPopup(popupWin, moduleRoot.parentElement);
        }
      });
    }

    detailModal.addEventListener('click', e => {
      if (e.target === detailModal) {
        this.closeDetailModal(moduleRoot.parentElement);
      }
    });
  }

  bindEvents(containerEl) {
    const root = containerEl || document.getElementById('modal-body');
    if (!root) return;
    this.scrollModalAndPageToTop(root);

    const moduleRoot = root.querySelector('#evoucher-module-root');
    if (!moduleRoot || moduleRoot.dataset.bound === '1') return;
    moduleRoot.dataset.bound = '1';

    const applyLink = moduleRoot.querySelector('#ev-apply-link');
    if (applyLink) {
      applyLink.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const targetHref = this.getApplyPageUrl();
        if (!targetHref) return;

        const popupWin = window.open(targetHref, '_blank', 'noopener');
        if (popupWin) {
          try {
            popupWin.opener = null;
          } catch (err) {}
          this.watchApprovalPopup(popupWin, root);
        }
      });
    }

    const reloadBtn = moduleRoot.querySelector('#ev-reload-btn');
    if (reloadBtn) {
      reloadBtn.addEventListener('click', e => {
        e.stopPropagation();
        this.reloadRecords(root);
      });
    }

    moduleRoot.querySelectorAll('.ev-box-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextBox = btn.dataset.boxKey;
        if (!nextBox) return;
        this.activeBox = nextBox;
        this.selectedDocNo = '';
        this.detailOpen = false;
        this.numberSaveMsg = '';
        this.numberSaveError = false;
        this.refreshInModal(root);
      });
    });

    const expenseFilterSelect = moduleRoot.querySelector('#ev-expense-filter');
    if (expenseFilterSelect) {
      expenseFilterSelect.addEventListener('change', () => {
        this.expenseFilter = expenseFilterSelect.value || 'ALL';
        this.selectedDocNo = '';
        this.detailOpen = false;
        this.refreshInModal(root);
      });
    }

    moduleRoot.querySelectorAll('.ev-list-item').forEach(itemBtn => {
      itemBtn.addEventListener('click', () => {
        const docNo = itemBtn.dataset.docNo;
        if (!docNo) return;
        this.openDetailModal(docNo, root);
      });
    });

    this.bindPopupEvents(moduleRoot);

    if (this._keydownHandler) {
      document.removeEventListener('keydown', this._keydownHandler);
    }
    this._keydownHandler = e => {
      if (e.key === 'Escape' && this.detailOpen) {
        this.closeDetailModal(root);
      }
    };
    document.addEventListener('keydown', this._keydownHandler);
  }

  refreshInModal(root) {
    root.innerHTML = this.buildMarkup();
    this.bindEvents(root);
  }

  async renderHtml() {
    await this.loadRecords();
    setTimeout(() => this.bindEvents(document.getElementById('modal-body')), 0);
    return this.buildMarkup();
  }
}