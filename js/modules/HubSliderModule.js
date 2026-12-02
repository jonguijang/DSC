// HubSliderModule.js - Hero Vertical Slider & Worship Countdown (split build)
import { DEFAULT_SLIDES } from './HubCalendarModule.js';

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
