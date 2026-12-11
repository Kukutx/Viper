'use strict';
// Saved-profile keys and the shared state of the open chart and of each page's drafts and results.
const profileKey = 'xuanshu-profiles-v2';
// Read existing pre-rename local profiles once; keep the original as a safe fallback.
const legacyProfileKey = 'oriental-astro-profiles-v2';
try {
  if (localStorage.getItem(profileKey) === null) {
    const previous = localStorage.getItem(legacyProfileKey);
    if (previous !== null) {
      const profiles = JSON.parse(previous);
      if (Array.isArray(profiles) && profiles.length <= 20) {
        localStorage.setItem(profileKey, JSON.stringify(profiles));
      }
    }
  }
} catch (_) { /* Storage may be unavailable; leave previous data untouched. */ }
let active = '';  // the open tool; none until start-up opens one (app/init.js)
let current = null;
let consultResult = null;
let consultCursor = null;
let consultRunKey = null;  // the birth input the consultation shown ran on, to offer its pages only for the chart shown
let consultAdvancedOpen = false;
let consultTicket = 0;  // the latest run: a reply to an older one, or to one sent before another chart was cast, is dropped
let consultPending = false;  // a run is out: a redraw meanwhile keeps the button disabled and says so
let consultDraft = {question:'',intent:'auto', useBirth:false, usePartner:false, partnerDate:'', lunarYear:'', candidateDates:'', facts:'', includeReport:false};
let qimenResult = null;
let qimenFingerprint = null;
let qimenInput = null, qimenFocus = null, qimenTicket = 0;  // the moment the chart shown was cast for; the control to focus once it draws; the latest cast
let currentHourUnknown = false;  // the chart was generated with "不知道出生时辰" ticked
let hourCandidates = null;       // {key, rows}: the same birth day cast at each of the twelve double hours
// Qimen is cast for the moment of a question or event, which is usually now, not the birth time.
// zone: set when a date-scan chart is opened here (scan: true) or a chart steps to another hour; basis: the birth's
// time basis kept when stepping from the birth moment; lateZi: the day boundary those charts keep (null follows the
// birth panel), so a scan card opens as the same chart and a step keeps the rule of the chart shown.
let qimenMoment = {mode: 'now', custom: '', zone: '', basis: null, lateZi: null, scan: false, birthKey: null};
let professionalResult = null;
let referenceAuditResult = null;
// The device's clock and time zone: the one source of "today" and "now" for every page.
const pad2 = n => String(n).padStart(2, '0');
const localToday = (date = new Date()) => date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
const localMinute = (date = new Date()) => localToday(date) + 'T' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
// The device reading with its UTC offset, so a repeated daylight-saving hour still names one instant.
function localMoment(date = new Date()) {
  const off = -date.getTimezoneOffset();
  return localMinute(date) + (off < 0 ? '-' : '+') + pad2(Math.floor(Math.abs(off) / 60)) + ':' + pad2(Math.abs(off) % 60);
}
// The device's IANA time zone, or '' where the browser does not say (callers then use the birth form's zone).
const deviceZone = () => {try {return Intl.DateTimeFormat().resolvedOptions().timeZone || '';} catch (_) {return '';}};
let professionalTargetDraft = localToday();
let currentInput = null;
let selectedPalace = '命宫';
// Time layer drawn on the Zi Wei board: natal only, one ten-year major limit, or one lunar year.
let ziweiLayer = {mode: 'natal', decade: null, year: null, date: null};
// Month and day layers come from the engine (斗君 needs the lunar calendar), one date at a time.
// While a new date loads, the previous result keeps the step buttons usable (and focused).
let horoscopeResult = null, horoscopeKey = null, horoscopeError = '', horoscopeResultKey = null;
let calendarResult = null;
let pairResult = null;
let pairZiweiResult = null;
let pairKey = null;  // the request the pair result belongs to
let pairChatBlock = null;  // the text of the last pair draft put into the chat input, so a newer one replaces it
let annualResult = null;
let timeResult = null;
let reportResult = null;
let deepResult = null;
let deepDraft = {focus_palace: '命宫', lunar_year: '', question: ''};
let windowResult = null;
let lunarInverseResult = null;
let qualityResult = null;
let officerResult = null, officerPending = false, officerError = '';
let timelineResult = null;
let decisionResult = null;
let dayunResult = null;
let boundaryResult = null;
let dayunDraft = {periods: 10, direction_override: ''};
let dayunPick = null;  // the decade shown in detail on the luck-pillar page; null: the one today falls in
let dayunKey = null, dayunPending = false, dayunError = '';  // the request the shown periods belong to
let dayunTicket = 0;  // the latest periods request: a reply to one sent before another chart was cast is dropped
let dayunAxisScroll = null;  // {key, left}: where the luck axis was scrolled to, kept while the same decade is shown
// The month pillars opened under a year ({key, year, pillar, months}), the request out for them ({key, year}, compared by
// identity so a reply to an earlier request is dropped) and its failure ({key, year, text}); the days opened under one of
// those months the same way ({key, year, month, jie, pillar, days}, a request {key, year, month}, a failure with its text).
let dayunMonths = null, dayunMonthsLoad = null, dayunMonthsError = null;
let dayunDays = null, dayunDaysLoad = null, dayunDaysError = null;
// The hours opened under one of those days ({key, date, day_pillar, day_boundary, hours}, a request {key, date}, a failure
// with its text), and the day whose card takes the Tab stop in the grid (the arrow keys move it).
let dayunHours = null, dayunHoursLoad = null, dayunHoursError = null, dayunDayCursor = null;
const FLOW_MONTH_LAST_YEAR = 2099;  // the supported range ends here; a later year's months are not offered
const FLOW_HOUR_LAST_DATE = '2099-12-31';  // and the last day whose hours are worked out
let boundaryDraft = {uncertainty_minutes: 60};
let qualityMinutesDraft = 15;
let qualityRun = null;  // the birth and window the shown audit was asked for
let reportDraft = {lunar_year: null, include_time_audit: false, include_deep_evidence:true,
  include_dayun:false, dayun_direction_override:'', birth_boundary_minutes:''};
