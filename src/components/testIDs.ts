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
  splashScreen: 'splash-screen',
  tabBar: 'tab-bar',
  tabBarAddButton: 'tab-bar-add-button',
  tabBarAddMenuScrim: 'tab-bar-add-menu-scrim',
  /** An add menu entry that names no id of its own, by its key. */
  tabBarAddAction: (key: string) => `tab-bar-add-action-${key}`,
  toastMessage: 'toast-message',
  toastDetail: 'toast-detail',
  alertModal: 'alert-modal',
  alertModalBehind: 'alert-modal-behind',
  stateLoading: 'state-loading',
  stateOffline: 'state-offline',
  stateError: 'state-error',
  stateUnavailable: 'state-unavailable',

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
  /** `BaseInput`'s error text, under the input's id. */
  inputError: (inputID: string) => `${inputID}-error`,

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
