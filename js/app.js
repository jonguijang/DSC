import { state, initTheme, toggleTheme, renderWorshipOptionsHtml } from './core/state.js';
import {
  restoreSavedSession,
  bindSessionActivityAutoExtend,
  openDscAccountGuideModal,
  closeDscAccountGuideModal
} from './core/sessionAuth.js';
import { openAllMenusModal } from './modules/HubAllMenusModule.js';
import {
  filterAttendanceRecords,
  resetAttendanceSearch
} from './modules/AttendanceModule.js';
import {
  smoothVerticalSlider,
  updateCountdown,
  bindVerticalSwipe,
  openNoticesModal,
  openDasanCalendarModal,
  openScheduleLeadersModal,
  openWeeklyDutyAdminModal,
  refreshScheduleInMyTab
} from './modules/HomeHubModule.js';
import {
  loadPortalProgramsMenu,
  closeServiceModal,
  openWorshipReserveForm,
  handleWorshipReserveSubmit,
  handleTalentSubmit,
  handlePrayerSubmit,
  openServiceById,
  openIdPasswordModal,
  handlePublicIdResetSubmit,
  openRoleDemoModal,
  handleAttendanceSubmit
} from './modules/ServiceLauncherModule.js';
import {
  configureBgmPlayer,
  toggleBgmPlayback,
  toggleBgmRepeatMode,
  playNextBgmTrack,
  toggleVideoStageVisibility,
  setVideoStageVisible,
  isVideoStageVisible,
  openBgmManagerPage,
  cycleGalleryMotionMode,
  initBgmTracksFromUnified,
  handleAddBgmTrackSubmit,
  updateBgmTrackOrder,
  selectAndPlayBgmTrack,
  deleteBgmTrack,
  resetDefaultBgmTracks
} from './modules/BgmPlayerModule.js';
import {
  showToast,
  readMainChromeCollapsed,
  applyMainChromeCollapse,
  toggleMainChromeCollapse,
  bindHeaderCollapseButton,
  toggleQuickFavorite,
  setInitialAllTabMode,
  toggleAllMenuExpanded,
  resetToHomeView,
  switchBottomTab,
  setMyTabSubMode,
  focusHub3Section,
  renderMyTab,
  refreshAuthDependentViews,
  handleExtendSession,
  changePreviewRole,
  handleAuthClick,
  triggerInstallShortcut,
  bindInstallPromptListener,
  loadHub
} from './modules/PortalShellModule.js';

import { openQuickApplyListModal } from './modules/QuickApplyListModule.js';

configureBgmPlayer({ showToast });
bindInstallPromptListener();
bindSessionActivityAutoExtend();

Object.assign(window, {
  toggleTheme,
  toggleMainChromeCollapse,
  switchBottomTab,
  toggleAllMenuExpanded,
  resetToHomeView,
  toggleQuickFavorite,
  setMyTabSubMode,
  focusHub3Section,
  toggleDasanCalendarViewMode: () => {
    window.__dscHubCalendarViewMode = window.__dscHubCalendarViewMode === 'embed' ? 'list' : 'embed';
    renderMyTab();
  },  
  openDasanCalendarModal: idx => openDasanCalendarModal(state, idx),
  toggleHubNoticeDetail: id => {
    window.__dscHubExpandedNoticeId = window.__dscHubExpandedNoticeId === id ? '' : id;
    renderMyTab();
  },
  closeHubNoticeDetail: () => {
    window.__dscHubExpandedNoticeId = '';
    renderMyTab();
  },
  openNoticesModal: () => openNoticesModal(state),
  openAllMenusModal: () => openAllMenusModal(state, showToast),
  openScheduleLeaders: idx => openScheduleLeadersModal(state, idx),
  openWeeklyDutyAdmin: () => openWeeklyDutyAdminModal(state, () => {
    if (state.currentTab === 'my') renderMyTab();
  }, showToast),
  refreshScheduleInMyTab: () => refreshScheduleInMyTab(state, renderMyTab, showToast),
  openQuickApplyListModal: () => openQuickApplyListModal(state, showToast),
  toggleBgmPlayback,
  toggleBgmRepeatMode,
  playNextBgmTrack,
  toggleVideoStageVisibility,
  setVideoStageVisible,
  openBgmManagerModal: openBgmManagerPage,
  handleAddBgmTrackSubmit,
  updateBgmTrackOrder,
  selectAndPlayBgmTrack,
  deleteBgmTrack,
  resetDefaultBgmTracks,
  openWorshipReserveForm,
  handleWorshipReserveSubmit: e => handleWorshipReserveSubmit(e, showToast),
  handleTalentSubmit: e => handleTalentSubmit(e, showToast),
  handlePrayerSubmit: e => handlePrayerSubmit(e, showToast),
  openServiceById,
  closeServiceModal,
  openIdPasswordModal,
  handlePublicIdResetSubmit: e => handlePublicIdResetSubmit(e, showToast),
  triggerInstallShortcut,
  openRoleDemoModal,
  changePreviewRole,
  handleAuthClick,
  handleExtendSession,
  handleAttendanceSubmit,
  filterAttendanceRecords,
  resetAttendanceSearch,
  stepGallerySlide: d => {
    if (isVideoStageVisible()) setVideoStageVisible(false);
    smoothVerticalSlider.step(d);
  },
  cycleGalleryMotionMode,
  setGalleryDirection: d => {
    if (isVideoStageVisible() && d !== 0) setVideoStageVisible(false);
    smoothVerticalSlider.setDirection(d);
  },
  syncWorshipTypeByDate: dateStr => {
    const sel = document.getElementById('att-service-select');
    if (sel) sel.innerHTML = renderWorshipOptionsHtml(dateStr);
  },
  openDscAccountGuideModal,
  closeDscAccountGuideModal,
  switchToDscAccount: () => {
    const targetUrl = window.location.href;
    const loginUrl =
      'https://accounts.google.com/ServiceLogin?hd=dsc.or.kr&continue=' +
      encodeURIComponent(targetUrl);
    window.open(loginUrl, '_blank', 'noopener,noreferrer');
  }
});

async function init() {
  initTheme();
  bindHeaderCollapseButton();
  applyMainChromeCollapse(readMainChromeCollapsed());
  await initBgmTracksFromUnified();
  await loadPortalProgramsMenu();
  setInitialAllTabMode();
  smoothVerticalSlider.renderImmediate();
  smoothVerticalSlider.preloadNextItem();
  smoothVerticalSlider.startLoop();
  bindVerticalSwipe();
  restoreSavedSession({ autoExtend: true });
  refreshAuthDependentViews();
  updateCountdown();
  setInterval(updateCountdown, 1000);
  loadHub();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();