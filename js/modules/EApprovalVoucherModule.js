import { ROLE_LEVEL } from '../core/config.js';
import { state, getViewMode } from '../core/state.js';
import { callApi } from '../core/api.js';

const VOUCHER_APPROVAL_URL =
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

const SAMPLE_VOUCHERS = [
  {
    Doc_No: 'PV-2026-1201',
    '기안일자': '2026-12-01',
    '부서명': '예배부',
    '기안자': '김집사',
    '지출항목': '주보 인쇄 및 음향 소모품',
    '청구금액': 185000,
    '영수증Drive링크': '',
    '결재진행상태': '결재대기',
    currentApprover: '현재사용자',
    participants: ['김집사', '현재사용자']
  },
  {
    Doc_No: 'PV-2026-1128',
    '기안일자': '2026-11-28',
    '부서명': '교육부',
    '기안자': '박선생',
    '지출항목': '2027 1기 교과책 선주문',
    '청구금액': 420000,
    '영수증Drive링크': '',
    '결재진행상태': '진행중',
    currentApprover: '재정부장',
    participants: ['박선생', '현재사용자']
  },
  {
    Doc_No: 'PV-2026-1115',
    '기안일자': '2026-11-15',
    '부서명': '총무부',
    '기안자': '이장로',
    '지출항목': '성전 난방 점검 및 필터 교체',
    '청구금액': 310000,
    '영수증Drive링크': '',
    '결재진행상태': '결재완료',
    currentApprover: '',
    participants: ['이장로', '현재사용자']
  }
];

export class EApprovalVoucherModule {
  constructor(options = {}) {
    this.id = 'eVoucher';
    this.title = '전자결재 지불결의서 진행관리';
    this.sheetName = 'Payment_Vouchers';
    this.viewMode = options.viewMode || getViewMode();
    this.activeBox = 'pending'; // 'pending' | 'progress' | 'completed'
    this.records = [];
    this.selectedDocNo = '';
    this.isLive = false;
  }

  normalizeRow(row = {}, idx = 0) {
    const docNo = String(row['Doc_No'] || row['문서번호'] || row.docNo || `PV-${idx + 1}`).trim();
    const draftDate = String(row['기안일자'] || row['작성일'] || row.draftDate || '-').trim();
    const deptName = String(row['부서명'] || row['부서'] || row.deptName || '-').trim();
    const drafter = String(row['기안자'] || row['작성자'] || row.drafter || '-').trim();
    const item = String(row['지출항목'] || row['적요'] || row['품목'] || row.item || '-').trim();
    const amount = row['청구금액'] ?? row['금액'] ?? row.amount ?? 0;
    const receiptUrl = String(row['영수증Drive링크'] || row['영수증링크'] || row.receiptUrl || '').trim();
    const status = String(row['결재진행상태'] || row['상태'] || row.status || '결재대기').trim();
    const currentApprover = String(row['현재결재자'] || row['결재자'] || row.currentApprover || '').trim();
    const approversText = String(row['결재이력'] || row['참여자'] || '').trim();

    return {
      Doc_No: docNo,
      '기안일자': draftDate,
      '부서명': deptName,
      '기안자': drafter,
      '지출항목': item,
      '청구금액': amount,
      '영수증Drive링크': receiptUrl,
      '결재진행상태': status,
      currentApprover,
      approversText,
      _rowNumber: Number(row._rowNumber || 0)
    };
  }

  async loadRecords() {
    if (!state.currentIdToken) {
      this.records = SAMPLE_VOUCHERS.map((r, i) => this.normalizeRow(r, i));
      this.isLive = false;
      this.ensureDefaultSelection();
      return;
    }

    try {
      const res = await callApi('querySheet', { sheetName: this.sheetName });
      const rows = res && res.ok && Array.isArray(res.rows)
        ? res.rows
        : (Array.isArray(res?.data) ? res.data : []);

      if (rows.length) {
        this.records = rows.map((r, i) => this.normalizeRow(r, i));
        this.isLive = true;
      } else {
        this.records = [];
        this.isLive = Boolean(res && res.ok);
      }
    } catch (err) {
      console.warn('[EApprovalVoucherModule] Payment_Vouchers 조회 실패:', err);
      this.records = [];
      this.isLive = false;
    }
    this.ensureDefaultSelection();
  }

