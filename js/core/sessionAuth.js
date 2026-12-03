import { CONFIG, ROLE_LEVEL, normalizeRoleName } from './config.js';
import { state, sanitizeMemberName } from './state.js';
import { callApi, loadSmallGroupMaster } from './api.js';

const SESSION_KEY = 'dsc_portal_session_v4';
const SESSION_MS = 10 * 60 * 1000;
const AUTO_EXTEND_THROTTLE_MS = 5000;

let sessionTimerHandle = null;
let gisInitialized = false;
let lastAutoExtendAt = 0;
let activityListenerBound = false;

function formatRemainMmss(expiresAt) {
  const sec = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

function updateCountdownDom(expiresAt) {
  const c = document.getElementById('session-countdown');
  if (c && expiresAt) {
    c.textContent = formatRemainMmss(expiresAt);
  }
}

export function saveSession(role, profile = null, idToken = '') {
  if (!role || role === '외부인') {
    localStorage.removeItem(SESSION_KEY);
    return;
  }
  const expiresAt = Date.now() + SESSION_MS;
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    role,
    profile,
    idToken,
    expiresAt
  }));
  updateCountdownDom(expiresAt);
}

export function loadSession() {
  try {
    const d = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!d || !d.expiresAt || Date.now() >= d.expiresAt) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return d;
  } catch (e) {
    return null;
  }
}

export function extendSession({ force = false } = {}) {
  const d = loadSession();
  if (!d) return false;

  const now = Date.now();
  if (!force && now - lastAutoExtendAt < AUTO_EXTEND_THROTTLE_MS) {
    return true;
  }

  lastAutoExtendAt = now;
  d.expiresAt = now + SESSION_MS;
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(d));
  } catch (e) {
    return false;
  }
  updateCountdownDom(d.expiresAt);
  return true;
}

export function bindSessionActivityAutoExtend() {
  if (activityListenerBound || typeof document === 'undefined') return;
  activityListenerBound = true;

  document.addEventListener('click', event => {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;

    const actionEl = target.closest('button, [role="button"], a[href], input[type="submit"], input[type="button"]');
    if (!actionEl) return;

    const lv = ROLE_LEVEL[state.currentRole] || 1;
    if (lv < 2) return;

    const currentSession = loadSession();
    if (!currentSession) return;

    extendSession({ force: false });
  }, { capture: true });
}

