import { callApi } from '../core/api.js';

const ALBUM_BGM_VIDEO_ID = 'aWzWjHUfpvU';

function makeSlideSvg(title, sub, c1, c2) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'>
    <defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0%' stop-color='${c1}'/><stop offset='100%' stop-color='${c2}'/></linearGradient></defs>
    <rect width='800' height='600' fill='url(#g)'/>
    <circle cx='680' cy='110' r='140' fill='rgba(212,175,55,0.16)'/>
    <text x='50%' y='46%' text-anchor='middle' fill='#d4af37' font-size='44' font-family='sans-serif' font-weight='bold'>${title}</text>
    <text x='50%' y='57%' text-anchor='middle' fill='#ffffff' font-size='22' font-family='sans-serif' opacity='0.9'>${sub}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}

export const DEFAULT_SLIDES = [
  { thumb: makeSlideSvg('다산교회 안식일예배', '매주 토요일 오전 10:00 · 본당', '#1a252f', '#2c3e50'), title: '안식일학교 및 대예배', sub: '매주 토요일 09:30 / 10:00 · 다산교회 본당' },
  { thumb: makeSlideSvg('화요 · 금요 저녁예배', '말씀과 중보기도로 세워가는 공동체', '#1d3557', '#1a252f'), title: '화요 · 금요 저녁예배', sub: '매주 화·금 저녁 19:30 · 함께 기도해요' },
  { thumb: makeSlideSvg('함께 섬기는 다산교회', '소그룹 · 패스파인더 · 어드벤처러', '#263849', '#141d26'), title: '다산교회 활동앨범', sub: '천천히 이어지는 상하 슬라이드' }
];

function isValidImageSrc(url) {
  const s = String(url || '').trim();
  return s.startsWith('https://') || s.startsWith('http://') || s.startsWith('data:image/');
}

