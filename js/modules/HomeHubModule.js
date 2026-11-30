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

export function getNoticesPreviewList(hubCache) {
  const list = [];
  (hubCache?.bulletins || []).forEach(b => {
    list.push({
      title: b.name || '예배주보',
      meta: b.updated ? String(b.updated).slice(0, 10) : '주보',
      content: b.url || '교회 주보 및 안내 자료'
    });
  });
  if (!list.length) {
    list.push(
      { title: '안식일학교 및 대예배 안내', meta: '매주 토요일', content: '안식일학교 09:30 / 대예배 10:00 · 다산교회 본당' },
      { title: '화요·금요 저녁예배 안내', meta: '매주 화·금', content: '저녁 19:30 · 말씀과 중보기도 모임' }
    );
  }
  return list.slice(0, 4);
}

export async function openNoticesModal(state) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  document.getElementById('modal-icon').textContent = '📢';
  document.getElementById('modal-title').textContent = '공지사항';
  document.getElementById('modal-subtitle').textContent = '교회 주요 공지 및 주보·안내';
  body.innerHTML = `<div class="py-6 text-center text-xs text-gray-500">⏳ 공지사항을 불러오는 중...</div>`;
  modal.classList.remove('hidden');

  const notices = [];
  if (state.currentIdToken) {
    try {
      const res = await callApi('querySheet', { sheetName: 'Site_Contents' });
      if (res && res.ok && Array.isArray(res.rows)) {
        res.rows.forEach(r => {
          const title = r['제목'] || r['Title'] || r['Content_Key'] || r['구분'] || '';
          const content = r['내용'] || r['Content'] || r['설명'] || r['값'] || '';
          if (title || content) {
            notices.push({
              title: String(title || '공지'),
              meta: String(r['등록일'] || r['일자'] || r['수정일'] || '안내'),
              content: String(content || '')
            });
          }
        });
      }
    } catch (e) {}
  }

  getNoticesPreviewList(state.hubCache).forEach(n => {
    notices.push({
      title: n.title,
      meta: n.meta,
      content: n.content.startsWith('http')
        ? `<a href="${n.content}" target="_blank" rel="noopener noreferrer" class="text-navy dark:text-gold underline font-semibold">주보 열기 →</a>`
        : n.content
    });
  });

  body.innerHTML = `<div class="space-y-2.5">` + notices.slice(0, 12).map(n => `
    <div class="p-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-skyBg/60 dark:bg-slate-800/70 space-y-1">
      <div class="flex items-center justify-between gap-2">
        <div class="font-bold text-xs text-navy dark:text-gold">${n.title}</div>
        <span class="text-[10px] text-gray-400 shrink-0">${n.meta}</span>
      </div>
      <div class="text-xs text-gray-700 dark:text-slate-200 whitespace-pre-line">${n.content}</div>
    </div>
  `).join('') + `</div>`;
}

export async function refreshScheduleInMyTab(state, renderMyTab, showToast) {
  if (state.currentIdToken) {
    try {
      const res = await callApi('getCalendarEvents', { days: 14 });
      if (res && res.ok && Array.isArray(res.events)) {
        state.hubCache.events = res.events;
      }
    } catch (e) {}
  }
  renderMyTab();
  if (showToast) showToast('📅 다산교회 일정을 갱신했습니다.');
}

