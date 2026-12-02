import { ROLE_LEVEL } from '../core/config.js';
import { state, getViewMode } from '../core/state.js';

// 지불결의서 GAS 웹앱 기본 URL (결재상태 조회 API ?action=status 및 결재화면 ?docId=...&step=... 공용)
const VOUCHER_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbzj1IsZgQrvbtET2bPos8NoBWJL77Zu5gkib-niYrKa0zKOV1Dx3_51pCorx9ipn01xQw/exec';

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

function buildStatusApiUrl(params = {}) {
  const url = new URL(VOUCHER_WEBAPP_URL);
  url.searchParams.set('action', 'status');
  if (params.docId) url.searchParams.set('docId', String(params.docId).trim());
  if (params.applicant) url.searchParams.set('applicant', String(params.applicant).trim());
  if (params.account) url.searchParams.set('account', String(params.account).trim());
  if (params.status) url.searchParams.set('status', String(params.status).trim());
  if (params.limit) url.searchParams.set('limit', String(params.limit));
  return url.toString();
}

function fetchJsonp(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const cbName = '__dscVoucherStatusCb_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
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
      reject(new Error('결재상태 조회 API 응답 시간 초과'));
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
      reject(new Error('결재상태 조회 API 스크립트 로드 실패'));
    };

    document.body.appendChild(script);
  });
}