export const smoothVerticalSlider = {
  items: DEFAULT_SLIDES.slice(),
  index: 0,
  direction: -1,
  rafId: null,
  lastTick: 0,
  intervalMs: 7500,
  slideMs: 1400,
  transitioning: false,
  activeSlot: 'a',
  preloadedCache: new Map(),

  getSlots() {
    const a = document.getElementById('hero-gallery-img-a');
    const b = document.getElementById('hero-gallery-img-b');
    if (!a || !b) return null;
    return this.activeSlot === 'a' ? { curr: a, next: b } : { curr: b, next: a };
  },

  setItems(albums) {
    const flat = [];
    (albums || []).forEach(alb => (alb.photos || []).forEach(p => {
      const candidate = p && (p.thumb || p.url || p.src);
      if (isValidImageSrc(candidate)) {
        flat.push({
          thumb: candidate.trim(),
          title: alb.title || '다산교회 활동사진',
          sub: p.name || '함께 예배하고 섬기는 다산교회 공동체'
        });
      }
    }));
    this.items = flat.length ? flat.slice(0, 96) : DEFAULT_SLIDES.slice();
    this.index = 0;
    this.preloadedCache.clear();
    this.renderImmediate();
    this.preloadNextItem();
    this.startLoop();
  },

  preloadImage(src) {
    if (!src) return Promise.resolve(false);
    if (this.preloadedCache.has(src)) {
      return Promise.resolve(this.preloadedCache.get(src));
    }
    return new Promise(resolve => {
      const probe = new Image();
      probe.decoding = 'async';
      probe.loading = 'eager';
      probe.onload = () => {
        this.preloadedCache.set(src, true);
        resolve(true);
      };
      probe.onerror = () => {
        this.preloadedCache.set(src, false);
        resolve(false);
      };
      probe.src = src;
    });
  },

  preloadNextItem() {
    if (!this.items.length) return;
    const stepDir = this.direction === 0 ? -1 : this.direction;
    const peekIdx = (this.index + stepDir + this.items.length) % this.items.length;
    const peekItem = this.items[peekIdx];
    if (peekItem && peekItem.thumb) {
      this.preloadImage(peekItem.thumb);
    }
  },

  async step(delta) {
    if (!this.items.length || this.transitioning) return;
    const slots = this.getSlots();
    if (!slots) return;

    this.transitioning = true;
    try {
      const dirSign = delta >= 0 ? 1 : -1;
      const nextIdx = (this.index + delta + this.items.length) % this.items.length;
      const candidate = this.items[nextIdx] || DEFAULT_SLIDES[0];
      const loaded = await this.preloadImage(candidate.thumb);
      const targetItem = loaded ? candidate : DEFAULT_SLIDES[nextIdx % DEFAULT_SLIDES.length];

      const { curr, next } = slots;
      const calmEase = `transform ${this.slideMs}ms cubic-bezier(0.25, 0.8, 0.25, 1)`;

      next.style.transition = 'none';
      next.src = targetItem.thumb;
      next.style.transform = `translateY(${dirSign < 0 ? '100%' : '-100%'})`;

      curr.style.transition = 'none';
      curr.style.transform = 'translateY(0%)';

      void next.offsetHeight;

      curr.style.transition = calmEase;
      next.style.transition = calmEase;
      curr.style.transform = `translateY(${dirSign < 0 ? '-100%' : '100%'})`;
      next.style.transform = 'translateY(0%)';

      const cap = document.getElementById('hero-gallery-caption');
      const sub = document.getElementById('hero-gallery-sub');
      const cnt = document.getElementById('hero-gallery-counter');
      if (cap) cap.textContent = targetItem.title;
      if (sub) sub.textContent = targetItem.sub || '';
      if (cnt) cnt.textContent = `${nextIdx + 1} / ${this.items.length}`;

      await new Promise(r => setTimeout(r, this.slideMs + 40));

      this.index = nextIdx;
      this.activeSlot = this.activeSlot === 'a' ? 'b' : 'a';
      this.preloadNextItem();
    } finally {
      this.transitioning = false;
    }
  },

  setDirection(dir) {
    this.direction = dir;
    this.lastTick = performance.now();
    this.updateBtns();
    this.preloadNextItem();
    this.startLoop();
  },

  updateBtns() {
    const active = 'px-2 py-1 rounded-md text-[11px] font-bold bg-navy text-white dark:bg-gold dark:text-navyDark transition';
    const idle = 'px-2 py-1 rounded-md text-[11px] font-bold text-gray-600 dark:text-slate-300 transition';
    const r = document.getElementById('btn-dir-rev');
    const p = document.getElementById('btn-dir-pause');
    const f = document.getElementById('btn-dir-fwd');
    if (r) r.className = this.direction === -1 ? active : idle;
    if (p) p.className = this.direction === 0 ? active : idle;
    if (f) f.className = this.direction === 1 ? active : idle;
  },

  startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastTick = performance.now();
    const loop = now => {
      if (this.direction !== 0 && this.items.length > 1 && !this.transitioning) {
        if (now - this.lastTick >= this.intervalMs) {
          this.lastTick = now;
          this.step(this.direction);
        }
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  },

  renderImmediate() {
    const a = document.getElementById('hero-gallery-img-a');
    const b = document.getElementById('hero-gallery-img-b');
    const item = this.items[this.index] || DEFAULT_SLIDES[0];
    this.activeSlot = 'a';
    if (a) {
      a.onerror = () => {
        a.onerror = null;
        a.src = DEFAULT_SLIDES[0].thumb;
      };
      a.style.transition = 'none';
      a.src = item.thumb;
      a.style.transform = 'translateY(0%)';
    }
    if (b) {
      b.style.transition = 'none';
      b.style.transform = 'translateY(100%)';
    }
    const cap = document.getElementById('hero-gallery-caption');
    const sub = document.getElementById('hero-gallery-sub');
    const cnt = document.getElementById('hero-gallery-counter');
    if (cap) cap.textContent = item.title;
    if (sub) sub.textContent = item.sub || '';
    if (cnt) cnt.textContent = `${this.index + 1} / ${this.items.length}`;
    this.updateBtns();
  }
};

let bgmPlaying = false;
export function toggleAlbumBgm(showToast) {
  const bar = document.getElementById('album-bgm-player');
  const wrap = document.getElementById('bgm-iframe-wrap');
  const label = document.getElementById('bgm-label');
  bgmPlaying = !bgmPlaying;

  if (bar) bar.classList.toggle('hidden', !bgmPlaying);
  if (label) label.textContent = bgmPlaying ? 'BGM 정지' : 'BGM 재생';

  if (wrap) {
    wrap.innerHTML = bgmPlaying
      ? `<iframe width="120" height="68" src="https://www.youtube.com/embed/${ALBUM_BGM_VIDEO_ID}?autoplay=1&loop=1&playlist=${ALBUM_BGM_VIDEO_ID}" allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
      : '';
  }
  if (showToast) {
    showToast(bgmPlaying ? '♪ 앨범 배경음악을 재생합니다.' : '♪ 앨범 배경음악을 정지했습니다.');
  }
}

export function getUpcomingWorshipSlots() {
  const now = new Date();
  return [
    { name: '화요예배', day: 2, hour: 19, min: 30 },
    { name: '금요저녁예배', day: 5, hour: 19, min: 30 },
    { name: '안식일예배', day: 6, hour: 10, min: 0 }
  ].map(s => {
    const target = new Date(now);
    const diffDays = (s.day - now.getDay() + 7) % 7;
    target.setDate(now.getDate() + diffDays);
    target.setHours(s.hour, s.min, 0, 0);
    if (target <= now) target.setDate(target.getDate() + 7);
    const openAt = new Date(target.getTime() - 24 * 3600 * 1000);
    const closeAt = new Date(target.getTime() - 3 * 3600 * 1000);
    const dateStr = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
    return { ...s, target, openAt, closeAt, dateStr, isOpen: now >= openAt && now <= closeAt, isClosed: now > closeAt };
  }).sort((a, b) => a.target - b.target);
}

export function updateCountdown() {
  const s = getUpcomingWorshipSlots()[0];
  if (!s) return;
  const diff = Math.max(0, s.target - new Date());
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff / 3600000) % 24);
  const m = Math.floor((diff / 60000) % 60);
  const sec = Math.floor((diff / 1000) % 60);
  const lbl = document.getElementById('next-worship-label');
  const cd = document.getElementById('worship-countdown');
  if (lbl) lbl.textContent = `다음 ${s.name}까지`;
  if (cd) cd.textContent = `${d > 0 ? d + '일 ' : ''}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function bindVerticalSwipe() {
  const stage = document.getElementById('gallery-slider-stage');
  if (!stage) return;
  let startY = 0;
  stage.addEventListener('touchstart', e => { startY = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener('touchend', e => {
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dy) > 35) smoothVerticalSlider.step(dy < 0 ? 1 : -1);
  }, { passive: true });
}

export function parseNoticeDateRange(rawRange) {
  const txt = String(rawRange || '').trim();
  if (!txt) return null;

  // 지원 형식 예: "2026-12-10 ~ 2026-12-15", "12월10일~12월15일", "12.10 ~ 12.15", "2026/12/10-12/15"
  const parts = txt.split(/~|–|—|−/).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;

  const parseOne = (token, fallbackYear = 2026) => {
    const clean = token.replace(/\([^)]*\)/g, '').trim();

    // YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD
    let m = clean.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
      return new Date(y, mo, d);
    }

    // YYYY년 M월 D일
    m = clean.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?$/);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
      return new Date(y, mo, d);
    }

    // M월 D일
    m = clean.match(/^(\d{1,2})\s*월\s*(\d{1,2})\s*일?$/);
    if (m) {
      const mo = Number(m[1]) - 1, d = Number(m[2]);
      return new Date(fallbackYear, mo, d);
    }

    // MM.DD / MM-DD / MM/DD
    m = clean.match(/^(\d{1,2})[./-](\d{1,2})$/);
    if (m) {
      const mo = Number(m[1]) - 1, d = Number(m[2]);
      return new Date(fallbackYear, mo, d);
    }

    return null;
  };

  const now = new Date();
  const defaultYear = now.getFullYear();
  const startDt = parseOne(parts[0], defaultYear);
  if (!startDt || isNaN(startDt.getTime())) return null;

  let endDt = parts[1] ? parseOne(parts[1], startDt.getFullYear()) : new Date(startDt.getTime());
  if (!endDt || isNaN(endDt.getTime())) endDt = new Date(startDt.getTime());

  // 연말~연초 걸침 보정 (예: 12월 28일 ~ 1월 5일)
  if (endDt < startDt && !/^\d{4}/.test(parts[1] || '')) {
    endDt.setFullYear(startDt.getFullYear() + 1);
  }

  const startDay = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate(), 0, 0, 0, 0);
  const endDay = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate(), 23, 59, 59, 999);
  return { startDay, endDay, label: txt };
}

