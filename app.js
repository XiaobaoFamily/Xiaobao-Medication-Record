import { foodTotals, displayNumber, kgToLbs, foodDay } from "./health-data.js";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createInsightsUI } from "./insights.js?v=41";

import { createHealthUI, selectHealthEntry } from "./health.js?v=41";

const config = window.APP_CONFIG ?? {};
const configured =
  config.SUPABASE_URL?.startsWith("https://") &&
  !config.SUPABASE_URL.includes("YOUR_") &&
  config.SUPABASE_ANON_KEY &&
  !config.SUPABASE_ANON_KEY.includes("YOUR_");

const $ = (selector) => document.querySelector(selector);
const elements = {
  setup: $("#setup-panel"),
  auth: $("#auth-panel"),
  app: $("#app"),
  signOut: $("#sign-out"),
  loginForm: $("#login-form"),
  password: $("#password"),
  resetPassword: $("#reset-password"),
  authMessage: $("#auth-message"),
  passwordPanel: $("#password-panel"),
  passwordForm: $("#password-form"),
  newPassword: $("#new-password"),
  confirmPassword: $("#confirm-password"),
  passwordMessage: $("#password-message"),
  recordForm: $("#record-form"),
  formMessage: $("#form-message"),
  occurredAt: $("#occurred-at"),
  timeMorning: $("#time-morning"),
  timeEvening: $("#time-evening"),
  timeMinus30: $("#time-minus-30"),
  timePlus30: $("#time-plus-30"),
  medicine: $("#medicine"),
  medicineField: $("#medicine-field"),
  medicineSelect: $("#medicine-select") ?? $("#oral-medicine-select"),
  recordMedicalTitle: $("#record-medical-title"),
  recordMedicalTitleField: $("#record-medical-title-field"),
  recordMedicalTitleLabel: $("#record-medical-title-label"),
  doseField: $("#dose-field"),
  supplementActionField: $("#supplement-action-field"),
  supplementAction: $("#supplement-action"),
  supplementNameField: $("#supplement-name-field"),
  supplementName: $("#supplement-name"),
  doseAmount: $("#dose-amount"),
  doseUnit: $("#dose-unit"),
  frequency: $("#frequency"),
  frequencyField: $("#frequency-field"),
  frequencyDays: $("#frequency-days"),
  frequencyTimes: $("#frequency-times"),
  medicationHistoryHint: $("#medication-history-hint"),
  bowelMovement: $("#bowel-movement"),
  bowelMovementField: $("#bowel-movement-field"),
  urineAmount: $("#urine-amount"),
  urineAmountField: $("#urine-amount-field"),
  note: $("#note"),
  saveButton: $("#save-button"),
  viewSavedRecord: $("#view-saved-record"),
  syncState: $("#sync-state"),
  records: $("#records"),
  empty: $("#empty-state"),
  refresh: $("#refresh"),
  recordFilter: $("#record-filter"),
  pagination: $("#pagination"),
  previousPage: $("#previous-page"),
  nextPage: $("#next-page"),
  pageStatus: $("#page-status"),
  dashboardTab: $("#dashboard-tab"),
  recordTab: $("#record-tab"),
  medicalTab: $("#medical-tab"),
  insightsTab: $("#insights-tab"),
  medicationsViewTab: $("#medications-view-tab"),
  timelineViewTab: $("#timeline-view-tab"),
  medicationsCard: $("#medications-card"),
  medicalTimelineCard: $("#medical-timeline-card"),
  medicationsSyncState: $("#medications-sync-state"),
  medicationsRefresh: $("#medications-refresh"),
  activeMedications: $("#active-medications"),
  activeMedicationsCount: $("#active-medications-count"),
  activeMedicationsEmpty: $("#active-medications-empty"),
  inactiveMedicationsSection: $("#inactive-medications-section"),
  inactiveMedications: $("#inactive-medications"),
  medicationsMessage: $("#medications-message"),
  medicalMessage: $("#medical-message"),
  medicalSyncState: $("#medical-sync-state"),
  medicalTimeline: $("#medical-timeline"),
  medicalEmpty: $("#medical-empty-state"),
  medicalRefresh: $("#medical-refresh"),
  medicalMonthFilter: $("#medical-month-filter"),
  medicalPagination: $("#medical-pagination"),
  medicalPreviousPage: $("#medical-previous-page"),
  medicalNextPage: $("#medical-next-page"),
  medicalPageStatus: $("#medical-page-status"),
  medicalEditDialog: $("#medical-edit-dialog"),
  medicalEditForm: $("#medical-edit-form"),
  medicalEditType: $("#medical-edit-type"),
  medicalEditDate: $("#medical-edit-date"),
  medicalEditTitle: $("#medical-edit-record-title"),
  medicalEditDoseField: $("#medical-edit-dose-field"),
  medicalEditDose: $("#medical-edit-dose"),
  medicalEditFrequencyField: $("#medical-edit-frequency-field"),
  medicalEditFrequencyDays: $("#medical-edit-frequency-days"),
  medicalEditFrequencyTimes: $("#medical-edit-frequency-times"),
  medicalEditNote: $("#medical-edit-note"),
  medicalEditCancel: $("#medical-edit-cancel"),
  medicalEditDismiss: $("#medical-edit-dismiss"),
  medicalEditSave: $("#medical-edit-save"),
  medicalEditMessage: $("#medical-edit-message"),
};

const PAGE_SIZE = 10;
const CHICAGO_TIME_ZONE = "America/Chicago";
const TAB_STORAGE_KEY = "xiaobao-active-tab";
const FLUTICASONE_NAME = "Fluticasone";
const PREDNISOLONE_NAME = "Prednisolone";
const NEW_MEDICINE_VALUE = "__new__";

const typeMeta = {
  breathing: { label: "呼吸", icon: "息", className: "breathing" },
  weight: { label: "体重", icon: "重", className: "weight" },
  food: { label: "食物", icon: "食", className: "food" },
  supplement: { label: "补剂", icon: "补", className: "supplement" },
  inhaled: { label: "吸入药", icon: "吸", className: "inhaled" },
  oral: { label: "口服药", icon: "服", className: "oral" },
  behavior: { label: "小宝行为", icon: "记", className: "behavior" },
  brushing: { label: "刷牙", icon: "牙", className: "brushing" },
  elimination: { label: "排泄", icon: "排", className: "elimination" },
};

const medicalTypeMeta = {
  vaccine: { label: "疫苗", icon: "苗", titleLabel: "疫苗名称", placeholder: "例如：狂犬疫苗" },
  illness: { label: "疾病", icon: "病", titleLabel: "疾病或症状", placeholder: "例如：哮喘" },
  medication_start: { label: "新增用药", icon: "新" },
  medication_change: { label: "用药变化", icon: "药" },
};

const medicationStatusMeta = {
  active: { label: "使用中" },
  finished: { label: "已用完" },
  stopped: { label: "已停药" },
};

const medicationDefaults = {
  inhaled: { medicine: FLUTICASONE_NAME, doseAmount: "110", doseUnit: "mcg", frequency: null },
  oral: { medicine: PREDNISOLONE_NAME, doseAmount: "2.5", doseUnit: "mg", frequency: null },
};
let medicationDefaultsHydrated = false;
let knownMedicines = {
  inhaled: [FLUTICASONE_NAME],
  oral: [PREDNISOLONE_NAME],
};