export function startSessionLoop(onTick, onExpire) {
  if (sessionTimerHandle) clearInterval(sessionTimerHandle);
  const tick = () => {
    const d = loadSession();
    if (!d) {
      clearInterval(sessionTimerHandle);
      onExpire();
      return;
    }
    const sec = Math.max(0, Math.floor((d.expiresAt - Date.now()) / 1000));
    onTick(`${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
    if (sec <= 0) {
      clearInterval(sessionTimerHandle);
      onExpire();
    }
  };
  tick();
  sessionTimerHandle = setInterval(tick, 1000);
}

export function restoreSavedSession({ autoExtend = true } = {}) {
  const saved = loadSession();
  if (saved) {
    state.currentIdToken = saved.idToken || '';
    state.currentUserProfile = saved.profile || null;
    state.currentRole = normalizeRoleName(saved.role || '외부인');
    if (autoExtend && (ROLE_LEVEL[state.currentRole] || 1) >= 2) {
      extendSession({ force: true });
      return loadSession();
    }
  }
  return saved;
}

export function syncSessionUI(onExpire) {
  const box = document.getElementById('session-timer-box');
  const btn = document.getElementById('auth-btn');
  const lv = ROLE_LEVEL[state.currentRole] || 1;
  if (lv >= 2) {
    box?.classList.remove('hidden');
    box?.classList.add('flex');
    if (btn) btn.textContent = '로그아웃';
    startSessionLoop(
      mmss => {
        const c = document.getElementById('session-countdown');
        if (c) c.textContent = mmss;
      },
      () => onExpire(true)
    );
  } else {
    if (sessionTimerHandle) clearInterval(sessionTimerHandle);
    box?.classList.add('hidden');
    box?.classList.remove('flex');
    if (btn) btn.textContent = '로그인';
  }
}

export function renderPersonalizedCardHtml() {
  const userLv = ROLE_LEVEL[state.currentRole] || 1;
  const p = state.currentUserProfile;
  const real = Boolean(state.currentIdToken) && Boolean(p);

  if (userLv < 2) {
    return `
      <div class="bg-white dark:bg-slate-900 rounded-2xl px-3.5 py-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
        <span class="font-bold text-navy dark:text-white">나의 대시보드</span>
        <span class="text-[11px] text-gray-500 dark:text-slate-400">Lv.1 외부인</span>
      </div>`;
  }

  return `
    <div class="bg-white dark:bg-slate-900 rounded-2xl px-3.5 py-2.5 shadow-sm border border-gray-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
      <div class="flex items-center gap-2 min-w-0">
        <span class="font-bold text-navy dark:text-gold shrink-0">Lv.${userLv} ${state.currentRole}</span>
        <span class="truncate text-gray-600 dark:text-slate-300">${real ? sanitizeMemberName(p.name) : '시연 모드'} · ${real ? (p.groupName || '미배정') : '겸손반'}</span>
      </div>
      <span class="font-bold text-emerald-700 dark:text-emerald-400 shrink-0">${real ? `${Number(p.talent || 0)}T` : '120T'}</span>
    </div>`;
}

export function clearSessionState() {
  localStorage.removeItem(SESSION_KEY);
  lastAutoExtendAt = 0;
  state.currentIdToken = '';
  state.currentUserProfile = null;
  state.currentRole = '외부인';
}

export function setPreviewRole(raw) {
  const role = normalizeRoleName(raw);
  state.currentRole = role;
  saveSession(role, state.currentUserProfile, state.currentIdToken);
  return role;
}

export async function completeGoogleCredentialLogin(credential, hooks = {}) {
  state.currentIdToken = credential || '';
  const res = await callApi('getSessionProfile');
  const profile = (res && (res.user || res.data)) || null;
  if (res && res.ok && profile) {
    state.currentUserProfile = profile;
    await loadSmallGroupMaster();
    const role = normalizeRoleName(profile.role || profile.roleCode || '외부인');
    state.currentRole = role;
    saveSession(role, profile, state.currentIdToken);
    hooks.onSuccess?.(profile, role);
    return { ok: true, profile, role };
  }
  clearSessionState();
  hooks.onFail?.((res && res.error) || '로그인에 실패했습니다.');
  return { ok: false, error: (res && res.error) || '로그인에 실패했습니다.' };
}

function ensureGisInitialized(hooks) {
  if (gisInitialized || !CONFIG.GOOGLE_CLIENT_ID || !window.google?.accounts?.id) return gisInitialized;
  window.google.accounts.id.initialize({
    client_id: CONFIG.GOOGLE_CLIENT_ID,
    use_fedcm_for_prompt: false,
    callback: async resp => {
      if (resp && resp.credential) {
        await completeGoogleCredentialLogin(resp.credential, hooks);
      }
    }
  });
  gisInitialized = true;
  return true;
}

export function openGoogleButtonFallbackModal(hooks = {}) {
  const modal = document.getElementById('service-modal');
  document.getElementById('modal-icon').textContent = '🔐';
  document.getElementById('modal-title').textContent = 'Google 계정 로그인';
  document.getElementById('modal-subtitle').textContent = '@dsc.or.kr 계정으로 로그인해 주세요';
  document.getElementById('modal-body').innerHTML = `
    <div class="space-y-4 py-2 text-center">
      <p class="text-xs text-gray-600 dark:text-slate-300">
        브라우저 프롬프트가 표시되지 않았거나 계정이 없는 상태입니다. 아래 버튼을 눌러 Google 로그인을 진행해 주세요.
      </p>
      <div id="gis-fallback-btn-wrap" class="flex justify-center min-h-[44px]"></div>
      <div class="pt-2 border-t border-gray-100 dark:border-slate-800">
        <button type="button" onclick="openDscAccountGuideModal()" class="text-[11px] text-sky-600 dark:text-sky-400 underline">
          @dsc.or.kr 계정 추가 안내 보기
        </button>
      </div>
    </div>`;
  modal.classList.remove('hidden');

  if (ensureGisInitialized(hooks) && window.google?.accounts?.id?.renderButton) {
    const wrap = document.getElementById('gis-fallback-btn-wrap');
    if (wrap) {
      wrap.innerHTML = '';
      window.google.accounts.id.renderButton(wrap, {
        theme: 'outline',
        size: 'large',
        text: 'signin_with',
        shape: 'pill',
        width: 260
      });
    }
  }
}

export function triggerGoogleLoginPrompt(hooks = {}) {
  if (!CONFIG.GOOGLE_CLIENT_ID) {
    hooks.onDemoLogin?.('성도');
    return;
  }
  if (!window.google?.accounts?.id) {
    alert('Google 로그인 스크립트를 아직 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
    return;
  }
  ensureGisInitialized(hooks);
  try {
    window.google.accounts.id.prompt(notification => {
      if (notification && (notification.isNotDisplayed() || notification.isSkippedMoment())) {
        openGoogleButtonFallbackModal(hooks);
      }
    });
  } catch (err) {
    openGoogleButtonFallbackModal(hooks);
  }
}

export function openDscAccountGuideModal() {
  const existing = document.getElementById('dsc-account-guide-modal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'dsc-account-guide-modal';
  modal.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:9999',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:16px',
    'background:rgba(15, 23, 42, 0.58)'
  ].join(';');

  modal.innerHTML = `
    <div style="width:100%;max-width:420px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 20px 45px rgba(0,0,0,0.25);font-family:inherit;">
      <div style="background:#16325c;color:#fff;padding:18px 20px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
        <div>
          <div style="font-size:17px;font-weight:700;margin-bottom:4px;">다산교회(@dsc.or.kr) 계정 안내</div>
          <div style="font-size:12.5px;line-height:1.45;color:#dbeafe;">
            개인 Gmail 대신 <strong>@dsc.or.kr</strong> 계정으로 로그인해야 성도·직분 권한이 정상 반영됩니다.
          </div>
        </div>
        <button
          type="button"
          aria-label="닫기"
          onclick="closeDscAccountGuideModal()"
          style="background:transparent;border:none;color:#fff;font-size:20px;line-height:1;cursor:pointer;padding:2px 6px;"
        >&times;</button>
      </div>

      <div style="padding:18px 20px;color:#1e293b;font-size:13.5px;line-height:1.55;">
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin-bottom:14px;">
          <div style="font-weight:700;margin-bottom:6px;color:#0f172a;">
            1. 스마트폰에 교회 계정 등록 <span style="font-size:11px;background:#e0e7ff;color:#1d4ed8;padding:2px 6px;border-radius:999px;margin-left:4px;">최초 1회</span>
          </div>
          <p style="margin:0;color:#475569;font-size:13px;">
            휴대폰에 <strong>@dsc.or.kr</strong> 계정이 등록되어 있어야 로그인 시 <strong>'외부인'</strong>으로 표시되지 않습니다.
          </p>
        </div>

        <ol style="margin:0 0 16px;padding-left:18px;color:#334155;font-size:13px;">
          <li style="margin-bottom:6px;">
            <strong>Android:</strong> 설정 → 비밀번호 및 계정(또는 계정 추가) → <strong>Google</strong>에서 <code>@dsc.or.kr</code> 계정 로그인
          </li>
          <li style="margin-bottom:6px;">
            <strong>iPhone(iOS):</strong> Safari/Chrome 또는 Gmail 앱에서 <code>@dsc.or.kr</code> Google 계정으로 먼저 로그인
          </li>
          <li>
            포털의 <strong>로그인</strong> 버튼을 누른 뒤 계정 선택 화면에서 <strong>@dsc.or.kr</strong> 계정을 선택
          </li>
        </ol>

        <div style="display:flex;gap:8px;">
          <a
            href="https://accounts.google.com/AddSession?Email=개인계정@dsc.or.kr"
            target="_blank"
            rel="noopener noreferrer"
            style="flex:1;text-align:center;text-decoration:none;background:#1d4ed8;color:#fff;font-weight:700;padding:11px 14px;border-radius:10px;font-size:13.5px;"
          >
            🔑 다산교회(@dsc.or.kr) 계정 추가하기
          </a>
          <button
            type="button"
            onclick="closeDscAccountGuideModal()"
            style="background:#e2e8f0;color:#1e293b;border:none;font-weight:600;padding:11px 14px;border-radius:10px;font-size:13.5px;cursor:pointer;"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  `;

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeDscAccountGuideModal();
  });

  document.body.appendChild(modal);
}

export function closeDscAccountGuideModal() {
  const modal = document.getElementById('dsc-account-guide-modal');
  if (modal) modal.remove();
}