// SmallGroupSelectModule.js - SmallGroup_Master 기반 공통 소그룹반 목록·드롭다운 모듈
import { state } from '../core/state.js';
import { callApi } from '../core/api.js';

export const SMALL_GROUP_SHEET_NAME = 'SmallGroup_Master';
export const SMALL_GROUP_CACHE_KEY = 'dsc_small_groups_v1';

export const DEFAULT_SMALL_GROUP_ITEMS = [
  { code: 'GRP-01', name: '겸손반', leader: '김영서', subLeaders: [], place: '1층', active: true },
  { code: 'GRP-02', name: '사랑반', leader: '이금복', subLeaders: [], place: '2층본당', active: true },
  { code: 'GRP-03', name: '순종반', leader: '박찬수', subLeaders: [], place: '4층', active: true },
  { code: 'GRP-04', name: '믿음반', leader: '사광균', subLeaders: [], place: '3층', active: true },
  { code: 'GRP-05', name: '소망반', leader: '서현정', subLeaders: [], place: '3층', active: true },
  { code: 'GRP-06', name: '기쁨반', leader: '장재인', subLeaders: [], place: '2층본당', active: true },
  { code: 'GRP-07', name: '충성반', leader: '정영선', subLeaders: [], place: '4층', active: true },
  { code: 'GRP-08', name: '은혜반', leader: '서현미', subLeaders: ['유상필', '장종의'], place: '4층', active: true },
  { code: 'GRP-09', name: '헌신반', leader: '전용수', subLeaders: [], place: '4층', active: true }
];

let memorySmallGroupItems = [...DEFAULT_SMALL_GROUP_ITEMS];

function escapeText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(str) {
  return escapeText(str).replace(/"/g, '&quot;');
}

function isActiveRow(row) {
  const flag = String(row['사용여부'] ?? row.active ?? 'Y').trim().toUpperCase();
  return !['N', 'NO', 'FALSE', '0', '미사용'].includes(flag);
}

function normalizeSmallGroupRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const seen = new Set();
  const result = [];

  list
    .filter(r => r && typeof r === 'object' && isActiveRow(r))
    .forEach((r, idx) => {
      const name = String(r['반명'] || r['소속반'] || r['소그룹반'] || r.name || '').trim();
      if (!name || seen.has(name)) return;
      seen.add(name);

      const leader = String(
        r['리더'] || r['반장'] || r.leader || ''
      ).trim();
      const sub1 = String(r['부리더1'] || '').trim();
      const sub2 = String(r['부리더2'] || '').trim();
      const subLeaders = Array.isArray(r.subLeaders)
        ? r.subLeaders.map(s => String(s || '').trim()).filter(Boolean)
        : [sub1, sub2].filter(Boolean);

      result.push({
        code: String(r['반코드'] || r.code || `GRP-${String(idx + 1).padStart(2, '0')}`).trim(),
        name,
        leader,
        subLeaders,
        place: String(r['모임장소'] || r['장소'] || r.place || '').trim(),
        active: true
      });
    });

  return result;
}

function readCachedSmallGroups() {
  try {
    const raw = localStorage.getItem(SMALL_GROUP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const normalized = normalizeSmallGroupRows(parsed);
    return normalized.length ? normalized : null;
  } catch (e) {
    return null;
  }
}

function writeCachedSmallGroups(items) {
  try {
    if (Array.isArray(items) && items.length) {
      localStorage.setItem(SMALL_GROUP_CACHE_KEY, JSON.stringify(items));
    }
  } catch (e) {}
}

export async function loadSmallGroupList(forceReload = false) {
  if (!forceReload) {
    const cached = readCachedSmallGroups();
    if (cached && cached.length) {
      memorySmallGroupItems = cached;
      return cached;
    }
  }

  if (!state?.currentIdToken) {
    return memorySmallGroupItems.length ? memorySmallGroupItems : [...DEFAULT_SMALL_GROUP_ITEMS];
  }

  try {
    const res = await callApi('querySheet', { sheetName: SMALL_GROUP_SHEET_NAME });
    const rows = res && res.ok && Array.isArray(res.rows)
      ? res.rows
      : (Array.isArray(res?.data) ? res.data : []);

    if (rows.length) {
      const mapped = normalizeSmallGroupRows(rows);
      if (mapped.length) {
        memorySmallGroupItems = mapped;
        writeCachedSmallGroups(mapped);
        return mapped;
      }
    }
  } catch (err) {
    console.warn('[SmallGroupSelectModule] SmallGroup_Master 조회 폴백:', err);
  }

  const fallbackCached = readCachedSmallGroups();
  if (fallbackCached && fallbackCached.length) {
    memorySmallGroupItems = fallbackCached;
    return fallbackCached;
  }

  return memorySmallGroupItems.length ? memorySmallGroupItems : [...DEFAULT_SMALL_GROUP_ITEMS];
}

export function getSmallGroupListSync(extraGroups = []) {
  const base = memorySmallGroupItems.length
    ? memorySmallGroupItems
    : (readCachedSmallGroups() || DEFAULT_SMALL_GROUP_ITEMS);

  const merged = [...base];
  const existingNames = new Set(merged.map(item => item.name));

  (Array.isArray(extraGroups) ? extraGroups : []).forEach((g, idx) => {
    const name = String(g || '').trim();
    if (name && name !== '-' && !existingNames.has(name)) {
      existingNames.add(name);
      merged.push({
        code: `EXTRA-${idx + 1}`,
        name,
        leader: '',
        subLeaders: [],
        place: '',
        active: true
      });
    }
  });

  return merged;
}

export function renderSmallGroupSelectHtml(options = {}) {
  const {
    id = 'small-group-select',
    name = '',
    selectedValue = '',
    includeAllOption = true,
    allLabel = '전체 반',
    allValue = '',
    extraGroups = [],
    onchange = '',
    required = false,
    className = 'w-full h-[32px] px-2 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs'
  } = options;

  const items = getSmallGroupListSync(extraGroups);
  const selected = String(selectedValue ?? '').trim();

  const optionHtmlList = [];
  if (includeAllOption) {
    optionHtmlList.push(
      `<option value="${escapeAttr(allValue)}" ${selected === allValue ? 'selected' : ''}>${escapeText(allLabel)}</option>`
    );
  }

  items.forEach(item => {
    const isSelected = selected !== '' && selected === item.name;
    optionHtmlList.push(
      `<option value="${escapeAttr(item.name)}" ${isSelected ? 'selected' : ''}>${escapeText(item.name)}</option>`
    );
  });

  const nameAttr = name ? ` name="${escapeAttr(name)}"` : '';
  const changeAttr = onchange ? ` onchange="${escapeAttr(onchange)}"` : '';
  const reqAttr = required ? ' required' : '';

  return `
    <select id="${escapeAttr(id)}"${nameAttr}${changeAttr}${reqAttr} class="${escapeAttr(className)}">
      ${optionHtmlList.join('')}
    </select>
  `;
}