  isCompletedStatus(status) {
    const s = String(status || '').trim();
    return ['결재완료', '완료', '승인완료', '지급완료', '반려'].includes(s);
  }

  isPendingForMe(item) {
    const status = String(item['결재진행상태'] || '').trim();
    if (this.isCompletedStatus(status)) return false;

    const user = state.currentUserProfile || {};
    const myName = String(user.name || '').trim();
    const myEmail = String(user.email || '').trim().toLowerCase();
    const roleLv = ROLE_LEVEL[state.currentRole] || 1;
    const approver = String(item.currentApprover || '').trim();

    if (approver) {
      return (
        (myName && approver.includes(myName)) ||
        (myEmail && approver.toLowerCase().includes(myEmail)) ||
        (roleLv >= 4 && (approver.includes('결재자') || approver.includes('관리자') || approver.includes('현재사용자')))
      );
    }

    return ['결재대기', '미결', '승인대기'].includes(status) && roleLv >= 3;
  }

  isRelatedToMe(item) {
    if (!state.currentIdToken) return true;
    const user = state.currentUserProfile || {};
    const myName = String(user.name || '').trim();
    const myEmail = String(user.email || '').trim().toLowerCase();
    const drafter = String(item['기안자'] || '').trim();
    const approver = String(item.currentApprover || '').trim();
    const history = String(item.approversText || '').trim();
    const roleLv = ROLE_LEVEL[state.currentRole] || 1;

    if (roleLv >= 4) return true;
    return (
      (myName && (drafter === myName || approver.includes(myName) || history.includes(myName))) ||
      (myEmail && (drafter.toLowerCase() === myEmail || approver.toLowerCase().includes(myEmail)))
    );
  }

