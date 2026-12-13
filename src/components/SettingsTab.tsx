import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowUpCircle,
  CheckCircle2,
  FolderOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  api,
  AppLanguage,
  AppSettings,
  formatTokens,
  formatUsd,
  ModelPricing,
  QoderBreakdownItem,
  QoderModelAlias,
  QuotaCalibrationSuggestion,
  QuotaMetric,
  SettingsResponse,
} from "../types";
import { normalizeLanguage, useI18n } from "../i18n";

interface Props {
  settingsRes: SettingsResponse | null;
  quotaCalibration: QuotaCalibrationSuggestion | null;
  onLanguagePreview: (lang: AppLanguage) => void;
  onThemePreview: (theme: string) => void;
  onSaved: (
    res: SettingsResponse,
    resyncNeeded: boolean,
    qoderResyncNeeded?: boolean,
  ) => void;
  onForceRebuild: () => void;
  onForceRebuildQoder: () => void;
  discoveredQoderModels: QoderBreakdownItem[];
  appVersion: string;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateAvailableVersion: string | null;
  updateStatusMsg: string | null;
  onCheckUpdate: () => void;
  onInstallUpdate: () => void;
}

export function SettingsTab({
  settingsRes,
  quotaCalibration,
  onLanguagePreview,
  onThemePreview,
  onSaved,
  onForceRebuild,
  onForceRebuildQoder,
  discoveredQoderModels,
  appVersion,
  updateChecking,
  updateInstalling,
  updateAvailableVersion,
  updateStatusMsg,
  onCheckUpdate,
  onInstallUpdate,
}: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [tip, setTip] = useState<string | null>(null);

  useEffect(() => {
    if (settingsRes) {
      setDraft(structuredClone(settingsRes.settings));
    }
  }, [settingsRes]);

  if (!settingsRes || !draft) return null;

  const handleBrowse = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: t("dataDirBrowseTitle"),
    });
    if (typeof selected === "string" && selected.trim()) {
      setDraft({ ...draft, customDataDir: selected.trim() });
    }
  };

  const handleBrowseQoder = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: t("qoderSettingsBrowseTitle"),
    });
    if (typeof selected === "string" && selected.trim()) {
      setDraft({ ...draft, qoderDataDir: selected.trim() });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setTip(null);
    try {
      const oldDir = settingsRes.settings.customDataDir ?? "";
      const newDir = draft.customDataDir?.trim() || "";
      const oldQoderDir = settingsRes.settings.qoderDataDir ?? "";
      const newQoderDir = draft.qoderDataDir?.trim() || "";
      const oldQoderEnabled = settingsRes.settings.qoderEnabled;
      const res = await api.saveSettings({
        ...draft,
        customDataDir: newDir ? newDir : null,
        qoderDataDir: newQoderDir ? newQoderDir : null,
      });
      setTip(t("tipSaved"));
      onSaved(
        res,
        oldDir !== newDir,
        oldQoderDir !== newQoderDir || oldQoderEnabled !== draft.qoderEnabled,
      );
    } catch (e) {
      setTip(t("tipSaveFailed", { err: String(e) }));
    } finally {
      setSaving(false);
    }
  };

  const handleResetPricing = async () => {
    const defaults = await api.resetDefaultPricing();
    setDraft({ ...draft, modelPricing: defaults });
    setTip(t("tipPricingReset"));
  };

  const handleAutoCalibrateQuota = () => {
    if (!quotaCalibration) {
      setTip(t("quotaCalibrateEmptyTip"));
      return;
    }
    const isTokens = draft.quota.metric === "tokens";
    const w5hVal = isTokens
      ? quotaCalibration.peakWindow5hTokens
      : Number(quotaCalibration.peakWindow5hCostUsd.toFixed(2));
    const weekVal = isTokens
      ? quotaCalibration.peakWeeklyTokens
      : Number(quotaCalibration.peakWeeklyCostUsd.toFixed(2));
    if (w5hVal <= 0 && weekVal <= 0) {
      setTip(t("quotaCalibrateEmptyTip"));
      return;
    }
    setDraft({
      ...draft,
      quota: {
        ...draft.quota,
        window5hLimit: w5hVal,
        weeklyLimit: weekVal,
      },
    });
    setTip(
      t("quotaCalibratedTip", {
        w5h: isTokens ? formatTokens(w5hVal) : formatUsd(w5hVal),
        week: isTokens ? formatTokens(weekVal) : formatUsd(weekVal),
      }),
    );
  };

  const updateRow = (
    idx: number,
    field: keyof ModelPricing,
    value: string | number,
  ) => {
    const next = [...draft.modelPricing];
    next[idx] = { ...next[idx], [field]: value };
    setDraft({ ...draft, modelPricing: next });
  };

  const updateQoderAlias = (
    modelKey: string,
    field: "displayName" | "planMode",
    value: string,
  ) => {
    const list = [...(draft.qoderModelAliases ?? [])];
    const idx = list.findIndex((a) => a.modelKey === modelKey);
    if (idx >= 0) {
      list[idx] = { ...list[idx], [field]: value };
    } else {
      const nextItem: QoderModelAlias = {
        modelKey,
        displayName: field === "displayName" ? value : "",
        planMode: field === "planMode" ? value : "",
      };
      list.push(nextItem);
    }
    setDraft({ ...draft, qoderModelAliases: list });
  };

  const getQoderAlias = (modelKey: string): QoderModelAlias | undefined =>
    (draft.qoderModelAliases ?? []).find((a) => a.modelKey === modelKey);

  const draftLang = normalizeLanguage(draft.language);

  return (
    <div className="space-y-6 max-w-4xl">
      {/* 隐私与零风控声明 */}
      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <div className="text-xs leading-relaxed text-emerald-900 dark:text-emerald-200">
          <div className="font-semibold text-sm mb-0.5">
            {t("privacyTitle")}
          </div>
          {t("privacyBodyBefore")}{" "}
          <code className="font-mono">transcript.jsonl</code>{" "}
          {t("privacyBodyMid")}{" "}
          <code className="font-mono">conversation_summaries.db</code>
          {t("privacyBodyAfter")}
        </div>
      </div>

      {/* 数据目录配置 */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t("dataDirTitle")}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t("dataDirDefault", { path: settingsRes.defaultDataDir })}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={draft.customDataDir ?? ""}
            onChange={(e) =>
              setDraft({ ...draft, customDataDir: e.target.value })
            }
            placeholder={t("dataDirPlaceholder", {
              path: settingsRes.defaultDataDir,
            })}
            className="flex-1 min-w-64 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
          />
          <button
            onClick={handleBrowse}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" />
            {t("btnSelectDir")}
          </button>
          <button
            onClick={() => setDraft({ ...draft, customDataDir: null })}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t("btnResetDefault")}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="flex items-center gap-1.5">
            {settingsRes.dataDirValid ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-500" />
            )}
            {t("statusBrainDir")}
            {settingsRes.dataDirValid
              ? t("statusFound")
              : t("statusNotFound")}
          </span>
          <span className="flex items-center gap-1.5">
            {settingsRes.hasMetadataDb ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            ) : (
              <XCircle className="w-4 h-4 text-amber-500" />
            )}
            {t("statusMetaDb")}
            {settingsRes.hasMetadataDb
              ? t("statusMetaReady")
              : t("statusMetaFallback")}
          </span>
        </div>
      </div>

      {/* Qoder 本地数据源配置 */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t("qoderSettingsTitle")}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t("qoderSettingsDesc")}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={draft.qoderEnabled}
              onChange={(e) =>
                setDraft({ ...draft, qoderEnabled: e.target.checked })
              }
              className="w-4 h-4 accent-indigo-600 rounded"
            />
            <span>{t("qoderSettingsEnable")}</span>
          </label>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t("qoderSettingsDefaultDir", { path: settingsRes.defaultQoderDataDir })}
        </p>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={draft.qoderDataDir ?? ""}
            onChange={(e) =>
              setDraft({ ...draft, qoderDataDir: e.target.value })
            }
            placeholder={t("dataDirPlaceholder", {
              path: settingsRes.defaultQoderDataDir,
            })}
            className="flex-1 min-w-64 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
          />
          <button
            type="button"
            onClick={handleBrowseQoder}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" />
            {t("btnSelectDir")}
          </button>
          <button
            type="button"
            onClick={() => setDraft({ ...draft, qoderDataDir: null })}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t("btnResetDefault")}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="flex items-center gap-1.5">
            {settingsRes.qoderDirValid ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            ) : (
              <XCircle className="w-4 h-4 text-amber-500" />
            )}
            {settingsRes.qoderDirValid
              ? t("qoderSettingsDirValid")
              : t("qoderSettingsDirMissing")}
          </span>
          <button
            type="button"
            onClick={onForceRebuildQoder}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t("qoderSettingsRebuild")}
          </button>
        </div>

        {/* Qoder 模型别名与模式标注（阿里云 TokenPlan / 免费模型等） */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              {t("qoderAliasTitle")}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t("qoderAliasDesc")}
            </p>
          </div>
          {discoveredQoderModels.length === 0 ? (
            <div className="text-xs text-slate-500 dark:text-slate-400 py-2">
              {t("qoderAliasEmpty")}
            </div>
          ) : (
            <div className="space-y-2">
              {discoveredQoderModels.map((m) => {
                const alias = getQoderAlias(m.key);
                return (
                  <div
                    key={m.key}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-xs"
                  >
                    <div
                      className="md:col-span-5 font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate"
                      title={m.key}
                    >
                      {m.key}
                    </div>
                    <input
                      type="text"
                      value={alias?.displayName ?? ""}
                      onChange={(e) =>
                        updateQoderAlias(m.key, "displayName", e.target.value)
                      }
                      placeholder={t("qoderAliasNamePlaceholder")}
                      className="md:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs"
                    />
                    <select
                      value={alias?.planMode || m.planMode || "unclassified"}
                      onChange={(e) =>
                        updateQoderAlias(m.key, "planMode", e.target.value)
                      }
                      className="md:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs"
                    >
                      <option value="tokenplan">{t("qoderModeTokenPlan")}</option>
                      <option value="free">{t("qoderModeFree")}</option>
                      <option value="official">{t("qoderModeOfficial")}</option>
                      <option value="custom">{t("qoderModeCustom")}</option>
                      <option value="unclassified">{t("qoderModeUnclassified")}</option>
                    </select>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 外观、语言与运行偏好 */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          {t("prefTitle")}
        </h3>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm text-slate-800 dark:text-slate-200">
              {t("prefLanguage")}
            </div>
            <div className="text-xs text-slate-500">
              {t("prefLanguageDesc")}
            </div>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
            {(
              [
                ["zh-CN", "简体中文"],
                ["en-US", "English"],
              ] as [AppLanguage, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                onClick={() => {
                  setDraft({ ...draft, language: val });
                  onLanguagePreview(val);
                }}
                className={`px-3 py-1 text-xs rounded-md transition cursor-pointer ${
                  draftLang === val
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium shadow-xs"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-sm text-slate-800 dark:text-slate-200">
              {t("prefTheme")}
            </div>
            <div className="text-xs text-slate-500">{t("prefThemeDesc")}</div>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
            {(
              [
                ["system", t("themeSystem")],
                ["light", t("themeLight")],
                ["dark", t("themeDark")],
              ] as [string, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                onClick={() => {
                  setDraft({ ...draft, theme: val });
                  onThemePreview(val);
                }}
                className={`px-3 py-1 text-xs rounded-md transition cursor-pointer ${
                  draft.theme === val
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium shadow-xs"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-sm text-slate-800 dark:text-slate-200">
              {t("prefShowCost")}
            </div>
            <div className="text-xs text-slate-500">
              {t("prefShowCostDesc")}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.showEstimatedCost}
            onChange={(e) =>
              setDraft({ ...draft, showEstimatedCost: e.target.checked })
            }
            className="w-4 h-4 accent-indigo-600 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-sm text-slate-800 dark:text-slate-200">
              {t("prefAutoWatch")}
            </div>
            <div className="text-xs text-slate-500">
              {t("prefAutoWatchDesc")}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.autoWatchEnabled}
            onChange={(e) =>
              setDraft({ ...draft, autoWatchEnabled: e.target.checked })
            }
            className="w-4 h-4 accent-indigo-600 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-sm text-slate-800 dark:text-slate-200">
              {t("prefCloseToTray")}
            </div>
            <div className="text-xs text-slate-500">
              {t("prefCloseToTrayDesc")}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.closeToTray}
            onChange={(e) =>
              setDraft({ ...draft, closeToTray: e.target.checked })
            }
            className="w-4 h-4 accent-indigo-600 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-sm text-slate-800 dark:text-slate-200">
              {t("prefLaunchAtLogin")}
            </div>
            <div className="text-xs text-slate-500">
              {t("prefLaunchAtLoginDesc")}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.launchAtLogin}
            onChange={(e) =>
              setDraft({ ...draft, launchAtLogin: e.target.checked })
            }
            className="w-4 h-4 accent-indigo-600 cursor-pointer"
          />
        </div>

        <div
          className={`flex items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 ${
            draft.launchAtLogin ? "" : "opacity-55"
          }`}
        >
          <div>
            <div className="text-sm text-slate-800 dark:text-slate-200">
              {t("prefStartMinimized")}
            </div>
            <div className="text-xs text-slate-500">
              {t("prefStartMinimizedDesc")}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.startMinimized}
            disabled={!draft.launchAtLogin}
            onChange={(e) =>
              setDraft({ ...draft, startMinimized: e.target.checked })
            }
            className="w-4 h-4 accent-indigo-600 cursor-pointer disabled:cursor-not-allowed"
          />
        </div>
      </div>

      {/* 本地预算软上限提醒 */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t("budgetSectionTitle")}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {t("budgetSectionDesc")}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2 rounded-lg border border-slate-100 dark:border-slate-800 p-3.5">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {t("budgetDailyTitle")}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={draft.budget.dailyMetric}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    budget: {
                      ...draft.budget,
                      dailyMetric: e.target.value as "none" | "tokens" | "cost",
                    },
                  })
                }
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="none">{t("budgetOptNone")}</option>
                <option value="tokens">{t("budgetOptTokens")}</option>
                <option value="cost">{t("budgetOptCost")}</option>
              </select>
              <input
                type="number"
                min={0}
                step={draft.budget.dailyMetric === "cost" ? "1" : "100000"}
                disabled={draft.budget.dailyMetric === "none"}
                value={draft.budget.dailyLimit}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    budget: {
                      ...draft.budget,
                      dailyLimit: parseFloat(e.target.value) || 0,
                    },
                  })
                }
                placeholder={t("budgetInputPlaceholder")}
                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-50 tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-100 dark:border-slate-800 p-3.5">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {t("budgetMonthlyTitle")}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={draft.budget.monthlyMetric}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    budget: {
                      ...draft.budget,
                      monthlyMetric: e.target.value as
                        | "none"
                        | "tokens"
                        | "cost",
                    },
                  })
                }
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="none">{t("budgetOptNone")}</option>
                <option value="tokens">{t("budgetOptTokens")}</option>
                <option value="cost">{t("budgetOptCost")}</option>
              </select>
              <input
                type="number"
                min={0}
                step={draft.budget.monthlyMetric === "cost" ? "5" : "1000000"}
                disabled={draft.budget.monthlyMetric === "none"}
                value={draft.budget.monthlyLimit}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    budget: {
                      ...draft.budget,
                      monthlyLimit: parseFloat(e.target.value) || 0,
                    },
                  })
                }
                placeholder={t("budgetInputPlaceholder")}
                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-50 tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-sm text-slate-800 dark:text-slate-200">
              {t("budgetSysNotify")}
            </div>
            <div className="text-xs text-slate-500">
              {t("budgetSysNotifyDesc")}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.budget.enableSystemNotification}
            onChange={(e) =>
              setDraft({
                ...draft,
                budget: {
                  ...draft.budget,
                  enableSystemNotification: e.target.checked,
                },
              })
            }
            className="w-4 h-4 accent-indigo-600 cursor-pointer"
          />
        </div>
      </div>

      {/* 5 小时与自然周参考额度配置 */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t("quotaSettingsTitle")}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              {t("quotaSettingsDesc")}
            </p>
          </div>
          <button
            onClick={handleAutoCalibrateQuota}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {t("quotaCalibrateBtn")}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {t("quotaMetricLabel")}
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
            {(
              [
                ["cost", t("quotaMetricCost")],
                ["tokens", t("quotaMetricTokens")],
              ] as [QuotaMetric, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                onClick={() =>
                  setDraft({
                    ...draft,
                    quota: { ...draft.quota, metric: val },
                  })
                }
                className={`px-3 py-1 text-xs rounded-md transition cursor-pointer ${
                  draft.quota.metric === val
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium shadow-xs"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5 rounded-lg border border-slate-100 dark:border-slate-800 p-3.5">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {t("quotaWindow5hLimitLabel")}
              <span className="ml-1.5 text-[11px] text-slate-400">
                ({draft.quota.metric === "cost" ? "USD" : "Tokens"})
              </span>
            </div>
            <input
              type="number"
              min={0}
              step={draft.quota.metric === "cost" ? "1" : "1000000"}
              value={draft.quota.window5hLimit}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  quota: {
                    ...draft.quota,
                    window5hLimit: parseFloat(e.target.value) || 0,
                  },
                })
              }
              placeholder={t("quotaLimitPlaceholder")}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
            />
          </div>

          <div className="space-y-1.5 rounded-lg border border-slate-100 dark:border-slate-800 p-3.5">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {t("quotaWeeklyLimitLabel")}
              <span className="ml-1.5 text-[11px] text-slate-400">
                ({draft.quota.metric === "cost" ? "USD" : "Tokens"})
              </span>
            </div>
            <input
              type="number"
              min={0}
              step={draft.quota.metric === "cost" ? "5" : "5000000"}
              value={draft.quota.weeklyLimit}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  quota: {
                    ...draft.quota,
                    weeklyLimit: parseFloat(e.target.value) || 0,
                  },
                })
              }
              placeholder={t("quotaLimitPlaceholder")}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
            />
          </div>
        </div>

        {quotaCalibration &&
          (quotaCalibration.peakWindow5hCostUsd > 0 ||
            quotaCalibration.peakWindow5hTokens > 0) && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {t("quotaPeakHint", {
                w5h:
                  draft.quota.metric === "cost"
                    ? formatUsd(quotaCalibration.peakWindow5hCostUsd)
                    : formatTokens(quotaCalibration.peakWindow5hTokens),
                week:
                  draft.quota.metric === "cost"
                    ? formatUsd(quotaCalibration.peakWeeklyCostUsd)
                    : formatTokens(quotaCalibration.peakWeeklyTokens),
              })}
            </div>
          )}
      </div>

      {/* 静态模型单价表 */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t("pricingTitle")}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{t("pricingDesc")}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleResetPricing}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {t("btnResetPricing")}
            </button>
            <button
              onClick={() =>
                setDraft({
                  ...draft,
                  modelPricing: [
                    ...draft.modelPricing,
                    {
                      modelPattern: "",
                      inputPerMillion: 0,
                      cacheReadPerMillion: 0,
                      outputPerMillion: 0,
                    },
                  ],
                })
              }
              className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-900 dark:bg-slate-700 text-white hover:opacity-90 flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t("btnAddModel")}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 text-left font-medium">
                  {t("colModelPattern")}
                </th>
                <th className="py-2 text-right font-medium">
                  {t("colInputPrice")}
                </th>
                <th className="py-2 text-right font-medium">
                  {t("colCachePrice")}
                </th>
                <th className="py-2 text-right font-medium">
                  {t("colOutputPrice")}
                </th>
                <th className="py-2 w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {draft.modelPricing.map((row, idx) => (
                <tr key={idx}>
                  <td className="py-2 pr-2">
                    <input
                      type="text"
                      value={row.modelPattern}
                      onChange={(e) =>
                        updateRow(idx, "modelPattern", e.target.value)
                      }
                      placeholder={t("pricingPlaceholder")}
                      className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                    />
                  </td>
                  <td className="py-2 px-1">
                    <input
                      type="number"
                      step="0.01"
                      value={row.inputPerMillion}
                      onChange={(e) =>
                        updateRow(
                          idx,
                          "inputPerMillion",
                          parseFloat(e.target.value) || 0,
                        )
                      }
                      className="w-24 ml-auto block text-right px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
                    />
                  </td>
                  <td className="py-2 px-1">
                    <input
                      type="number"
                      step="0.001"
                      value={row.cacheReadPerMillion}
                      onChange={(e) =>
                        updateRow(
                          idx,
                          "cacheReadPerMillion",
                          parseFloat(e.target.value) || 0,
                        )
                      }
                      className="w-24 ml-auto block text-right px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
                    />
                  </td>
                  <td className="py-2 px-1">
                    <input
                      type="number"
                      step="0.01"
                      value={row.outputPerMillion}
                      onChange={(e) =>
                        updateRow(
                          idx,
                          "outputPerMillion",
                          parseFloat(e.target.value) || 0,
                        )
                      }
                      className="w-24 ml-auto block text-right px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
                    />
                  </td>
                  <td className="py-2 pl-2 text-right">
                    <button
                      onClick={() =>
                        setDraft({
                          ...draft,
                          modelPricing: draft.modelPricing.filter(
                            (_, i) => i !== idx,
                          ),
                        })
                      }
                      className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      title={t("btnDeleteRow")}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 关于与软件更新 */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t("updateSectionTitle")}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {t("updateSectionDesc")}
            </p>
          </div>
          <span className="text-xs font-mono px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {t("updateCurrentVersion")}: v{appVersion}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-sm text-slate-800 dark:text-slate-200">
              {t("updateAutoCheck")}
            </div>
            <div className="text-xs text-slate-500">
              {t("updateAutoCheckDesc")}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.autoCheckUpdates}
            onChange={(e) =>
              setDraft({ ...draft, autoCheckUpdates: e.target.checked })
            }
            className="w-4 h-4 accent-indigo-600 cursor-pointer"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            disabled={updateChecking || updateInstalling}
            onClick={onCheckUpdate}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${updateChecking ? "animate-spin" : ""}`}
            />
            {updateChecking ? t("btnCheckingUpdate") : t("btnCheckUpdate")}
          </button>

          {updateAvailableVersion && (
            <button
              disabled={updateInstalling}
              onClick={onInstallUpdate}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <ArrowUpCircle className="w-3.5 h-3.5" />
              {t("btnInstallUpdate")} (v{updateAvailableVersion})
            </button>
          )}

          {updateStatusMsg && (
            <span className="text-xs text-slate-600 dark:text-slate-300">
              {updateStatusMsg}
            </span>
          )}
        </div>
      </div>

      {/* 操作栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onForceRebuild}
          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          {t("btnForceRebuild")}
        </button>

        <div className="flex items-center gap-3">
          {tip && (
            <span className="text-xs text-emerald-600 dark:text-emerald-400">
              {tip}
            </span>
          )}
          <button
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? t("btnSaving") : t("btnSaveSettings")}
          </button>
        </div>
      </div>
    </div>
  );
}