const allowedUserIds = new Set([
  "f95b14d7-4881-4433-8442-a401831544e6",
  "45d59985-1e2c-424c-841a-18857c9a21a8",
]);

const authLinkType = new URLSearchParams(location.hash.slice(1)).get("type");
let passwordRecovery = authLinkType === "recovery" || authLinkType === "invite";

$("#today-label").textContent = new Intl.DateTimeFormat("zh-CN", {
  month: "long",
  day: "numeric",
  weekday: "long",
}).format(new Date());

function localDateTimeValue(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function occurredAtDate() {
  const selectedDate = new Date(elements.occurredAt.value);
  return Number.isNaN(selectedDate.getTime()) ? new Date() : selectedDate;
}

function updateOccurredAt(date) {
  elements.occurredAt.value = localDateTimeValue(date);
  elements.occurredAt.dispatchEvent(new Event("input", { bubbles: true }));
  elements.occurredAt.dispatchEvent(new Event("change", { bubbles: true }));
}

function setOccurredAtClock(hour) {
  const date = occurredAtDate();
  date.setHours(hour, 0, 0, 0);
  updateOccurredAt(date);
}

function adjustOccurredAtMinutes(minutes) {
  const date = occurredAtDate();
  date.setMinutes(date.getMinutes() + minutes);
  updateOccurredAt(date);
}

function startOfTodayIso() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.toISOString();
}

function show(element, visible) {
  element.classList.toggle("hidden", !visible);
}

function setActiveTab(tab, scrollToTop = true) {
  if (["breathing", "weight", "food"].includes(tab)) {
    $("#trend-kind").value = tab;
    tab = "insights";
  }
  const activeTab = ["dashboard", "record", "medical", "insights"].includes(tab) ? tab : "record";
  document.querySelectorAll("[data-tab-panel]").forEach((panel) => {
    show(panel, panel.dataset.tabPanel === activeTab);
  });

  const dashboardActive = activeTab === "dashboard";
  const recordActive = activeTab === "record";
  const medicalActive = activeTab === "medical";
  elements.dashboardTab.classList.toggle("active", dashboardActive);
  elements.dashboardTab.setAttribute("aria-pressed", String(dashboardActive));
  elements.recordTab.classList.toggle("active", recordActive);
  elements.recordTab.setAttribute("aria-pressed", String(recordActive));
  elements.medicalTab.classList.toggle("active", medicalActive);
  elements.medicalTab.setAttribute("aria-pressed", String(medicalActive));
  elements.insightsTab.classList.toggle("active", activeTab === "insights");
  elements.insightsTab.setAttribute("aria-pressed", String(activeTab === "insights"));

  try {
    localStorage.setItem(TAB_STORAGE_KEY, activeTab);
  } catch {
    // localStorage 不可用时，Tab 仍可在当前页面正常切换。
  }
  if (scrollToTop) window.scrollTo(0, 0);
}

function setMedicalView(view) {
  const activeView = view === "timeline" ? "timeline" : "medications";
  const medicationsActive = activeView === "medications";
  show(elements.medicationsCard, medicationsActive);
  show(elements.medicalTimelineCard, !medicationsActive);
  elements.medicationsViewTab.classList.toggle("active", medicationsActive);
  elements.medicationsViewTab.setAttribute("aria-selected", String(medicationsActive));
  elements.timelineViewTab.classList.toggle("active", !medicationsActive);
  elements.timelineViewTab.setAttribute("aria-selected", String(!medicationsActive));
}

function initialTab() {
  try {
    return localStorage.getItem(TAB_STORAGE_KEY) ?? "record";
  } catch {
    return "record";
  }
}

function setMessage(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
}

function selectedType() {
  return new FormData(elements.recordForm).get("type");
}