export function renderHubThreeItemsView(el, state) {
  const notices = getNoticesPreviewList(state.hubCache);
  const events = Array.isArray(state.hubCache?.events) ? state.hubCache.events.slice(0, 4) : [];

  const formatEvDate = ev => {
    const dt = ev.start ? new Date(ev.start) : null;
    if (!dt || isNaN(dt.getTime())) return '';
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  };

  el.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h2 class="font-bold text-sm text-navy dark:text-white">📌 교회 주요 안내</h2>
          <p class="text-[11px] text-gray-500 dark:text-slate-400">즐겨찾기메뉴를 한 번 더 누르면 즐겨찾기메뉴로 돌아갑니다</p>
        </div>
        <button type="button" onclick="setMyTabSubMode('favorites')"
          class="px-2.5 py-1 rounded-lg bg-skyBg dark:bg-slate-800 text-[11px] font-bold text-navy dark:text-gold border border-gray-200 dark:border-slate-700 shrink-0">
          ⭐ 즐겨찾기보기
        </button>
      </div>

      <div class="grid grid-cols-3 gap-2.5">
        <button type="button" onclick="focusHub3Section('notice')"
          class="p-3 rounded-xl border bg-skyBg/70 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border-gray-200 dark:border-slate-700 text-left transition min-w-0">
          <div class="text-base">📢</div>
          <div class="font-bold text-xs text-navy dark:text-white mt-1 truncate">공지사항</div>
          <div class="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5 truncate">주요 공지 및 주보</div>
        </button>

        <button type="button" onclick="focusHub3Section('duty')"
          class="p-3 rounded-xl border bg-skyBg/70 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border-gray-200 dark:border-slate-700 text-left transition min-w-0">
          <div class="text-base">📋</div>
          <div class="font-bold text-xs text-navy dark:text-white mt-1 truncate">주간예배담당표</div>
          <div class="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5 truncate">안식일·화요·금요</div>
        </button>

        <button type="button" onclick="focusHub3Section('schedule')"
          class="p-3 rounded-xl border bg-skyBg/70 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border-gray-200 dark:border-slate-700 text-left transition min-w-0">
          <div class="text-base">🗓️</div>
          <div class="font-bold text-xs text-navy dark:text-white mt-1 truncate">다산교회일정(스케줄)</div>
          <div class="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5 truncate">예배 및 교회 일정</div>
        </button>
      </div>
    </div>

    <div class="space-y-3">
      <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="font-bold text-xs text-navy dark:text-gold">📢 공지사항</div>
          <button type="button" onclick="focusHub3Section('notice')" class="text-[11px] font-bold text-navy dark:text-gold">전체보기 →</button>
        </div>
        <div class="space-y-2">
          ${notices.map(n => `
            <div class="p-3 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-start justify-between gap-3 text-xs">
              <div class="min-w-0 flex-1 space-y-0.5">
                <div class="font-bold text-navy dark:text-white break-words">${n.title}</div>
                <div class="text-[11px] text-gray-600 dark:text-slate-300 break-words">${n.content.startsWith('http') ? '주보 자료 확인' : n.content}</div>
              </div>
              <span class="text-[10px] text-gray-400 shrink-0">${n.meta}</span>
            </div>`).join('')}
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="font-bold text-xs text-navy dark:text-gold">📋 주간예배담당표</div>
          <button type="button" onclick="focusHub3Section('duty')" class="text-[11px] font-bold text-navy dark:text-gold">담당표 열기 →</button>
        </div>
        <div class="space-y-2 text-xs">
          <div class="p-3 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2">
            <span class="font-bold text-navy dark:text-white">안식일예배</span>
            <span class="text-[11px] text-gray-500 dark:text-slate-400">매주 토요일 10:00</span>
          </div>
          <div class="p-3 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2">
            <span class="font-bold text-navy dark:text-white">화요기도·말씀예배</span>
            <span class="text-[11px] text-gray-500 dark:text-slate-400">매주 화요일 19:30</span>
          </div>
          <div class="p-3 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2">
            <span class="font-bold text-navy dark:text-white">금요저녁예배</span>
            <span class="text-[11px] text-gray-500 dark:text-slate-400">매주 금요일 19:30</span>
          </div>
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="font-bold text-xs text-navy dark:text-gold">🗓️ 다산교회일정(스케줄)</div>
          <button type="button" onclick="refreshScheduleInMyTab()" class="text-[11px] font-bold text-navy dark:text-gold">↻ 일정 새로고침</button>
        </div>
        <div class="space-y-2">
          ${events.length ? events.map(ev => `
            <div class="p-3 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-3 text-xs">
              <div class="font-bold text-navy dark:text-white break-words flex-1">${ev.title || '교회 일정'}</div>
              <div class="text-[11px] font-semibold text-amber-700 dark:text-gold shrink-0">${formatEvDate(ev)}</div>
            </div>`).join('') : `
            <div class="p-3 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
              <span class="font-bold text-navy dark:text-white">안식일학교 및 대예배</span>
              <span class="text-[11px] text-gray-500 dark:text-slate-400">매주 토요일</span>
            </div>
            <div class="p-3 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
              <span class="font-bold text-navy dark:text-white">화요기도·말씀예배</span>
              <span class="text-[11px] text-gray-500 dark:text-slate-400">매주 화요일</span>
            </div>
            <div class="p-3 rounded-xl bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
              <span class="font-bold text-navy dark:text-white">금요저녁예배</span>
              <span class="text-[11px] text-gray-500 dark:text-slate-400">매주 금요일</span>
            </div>`}
        </div>
      </div>
    </div>`;
}