export function isNoticeActiveToday(rawRange, refDate = new Date()) {
  const range = parseNoticeDateRange(rawRange);
  // 노출기간이 비어 있으면 상시 노출로 처리
  if (!range) return true;
  const t = refDate.getTime();
  return t >= range.startDay.getTime() && t <= range.endDay.getTime();
}

function normalizeSiteNoticeRow(r) {
  const category = String(r['구분'] || r['Category'] || r['Type'] || '').trim();
  const visibleFlag = String(r['노출여부'] || r['Visible'] || 'Y').trim().toUpperCase();
  if (category && category !== '공지사항' && category !== '공지') return null;
  if (visibleFlag === 'N' || visibleFlag === 'NO' || visibleFlag === 'FALSE' || visibleFlag === '0') return null;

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
  const siteRows = Array.isArray(hubCache?.siteContents) ? hubCache.siteContents : [];
  siteRows.forEach(r => {
    const item = normalizeSiteNoticeRow(r);
    if (item) list.push(item);
  });

  if (!list.length) {
    (hubCache?.bulletins || []).forEach((b, i) => {
      list.push({
        id: `bulletin-${i}`,
        title: b.name || '예배주보',
        body: b.url || '교회 주보 및 안내 자료입니다.',
        linkUrl: b.url && String(b.url).startsWith('http') ? String(b.url) : '',
        period: '',
        meta: b.updated ? String(b.updated).slice(0, 10) : '주보'
      });
    });
  }

  if (!list.length) {
    list.push(
      {
        id: 'default-1',
        title: '안식일학교 및 대예배 안내',
        body: '안식일학교 09:30 / 대예배 10:00 · 다산교회 본당에서 함께 예배드립니다.',
        linkUrl: '',
        period: '',
        meta: '매주 토요일'
      },
      {
        id: 'default-2',
        title: '화요·금요 저녁예배 안내',
        body: '매주 화·금 저녁 19:30 · 말씀과 중보기도 모임으로 함께합니다.',
        linkUrl: '',
        period: '',
        meta: '매주 화·금'
      }
    );
  }

  return list;
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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
        const bodyHtml = item.body
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\n/g, '<br>');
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
        : `<div class="p-4 rounded-xl bg-gray-50 dark:bg-slate-800 text-center text-xs text-gray-500">현재 노출 기간에 해당하는 공지사항이 없습니다.</div>`}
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