async function fetchVoucherStatusApi(params = {}) {
  const baseUrl = buildStatusApiUrl(params);

  try {
    const res = await fetch(baseUrl, { method: 'GET', cache: 'no-store' });
    const text = await res.text();
    const parsed = JSON.parse(text);
    if (parsed && parsed.ok) return parsed;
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
    this.activeBox = 'pending'; // 'pending' | 'progress' | 'completed'
    this.records = [];
    this.selectedDocNo = '';
    this.isLive = false;
    this.lastError = '';
  }

  normalizeStatusItem(item = {}, idx = 0) {
    const docNo = String(item.docId || item.Doc_No || `PAY-${idx + 1}`).trim();
    const draftDate = String(item.requestDate || '-').trim();
    const applicant = String(item.applicant || '-').trim();
    const account = String(item.account || '-').trim();
    const details = String(item.details || '-').trim();
    const amount = item.amountNumber ?? 0;
    const statusRaw = String(item.statusRaw || '1차결재대기').trim();
    const stageType = String(item.stageType || 'PENDING').toUpperCase();
    const currentStep = item.currentStep ? Number(item.currentStep) : null;
    const approvalUrl = String(
      item.approvalUrl ||
      (stageType === 'PENDING' && currentStep
        ? `${VOUCHER_WEBAPP_URL}?docId=${encodeURIComponent(docNo)}&step=${currentStep}`
        : '')
    ).trim();
    const pdfUrl = String(item.pdfUrl || '').trim();
    const remarks = String(item.remarks || '').trim();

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
      approvalUrl,
      pdfUrl,
      remarks
    };
  }

  async loadRecords() {
    this.lastError = '';
    try {
      const data = await fetchVoucherStatusApi({ limit: 100 });
      const items = Array.isArray(data?.items) ? data.items : [];
      this.records = items.map((item, idx) => this.normalizeStatusItem(item, idx));
      this.isLive = true;
    } catch (err) {
      console.warn('[EApprovalVoucherModule] 결재상태 조회 API 호출 실패:', err);
      this.records = [];
      this.isLive = false;
      this.lastError = err && err.message ? err.message : '조회 실패';
    }
    this.ensureDefaultSelection();
  }

  isCompletedStatus(item) {
    const stage = String(item?.stageType || '').toUpperCase();
    if (stage === 'APPROVED' || stage === 'REJECTED') return true;
    const s = String(item?.['결재진행상태'] || '').trim();
    return s.includes('최종결재완료') || s.includes('반려');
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

  getBoxCounts() {
    let pending = 0;
    let progress = 0;
    let completed = 0;

    for (const item of this.records) {
      if (this.isPendingForMe(item)) {
        pending += 1;
      }
      if (this.isRelatedToMe(item)) {
        if (this.isCompletedStatus(item)) completed += 1;
        else progress += 1;
      }
    }
    return { pending, progress, completed };
  }

  getListByBox(boxKey = this.activeBox) {
    if (boxKey === 'pending') {
      return this.records.filter(item => this.isPendingForMe(item));
    }
    if (boxKey === 'completed') {
      return this.records.filter(item => this.isRelatedToMe(item) && this.isCompletedStatus(item));
    }
    return this.records.filter(item => this.isRelatedToMe(item) && !this.isCompletedStatus(item));
  }

  ensureDefaultSelection() {
    const list = this.getListByBox(this.activeBox);
    if (!list.length) {
      this.selectedDocNo = '';
      return;
    }
    if (!list.some(r => r.Doc_No === this.selectedDocNo)) {
      this.selectedDocNo = list[0].Doc_No;
    }
  }

  getApplyPageUrl() {
    return VOUCHER_WEBAPP_URL;
  }

  getApprovalPageUrl(item) {
    if (!item) return '';
    if (item.approvalUrl) return item.approvalUrl;
    if (this.isPendingForMe(item) && item.currentStep) {
      return `${VOUCHER_WEBAPP_URL}?docId=${encodeURIComponent(item.Doc_No)}&step=${item.currentStep}`;
    }
    return '';
  }

  openApprovalLink(item) {
    const url = this.getApprovalPageUrl(item);
    if (!url) return false;
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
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
        if (node.scrollTop > 0) node.scrollTop = 0;
      });
    }

    const bodyEl = containerEl || document.getElementById('modal-body');
    if (bodyEl) bodyEl.scrollTop = 0;
  }

  renderDetailHtml(item, isPendingBox) {
    if (!item) {
      return `
        <div class="p-3 rounded-xl border border-dashed border-gray-300 dark:border-slate-700 text-[11px] text-gray-500 dark:text-slate-400 text-center">
          조회된 지불결의서 건수가 있을 때 항목을 누르면 상세 및 결재 링크가 표시됩니다.
        </div>`;
    }

    const status = String(item['결재진행상태'] || '1차결재대기');
    const canApproveNow = isPendingBox || this.isPendingForMe(item);
    const approvalUrl = this.getApprovalPageUrl(item);

    return `
      <div id="ev-detail-panel" class="p-3 rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/40 dark:bg-slate-800/90 space-y-2.5 text-xs">
        <div class="flex items-start justify-between gap-2 border-b border-gray-200 dark:border-slate-700 pb-2">
          <div class="min-w-0">
            <div class="text-[10px] font-mono text-gray-500 dark:text-slate-400 truncate">${escapeHtml(item.Doc_No)}</div>
            <h4 class="font-bold text-xs sm:text-sm text-navy dark:text-white mt-0.5 break-words">${escapeHtml(item['지출항목'])}</h4>
          </div>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-gold shrink-0">
            ${escapeHtml(status)}
          </span>
        </div>

        <dl class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800">
            <dt class="text-[10px] text-gray-400">기안일자</dt>
            <dd class="font-semibold text-[11px] text-navy dark:text-slate-100 mt-0.5">${escapeHtml(item['기안일자'])}</dd>
          </div>
          <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800">
            <dt class="text-[10px] text-gray-400">청구금액</dt>
            <dd class="font-bold text-[11px] text-amber-700 dark:text-gold mt-0.5">${escapeHtml(formatKrw(item['청구금액']))}</dd>
          </div>
          <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800">
            <dt class="text-[10px] text-gray-400">계정과목</dt>
            <dd class="font-semibold text-[11px] text-navy dark:text-slate-100 mt-0.5 truncate">${escapeHtml(item['부서명'])}</dd>
          </div>
          <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800">
            <dt class="text-[10px] text-gray-400">청구인</dt>
            <dd class="font-semibold text-[11px] text-navy dark:text-slate-100 mt-0.5 truncate">${escapeHtml(item['기안자'])}</dd>
          </div>
        </dl>

        ${item.remarks
          ? `<div class="p-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300">
               ${escapeHtml(item.remarks)}
             </div>`
          : ''}

        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          ${item.pdfUrl
            ? `<a href="${escapeHtml(item.pdfUrl)}" target="_blank" rel="noopener noreferrer"
                 class="text-[11px] font-bold text-blue-600 dark:text-sky-400 underline">
                 📄 최종 결재 PDF 보기
               </a>`
            : `<span class="text-[10px] text-gray-400">${item.currentStep ? `${item.currentStep}차 결재 대기 중` : 'PDF 미생성'}</span>`}

          ${canApproveNow && approvalUrl
            ? `<a href="${escapeHtml(approvalUrl)}" target="_blank" rel="noopener noreferrer"
                 class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-navy hover:bg-navyDark dark:bg-gold dark:hover:bg-yellow-500 text-white dark:text-navyDark font-bold text-[11px] transition shrink-0">
                 ✍️ 결재링크 열기
               </a>`
            : `<span class="text-[10px] font-semibold text-gray-500 dark:text-slate-400">
                 ${this.isCompletedStatus(item) ? '처리 완료된 문서입니다.' : '열 수 있는 결재 링크가 없습니다.'}
               </span>`}
        </div>
      </div>`;
  }

  buildMarkup() {
    const counts = this.getBoxCounts();
    const currentList = this.getListByBox(this.activeBox);
    const selectedItem = currentList.find(r => r.Doc_No === this.selectedDocNo) || currentList[0] || null;
    const applyUrl = this.getApplyPageUrl();
    const activeBoxObj = [
      { key: 'pending', label: '미결함', sub: '클릭 시 결재링크 열기', count: counts.pending },
      { key: 'progress', label: '진행함', sub: '결재 진행 중', count: counts.progress },
      { key: 'completed', label: '완료함', sub: '완료·반려 내역', count: counts.completed }
    ];

    const listHtml = currentList.length === 0
      ? `<div class="p-4 text-center text-[11px] text-gray-500 dark:text-slate-400 rounded-xl border border-dashed border-gray-300 dark:border-slate-700 leading-relaxed">
           조회된 지불결의서 내역이 없습니다.
         </div>`
      : currentList.map(item => {
          const isSelected = selectedItem && item.Doc_No === selectedItem.Doc_No;
          const canOpenApproval = this.isPendingForMe(item) && Boolean(this.getApprovalPageUrl(item));
          return `
            <button type="button" data-doc-no="${escapeHtml(item.Doc_No)}"
              class="ev-list-item w-full text-left p-2.5 sm:p-3 rounded-xl border transition ${isSelected
                ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-500 dark:border-gold'
                : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800/70'}">
              <div class="flex items-start justify-between gap-1.5">
                <span class="font-bold text-[11px] sm:text-xs text-navy dark:text-white line-clamp-2">${escapeHtml(item['지출항목'])}</span>
                <span class="text-[11px] sm:text-xs font-extrabold text-amber-700 dark:text-gold shrink-0">${escapeHtml(formatKrw(item['청구금액']))}</span>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-1 text-[10px] text-gray-500 dark:text-slate-400 mt-1">
                <span class="truncate">${escapeHtml(item['부서명'])} · ${escapeHtml(item['기안자'])} · ${escapeHtml(item['기안일자'])}</span>
                <span class="font-semibold shrink-0">
                  ${escapeHtml(item['결재진행상태'])}${canOpenApproval ? ' · 클릭 시 결재창 ↗' : ''}
                </span>
              </div>
            </button>`;
        }).join('');

    return `
      <div id="evoucher-module-root" class="space-y-2.5 text-xs">
        <div class="flex items-center justify-between text-[11px] text-gray-500 dark:text-slate-400 px-0.5">
          <span>${this.isLive ? '🟢 결재상태 조회 API 연동됨' : `🟡 조회 연결 대기${this.lastError ? ` (${this.lastError})` : ''}`}</span>
          <span>총 ${this.records.length}건</span>
        </div>

        <div class="flex flex-row items-start gap-2.5 sm:gap-3">
          <nav aria-label="결재함 네비게이션" class="w-28 sm:w-44 shrink-0 space-y-2 sticky top-0">
            <a href="${escapeHtml(applyUrl)}" target="_blank" rel="noopener noreferrer"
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

          <section class="flex-1 min-w-0 space-y-2.5">
            <div class="p-2.5 sm:p-3 rounded-xl bg-gray-50/90 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-bold text-xs text-navy dark:text-white">
                  ${activeBoxObj.find(b => b.key === this.activeBox)?.label || '리스트'} (${currentList.length}건)
                </h3>
                <span class="text-[10px] text-gray-400 dark:text-slate-500">항목 클릭 시 결재링크 열기</span>
              </div>
              <div class="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                ${listHtml}
              </div>
            </div>

            ${this.renderDetailHtml(selectedItem, this.activeBox === 'pending')}
          </section>
        </div>
      </div>
    `;
  }

  bindEvents(containerEl) {
    const root = containerEl || document.getElementById('modal-body');
    if (!root) return;
    this.scrollModalAndPageToTop(root);

    const moduleRoot = root.querySelector('#evoucher-module-root');
    if (!moduleRoot || moduleRoot.dataset.bound === '1') return;
    moduleRoot.dataset.bound = '1';

    moduleRoot.querySelectorAll('.ev-box-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextBox = btn.dataset.boxKey;
        if (!nextBox) return;
        this.activeBox = nextBox;
        this.ensureDefaultSelection();
        this.refreshInModal(root);
      });
    });

    moduleRoot.querySelectorAll('.ev-list-item').forEach(itemBtn => {
      itemBtn.addEventListener('click', () => {
        const docNo = itemBtn.dataset.docNo;
        if (!docNo) return;
        this.selectedDocNo = docNo;
        const matched = this.records.find(r => r.Doc_No === docNo);
        if (matched && this.isPendingForMe(matched) && this.getApprovalPageUrl(matched)) {
          this.openApprovalLink(matched);
        }
        this.refreshInModal(root);
      });
    });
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