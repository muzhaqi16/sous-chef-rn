/**
 * The testIDs shared components render. The app and the e2e page objects both
 * import this file, so a renamed id fails the build instead of a Detox run. It
 * has no imports: Detox's Jest reads it by relative path, outside the aliases.
 */
export const kitTestIDs = {
  headerBackButton: 'header-back-button',
  headerCloseButton: 'header-close-button',
  /** A standard header's title when it opens something. */
  headerTitleButton: 'header-title-button',
  /** Opens the actions a bar has no room for; each keeps its own testID. */
  headerMoreButton: 'header-more-button',
  offlineBanner: 'offline-banner',
  /** The app-wide backdrop's touch layer, under a sheet or an open menu. */
  overlayBackdrop: 'overlay-backdrop',
  spotlightTarget: 'spotlight-target',
  spotlightDim: 'spotlight-dim',
  /** "Not now": this tip only, back later. */
  spotlightNotNowButton: 'spotlight-not-now-button',
  /** "End tour": every step counts as shown. */
  spotlightEndButton: 'spotlight-end-button',
  /** Next, or Got it on a tour's last step. */
  spotlightPrimaryButton: 'spotlight-primary-button',
  spotlightGestureDemo: 'spotlight-gesture-demo',
  /** The hand the gesture demo shows, moving or, with Reduce Motion, still. */
  spotlightGestureHand: 'spotlight-gesture-hand',
  /** The coach mark's window, its overlay (on a gesture step, first the view that
   *  measures where it sits), and the card it points from. */
  spotlightModal: 'spotlight-modal',
  spotlightOverlay: 'spotlight-overlay',
  spotlightCard: 'spotlight-card',
  splashScreen: 'splash-screen',
  tabBar: 'tab-bar',
  tabBarAddButton: 'tab-bar-add-button',
  tabBarAddMenuScrim: 'tab-bar-add-menu-scrim',
  tabBarAddMenu: 'tab-bar-add-menu',
  /** An add menu entry that names no id of its own, by its key. */
  tabBarAddAction: (key: string) => `tab-bar-add-action-${key}`,
  /** The − and + of the amount field `field` names. */
  amountDecrease: (field: string) => `${field}-decrease`,
  amountIncrease: (field: string) => `${field}-increase`,
  /** The slider under the amount field `field` names. */
  partSlider: (field: string) => `${field}-part`,
  /** A mark under the slider `slider` names, by its level. */
  partSliderMark: (slider: string, level: number) => `${slider}-${level}`,
  toastMessage: 'toast-message',
  toastDetail: 'toast-detail',
  alertModal: 'alert-modal',
  alertModalBehind: 'alert-modal-behind',
  stateLoading: 'state-loading',
  stateOffline: 'state-offline',
  stateNeedsAccount: 'state-needs-account',
  stateError: 'state-error',
  stateUnavailable: 'state-unavailable',
  /** `ActionTray`'s scroll view: a picker's rows. */
  actionTrayScroll: 'action-tray-scroll',
  /** `PaginatedHistoryScreen`'s list. */
  historyList: 'history-list',
  /** `ItemList`'s scroll view, its rows or its empty state, and a row's photo. */
  itemList: 'item-list',
  itemListPhoto: 'item-list-photo',
  /** `ItemCardSkeleton`, a row's place while it loads. */
  itemCardSkeleton: 'item-card-skeleton',
  /** A `HeaderActionIcon`'s photo, by its action's testID. */
  actionPhoto: (actionTestID: string) => `${actionTestID}-photo`,
  /** The brand tint a `RowCard` that can light up fades in under its rows. */
  rowCardTint: 'row-card-tint',
  /** The clear scrim a sheet pushed over another lays on the one beneath. */
  hostScrim: 'host-scrim',
  /** `PeopleStepper`'s two controls. */
  peopleFewer: 'people-fewer',
  peopleMore: 'people-more',
  /** `PaginationFooter`'s spinner while the next page loads. */
  paginationLoading: 'pagination-loading',
  /** `ModeTabs`: the scroller its tabs sit in, and the controls after it. */
  modeTabsScroller: 'mode-tabs-scroller',
  modeTabsTrailing: 'mode-tabs-trailing',
  /** `Screen`'s footer, and on a scrolling page the view keeping it above the keyboard. */
  screenFooter: 'screen-footer',
  screenStickyFooter: 'screen-sticky-footer',
  /** A bar's group of actions (`BarActions`), and `Header`'s bar. */
  barActions: 'bar-actions',
  headerBar: 'header-bar',
  /** The Modal every alert shows in, kept mounted while closed. */
  alertWindow: 'alert-window',
  /** `Sheet`: its bar in gorhom's handle slot, the title row in it, its content's scroll. */
  sheetBar: 'sheet-bar',
  sheetTitleRow: 'sheet-title-row',
  sheetScroll: 'sheet-scroll',

  /** A floating tab bar button, by its route name. */
  tab: (routeName: string) =>
    `tab-${routeName.toLowerCase().replace(/\s+/g, '-')}`,
  toast: (type: string) => `toast-${type}`,
  /** The calendar a `DatePickerField` opens, by the field's own testID. */
  datePickerCalendar: (fieldTestID: string) => `${fieldTestID}-calendar`,
  /** A `MonthCalendar`'s paging arrows and title, by the calendar's testID. */
  calendarPrevious: (calendarTestID: string) => `${calendarTestID}.previous`,
  calendarNext: (calendarTestID: string) => `${calendarTestID}.next`,
  calendarTitle: (calendarTestID: string) => `${calendarTestID}.title`,
  /** A month of the calendar's year view, by its `YYYY-MM`. */
  calendarMonth: (calendarTestID: string, month: string) =>
    `${calendarTestID}.month_${month}`,
  pageIndicator: (index: number) => `page-indicator-${index}`,
  alertButton: (index: number) => `alert-button-${index}`,
  /** `SettingRow`'s default ids, by the setting's key. */
  settingButton: (key: string) => `profile-${key}-button`,
  settingSwitch: (key: string) => `profile-${key}-switch`,
  /** The surface a `SettingSwitch` row draws inside its press. */
  settingSwitchSurface: 'setting-switch-surface',
  /** A `SettingsSection`'s rounded card, and the rows it clips. */
  settingsCard: 'settings-card',
  settingsCardRows: 'settings-card-rows',
  /** `BaseInput`'s error text, under the input's id. */
  inputError: (inputID: string) => `${inputID}-error`,
  /** `CollapsingHeroDetail`'s scroll view, by the detail's own testID. */
  detailScroll: (detailTestID: string) => `${detailTestID}-scroll`,

  /** A `SegmentedControl`'s option, by the control's testID and its value. */
  segmentedOption: (controlTestID: string, value: string) =>
    `${controlTestID}-${value}`,
  /** `ChipScrollRow`: one chip, and the trailing action button. */
  filterTab: (prefix: string, tabId: string) => `${prefix}-${tabId}`,
  filterTabAction: (prefix: string) => `${prefix}-action`,
  /** `SwipeableItem`: an action on a row whose prefix already names the row. */
  swipeAction: (rowPrefix: string, actionKey: string) =>
    `${rowPrefix}-${actionKey}`,
  /** `ItemList`: a row by its position. */
  listItem: (prefix: string, index: number) => `${prefix}-${index}`,
  /** `BiometricSetupView`'s two buttons, under the caller's id. */
  biometricEnable: (prefix: string) => `${prefix}-enable`,
  biometricSkip: (prefix: string) => `${prefix}-skip`,
};