export function getWeeklySabbathDutyList(hubCache, refDate = new Date()) {
  // 매주 안식일(토요일) 주차 기준 담당표
  const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const day = d.getDay(); // 0:일 ~ 6:토
  // 이번 주 토요일(안식일) 날짜 계산
  const diffToSat = 6 - day;
  const thisSat = new Date(d);
  thisSat.setDate(d.getDate() + diffToSat);

  const nextSat = new Date(thisSat);
  nextSat.setDate(thisSat.getDate() + 7);

  const fmt = dt => `${dt.getMonth() + 1}/${dt.getDate()}(토)`;

  const sheetDuty = Array.isArray(hubCache?.weeklySabbathDuty) ? hubCache.weeklySabbathDuty : [];
  if (sheetDuty.length) {
    return sheetDuty.map(item => ({
      sabbathLabel: item.sabbathLabel || fmt(thisSat),
      roleTitle: item.roleTitle || '안식일 담당',
      assignee: item.assignee || '담당 미정'
    }));
  }

  return [
    {
      sabbathLabel: `이번 주 ${fmt(thisSat)}`,
      roleTitle: '안식일학교(인도/기도/설교특창/눈높이)',
      assignee: '정미순 · 서현미 · 서한민 · 윤선근'
    },
    {
      sabbathLabel: `이번 주 ${fmt(thisSat)}`,
      roleTitle: '시무봉사 / 시무집사',
      assignee: '유상필 / 이양순·황명순'
    },
    {
      sabbathLabel: `이번 주 ${fmt(thisSat)}`,
      roleTitle: '설거지당번 / 식사당번',
      assignee: '강희철·윤선근 / 구은정·정미순'
    },
    {
      sabbathLabel: `다음 주 ${fmt(nextSat)}`,
      roleTitle: '설거지당번 / 식사당번',
      assignee: '홍종일·홍광민·강상원 / 서현미·서현정·유시온'
    }
  ];
}