let windowDraft = {radius: 30, spacing: 10};
let lunarInverseDraft = null;  // filled with this lunar year's first day when the calendar first shows it
let lunarInverseError = '';
let annualDraft = null;  // today's lunar year, until another one is asked for
let officerDraft = {start_date:localToday(),days:30};
let timelineDraft = {start_lunar_year:null,years:10,focus_palace:''};  // null: today's lunar year
let timelineView = 'matrix';  // the palace-by-year grid, or the list by year
// The example comparison shows in the interface language until anything in it is changed.
const DECISION_EXAMPLE = {question:'比较两种实现方案',criteria:[{name:'交付速度',weight:2},{name:'维护成本',weight:3}], options:[{name:'方案 A',ratings:[4,2]},{name:'方案 B',ratings:[3,5]}]};
let decisionDraft = JSON.parse(JSON.stringify(DECISION_EXAMPLE)), decisionExampleShown = JSON.stringify(DECISION_EXAMPLE);
// year: null asks for the civil year current when the comparison runs (a page left open over New Year moves on).
let pairDraft = {birth_datetime: '2001-01-01T12:00', timezone: 'Asia/Shanghai', gender: 'unspecified', year: null};
// The year of the pair's luck and year-pillar view; a newer request makes older replies stale, as on the group page.
// While 比较两人命盘 runs, a year switch only changes the year asked for: the run's reply then fetches that year.
let pairYearTicket = 0, pairYearPending = false, pairYearError = '', pairRunning = false, pairRunError = '';
// A year typed in a year field but not yet entered, by page, so it survives a re-render.
let luckYearTyped = {};
// The button under a pointer that is still down; cleared after its click has run.
let pressedButton = null;
document.addEventListener('pointerdown', e => {pressedButton = e.target instanceof Element ? e.target.closest('button') : null;}, true);
document.addEventListener('pointerup', () => {setTimeout(() => {pressedButton = null;});}, true);
document.addEventListener('pointercancel', () => {pressedButton = null;}, true);
// A typed year that is a valid year, taken (and cleared) by a run that starts before it was entered.
function takeTypedYear(prefix) {
  const typed = luckYearTyped[prefix], value = Number(typed);
  luckYearTyped[prefix] = null;
  return typed != null && typed !== '' && Number.isInteger(value) && value >= 1901 && value <= 2099 ? value : null;
}
const nameMap = {year: '年柱', month: '月柱', day: '日柱', hour: '时柱'};
