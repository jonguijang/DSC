import { ROLE_LEVEL } from '../core/config.js';
import { callApi } from '../core/api.js';

const ALBUM_BGM_VIDEO_ID = 'aWzWjHUfpvU';
export const DASAN_CALENDAR_ID = 'c_f495d64ea418bd98b7751aeb4e8748ae2c2da0f47dd3b630866f1043024426fe@group.calendar.google.com';
export const DASAN_CALENDAR_EMBED_URL = 'https://calendar.google.com/calendar/embed?src=c_f495d64ea418bd98b7751aeb4e8748ae2c2da0f47dd3b630866f1043024426fe%40group.calendar.google.com&ctz=Asia%2FSeoul';
export const DASAN_CALENDAR_PUBLIC_URL = 'https://calendar.google.com/calendar/u/0/r';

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

function splitEventTitleAndNote(rawTitle = '') {
  const txt = String(rawTitle || '').trim();
  const match = txt.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (!match) {
    return { cleanTitle: txt || '교회 일정', titleNote: '' };
  }
  return {
    cleanTitle: match[1].trim() || txt,
    titleNote: match[2].trim()
  };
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

export function parseNoticeDateRange(rawRange) {
  const txt = String(rawRange || '').trim();
  if (!txt) return null;

  const parts = txt.split(/~|–|—|−/).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;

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

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function getDasanCalendarEmbedUrl(hubCache) {
  const raw = String(hubCache?.churchCalendarEmbedUrl || hubCache?.churchCalendarUrl || '').trim();
  if (raw.includes('calendar.google.com/calendar/embed')) {
    return raw;
  }
  if (raw.includes('src=')) {
    const match = raw.match(/src=([^&]+)/);
    if (match && match[1]) {
      return `https://calendar.google.com/calendar/embed?src=${match[1]}&ctz=Asia%2FSeoul`;
    }
  }
  return DASAN_CALENDAR_EMBED_URL;
}

export function getDasanCalendarOpenUrl(hubCache) {
  const raw = String(hubCache?.churchCalendarUrl || '').trim();
  if (raw && /^https?:\/\//i.test(raw)) return raw;
  return DASAN_CALENDAR_PUBLIC_URL;
}

export function getDasanCalendarEventsList(hubCache) {
  const rawEvents = Array.isArray(hubCache?.events) && hubCache.events.length
    ? hubCache.events
    : [
        {
          title: '화요예배 (이금복/박순자/담임목사)',
          start: '2026-12-01T19:30:00+09:00',
          end: '2026-12-01T20:30:00+09:00',
          location: '다산교회 본당',
          description: '매주 화요일 저녁 기도·말씀예배'
        },
        {
          title: '금요예배 (신승빈/장재인/새달기도회)',
          start: '2026-12-04T19:30:00+09:00',
          end: '2026-12-04T20:30:00+09:00',
          location: '다산교회 본당',
          description: '매주 금요일 저녁예배'
        },
        {
          title: '안식일예배 (유상필/정기원/담임목사)',
          start: '2026-12-05T11:00:00+09:00',
          end: '2026-12-05T12:00:00+09:00',
          location: '다산교회 본당',
          description: '매주 토요일 안식일학교 및 대예배'
        },
        {
          title: '27년도 예산안 조율',
          start: '2026-12-05T13:30:00+09:00',
          end: '2026-12-05T15:00:00+09:00',
          location: '3층어린이방',
          description: '담당: 예산위원회\n참석자:담임목사,재무,서기,수석장로,남여수석집사(6명)'
        }
      ];

  return rawEvents.map((ev, idx) => {
    const rawTitle = ev.title || ev.summary || '다산교회 일정';
    const parsed = splitEventTitleAndNote(rawTitle);
    const startDt = ev.start ? new Date(ev.start) : null;
    const endDt = ev.end ? new Date(ev.end) : null;
    const isAllDay = Boolean(ev.allDay) || (typeof ev.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ev.start.trim()));

    let dateBadge = ev.scheduleMeta || '';
    let timeText = '';
    if (!dateBadge && startDt && !isNaN(startDt.getTime())) {
      const m = String(startDt.getMonth() + 1).padStart(2, '0');
      const d = String(startDt.getDate()).padStart(2, '0');
      const wk = ['일', '월', '화', '수', '목', '금', '토'][startDt.getDay()];
      dateBadge = `${m}/${d}(${wk})`;
      if (!isAllDay) {
        const sh = String(startDt.getHours()).padStart(2, '0');
        const sm = String(startDt.getMinutes()).padStart(2, '0');
        if (endDt && !isNaN(endDt.getTime())) {
          const eh = String(endDt.getHours()).padStart(2, '0');
          const em = String(endDt.getMinutes()).padStart(2, '0');
          timeText = `${sh}:${sm}~${eh}:${em}`;
        } else {
          timeText = `${sh}:${sm}`;
        }
      } else {
        timeText = '종일';
      }
    }

    return {
      index: idx,
      rawTitle,
      title: parsed.cleanTitle,
      note: parsed.titleNote,
      dateBadge: dateBadge || '일정',
      timeText,
      location: ev.location || '다산교회',
      description: ev.description || ''
    };
  });
}

export async function openDasanCalendarModal(state, initialEventIndex = null) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  if (state.currentIdToken) {
    try {
      const res = await callApi('getCalendarEvents', { days: 30, calendarId: DASAN_CALENDAR_ID });
      if (res && res.ok && Array.isArray(res.events)) {
        state.hubCache = state.hubCache || {};
        state.hubCache.events = res.events;
      }
    } catch (e) {}
  }

  const events = getDasanCalendarEventsList(state.hubCache);
  const embedUrl = getDasanCalendarEmbedUrl(state.hubCache);
  const openUrl = getDasanCalendarOpenUrl(state.hubCache);

  document.getElementById('modal-icon').textContent = '🗓️';
  document.getElementById('modal-title').textContent = '다산교회캘린더';
  document.getElementById('modal-subtitle').textContent = '다산교회 구글 캘린더 통합 보기 및 일정 안내';

  const selectedEv = typeof initialEventIndex === 'number' && events[initialEventIndex]
    ? events[initialEventIndex]
    : null;

  body.innerHTML = `
    <div class="space-y-3 text-xs">
      <div class="p-3 rounded-xl bg-skyBg dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="font-bold text-sm text-navy dark:text-gold truncate">다산교회캘린더</div>
          <div class="text-[11px] text-gray-500 dark:text-slate-400 truncate mt-0.5">실시간 캘린더 일정 (${events.length}건)</div>
        </div>
        <a href="${escapeHtmlAttr(openUrl)}" target="_blank" rel="noopener noreferrer"
          class="px-2.5 py-1.5 rounded-lg bg-navy dark:bg-gold text-white dark:text-navyDark text-[11px] font-bold shrink-0">
          구글 캘린더 열기 ↗
        </a>
      </div>

      ${selectedEv ? `
        <div class="p-3 rounded-xl border border-gold/50 bg-goldLight/30 dark:bg-slate-800/90 space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-sm text-navy dark:text-gold">${escapeHtmlAttr(selectedEv.title)}</span>
            <span class="text-[11px] font-mono font-bold text-amber-800 dark:text-gold">${escapeHtmlAttr(selectedEv.dateBadge)} ${escapeHtmlAttr(selectedEv.timeText)}</span>
          </div>
          ${selectedEv.note ? `<div class="text-[11px] font-semibold text-gray-700 dark:text-slate-200">담당/구분: ${escapeHtmlAttr(selectedEv.note)}</div>` : ''}
          <div class="text-[11px] text-gray-600 dark:text-slate-300">장소: ${escapeHtmlAttr(selectedEv.location)}</div>
          ${selectedEv.description ? `<div class="text-[11px] leading-relaxed text-gray-600 dark:text-slate-300 whitespace-pre-line">${escapeHtmlAttr(selectedEv.description)}</div>` : ''}
        </div>` : ''}

      <div class="rounded-xl overflow-hidden border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        <iframe src="${escapeHtmlAttr(embedUrl)}" title="다산교회캘린더"
          class="w-full h-[260px] sm:h-[300px] border-0 block" loading="lazy"></iframe>
      </div>

      <div class="space-y-1">
        <div class="font-bold text-[11px] text-gray-500 dark:text-slate-400 px-0.5">등록된 주요 일정</div>
        <div class="divide-y divide-gray-100 dark:divide-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 max-h-48 overflow-y-auto">
          ${events.map(ev => `
            <button type="button" onclick="openScheduleLeaders(${ev.index})"
              class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-skyBg/70 dark:hover:bg-slate-800 transition">
              <div class="min-w-0">
                <div class="font-bold text-navy dark:text-white truncate">${escapeHtmlAttr(ev.title)}</div>
                <div class="text-[10px] text-gray-500 dark:text-slate-400 truncate">${escapeHtmlAttr(ev.location)}${ev.note ? ` · ${escapeHtmlAttr(ev.note)}` : ''}</div>
              </div>
              <span class="text-[10px] font-mono font-bold text-amber-700 dark:text-gold shrink-0">${escapeHtmlAttr(ev.dateBadge)} ${escapeHtmlAttr(ev.timeText)}</span>
            </button>`).join('')}
        </div>
      </div>
    </div>`;

  modal.classList.remove('hidden');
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

export function getWeeklySabbathDutyList(hubCache, refDate = new Date()) {
  const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const diffToSat = 6 - d.getDay();
  const thisSat = new Date(d);
  thisSat.setDate(d.getDate() + diffToSat);
  const sabbathShort = `${thisSat.getMonth() + 1}/${thisSat.getDate()}(안)`;

  const rows = Array.isArray(hubCache?.weeklyDutyRows) ? hubCache.weeklyDutyRows : [];
  const thisWeekRow = rows.find(r => String(r['주차구분'] || '').trim() === '이번주') || rows[0];

  if (thisWeekRow) {
    const satDate = String(thisWeekRow['안식일날짜'] || '').trim();
    const label = satDate ? `${satDate.slice(5)}(안)` : sabbathShort;
    return {
      sabbathLabel: label,
      rawRow: thisWeekRow,
      items: [
        { roleTitle: '안교', assignee: `사회:${thisWeekRow['대예배사회'] || '미정'} / 기도:${thisWeekRow['대표기도'] || '미정'}` },
        { roleTitle: '설교', assignee: `말씀:${thisWeekRow['설교자'] || '미정'}` },
        { roleTitle: '시무', assignee: `시무장로:${thisWeekRow['시무장로'] || '미정'} / 시무집사:${thisWeekRow['시무집사'] || '미정'}` },
        { roleTitle: '식사당번', assignee: thisWeekRow['식사당번'] || '미정' },
        { roleTitle: '설거지당번', assignee: thisWeekRow['설거지담당'] || '미정' },
        { roleTitle: '주차당번', assignee: thisWeekRow['주차담당'] || '미정' }
      ]
    };
  }

  return {
    sabbathLabel: sabbathShort,
    rawRow: null,
    items: [
      { roleTitle: '안교', assignee: '인도:정미순 / 기도:서현미' },
      { roleTitle: '설교', assignee: '특창:서한민 / 눈높이:윤선근' },
      { roleTitle: '시무', assignee: '시무봉사:유상필 / 시무집사:이양순,황명순' },
      { roleTitle: '식사당번', assignee: '구은정,정미순' },
      { roleTitle: '설거지당번', assignee: '강희철,윤선근' }
    ]
  };
}

export async function openScheduleLeadersModal(state, eventIndex = 0) {
  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  if (state.currentIdToken) {
    try {
      const res = await callApi('querySheet', { sheetName: 'Weekly_Duties' });
      if (res && res.ok && Array.isArray(res.rows)) {
        state.hubCache = state.hubCache || {};
        state.hubCache.weeklyDutyRows = res.rows;
      }
    } catch (e) {}
  }

  const events = getDasanCalendarEventsList(state.hubCache);
  const ev = events[eventIndex] || events[0] || {};
  const parsed = splitEventTitleAndNote(ev.rawTitle || ev.title || '');
  const duty = getWeeklySabbathDutyList(state.hubCache);
  const row = duty.rawRow || {};
  const calendarUrl = getDasanCalendarOpenUrl(state.hubCache);

  document.getElementById('modal-icon').textContent = '🗓️';
  document.getElementById('modal-title').textContent = parsed.cleanTitle;
  document.getElementById('modal-subtitle').textContent = ev.location || '예배 순서 및 봉사 담당 안내';

  const rowsInfo = [
    ['일시', `${ev.dateBadge || ''} ${ev.timeText || ''}`.trim() || '-'],
    ['일정 표기 담당/순서', parsed.titleNote || ev.description || '-'],
    ['주차 / 안식일날짜', `${row['주차구분'] || '이번주'} (${row['안식일날짜'] || duty.sabbathLabel})`],
    ['대예배 사회', row['대예배사회'] || '미등록'],
    ['대표 기도', row['대표기도'] || '미등록'],
    ['설교자', row['설교자'] || '미등록'],
    ['시무장로', row['시무장로'] || '미등록'],
    ['시무집사', row['시무집사'] || '미등록'],
    ['식사당번', row['식사당번'] || '미등록'],
    ['설거지당번', row['설거지담당'] || '미등록'],
    ['주차담당', row['주차담당'] || '미등록']
  ];

  body.innerHTML = `
    <div class="space-y-3 text-xs">
      <div class="p-3 rounded-xl bg-skyBg dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="font-bold text-sm text-navy dark:text-gold truncate">${escapeHtmlAttr(parsed.cleanTitle)}</div>
          <div class="text-[11px] text-gray-500 dark:text-slate-400 truncate mt-0.5">${escapeHtmlAttr(ev.location || '다산교회 본당')}</div>
        </div>
        <a href="${escapeHtmlAttr(calendarUrl)}" target="_blank" rel="noopener noreferrer"
          class="px-2.5 py-1.5 rounded-lg bg-navy dark:bg-gold text-white dark:text-navyDark text-[11px] font-bold shrink-0">
          캘린더 열기 ↗
        </a>
      </div>
      <div class="divide-y divide-gray-100 dark:divide-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        ${rowsInfo.map(([k, v]) => `
          <div class="px-3 py-2 flex items-center justify-between gap-2">
            <span class="font-bold text-gray-500 dark:text-slate-400 shrink-0">${escapeHtmlAttr(k)}</span>
            <span class="font-semibold text-navy dark:text-white text-right break-words">${escapeHtmlAttr(v)}</span>
          </div>`).join('')}
      </div>
    </div>`;
  modal.classList.remove('hidden');
}

export async function openWeeklyDutyAdminModal(state, refreshCallback, showToast) {
  const userLv = ROLE_LEVEL[state.currentRole] || 1;
  if (userLv < 3) {
    showToast?.('🔒 봉사담당자 등록·수정은 리더(Lv.3) 이상만 가능합니다.');
    return;
  }

  const modal = document.getElementById('service-modal');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;

  if (state.currentIdToken) {
    try {
      const res = await callApi('querySheet', { sheetName: 'Weekly_Duties' });
      if (res && res.ok && Array.isArray(res.rows)) {
        state.hubCache = state.hubCache || {};
        state.hubCache.weeklyDutyRows = res.rows;
      }
    } catch (e) {}
  }

  const rows = Array.isArray(state.hubCache?.weeklyDutyRows) ? state.hubCache.weeklyDutyRows : [];
  const target = rows.find(r => String(r['주차구분'] || '').trim() === '이번주') || rows[0] || {};

  document.getElementById('modal-icon').textContent = '📋';
  document.getElementById('modal-title').textContent = '금주 봉사담당자 등록·관리';
  document.getElementById('modal-subtitle').textContent = `Weekly_Duties 시트 연동 · 현재 권한 Lv.${userLv} (${state.currentRole})`;

  body.innerHTML = `
    <form id="weekly-duty-admin-form" class="space-y-2.5 text-xs">
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">주차구분</label>
          <select name="주차구분" class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700">
            <option value="이번주" ${String(target['주차구분'] || '이번주') === '이번주' ? 'selected' : ''}>이번주</option>
            <option value="다음주" ${String(target['주차구분'] || '') === '다음주' ? 'selected' : ''}>다음주</option>
          </select>
        </div>
        <div>
          <label class="block font-bold mb-1">안식일날짜</label>
          <input type="date" name="안식일날짜" value="${escapeHtmlAttr(target['안식일날짜'] || '2026-12-05')}" required
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">대예배 사회</label>
          <input name="대예배사회" value="${escapeHtmlAttr(target['대예배사회'] || '')}" placeholder="예: 김OO 장로"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">대표 기도</label>
          <input name="대표기도" value="${escapeHtmlAttr(target['대표기도'] || '')}" placeholder="예: 이OO 집사"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">설교자</label>
          <input name="설교자" value="${escapeHtmlAttr(target['설교자'] || '')}" placeholder="예: 임영운 담임목사"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">시무장로</label>
          <input name="시무장로" value="${escapeHtmlAttr(target['시무장로'] || '')}" placeholder="예: 박OO 장로"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">시무집사</label>
          <input name="시무집사" value="${escapeHtmlAttr(target['시무집사'] || '')}" placeholder="예: 최OO·정OO 집사"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">식사당번</label>
          <input name="식사당번" value="${escapeHtmlAttr(target['식사당번'] || '')}" placeholder="예: 구은정, 정미순"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">설거지담당</label>
          <input name="설거지담당" value="${escapeHtmlAttr(target['설거지담당'] || '')}" placeholder="예: 강희철, 윤선근"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
        <div>
          <label class="block font-bold mb-1">주차담당</label>
          <input name="주차담당" value="${escapeHtmlAttr(target['주차담당'] || '')}" placeholder="예: 서OO·임OO 집사"
            class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
        </div>
      </div>
      <div>
        <label class="block font-bold mb-1">비고</label>
        <input name="비고" value="${escapeHtmlAttr(target['비고'] || '')}" placeholder="특이사항 (선택)"
          class="w-full px-2.5 py-2 rounded-xl border dark:bg-slate-800 dark:border-slate-700" />
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-navy dark:bg-gold text-white dark:text-navyDark font-bold">
        봉사담당자 저장하기
      </button>
    </form>`;

  modal.classList.remove('hidden');

  const form = document.getElementById('weekly-duty-admin-form');
  form?.addEventListener('submit', async e => {
    e.preventDefault();
    const record = Object.fromEntries(new FormData(form).entries());
    const weekKey = String(record['주차구분'] || '이번주').trim();

    if (!state.currentIdToken) {
      state.hubCache = state.hubCache || {};
      const nextRows = Array.isArray(state.hubCache.weeklyDutyRows) ? [...state.hubCache.weeklyDutyRows] : [];
      const idx = nextRows.findIndex(r => String(r['주차구분'] || '').trim() === weekKey);
      if (idx >= 0) nextRows[idx] = { ...nextRows[idx], ...record };
      else nextRows.push(record);
      state.hubCache.weeklyDutyRows = nextRows;
      showToast?.('✅ [미리보기] 봉사담당자 정보가 반영되었습니다.');
      modal.classList.add('hidden');
      refreshCallback?.();
      return;
    }

    const existsInSheet = rows.some(r => String(r['주차구분'] || '').trim() === weekKey);
    const res = existsInSheet
      ? await callApi('updateRow', {
          sheetName: 'Weekly_Duties',
          keyField: '주차구분',
          keyValue: weekKey,
          updates: record
        })
      : await callApi('insertRow', {
          sheetName: 'Weekly_Duties',
          record
        });

    if (res && res.ok) {
      const q = await callApi('querySheet', { sheetName: 'Weekly_Duties' });
      if (q && q.ok && Array.isArray(q.rows)) {
        state.hubCache.weeklyDutyRows = q.rows;
      }
      showToast?.('✅ Weekly_Duties에 저장되었습니다.');
      modal.classList.add('hidden');
      refreshCallback?.();
    } else {
      alert('저장 실패: ' + ((res && res.error) || '권한을 확인해 주세요.'));
    }
  });
}

export async function refreshScheduleInMyTab(state, renderMyTab, showToast) {
  if (state.currentIdToken) {
    try {
      const [calRes, siteRes, dutyRes] = await Promise.allSettled([
        callApi('getCalendarEvents', { days: 14, calendarId: DASAN_CALENDAR_ID }),
        callApi('querySheet', { sheetName: 'Site_Contents' }),
        callApi('querySheet', { sheetName: 'Weekly_Duties' })
      ]);
      state.hubCache = state.hubCache || {};
      if (calRes.status === 'fulfilled' && calRes.value?.ok && Array.isArray(calRes.value.events)) {
        state.hubCache.events = calRes.value.events;
      }
      if (siteRes.status === 'fulfilled' && siteRes.value?.ok && Array.isArray(siteRes.value.rows)) {
        state.hubCache.siteContents = siteRes.value.rows;
      }
      if (dutyRes.status === 'fulfilled' && dutyRes.value?.ok && Array.isArray(dutyRes.value.rows)) {
        state.hubCache.weeklyDutyRows = dutyRes.value.rows;
      }
    } catch (e) {}
  }
  renderMyTab();
  if (showToast) showToast('📅 다산교회캘린더 및 공지·담당표를 갱신했습니다.');
}

export function renderHubThreeItemsView(el, state) {
  const notices = getNoticesPreviewList(state.hubCache).slice(0, 3);
  const calendarEvents = getDasanCalendarEventsList(state.hubCache).slice(0, 4);
  const embedUrl = getDasanCalendarEmbedUrl(state.hubCache);
  const dutyData = getWeeklySabbathDutyList(state.hubCache);
  const canManageDuty = (ROLE_LEVEL[state.currentRole] || 1) >= 3;

  window.__dscHubExpandedNoticeId = window.__dscHubExpandedNoticeId || '';
  window.__dscHubCalendarViewMode = window.__dscHubCalendarViewMode || 'list';

  el.innerHTML = `
    <div class="space-y-2">
      <div class="bg-white dark:bg-slate-900 rounded-xl px-3 py-1.5 shadow-sm border border-gray-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <h2 class="font-bold text-xs sm:text-sm text-navy dark:text-white shrink-0">📌 교회 주요 안내</h2>
          <span class="text-[10px] text-gray-500 dark:text-slate-400 truncate">즐겨찾기메뉴 재클릭 시 복귀</span>
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-xl p-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <button type="button" onclick="focusHub3Section('notice')" class="flex items-center gap-1.5 text-left min-w-0">
            <span class="text-sm">📢</span>
            <span class="font-bold text-xs sm:text-sm text-navy dark:text-gold truncate">공지사항</span>
            <span class="text-[10px] text-gray-500 dark:text-slate-400 truncate">제목 클릭 시 본문 보기</span>
          </button>
          <button type="button" onclick="focusHub3Section('notice')" class="text-[11px] font-bold text-navy dark:text-gold shrink-0">
            전체보기 →
          </button>
        </div>

        <div class="space-y-1">
          ${notices.map(n => {
            const isOpen = window.__dscHubExpandedNoticeId === n.id;
            const bodyText = String(n.body || '')
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/\n/g, '<br>');

            if (isOpen) {
              return `
                <div class="p-2.5 rounded-lg bg-skyBg/80 dark:bg-slate-800 border border-navy/30 dark:border-gold/40 space-y-1.5 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" onclick="toggleHubNoticeDetail('${escapeHtmlAttr(n.id)}')" class="font-bold text-navy dark:text-gold text-left">
                      ${escapeHtmlAttr(n.title)}
                    </button>
                    <button type="button" onclick="closeHubNoticeDetail()"
                      class="px-2 py-0.5 rounded bg-navy dark:bg-gold text-white dark:text-navyDark text-[10px] font-bold shrink-0">
                      닫기
                    </button>
                  </div>
                  <div class="text-[11px] leading-snug text-gray-700 dark:text-slate-200">${bodyText}</div>
                  ${n.linkUrl ? `
                    <div>
                      <a href="${escapeHtmlAttr(n.linkUrl)}" target="_blank" rel="noopener noreferrer"
                        class="text-[11px] font-bold text-navy dark:text-gold underline">
                        링크 열기 →
                      </a>
                    </div>` : ''}
                </div>`;
            }

            return `
              <button type="button" onclick="toggleHubNoticeDetail('${escapeHtmlAttr(n.id)}')"
                class="w-full px-2.5 py-1.5 rounded-lg bg-skyBg/60 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs text-left transition">
                <span class="font-bold text-navy dark:text-white truncate flex-1">${escapeHtmlAttr(n.title)}</span>
                <span class="text-[10px] text-gray-400 shrink-0">${escapeHtmlAttr(n.meta)}</span>
              </button>`;
          }).join('')}
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-xl p-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <button type="button" onclick="openDasanCalendarModal()" class="flex items-center gap-1.5 text-left min-w-0">
            <span class="text-sm">🗓️</span>
            <span class="font-bold text-xs sm:text-sm text-navy dark:text-gold truncate">다산교회캘린더</span>
            <span class="text-[10px] text-gray-500 dark:text-slate-400 truncate">항목 클릭 시 상세·담당자</span>
          </button>
          <div class="flex items-center gap-2 shrink-0">
            <button type="button" onclick="toggleDasanCalendarViewMode()"
              class="text-[11px] font-bold text-navy dark:text-gold">
              ${window.__dscHubCalendarViewMode === 'embed' ? '목록보기' : '달력보기'}
            </button>
            <button type="button" onclick="refreshScheduleInMyTab()" class="text-[11px] font-bold text-navy dark:text-gold">
              ↻ 새로고침
            </button>
          </div>
        </div>

        ${window.__dscHubCalendarViewMode === 'embed' ? `
          <div class="rounded-lg overflow-hidden border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <iframe src="${escapeHtmlAttr(embedUrl)}" title="다산교회캘린더"
              class="w-full h-56 border-0 block" loading="lazy"></iframe>
          </div>` : `
          <div class="space-y-1">
            ${calendarEvents.map(ev => `
              <button type="button" onclick="openScheduleLeaders(${ev.index})"
                class="w-full px-2.5 py-1.5 rounded-lg bg-skyBg/60 hover:bg-skyBg dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-gray-200/70 dark:border-slate-700 flex items-center justify-between gap-2 text-xs text-left transition">
                <span class="font-bold text-navy dark:text-white truncate flex-1">${escapeHtmlAttr(ev.title)}</span>
                <span class="text-[10px] font-mono font-semibold text-amber-700 dark:text-gold shrink-0">${escapeHtmlAttr(ev.dateBadge)} ${escapeHtmlAttr(ev.timeText)}</span>
              </button>`).join('')}
          </div>`}
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-xl p-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-sm">📋</span>
            <span class="font-bold text-xs sm:text-sm text-navy dark:text-gold truncate">금주봉사담당자 : ${escapeHtmlAttr(dutyData.sabbathLabel)}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            ${canManageDuty ? `
              <button type="button" onclick="openWeeklyDutyAdmin()"
                class="px-2 py-0.5 rounded bg-navy dark:bg-gold text-white dark:text-navyDark text-[10px] font-bold">
                + 등록/관리
              </button>` : ''}
            <button type="button" onclick="focusHub3Section('duty')" class="text-[11px] font-bold text-navy dark:text-gold">
              담당표 →
            </button>
          </div>
        </div>
        <div class="space-y-1 text-xs">
          ${dutyData.items.map(item => `
            <div class="px-2.5 py-1 rounded-lg bg-skyBg/60 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 flex items-center gap-2">
              <span class="font-bold text-navy dark:text-gold shrink-0 text-[11px]">${escapeHtmlAttr(item.roleTitle)}</span>
              <span class="text-gray-700 dark:text-slate-200 truncate text-[11px]">${escapeHtmlAttr(item.assignee)}</span>
            </div>`).join('')}
        </div>
      </div>
    </div>`;
}