export async function refreshScheduleInMyTab(state, renderMyTab, showToast) {
  if (state.currentIdToken) {
    try {
      const [calRes, siteRes] = await Promise.allSettled([
        callApi('getCalendarEvents', { days: 14 }),
        callApi('querySheet', { sheetName: 'Site_Contents' })
      ]);
      state.hubCache = state.hubCache || {};
      if (calRes.status === 'fulfilled' && calRes.value?.ok && Array.isArray(calRes.value.events)) {
        state.hubCache.events = calRes.value.events;
      }
      if (siteRes.status === 'fulfilled' && siteRes.value?.ok && Array.isArray(siteRes.value.rows)) {
        state.hubCache.siteContents = siteRes.value.rows;
      }
    } catch (e) {}
  }
  renderMyTab();
  if (showToast) showToast('📅 공지 및 다산교회 일정을 갱신했습니다.');
}

export function renderHubThreeItemsView(el, state) {
  const notices = getNoticesPreviewList(state.hubCache);
  const duties = getWeeklySabbathDutyList(state.hubCache);
  const events = Array.isArray(state.hubCache?.events) ? state.hubCache.events.slice(0, 4) : [];

  window.__dscHubExpandedNoticeId = window.__dscHubExpandedNoticeId || '';

  const formatEvDate = ev => {
    const dt = ev.start ? new Date(ev.start) : null;
    if (!dt || isNaN(dt.getTime())) return '';
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  };

  el.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-2xl px-4 py-3 shadow-sm border border-gray-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
      <div class="min-w-0">
        <h2 class="font-bold text-sm text-navy dark:text-white truncate">📌 교회 주요 안내</h2>
        <p class="text-[11px] text-gray-500 dark:text-slate-400 truncate">즐겨찾기메뉴를 한 번 더 누르면 즐겨찾기메뉴로 돌아갑니다</p>
      </div>
      <button type="button" onclick="setMyTabSubMode('favorites')"
        class="px-2.5 py-1 rounded-lg bg-skyBg dark:bg-slate-800 text-[11px] font-bold text-navy dark:text-gold border border-gray-200 dark:border-slate-700 shrink-0">
        ⭐ 즐겨찾기보기
      </button>
    </div>

    <div class="space-y-3">
      <!-- 1번째 가로 둥근 카드: 공지사항 (제목 리스트 -> 클릭 시 본문 펼침 / 닫기 시 리스트 복귀) -->
      <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <button type="button" onclick="focusHub3Section('notice')" class="flex items-center gap-2 text-left min-w-0">
            <span class="text-base">📢</span>
            <span class="font-bold text-sm text-navy dark:text-gold truncate">공지사항</span>
            <span class="text-[11px] text-gray-500 dark:text-slate-400 truncate">노출기간 내 공지 · 제목 클릭 시 본문 보기</span>
          </button>
          <button type="button" onclick="focusHub3Section('notice')" class="text-[11px] font-bold text-navy dark:text-gold shrink-0">
            전체보기 →
          </button>
        </div>

        <div class="space-y-1.5">
          ${notices.length ? notices.map(n => {
            const isOpen = window.__dscHubExpandedNoticeId === n.id;
            const bodyText = String(n.body || '')
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/\n/g, '<br>');

            if (isOpen) {
              return `
                <div class="p-3 rounded-xl bg-skyBg/80 dark:bg-slate-800 border border-navy/30 dark:border-gold/40 space-y-2 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" onclick="toggleHubNoticeDetail('${escapeHtmlAttr(n.id)}')" class="font-bold text-navy dark:text-gold text-left">
                      ${escapeHtmlAttr(n.title)}
                    </button>
                    <button type="button" onclick="closeHubNoticeDetail()"
                      class="px-2 py-0.5 rounded-md bg-navy dark:bg-gold text-white dark:text-navyDark text-[11px] font-bold shrink-0">
                      닫기
                    </button>
                  </div>
                  <div class="text-xs leading-relaxed text-gray-700 dark:text-slate-200">${bodyText}</div>
                  ${n.linkUrl ? `
                    <div>
                      <a href="${escapeHtmlAttr(n.linkUrl)}" target="_blank" rel="noopener noreferrer"
                        class="text-[11px] font-bold text-navy dark:text-gold underline">
                        링크 열기 →
                      </a>
                    </div>` : ''}
                  <div class="text-[10px] text-gray-400">${escapeHtmlAttr(n.meta)}</div>
                </div>`;
            }

            return `
              <button type="button" onclick="toggleHubNoticeDetail('${escapeHtmlAttr(n.id)}')"
                class="w-full px-3 py-2 rounded-xl bg-skyBg/60 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-3 text-xs text-left transition">
                <span class="font-bold text-navy dark:text-white truncate flex-1">${escapeHtmlAttr(n.title)}</span>
                <span class="text-[10px] text-gray-400 shrink-0">${escapeHtmlAttr(n.meta)}</span>
              </button>`;
          }).join('')
          : `<div class="px-3 py-2.5 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 text-xs text-gray-500 dark:text-slate-400">
               오늘 노출 기간에 해당하는 공지사항이 없습니다.
             </div>`}
        </div>
      </div>

      <!-- 2번째 가로 둥근 카드: 주간예배담당표 (매주 안식일/토요일 기준) -->
      <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <button type="button" onclick="focusHub3Section('duty')" class="flex items-center gap-2 text-left min-w-0">
            <span class="text-base">📋</span>
            <span class="font-bold text-sm text-navy dark:text-gold truncate">주간예배담당표</span>
            <span class="text-[11px] text-gray-500 dark:text-slate-400 truncate">주차별 매주 안식일(토요일) 기준</span>
          </button>
          <button type="button" onclick="focusHub3Section('duty')" class="text-[11px] font-bold text-navy dark:text-gold shrink-0">
            담당표 열기 →
          </button>
        </div>
        <div class="space-y-1.5 text-xs">
          ${duties.map(d => `
            <div class="px-3 py-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-3">
              <div class="min-w-0 flex-1">
                <span class="font-bold text-navy dark:text-white">${escapeHtmlAttr(d.roleTitle)}</span>
                <span class="text-gray-600 dark:text-slate-300 ml-2">${escapeHtmlAttr(d.assignee)}</span>
              </div>
              <span class="text-[11px] font-semibold text-amber-700 dark:text-gold shrink-0">${escapeHtmlAttr(d.sabbathLabel)}</span>
            </div>`).join('')}
        </div>
      </div>

      <!-- 3번째 가로 둥근 카드: 다산교회일정(스케줄) -->
      <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <button type="button" onclick="focusHub3Section('schedule')" class="flex items-center gap-2 text-left min-w-0">
            <span class="text-base">🗓️</span>
            <span class="font-bold text-sm text-navy dark:text-gold truncate">다산교회일정(스케줄)</span>
            <span class="text-[11px] text-gray-500 dark:text-slate-400 truncate">예배 및 교회 일정</span>
          </button>
          <button type="button" onclick="refreshScheduleInMyTab()" class="text-[11px] font-bold text-navy dark:text-gold shrink-0">
            ↻ 새로고침
          </button>
        </div>
        <div class="space-y-1.5">
          ${events.length ? events.map(ev => `
            <div class="px-3 py-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-3 text-xs">
              <div class="font-bold text-navy dark:text-white truncate flex-1">${escapeHtmlAttr(ev.title || '교회 일정')}</div>
              <div class="text-[11px] font-semibold text-amber-700 dark:text-gold shrink-0">${formatEvDate(ev)}</div>
            </div>`).join('') : `
            <div class="px-3 py-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
              <span class="font-bold text-navy dark:text-white">안식일학교 및 대예배</span>
              <span class="text-[11px] text-gray-500 dark:text-slate-400">매주 토요일</span>
            </div>
            <div class="px-3 py-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
              <span class="font-bold text-navy dark:text-white">화요기도·말씀예배</span>
              <span class="text-[11px] text-gray-500 dark:text-slate-400">매주 화요일</span>
            </div>
            <div class="px-3 py-2 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
              <span class="font-bold text-navy dark:text-white">금요저녁예배</span>
              <span class="text-[11px] text-gray-500 dark:text-slate-400">매주 금요일</span>
            </div>`}
        </div>
      </div>
    </div>`;
}