  getBoxCounts() {
    let pending = 0;
    let progress = 0;
    let completed = 0;

    for (const item of this.records) {
      const done = this.isCompletedStatus(item['결재진행상태']);
      if (this.isPendingForMe(item)) {
        pending += 1;
      }
      if (this.isRelatedToMe(item)) {
        if (done) completed += 1;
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
      return this.records.filter(item => this.isRelatedToMe(item) && this.isCompletedStatus(item['결재진행상태']));
    }
    return this.records.filter(item => this.isRelatedToMe(item) && !this.isCompletedStatus(item['결재진행상태']));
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
    return VOUCHER_APPROVAL_URL;
  }

  getApprovalPageUrl(item) {
    return VOUCHER_APPROVAL_URL;
  }

  openExternalUrl(url) {
    if (!url) return;
    const win = window.open(url, 'dsc_voucher_tab', 'noopener');
    if (win) {
      try {
        win.opener = null;
      } catch (e) {}
    }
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
          목록에서 지불결의서를 선택하면 상세 내역이 표시됩니다.
        </div>`;
    }

    const status = String(item['결재진행상태'] || '결재대기');
    const canApproveNow = isPendingBox || (!this.isCompletedStatus(status) && this.isPendingForMe(item));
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
            <dt class="text-[10px] text-gray-400">부서명</dt>
            <dd class="font-semibold text-[11px] text-navy dark:text-slate-100 mt-0.5 truncate">${escapeHtml(item['부서명'])}</dd>
          </div>
          <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800">
            <dt class="text-[10px] text-gray-400">기안자</dt>
            <dd class="font-semibold text-[11px] text-navy dark:text-slate-100 mt-0.5 truncate">${escapeHtml(item['기안자'])}</dd>
          </div>
        </dl>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          ${item['영수증Drive링크']
            ? `<a href="${escapeHtml(item['영수증Drive링크'])}" target="_blank" rel="noopener noreferrer"
                 class="text-[11px] font-bold text-blue-600 dark:text-sky-400 underline">
                 📎 영수증 증빙 보기
               </a>`
            : `<span class="text-[10px] text-gray-400">영수증 링크 없음</span>`}

          ${canApproveNow
            ? `<button type="button" data-open-url="${escapeHtml(approvalUrl)}"
                 class="ev-ext-link inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-navy hover:bg-navyDark dark:bg-gold dark:hover:bg-yellow-500 text-white dark:text-navyDark font-bold text-[11px] transition shrink-0">
                 ✍️ 결재화면 열기
               </button>`
            : `<span class="text-[10px] font-semibold text-gray-500 dark:text-slate-400">
                 ${this.isCompletedStatus(status) ? '처리 완료된 문서입니다.' : '결재 대기 상태가 아닙니다.'}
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
      { key: 'pending', label: '미결함', sub: '바로 결재할 내역', count: counts.pending },
      { key: 'progress', label: '진행함', sub: '결재 진행 중', count: counts.progress },
      { key: 'completed', label: '완료함', sub: '결재·처리 완료', count: counts.completed }
    ];

    const listHtml = currentList.length === 0
      ? `<div class="p-4 text-center text-[11px] text-gray-500 dark:text-slate-400 rounded-xl border border-dashed border-gray-300 dark:border-slate-700 leading-relaxed">
           선택한 함에 표시할 지불결의서 내역이 없습니다.
         </div>`
      : currentList.map(item => {
          const isSelected = selectedItem && item.Doc_No === selectedItem.Doc_No;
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
                <span class="font-semibold shrink-0">${escapeHtml(item['결재진행상태'])}</span>
              </div>
            </button>`;
        }).join('');

    return `
      <div id="evoucher-module-root" class="space-y-2.5 text-xs">
        <div class="flex items-center justify-between text-[11px] text-gray-500 dark:text-slate-400 px-0.5">
          <span>${this.isLive ? '🟢 Payment_Vouchers 실시간 연동' : '🟡 샘플/미로그인 보기 모드'}</span>
          <span>총 ${this.records.length}건</span>
        </div>

        <div class="flex flex-row items-start gap-2.5 sm:gap-3">
          <!-- 좌측 네비게이션: [신청] -> 미결함 -> 진행함 -> 완료함 -->
          <nav aria-label="결재함 네비게이션" class="w-28 sm:w-44 shrink-0 space-y-2 sticky top-0">
            <button type="button" data-open-url="${escapeHtml(applyUrl)}"
              class="ev-ext-link block w-full p-2.5 sm:p-3 rounded-xl border border-amber-500/80 dark:border-gold bg-amber-500 hover:bg-amber-600 dark:bg-gold dark:hover:bg-yellow-500 text-white dark:text-navyDark text-left transition shadow-sm">
              <div class="flex items-center justify-between gap-1">
                <span class="font-extrabold text-xs">신청</span>
                <span class="text-[10px] font-bold opacity-90">↗</span>
              </div>
              <div class="text-[10px] mt-1 leading-tight opacity-95">새 지불결의서 작성</div>
            </button>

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

          <!-- 우측 리스트 및 상세 -->
          <section class="flex-1 min-w-0 space-y-2.5">
            <div class="p-2.5 sm:p-3 rounded-xl bg-gray-50/90 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-bold text-xs text-navy dark:text-white">
                  ${activeBoxObj.find(b => b.key === this.activeBox)?.label || '리스트'} (${currentList.length}건)
                </h3>
                <span class="text-[10px] text-gray-400 dark:text-slate-500">항목 탭 시 상세</span>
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

    moduleRoot.querySelectorAll('.ev-ext-link').forEach(linkBtn => {
      linkBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        const targetUrl = linkBtn.dataset.openUrl;
        this.openExternalUrl(targetUrl);
      });
    });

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