function chicagoDateKey(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CHICAGO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function frequencyFor(type, dateKey) {
  if (type !== "inhaled" && type !== "oral") return null;
  if (type === "inhaled") return dateKey <= "2026-07-30" ? "每天2次" : "每天3次";
  return dateKey <= "2026-08-02" ? "每2天1次" : "每3天1次";
}

function validFrequencySchedule(days, times) {
  return Number.isInteger(days) && days >= 1 && Number.isInteger(times) && times >= 1;
}

function parseFrequency(frequency) {
  if (!frequency) return null;
  const dailyMatch = frequency.match(/^每天(\d+)次$/);
  if (dailyMatch) {
    const schedule = { days: 1, times: Number(dailyMatch[1]) };
    return validFrequencySchedule(schedule.days, schedule.times) ? schedule : null;
  }
  if (frequency === "隔天1次") return { days: 2, times: 1 };
  const intervalMatch = frequency.match(/^每(\d+)天(\d+)次$/);
  if (intervalMatch) {
    const schedule = { days: Number(intervalMatch[1]), times: Number(intervalMatch[2]) };
    return validFrequencySchedule(schedule.days, schedule.times) ? schedule : null;
  }
  return null;
}

function formatFrequency(days, times) {
  return days === 1 ? `每天${times}次` : `每${days}天${times}次`;
}

function syncFrequencyValue() {
  const days = Number(elements.frequencyDays.value);
  const times = Number(elements.frequencyTimes.value);
  elements.frequency.value = validFrequencySchedule(days, times)
    ? formatFrequency(days, times)
    : "";
}

function updateFrequencyPreview(preferredFrequency = null) {
  const type = selectedType();
  const dateKey = elements.occurredAt.value.slice(0, 10);
  const selectedFrequency =
    preferredFrequency ?? medicationDefaults[type]?.frequency ?? frequencyFor(type, dateKey);
  const parsed = parseFrequency(selectedFrequency) ?? { days: 1, times: 1 };
  elements.frequencyDays.value = String(parsed.days);
  elements.frequencyTimes.value = String(parsed.times);
  syncFrequencyValue();
}

function medicineNameKey(name) {
  return name?.trim().toLocaleLowerCase("en-US") ?? "";
}

function isPrednisolone(name) {
  return medicineNameKey(name) === medicineNameKey(PREDNISOLONE_NAME);
}

function updateKnownMedicines(rows) {
  const defaults = {
    inhaled: FLUTICASONE_NAME,
    oral: PREDNISOLONE_NAME,
  };
  for (const type of ["inhaled", "oral"]) {
    const names = [defaults[type]];
    const seen = new Set(names.map(medicineNameKey));
    for (const row of rows) {
      if (row.type !== type) continue;
      const name = row.medicine?.trim();
      const key = medicineNameKey(name);
      if (!name || seen.has(key)) continue;
      names.push(name);
      seen.add(key);
    }
    knownMedicines[type] = names;
  }
}

function renderMedicineOptions(type, preferredMedicine = medicationDefaults[type].medicine) {
  const names = [...knownMedicines[type]];
  const preferred = preferredMedicine?.trim();
  if (preferred && !names.some((name) => medicineNameKey(name) === medicineNameKey(preferred))) {
    names.push(preferred);
  }

  const options = names.map((name) => {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = isPrednisolone(name) ? "Prednisolone（泼尼松龙）" : name;
    return option;
  });
  const newOption = document.createElement("option");
  newOption.value = NEW_MEDICINE_VALUE;
  newOption.textContent = type === "inhaled" ? "新增其他吸入药…" : "新增其他口服药…";
  elements.medicineSelect.replaceChildren(...options, newOption);

  const matchedName = names.find(
    (name) => medicineNameKey(name) === medicineNameKey(preferred),
  );
  elements.medicineSelect.value = matchedName ?? NEW_MEDICINE_VALUE;
  elements.medicine.value = matchedName ?? preferred ?? "";
}

function updateMedicineControl(focusNewMedicine = false) {
  const type = selectedType();
  const isMedication = type === "inhaled" || type === "oral";
  const isNewMedicine = isMedication && elements.medicineSelect.value === NEW_MEDICINE_VALUE;
  show(elements.medicineSelect, isMedication);
  show(elements.medicine, isNewMedicine);
  elements.medicine.required = isNewMedicine;

  if (isMedication && !isNewMedicine) {
    elements.medicine.value = elements.medicineSelect.value;
  } else if (isNewMedicine) {
    elements.medicine.placeholder = type === "inhaled" ? "输入新的吸入药名称" : "输入新的口服药名称";
    if (focusNewMedicine) {
      elements.medicine.value = "";
      elements.medicine.focus();
    }
  } else {
    elements.medicine.placeholder = "";
  }
}

function selectedMedicineName() {
  if (elements.medicineSelect.value !== NEW_MEDICINE_VALUE) {
    return elements.medicineSelect.value.trim();
  }
  return elements.medicine.value.trim();
}

function updateMedicationDefaults(rows) {
  updateKnownMedicines(rows);
  for (const type of ["inhaled", "oral"]) {
    const latest = rows
      .filter((row) => row.type === type)
      .sort(
        (left, right) =>
          new Date(right.created_at) - new Date(left.created_at) ||
          new Date(right.occurred_at) - new Date(left.occurred_at),
      )[0];
    if (!latest) continue;
    medicationDefaults[type] = {
      medicine: latest.medicine,
      doseAmount: String(latest.dose_amount),
      doseUnit: latest.dose_unit,
      frequency: latest.frequency,
    };
  }
}

function applyTypeDefaults(type) {
  selectHealthEntry(type);
  const isMedication = type === "inhaled" || type === "oral";
  const isSupplement = type === "supplement";
  show(elements.supplementActionField, isSupplement);
  show(elements.supplementNameField, isSupplement);
  elements.supplementName.required = isSupplement;
  const isElimination = type === "elimination";
  const isMedicalEvent = type === "vaccine" || type === "illness";
  show(elements.medicineField, isMedication);
  show(elements.recordMedicalTitleField, isMedicalEvent);
  show(elements.doseField, isMedication || isSupplement);
  show(elements.frequencyField, isMedication || isSupplement);
  show(elements.medicationHistoryHint, isMedication);
  show(elements.bowelMovementField, isElimination);
  show(elements.urineAmountField, isElimination);
  elements.medicine.required = false;
  elements.recordMedicalTitle.required = isMedicalEvent;
  elements.doseAmount.required = isMedication || isSupplement;
  elements.frequencyDays.required = isMedication || isSupplement;
  elements.frequencyTimes.required = isMedication || isSupplement;
  elements.bowelMovement.required = isElimination;
  elements.urineAmount.required = isElimination;

  if (isMedicalEvent) {
    const meta = medicalTypeMeta[type];
    elements.recordMedicalTitleLabel.textContent = meta.titleLabel;
    elements.recordMedicalTitle.placeholder = meta.placeholder;
  }

  if (isMedication) {
    const defaults = medicationDefaults[type];
    elements.medicine.value = defaults.medicine;
    renderMedicineOptions(type, defaults.medicine);
    elements.doseAmount.value = defaults.doseAmount;
    elements.doseUnit.value = defaults.doseUnit;
    updateFrequencyPreview(defaults.frequency);
    updateMedicineControl();
  } else {
    show(elements.medicineSelect, false);
    show(elements.medicine, false);
    elements.medicine.value = "";
    elements.doseAmount.value = "";
    updateFrequencyPreview();
  }
}

elements.occurredAt.value = localDateTimeValue();
elements.recordForm?.addEventListener("change", (event) => {
  if (event.target.name === "type") applyTypeDefaults(event.target.value);
  if (event.target.name === "occurred_at") {
    updateFrequencyPreview(elements.frequency.value || medicationDefaults[selectedType()]?.frequency);
  }
});
elements.frequencyDays.addEventListener("input", syncFrequencyValue);
elements.frequencyTimes.addEventListener("input", syncFrequencyValue);
elements.medicineSelect.addEventListener("change", () => updateMedicineControl(true));
elements.timeMorning.addEventListener("click", () => setOccurredAtClock(10));
elements.timeEvening.addEventListener("click", () => setOccurredAtClock(22));
elements.timeMinus30.addEventListener("click", () => adjustOccurredAtMinutes(-30));
elements.timePlus30.addEventListener("click", () => adjustOccurredAtMinutes(30));
applyTypeDefaults(selectedType());
setActiveTab(initialTab(), false);
const trendKind = $("#trend-kind");
function showSelectedTrend() {
  show($("#health-panels"), trendKind.value !== "cough");
  document.querySelectorAll("[data-trend-panel]").forEach(panel => {
    show(panel, panel.dataset.trendPanel === trendKind.value);
  });
}
trendKind.addEventListener("change", showSelectedTrend);
showSelectedTrend();
setMedicalView("medications");
const insightsUI = createInsightsUI();
elements.dashboardTab.addEventListener("click", () => setActiveTab("dashboard"));
elements.recordTab.addEventListener("click", () => setActiveTab("record"));
elements.medicalTab.addEventListener("click", () => setActiveTab("medical"));
elements.insightsTab.addEventListener("click", () => setActiveTab("insights"));
elements.medicationsViewTab.addEventListener("click", () => setMedicalView("medications"));
elements.timelineViewTab.addEventListener("click", () => setMedicalView("timeline"));

if (!configured) {
  show(elements.setup, true);
} else {
  const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, detectSessionInUrl: true },
  });
  const healthUI = createHealthUI(supabase, (kind) => {
    document.querySelector(`input[name="type"][value="${kind}"]`).checked = true;
    applyTypeDefaults(kind);
    setActiveTab("record");
  }, () => {
    renderRecordsPage();
    renderTodayCalories();
  });
  let allRecords = [];
  let medications = [];
  let medicalHistory = [];
  let currentPage = 1;
  let medicalCurrentPage = 1;
  let lastSavedDestination = "dashboard";
  let editingMedicalRecord = null;
  let recordsLoadVersion = 0;

  async function renderSession(session) {
    healthUI.setSession(session && allowedUserIds.has(session.user.id) ? session : null);
    renderTodayCalories();
    if (session && !allowedUserIds.has(session.user.id)) {
      recordsLoadVersion++;
      allRecords = [];
      insightsUI.setRows([]);
      await supabase.auth.signOut();
      show(elements.auth, true);
      show(elements.app, false);
      show(elements.signOut, false);
      setMessage(elements.authMessage, "这个账号没有访问权限。", true);
      return;
    }

    const signedIn = Boolean(session);
    if (!signedIn) {
      recordsLoadVersion++;
      allRecords = [];
      insightsUI.setRows([]);
    }
    const settingPassword = signedIn && passwordRecovery;
    show(elements.auth, !signedIn);
    show(elements.passwordPanel, settingPassword);
    show(elements.app, signedIn && !settingPassword);
    show(elements.signOut, signedIn && !settingPassword);
    if (signedIn && !settingPassword) {
      await Promise.all([loadRecords(), loadMedications(), loadMedicalHistory(), healthUI.load()]);
    }
  }

  async function loadCompleteRecords() {
    const rows = [];
    const batchSize = 500;
    for (let offset = 0; ; offset += batchSize) {
      const result = await supabase.from("medication_records")
        .select("*", { count: "exact" })
        .order("occurred_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + batchSize - 1);
      if (result.error) return { data: null, error: result.error };
      rows.push(...(result.data ?? []));
      if ((result.count !== null && result.count !== undefined && offset + (result.data?.length ?? 0) >= result.count) || !result.data?.length) break;
    }
    return { data: rows, error: null };
  }

  async function loadRecords() {
    const version = ++recordsLoadVersion;
    insightsUI.loading();
    elements.syncState.textContent = "同步中…";
    const [recentResult, todayResult, allTimeInhaledResult, allTimeOralResult] = await Promise.all([
      loadCompleteRecords(),
      supabase
        .from("medication_records")
        .select("type")
        .gte("occurred_at", startOfTodayIso()),
      supabase
        .from("medication_records")
        .select("*", { count: "exact", head: true })
        .eq("type", "inhaled"),
      supabase
        .from("medication_records")
        .select("*", { count: "exact", head: true })
        .eq("type", "oral"),
    ]);

    if (version !== recordsLoadVersion) return;
    const error =
      recentResult.error ??
      todayResult.error ??
      allTimeInhaledResult.error ??
      allTimeOralResult.error;
    if (error) {
      insightsUI.error(error.message);
      elements.syncState.textContent = "同步失败";
      setMessage(elements.formMessage, `读取失败：${error.message}`, true);
      return;
    }

    allRecords = recentResult.data ?? [];
    insightsUI.setRows(allRecords);
    updateMedicationDefaults(allRecords);
    if (!medicationDefaultsHydrated) {
      applyTypeDefaults(selectedType());
      medicationDefaultsHydrated = true;
    }
    renderRecordsPage();
    renderTotals(
      todayResult.data ?? [],
      allTimeInhaledResult.count ?? 0,
      allTimeOralResult.count ?? 0,
    );
    renderOralReminder(allRecords);
    renderEliminationSummary(allRecords);
    renderBrushingSummary(allRecords);
    elements.syncState.textContent = "已同步";
  }

  function medicalErrorMessage(action, error) {
    const tableMissing =
      error.code === "42P01" ||
      error.code === "PGRST205" ||
      /medical_history.*does not exist|could not find.*medical_history|is_user_edited.*does not exist|could not find.*is_user_edited|schema cache/i.test(error.message ?? "");
    if (tableMissing) {
      return `${action}失败：请先在 Supabase SQL Editor 运行 supabase/add_medical_history.sql`;
    }
    return `${action}失败：${error.message}`;
  }

  async function loadMedicalHistory() {
    elements.medicalSyncState.textContent = "同步中…";
    const { data, error } = await supabase
      .from("medical_history")
      .select("id, occurred_on, event_type, title, dose, frequency, note, created_at")
      .order("occurred_on", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      elements.medicalSyncState.textContent = "同步失败";
      setMessage(elements.medicalMessage, medicalErrorMessage("读取", error), true);
      medicalHistory = [];
      renderMedicalMonthOptions();
      renderMedicalTimeline();
      return;
    }

    medicalHistory = data ?? [];
    renderMedicalMonthOptions();
    renderMedicalTimeline();
    elements.medicalSyncState.textContent = "已同步";
  }

  function medicationCatalogErrorMessage(action, error) {
    const tableMissing =
      error.code === "42P01" ||
      error.code === "PGRST205" ||
      /medications.*does not exist|could not find.*medications|schema cache/i.test(error.message ?? "");
    if (tableMissing) {
      return `${action}失败：请先在 Supabase SQL Editor 重新运行 supabase/add_medical_history.sql`;
    }
    return `${action}失败：${error.message}`;
  }

  async function updateMedicationStatus(row, nextStatus, select) {
    const previousStatus = row.status;
    select.disabled = true;
    setMessage(elements.medicationsMessage, "正在更新…");
    const { error } = await supabase
      .from("medications")
      .update({ status: nextStatus })
      .eq("id", row.id);

    if (error) {
      select.value = previousStatus;
      select.disabled = false;
      setMessage(
        elements.medicationsMessage,
        medicationCatalogErrorMessage("更新状态", error),
        true,
      );
      return;
    }

    await loadMedications();
    setMessage(
      elements.medicationsMessage,
      `${row.medicine} 已更新为“${medicationStatusMeta[nextStatus].label}”`,
    );
  }

  function renderMedications() {
    elements.activeMedications.replaceChildren();
    elements.inactiveMedications.replaceChildren();
    const activeRows = medications.filter((row) => row.status === "active");
    const inactiveRows = medications.filter((row) => row.status !== "active");

    elements.activeMedicationsCount.textContent = String(activeRows.length);
    show(elements.activeMedicationsEmpty, activeRows.length === 0);
    show(elements.inactiveMedicationsSection, inactiveRows.length > 0);

    for (const row of [...activeRows, ...inactiveRows]) {
      const fragment = $("#medication-status-template").content.cloneNode(true);
      const article = fragment.querySelector("article");
      const kind = fragment.querySelector(".medication-kind");
      const name = fragment.querySelector(".medication-name");
      const plan = fragment.querySelector(".medication-current-plan");
      const dates = fragment.querySelector(".medication-dates");
      const statusSelect = fragment.querySelector(".medication-status-select");
      const schedule = parseFrequency(row.current_frequency);
      const frequency = schedule
        ? formatFrequency(schedule.days, schedule.times)
        : row.current_frequency;

      article.dataset.type = row.type;
      article.dataset.status = row.status;
      kind.textContent = typeMeta[row.type]?.label ?? "药物";
      name.textContent = row.medicine;
      plan.textContent = `当前方案：${row.current_dose_amount} ${row.current_dose_unit} · ${frequency}`;
      dates.textContent = `首次记录 ${formatMedicalDate(row.started_on)} · 最近用药 ${formatEventTime(row.last_recorded_at)}`;
      statusSelect.value = row.status;
      statusSelect.setAttribute("aria-label", `更新 ${row.medicine} 的状态`);
      statusSelect.addEventListener("change", () => {
        updateMedicationStatus(row, statusSelect.value, statusSelect);
      });

      const target = row.status === "active"
        ? elements.activeMedications
        : elements.inactiveMedications;
      target.append(fragment);
    }
  }

  async function loadMedications() {
    elements.medicationsSyncState.textContent = "同步中…";
    const { data, error } = await supabase
      .from("medications")
      .select("id, type, medicine, status, started_on, current_dose_amount, current_dose_unit, current_frequency, last_recorded_at")
      .order("medicine", { ascending: true });

    if (error) {
      elements.medicationsSyncState.textContent = "同步失败";
      medications = [];
      renderMedications();
      setMessage(
        elements.medicationsMessage,
        medicationCatalogErrorMessage("读取用药状态", error),
        true,
      );
      return;
    }

    medications = data ?? [];
    medications.sort((left, right) => {
      const activeDifference = Number(right.status === "active") - Number(left.status === "active");
      return activeDifference || left.medicine.localeCompare(right.medicine, "zh-CN");
    });
    renderMedications();
    elements.medicationsSyncState.textContent = "已同步";
    setMessage(elements.medicationsMessage, "");
  }

  function formatMedicalDate(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Intl.DateTimeFormat("zh-CN", {
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  }

  function medicalMonthKey(row) {
    return row.occurred_on.slice(0, 7);
  }

  function formatMedicalMonth(monthKey) {
    const [year, month] = monthKey.split("-");
    return `${year}年${Number(month)}月`;
  }

  function renderMedicalMonthOptions() {
    const selectedMonth = elements.medicalMonthFilter.value;
    const months = [...new Set(medicalHistory.map(medicalMonthKey))];
    const allOption = document.createElement("option");
    allOption.value = "all";
    allOption.textContent = "全部月份";
    const monthOptions = months.map((monthKey) => {
      const option = document.createElement("option");
      option.value = monthKey;
      option.textContent = formatMedicalMonth(monthKey);
      return option;
    });
    elements.medicalMonthFilter.replaceChildren(allOption, ...monthOptions);
    elements.medicalMonthFilter.value = months.includes(selectedMonth) ? selectedMonth : "all";
  }

  function filteredMedicalHistory() {
    const month = elements.medicalMonthFilter.value;
    return month === "all"
      ? medicalHistory
      : medicalHistory.filter((row) => medicalMonthKey(row) === month);
  }

  function isMedicationHistoryEvent(eventType) {
    return eventType === "medication_start" || eventType === "medication_change";
  }

  function closeMedicalEditor() {
    if (elements.medicalEditDialog.open) elements.medicalEditDialog.close();
    editingMedicalRecord = null;
    setMessage(elements.medicalEditMessage, "");
  }

  function openMedicalEditor(row) {
    editingMedicalRecord = row;
    const meta = medicalTypeMeta[row.event_type] ?? medicalTypeMeta.illness;
    const isMedicationEvent = isMedicationHistoryEvent(row.event_type);
    const schedule = parseFrequency(row.frequency);

    elements.medicalEditType.textContent = meta.label;
    elements.medicalEditDate.value = row.occurred_on;
    elements.medicalEditTitle.value = row.title;
    elements.medicalEditDose.value = row.dose ?? "";
    elements.medicalEditFrequencyDays.value = schedule ? String(schedule.days) : "";
    elements.medicalEditFrequencyTimes.value = schedule ? String(schedule.times) : "";
    elements.medicalEditNote.value = row.note ?? "";
    show(elements.medicalEditDoseField, isMedicationEvent);
    show(elements.medicalEditFrequencyField, isMedicationEvent);
    elements.medicalEditDose.required = row.event_type === "medication_start";
    elements.medicalEditFrequencyDays.required = row.event_type === "medication_start";
    elements.medicalEditFrequencyTimes.required = row.event_type === "medication_start";
    setMessage(elements.medicalEditMessage, "");
    if (!elements.medicalEditDialog.open) elements.medicalEditDialog.showModal();
  }

  function readMedicalEditFrequency() {
    const daysText = elements.medicalEditFrequencyDays.value.trim();
    const timesText = elements.medicalEditFrequencyTimes.value.trim();
    if (!daysText && !timesText) return { value: null, error: null };
    if (!daysText || !timesText) {
      return { value: null, error: "如需保留频率，请同时填写天数和次数。" };
    }

    const days = Number(daysText);
    const times = Number(timesText);
    if (!validFrequencySchedule(days, times)) {
      return { value: null, error: "频率的天数和次数必须是大于 0 的整数。" };
    }
    return { value: formatFrequency(days, times), error: null };
  }

  function renderMedicalTimeline() {
    elements.medicalTimeline.replaceChildren();
    const visibleHistory = filteredMedicalHistory();
    const totalPages = Math.max(1, Math.ceil(visibleHistory.length / PAGE_SIZE));
    medicalCurrentPage = Math.min(medicalCurrentPage, totalPages);
    const start = (medicalCurrentPage - 1) * PAGE_SIZE;
    const pageRows = visibleHistory.slice(start, start + PAGE_SIZE);
    const showMonthDividers = elements.medicalMonthFilter.value === "all";
    let previousMonth = null;

    elements.medicalEmpty.textContent =
      elements.medicalMonthFilter.value === "all"
        ? "还没有医疗记录。"
        : "这个月份还没有医疗记录。";
    show(elements.medicalEmpty, pageRows.length === 0);

    for (const row of pageRows) {
      const monthKey = medicalMonthKey(row);
      if (showMonthDividers && monthKey !== previousMonth) {
        const divider = document.createElement("div");
        divider.className = "timeline-month-divider";
        const label = document.createElement("span");
        label.textContent = formatMedicalMonth(monthKey);
        divider.append(label);
        elements.medicalTimeline.append(divider);
        previousMonth = monthKey;
      }

      const fragment = $("#medical-timeline-template").content.cloneNode(true);
      const meta = medicalTypeMeta[row.event_type] ?? medicalTypeMeta.illness;
      const article = fragment.querySelector("article");
      const marker = fragment.querySelector(".timeline-marker");
      const type = fragment.querySelector(".timeline-type");
      const time = fragment.querySelector("time");
      const title = fragment.querySelector(".timeline-title");
      const details = fragment.querySelector(".timeline-details");
      const note = fragment.querySelector(".timeline-note");
      const editButton = fragment.querySelector(".timeline-edit");
      const deleteButton = fragment.querySelector(".timeline-delete");

      article.dataset.eventType = row.event_type;
      marker.textContent = meta.icon;
      type.textContent = meta.label;
      time.dateTime = row.occurred_on;
      time.textContent = formatMedicalDate(row.occurred_on);
      title.textContent = row.title;

      const detailParts = [];
      if (row.dose) detailParts.push(`新剂量：${row.dose}`);
      if (row.frequency) {
        const schedule = parseFrequency(row.frequency);
        const frequency = schedule
          ? formatFrequency(schedule.days, schedule.times)
          : row.frequency;
        detailParts.push(`新频率：${frequency}`);
      }
      details.textContent = detailParts.join(" · ");
      show(details, detailParts.length > 0);
      note.textContent = row.note ?? "";
      show(note, Boolean(row.note));

      editButton.addEventListener("click", () => openMedicalEditor(row));

      deleteButton.addEventListener("click", async () => {
        if (!window.confirm(`确定删除“${row.title}”吗？删除后无法恢复。`)) return;
        deleteButton.disabled = true;
        const { error } = await supabase.from("medical_history").delete().eq("id", row.id);
        if (error) {
          setMessage(elements.medicalMessage, medicalErrorMessage("删除", error), true);
          deleteButton.disabled = false;
          return;
        }
        await loadMedicalHistory();
        setMessage(elements.medicalMessage, "已删除");
      });

      elements.medicalTimeline.append(fragment);
    }

    show(elements.medicalPagination, visibleHistory.length > PAGE_SIZE);
    elements.medicalPageStatus.textContent = `第 ${medicalCurrentPage} / ${totalPages} 页`;
    elements.medicalPreviousPage.disabled = medicalCurrentPage === 1;
    elements.medicalNextPage.disabled = medicalCurrentPage === totalPages;
  }

  function renderTotals(rows, allTimeInhaled, allTimeOral) {
    const counts = rows.reduce((result, row) => {
      result[row.type] = (result[row.type] ?? 0) + 1;
      return result;
    }, { inhaled: 0, oral: 0, behavior: 0, brushing: 0, elimination: 0 });
    $("#medicine-total").textContent = counts.inhaled + counts.oral;
    $("#inhaled-total").textContent = counts.inhaled;
    $("#oral-total").textContent = counts.oral;
    $("#behavior-total").textContent = counts.behavior;
    $("#all-time-inhaled-total").textContent = allTimeInhaled;
    $("#all-time-oral-total").textContent = allTimeOral;
  }

  function addCalendarDays(dateKey, days) {
    const [year, month, day] = dateKey.split("-").map(Number);
    const result = new Date(Date.UTC(year, month - 1, day + days));
    return result.toISOString().slice(0, 10);
  }

  function formatDateKey(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" }).format(
      new Date(Date.UTC(year, month - 1, day, 12)),
    );
  }

  function renderOralReminder(rows) {
    const card = $("#oral-reminder-card");
    const title = $("#oral-reminder");
    const detail = $("#oral-reminder-detail");
    const prednisoloneRows = rows.filter(
      (row) => row.type === "oral" && isPrednisolone(row.medicine),
    );
    const latestOral = prednisoloneRows[0];

    if (!latestOral) {
      card.dataset.status = "neutral";
      title.textContent = "暂无泼尼松龙计划";
      detail.textContent = "记录一次泼尼松龙后，这里会自动计算提醒";
      return;
    }

    const todayKey = chicagoDateKey(new Date());
    const lastDoseKey = chicagoDateKey(new Date(latestOral.occurred_at));
    const frequency = latestOral.frequency ?? frequencyFor("oral", lastDoseKey);
    const schedule = parseFrequency(frequency);
    const normalizedFrequency = schedule
      ? formatFrequency(schedule.days, schedule.times)
      : frequency;
    const todayOralCount = prednisoloneRows.filter(
      (row) => chicagoDateKey(new Date(row.occurred_at)) === todayKey,
    ).length;

    if (lastDoseKey === todayKey) {
      if (schedule && todayOralCount < schedule.times) {
        card.dataset.status = "due";
        title.textContent = `今天还需服用泼尼松龙 ${schedule.times - todayOralCount} 次`;
        detail.textContent = `当前频率：${normalizedFrequency} · 已完成 ${todayOralCount}/${schedule.times} 次`;
      } else {
        card.dataset.status = "complete";
        title.textContent = "今日泼尼松龙已完成";
        detail.textContent = `当前频率：${normalizedFrequency}`;
      }
      return;
    }

    if (!schedule) {
      card.dataset.status = "neutral";
      title.textContent = "请确认今日泼尼松龙安排";
      detail.textContent = `当前频率：${frequency}`;
      return;
    }

    const nextDoseKey = addCalendarDays(lastDoseKey, schedule.days);
    if (todayKey >= nextDoseKey) {
      card.dataset.status = "due";
      title.textContent = schedule.times === 1
        ? "今天需要服用泼尼松龙"
        : `今天需要服用泼尼松龙 ${schedule.times} 次`;
      detail.textContent = `当前频率：${normalizedFrequency} · 上次 ${formatDateKey(lastDoseKey)}`;
    } else {
      card.dataset.status = "upcoming";
      title.textContent = "今天不需要泼尼松龙";
      detail.textContent = `当前频率：${normalizedFrequency} · 下次预计 ${formatDateKey(nextDoseKey)}`;
    }
  }

  function formatEventTime(occurredAt) {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: CHICAGO_TIME_ZONE,
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(occurredAt));
  }

  function renderEliminationSummary(rows) {
    const lastBowelMovement = rows.find(
      (row) => row.type === "elimination" && row.bowel_movement === true,
    );
    const lastUrination = rows.find(
      (row) => row.type === "elimination" && Number(row.urine_amount) > 0,
    );

    if (lastBowelMovement) {
      $("#last-bowel-movement").textContent = formatEventTime(lastBowelMovement.occurred_at);
      $("#last-bowel-detail").textContent = "最近一次有大便";
    } else {
      $("#last-bowel-movement").textContent = "暂无记录";
      $("#last-bowel-detail").textContent = "还没有记录过大便";
    }

    if (lastUrination) {
      $("#last-urine-amount").textContent = `${lastUrination.urine_amount} 团`;
      $("#last-urine-detail").textContent = formatEventTime(lastUrination.occurred_at);
    } else {
      $("#last-urine-amount").textContent = "暂无记录";
      $("#last-urine-detail").textContent = "还没有记录过小便";
    }
  }

  function calendarDaysBetween(startKey, endKey) {
    const toUtcTime = (dateKey) => {
      const [year, month, day] = dateKey.split("-").map(Number);
      return Date.UTC(year, month - 1, day);
    };
    return Math.floor((toUtcTime(endKey) - toUtcTime(startKey)) / 86_400_000);
  }

  function renderBrushingSummary(rows) {
    const card = $("#brushing-summary-card");
    const lastBrushing = rows.find((row) => row.type === "brushing");
    const todayKey = chicagoDateKey(new Date());
    const thirtyDayStartKey = addCalendarDays(todayKey, -29);
    const brushingCount = rows.filter((row) => {
      if (row.type !== "brushing") return false;
      const dateKey = chicagoDateKey(new Date(row.occurred_at));
      return dateKey >= thirtyDayStartKey && dateKey <= todayKey;
    }).length;

    $("#brushing-30-day-total").textContent = `近 30 天共 ${brushingCount} 次`;
    if (!lastBrushing) {
      card.dataset.status = "neutral";
      $("#last-brushing-time").textContent = "暂无记录";
      return;
    }

    const lastBrushingKey = chicagoDateKey(new Date(lastBrushing.occurred_at));
    const daysSinceBrushing = Math.max(0, calendarDaysBetween(lastBrushingKey, todayKey));
    $("#last-brushing-time").textContent = formatEventTime(lastBrushing.occurred_at);

    if (daysSinceBrushing <= 2) {
      card.dataset.status = "recent";
    } else if (daysSinceBrushing <= 4) {
      card.dataset.status = "warning";
    } else {
      card.dataset.status = "overdue";
    }
  }

  function dailyOccurrenceNumbers(rows) {
    const counts = new Map();
    const occurrenceById = new Map();
    const chronologicalRows = [...rows].sort(
      (left, right) => new Date(left.occurred_at) - new Date(right.occurred_at),
    );

    for (const row of chronologicalRows) {
      const dateKey = chicagoDateKey(new Date(row.occurred_at));
      const groupKey = `${dateKey}:${row.type}`;
      const occurrence = (counts.get(groupKey) ?? 0) + 1;
      counts.set(groupKey, occurrence);
      occurrenceById.set(row.id, occurrence);
    }
    return occurrenceById;
  }

  function renderTodayCalories() {
    const total = $("#today-calories");
    const card = total.closest(".calorie-metric");
    const loaded = healthUI.hasLoaded();
    show($("#today-calories-status"), !loaded);
    if (!loaded) {
      total.textContent = "0";
      delete card.dataset.status;
      return;
    }
    const today = foodDay();
    const foods = healthUI.getRows()
      .filter(row => row.kind === "food" && foodDay(row.occurred_at) === today)
      .flatMap(row => row.foods);
    const calories = foods.length ? foodTotals(foods).calories : 0;
    const displayed = displayNumber(calories);
    total.textContent = displayed;
    const amount = Number(displayed);
    card.dataset.status = amount >= 220 ? "high" : amount >= 200 ? "medium" : "low";
  }

  elements.dashboardTab.addEventListener("click", renderTodayCalories);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) renderTodayCalories();
  });

  function filteredRecords() {
    const type = elements.recordFilter.value;
    const healthRecords = healthUI.getRows().map(row => ({ ...row, type: row.kind }));
    return [...allRecords, ...healthRecords]
      .filter(row => type === "all" || row.type === type)
      .sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at) || b.id.localeCompare(a.id));
  }

  function renderRecordsPage() {
    const visibleRecords = filteredRecords();
    const totalPages = Math.max(1, Math.ceil(visibleRecords.length / PAGE_SIZE));
    currentPage = Math.min(currentPage, totalPages);
    const start = (currentPage - 1) * PAGE_SIZE;
    const pageRows = visibleRecords.slice(start, start + PAGE_SIZE);
    elements.empty.textContent =
      elements.recordFilter.value === "all"
        ? "还没有记录。保存第一条事件后，它会出现在这里。"
        : "这个类型还没有记录。";
    renderRecords(pageRows, dailyOccurrenceNumbers(allRecords));

    show(elements.pagination, visibleRecords.length > PAGE_SIZE);
    elements.pageStatus.textContent = `第 ${currentPage} / ${totalPages} 页`;
    elements.previousPage.disabled = currentPage === 1;
    elements.nextPage.disabled = currentPage === totalPages;
  }

  function renderRecords(rows, occurrenceById) {
    elements.records.replaceChildren();
    show(elements.empty, rows.length === 0);

    for (const row of rows) {
      const fragment = $("#record-template").content.cloneNode(true);
      const meta = typeMeta[row.type];
      const article = fragment.querySelector("article");
      const icon = fragment.querySelector(".record-icon");
      const title = fragment.querySelector(".record-title");
      const time = fragment.querySelector("time");
      const dose = fragment.querySelector(".record-dose");
      const note = fragment.querySelector(".record-note");
      const deleteButton = fragment.querySelector(".delete-button");

      article.dataset.type = meta.className;
      icon.textContent = meta.icon;
      title.textContent = row.type === "inhaled" || row.type === "oral"
        ? `${meta.label} · ${row.medicine}`
        : meta.label;
      const eventDate = new Date(row.occurred_at);
      time.dateTime = row.occurred_at;
      time.textContent = new Intl.DateTimeFormat("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(eventDate);

      const occurrence = occurrenceById.get(row.id);
      if (row.type === "breathing") {
        dose.textContent = `${displayNumber(Number(row.value))} 次／分钟`;
      } else if (row.type === "weight") {
        dose.textContent = `${displayNumber(Number(row.value))} kg / ${displayNumber(kgToLbs(row.value))} lbs`;
      } else if (row.type === "food") {
        dose.textContent = `${displayNumber(foodTotals(row.foods).calories)} 卡 · ${row.foods.map(food => `${food.name} ${displayNumber(food.quantity)} ${food.unit}`).join("、")}`;
      } else if (row.type === "supplement") {
        title.textContent = `补剂 · ${row.medicine || "未记录名称"} · ${row.supplement_action === "start" ? "开始" : "结束"}`;
        dose.textContent = `剂量：${row.dose_amount} ${row.dose_unit} · 频率：${row.frequency || "未记录"}`;
      } else if (row.type === "behavior") {
        dose.textContent = `当天第 ${occurrence} 条行为记录`;
      } else if (row.type === "brushing") {
        dose.textContent = `当天第 ${occurrence} 次刷牙`;
      } else if (row.type === "elimination") {
        const bowelText = row.bowel_movement ? "有" : "没有";
        dose.textContent = `当天第 ${occurrence} 次 · 大便：${bowelText} · 小便：${row.urine_amount} 团`;
      } else {
        const dateKey = chicagoDateKey(eventDate);
        const storedFrequency = row.frequency ?? frequencyFor(row.type, dateKey);
        const schedule = parseFrequency(storedFrequency);
        const frequency = schedule
          ? formatFrequency(schedule.days, schedule.times)
          : storedFrequency;
        dose.textContent = `当天第 ${occurrence} 次 · 频率：${frequency}`;
      }
      note.textContent = row.note ?? "";
      show(note, Boolean(row.note));

      deleteButton.addEventListener("click", async () => {
        if (!window.confirm("确定删除这条记录吗？")) return;
        deleteButton.disabled = true;
        const status = $("#dashboard-message");
        setMessage(status, "");
        try {
          if (row.kind) {
            await healthUI.deleteHealthRecord(row);
          } else {
            const { error } = await supabase.from("medication_records").delete().eq("id", row.id);
            if (error) throw error;
            await loadRecords();
          }
        } catch (error) {
          setMessage(status, `删除失败：${error.message}`, true);
        } finally {
          deleteButton.disabled = false;
        }
      });

      elements.records.append(fragment);
    }
  }

  elements.loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(elements.loginForm);
    const email = formData.get("email");
    const password = formData.get("password");
    setMessage(elements.authMessage, "正在登录…");
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    setMessage(
      elements.authMessage,
      error ? "登录失败，请检查邮箱和密码。" : "登录成功。",
      Boolean(error),
    );
  });

  elements.resetPassword.addEventListener("click", async () => {
    const email = $("#email").value.trim();
    if (!email || !$("#email").checkValidity()) {
      setMessage(elements.authMessage, "请先填写正确的邮箱地址。", true);
      $("#email").focus();
      return;
    }

    elements.resetPassword.disabled = true;
    setMessage(elements.authMessage, "正在发送密码设置邮件…");
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}${location.pathname}`,
    });
    elements.resetPassword.disabled = false;
    setMessage(
      elements.authMessage,
      error ? `发送失败：${error.message}` : "密码设置邮件已发送，请检查邮箱。",
      Boolean(error),
    );
  });

  elements.passwordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (elements.newPassword.value !== elements.confirmPassword.value) {
      setMessage(elements.passwordMessage, "两次输入的密码不一致。", true);
      return;
    }

    setMessage(elements.passwordMessage, "正在保存…");
    const { error } = await supabase.auth.updateUser({ password: elements.newPassword.value });
    if (error) {
      setMessage(elements.passwordMessage, `保存失败：${error.message}`, true);
      return;
    }

    passwordRecovery = false;
    history.replaceState({}, document.title, `${location.pathname}${location.search}`);
    elements.passwordForm.reset();
    const { data } = await supabase.auth.getSession();
    await renderSession(data.session);
    setMessage(elements.formMessage, "密码已设置。以后可以直接使用邮箱和密码登录。");
  });

  elements.recordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const type = selectedType();
    if (["breathing", "weight", "food"].includes(type)) return;
    const isMedication = type === "inhaled" || type === "oral";
    const isElimination = type === "elimination";
    const isMedicalEvent = type === "vaccine" || type === "illness";
    if (isMedication || type === "supplement") syncFrequencyValue();
    const medicine = type === "supplement"
      ? elements.supplementName.value.trim()
      : isMedication ? selectedMedicineName() : null;
    if ((isMedication || type === "supplement") && !medicine) {
      setMessage(elements.formMessage, type === "supplement" ? "请输入补剂名称。" : "请输入药物名称。", true);
      (type === "supplement" ? elements.supplementName : elements.medicine).focus();
      return;
    }

    elements.saveButton.disabled = true;
    elements.saveButton.textContent = "保存中…";
    show(elements.viewSavedRecord, false);
    setMessage(elements.formMessage, "");

    const occurredAt = new Date(elements.occurredAt.value);
    const note = elements.note.value.trim() || null;
    const payload = isMedicalEvent
      ? {
          occurred_on: chicagoDateKey(occurredAt),
          event_type: type,
          title: elements.recordMedicalTitle.value.trim(),
          dose: null,
          frequency: null,
          note,
        }
      : {
          occurred_at: occurredAt.toISOString(),
          type,
          medicine,
          dose_amount: isMedication || type === "supplement" ? Number(elements.doseAmount.value) : null,
          dose_unit: isMedication || type === "supplement" ? elements.doseUnit.value : null,
          frequency: isMedication || type === "supplement" ? elements.frequency.value : null,
          bowel_movement: isElimination ? elements.bowelMovement.value === "true" : null,
          urine_amount: isElimination ? Number(elements.urineAmount.value) : null,
          note,
        };
    if (type === "supplement") payload.supplement_action = elements.supplementAction.value;
    const { error } = isMedicalEvent
      ? await supabase.from("medical_history").insert(payload)
      : await supabase.from("medication_records").insert(payload);

    elements.saveButton.disabled = false;
    elements.saveButton.textContent = "保存记录";
    if (error) {
      const message = isMedicalEvent
        ? medicalErrorMessage("保存", error)
        : `保存失败：${error.message}`;
      setMessage(elements.formMessage, message, true);
      return;
    }

    elements.note.value = "";
    elements.recordMedicalTitle.value = "";
    elements.bowelMovement.value = "false";
    elements.urineAmount.value = "1";
    elements.occurredAt.value = localDateTimeValue();
    if (isMedication) {
      medicationDefaults[type] = {
        medicine: payload.medicine,
        doseAmount: String(payload.dose_amount),
        doseUnit: payload.dose_unit,
        frequency: payload.frequency,
      };
      if (!knownMedicines[type].some(
        (name) => medicineNameKey(name) === medicineNameKey(payload.medicine),
      )) {
        knownMedicines[type].push(payload.medicine);
      }
    }
    applyTypeDefaults(type);
    setMessage(
      elements.formMessage,
      isMedicalEvent
        ? "已保存到医疗时间轴"
        : isMedication
          ? "已保存，系统已检查并同步用药变化"
          : "已保存",
    );
    currentPage = 1;
    if (isMedication || isMedicalEvent) {
      elements.medicalMonthFilter.value = "all";
      medicalCurrentPage = 1;
      if (isMedicalEvent) {
        await loadMedicalHistory();
      } else {
        await Promise.all([loadRecords(), loadMedications(), loadMedicalHistory()]);
      }
    } else {
      await loadRecords();
    }
    lastSavedDestination = isMedicalEvent ? "medical" : "dashboard";
    elements.viewSavedRecord.textContent = isMedicalEvent
      ? "查看医疗时间轴"
      : "查看刚保存的记录";
    show(elements.viewSavedRecord, true);
  });

  elements.medicalEditForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editingMedicalRecord) return;

    const isMedicationEvent = isMedicationHistoryEvent(editingMedicalRecord.event_type);
    const dose = isMedicationEvent ? elements.medicalEditDose.value.trim() || null : null;
    const frequencyResult = isMedicationEvent
      ? readMedicalEditFrequency()
      : { value: null, error: null };
    if (frequencyResult.error) {
      setMessage(elements.medicalEditMessage, frequencyResult.error, true);
      return;
    }
    if (
      editingMedicalRecord.event_type === "medication_start" &&
      (!dose || !frequencyResult.value)
    ) {
      setMessage(elements.medicalEditMessage, "新增用药需要保留剂量和频率。", true);
      return;
    }
    if (
      editingMedicalRecord.event_type === "medication_change" &&
      !dose &&
      !frequencyResult.value
    ) {
      setMessage(elements.medicalEditMessage, "用药变化至少需要剂量或频率。", true);
      return;
    }

    elements.medicalEditSave.disabled = true;
    elements.medicalEditSave.textContent = "保存中…";
    setMessage(elements.medicalEditMessage, "");
    const { error } = await supabase
      .from("medical_history")
      .update({
        occurred_on: elements.medicalEditDate.value,
        title: elements.medicalEditTitle.value.trim(),
        dose,
        frequency: frequencyResult.value,
        note: elements.medicalEditNote.value.trim() || null,
        is_user_edited: true,
      })
      .eq("id", editingMedicalRecord.id);
    elements.medicalEditSave.disabled = false;
    elements.medicalEditSave.textContent = "保存修改";

    if (error) {
      setMessage(elements.medicalEditMessage, medicalErrorMessage("更新", error), true);
      return;
    }

    closeMedicalEditor();
    await loadMedicalHistory();
    setMessage(elements.medicalMessage, "已更新医疗记录");
  });

  elements.medicalEditCancel.addEventListener("click", closeMedicalEditor);
  elements.medicalEditDismiss.addEventListener("click", closeMedicalEditor);
  elements.medicalEditDialog.addEventListener("cancel", () => {
    editingMedicalRecord = null;
    setMessage(elements.medicalEditMessage, "");
  });

  elements.refresh.addEventListener("click", () => {
    setMessage($("#dashboard-message"), "");
    return Promise.all([loadRecords(), healthUI.load()]);
  });
  elements.medicationsRefresh.addEventListener("click", loadMedications);
  elements.medicalRefresh.addEventListener("click", loadMedicalHistory);
  elements.medicalMonthFilter.addEventListener("change", () => {
    medicalCurrentPage = 1;
    renderMedicalTimeline();
  });
  elements.medicalPreviousPage.addEventListener("click", () => {
    if (medicalCurrentPage === 1) return;
    medicalCurrentPage -= 1;
    renderMedicalTimeline();
  });
  elements.medicalNextPage.addEventListener("click", () => {
    if (medicalCurrentPage * PAGE_SIZE >= filteredMedicalHistory().length) return;
    medicalCurrentPage += 1;
    renderMedicalTimeline();
  });
  elements.recordFilter.addEventListener("change", () => {
    currentPage = 1;
    renderRecordsPage();
  });
  elements.viewSavedRecord.addEventListener("click", () => {
    if (lastSavedDestination === "medical") {
      setActiveTab("medical");
      setMedicalView("timeline");
      return;
    }
    elements.recordFilter.value = "all";
    currentPage = 1;
    renderRecordsPage();
    setActiveTab("dashboard");
  });
  elements.previousPage.addEventListener("click", () => {
    if (currentPage === 1) return;
    currentPage -= 1;
    renderRecordsPage();
  });
  elements.nextPage.addEventListener("click", () => {
    if (currentPage * PAGE_SIZE >= filteredRecords().length) return;
    currentPage += 1;
    renderRecordsPage();
  });
  elements.signOut.addEventListener("click", async () => {
    await supabase.auth.signOut();
  });

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") passwordRecovery = true;
    window.setTimeout(() => renderSession(session), 0);
  });
  const { data } = await supabase.auth.getSession();
  await renderSession(data.session);
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js"));
}
