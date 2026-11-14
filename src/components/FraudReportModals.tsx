import React, { useEffect, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  Mail,
  Send,
  ShieldAlert,
  Trash2,
  X,
  AlertCircle,
  ExternalLink,
} from "lucide-react";
import { FraudReport, FraudReportEmailLog } from "../types";
import {
  deleteFraudReport,
  getFraudReportEmails,
  sendFraudReportEmail,
  updateAppStatusTransaction,
  updateFraudReportStatus,
} from "../firebase";
import {
  formatLagosDateTime,
  normalizeFraudStatus,
  pickFraudReportTimestamp,
} from "../lib/dateFormat";

interface FraudReportModalsProps {
  selectedReport: FraudReport | null;
  onCloseReport: () => void;
  onReportUpdated: (updated: FraudReport) => void;
  onReportDeleted: (reportId: string) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export default function FraudReportModals({
  selectedReport,
  onCloseReport,
  onReportUpdated,
  onReportDeleted,
  onSuccess,
  onError,
}: FraudReportModalsProps) {
  const [emailHistory, setEmailHistory] = useState<FraudReportEmailLog[]>([]);
  const [isLoadingEmails, setIsLoadingEmails] = useState(false);
  const [emailHistoryError, setEmailHistoryError] = useState<string | null>(null);

  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"suspend" | "delete" | null>(null);
  const [isProcessingDestructive, setIsProcessingDestructive] = useState(false);

  // Inbuilt Resend Email Composer Modal State
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [emailSubject, setEmailSubject] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedReport) {
      setEmailHistory([]);
      setEmailHistoryError(null);
      setConfirmAction(null);
      setIsComposerOpen(false);
      setComposerError(null);
      return;
    }

    let cancelled = false;
    setConfirmAction(null);
    setEmailHistoryError(null);
    setIsLoadingEmails(true);

    getFraudReportEmails(selectedReport.id)
      .then((logs) => {
        if (!cancelled) setEmailHistory(logs);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setEmailHistory([]);
          setEmailHistoryError(err?.message || "Could not load email history.");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingEmails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedReport?.id]);

  if (!selectedReport) return null;

  const normalizedStatus = normalizeFraudStatus(selectedReport.status);
  const submittedFormatted = formatLagosDateTime(pickFraudReportTimestamp(selectedReport));
  const updatedFormatted = selectedReport.updated_at || selectedReport.updatedAt
    ? formatLagosDateTime(selectedReport.updated_at ?? selectedReport.updatedAt)
    : null;
  const reporterEmail = (selectedReport.email || "").trim();
  const hasValidReporterEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reporterEmail);

  const browserDisplay = (selectedReport.browser || "").trim();
  const uaDisplay = (selectedReport.user_agent || "").trim();
  const deviceDisplay = (selectedReport.device || "").trim() || "Web Device";

  const handleStatusChange = async (nextStatus: "Reviewing" | "Resolved" | "Rejected") => {
    if (isUpdatingStatus) return;
    setIsUpdatingStatus(true);
    try {
      const res = await updateFraudReportStatus(selectedReport.id, nextStatus);
      const updatedReport: FraudReport = {
        ...selectedReport,
        ...(res?.data || {}),
        status: nextStatus,
        updated_at: res?.data?.updated_at || new Date().toISOString(),
      };
      onReportUpdated(updatedReport);
      onSuccess(
        nextStatus === "Reviewing"
          ? `Report #${selectedReport.id} marked as Under Review.`
          : `Report #${selectedReport.id} marked as ${nextStatus}.`
      );
    } catch (err: any) {
      onError(err?.message || "Failed to update report status.");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleConfirmSuspendApp = async () => {
    if (isProcessingDestructive) return;
    setIsProcessingDestructive(true);
    try {
      await updateAppStatusTransaction(selectedReport.app_id, "suspended");
      const res = await updateFraudReportStatus(selectedReport.id, "Resolved");
      const updatedReport: FraudReport = {
        ...selectedReport,
        ...(res?.data || {}),
        status: "Resolved",
        updated_at: res?.data?.updated_at || new Date().toISOString(),
      };
      onReportUpdated(updatedReport);
      onSuccess(`Application "${selectedReport.app_name || selectedReport.app_id}" suspended and report marked Resolved.`);
      setConfirmAction(null);
      onCloseReport();
    } catch (err: any) {
      onError(err?.message || "Failed to suspend application.");
    } finally {
      setIsProcessingDestructive(false);
    }
  };

  const handleConfirmDeleteReport = async () => {
    if (isProcessingDestructive) return;
    setIsProcessingDestructive(true);
    try {
      await deleteFraudReport(selectedReport.id);
      onReportDeleted(selectedReport.id);
      onSuccess(`Fraud report #${selectedReport.id} deleted permanently.`);
      setConfirmAction(null);
      onCloseReport();
    } catch (err: any) {
      onError(err?.message || "Failed to delete fraud report.");
    } finally {
      setIsProcessingDestructive(false);
    }
  };

  const openEmailComposer = () => {
    const appLabel = selectedReport.app_name || selectedReport.app_id || "the reported app";
    setEmailSubject(`Update regarding your fraud report for ${appLabel}`);
    setEmailMessage(
      `Hello ${selectedReport.reporter_name || "Valued User"},\n\nThank you for submitting a fraud & abuse report for "${appLabel}" on Tonygists App Store (Report ID: ${selectedReport.id}).\n\nModeration Update:\nOur Trust & Safety team has reviewed your submission and taken appropriate action.\n\nBest regards,\nTonygists App Store Support`
    );
    setComposerError(null);
    setIsComposerOpen(true);
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSendingEmail) return;

    const cleanSubject = emailSubject.trim();
    const cleanMessage = emailMessage.trim();
    if (!cleanSubject) {
      setComposerError("Please enter an email subject.");
      return;
    }
    if (!cleanMessage) {
      setComposerError("Please enter a message for the reporter.");
      return;
    }
    if (!hasValidReporterEmail) {
      setComposerError("This report does not have a valid reporter email address.");
      return;
    }

    setIsSendingEmail(true);
    setComposerError(null);
    try {
      const result = await sendFraudReportEmail(selectedReport.id, {
        to: reporterEmail,
        subject: cleanSubject,
        message: cleanMessage,
      });
      if (result.emailRecord) {
        setEmailHistory((prev) => [result.emailRecord!, ...prev]);
        onReportUpdated({
          ...selectedReport,
          email_count: (selectedReport.email_count || 0) + 1,
        });
      } else {
        const refreshed = await getFraudReportEmails(selectedReport.id).catch(() => []);
        setEmailHistory(refreshed);
      }
      setIsComposerOpen(false);
      onSuccess(result.message || `Email sent to ${reporterEmail}.`);
    } catch (err: any) {
      setComposerError(err?.message || "Failed to send email via Resend. Please try again.");
      if (err?.emailRecord) {
        setEmailHistory((prev) => [err.emailRecord, ...prev]);
      }
    } finally {
      setIsSendingEmail(false);
    }
  };

  const statusBadgeClass =
    normalizedStatus === "Pending"
      ? "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800"
      : normalizedStatus === "Reviewing"
      ? "bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800"
      : normalizedStatus === "Resolved"
      ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
      : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700";

  return (
    <>
      {/* RESPONSIVE FRAUD REPORT DETAILS MODAL */}
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 lg:p-6 bg-slate-900/65 backdrop-blur-sm animate-fade-in overflow-x-hidden"
        id="fraud-details-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fraud-details-title"
      >
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl w-full max-w-3xl max-h-[94vh] sm:max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
          {/* Sticky Header with Always-Accessible Close Button */}
          <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400 break-all tabular-nums">
                  REPORT #{selectedReport.id}
                </span>
                <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusBadgeClass}`}>
                  {normalizedStatus}
                </span>
              </div>
              <h3
                id="fraud-details-title"
                className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2"
              >
                <ShieldAlert className="h-5 w-5 text-rose-500 shrink-0" />
                <span className="break-words">Fraud &amp; Abuse Report Details</span>
              </h3>
            </div>
            <button
              type="button"
              onClick={onCloseReport}
              aria-label="Close report details modal"
              className="shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5 space-y-5">
            {/* Target Application & Category Summary */}
            <div className="p-3.5 sm:p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0 space-y-1">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide block">
                  Target Application
                </span>
                <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white break-words">
                  {selectedReport.app_name || "Unknown Application"}
                </div>
                <div className="text-xs font-mono text-slate-600 dark:text-slate-300 break-all">
                  App ID: {selectedReport.app_id || "Unavailable"}
                </div>
                {selectedReport.app_version && (
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    App Version: {selectedReport.app_version}
                  </div>
                )}
              </div>

              <div className="min-w-0 space-y-1.5 sm:text-right flex flex-col sm:items-end justify-center">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide block">
                  Report Category
                </span>
                <span className="inline-block w-fit px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-extrabold break-words">
                  {selectedReport.reason || "Other"}
                </span>
                <div className="text-xs text-slate-600 dark:text-slate-300 font-medium tabular-nums">
                  Submitted: {submittedFormatted}
                </div>
              </div>
            </div>

            {/* Report Description */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide block">
                Reported Issue Description
              </label>
              <div className="p-3.5 sm:p-4 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                {selectedReport.description || "No description provided."}
              </div>
            </div>

            {/* Screenshot Evidence */}
            {selectedReport.screenshot_url && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide block">
                    Screenshot Evidence
                  </label>
                  <a
                    href={selectedReport.screenshot_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Open full image <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 max-h-64 flex items-center justify-center p-2">
                  <a href={selectedReport.screenshot_url} target="_blank" rel="noreferrer" className="block max-w-full">
                    <img
                      src={selectedReport.screenshot_url}
                      alt="Screenshot proof attached to fraud report"
                      className="max-h-56 max-w-full object-contain rounded-lg hover:opacity-90 transition-opacity"
                    />
                  </a>
                </div>
              </div>
            )}

            {/* Complete Metadata Grid (1 col mobile, 2 cols desktop) */}
            <div className="space-y-2">
              <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide block">
                Reporter &amp; Technical Metadata
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 sm:p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Reporter Name</span>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                    {selectedReport.reporter_name || "Anonymous"}
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Reporter Email</span>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 break-all">
                    {reporterEmail || "Not provided"}
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Reporter User ID</span>
                  <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                    {selectedReport.user_id || "guest"}
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Reporter IP Address</span>
                  <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all tabular-nums">
                    {selectedReport.ip_address || "Unavailable"}
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Submission Date &amp; Time (WAT)</span>
                  <div className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                    {submittedFormatted}
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Last Updated (WAT)</span>
                  <div className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                    {updatedFormatted || submittedFormatted}
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Device Information</span>
                  <div className="text-slate-800 dark:text-slate-200 break-words">
                    {deviceDisplay}
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Browser</span>
                  <div className="text-slate-800 dark:text-slate-200 break-words">
                    {browserDisplay || "Unavailable"}
                  </div>
                </div>

                {uaDisplay && (
                  <div className="md:col-span-2 min-w-0 space-y-0.5 pt-2 border-t border-slate-200 dark:border-slate-700/70">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Browser / User Agent</span>
                    <div className="font-mono text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 break-all">
                      {uaDisplay}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Email History Section */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-indigo-500" />
                  Reporter Email History ({emailHistory.length})
                </label>
              </div>

              {isLoadingEmails ? (
                <div className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
                  Loading sent email history...
                </div>
              ) : emailHistoryError ? (
                <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 break-words">
                  {emailHistoryError}
                </div>
              ) : emailHistory.length === 0 ? (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/30 text-xs text-slate-500 dark:text-slate-400">
                  No emails have been sent to this reporter yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {emailHistory.map((log) => (
                    <div
                      key={log.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                              log.status === "Sent"
                                ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                : "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                            }`}
                          >
                            {log.status}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white break-words">
                            {log.subject}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {formatLagosDateTime(log.sent_at)}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                        <span className="break-all">To: {log.recipient_email}</span>
                        <span className="break-all">From: {log.sender_email}</span>
                        {log.admin_email && <span className="break-all">Admin: {log.admin_email}</span>}
                      </div>

                      <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">
                        {log.message}
                      </div>

                      {log.resend_email_id && (
                        <div className="text-[10px] font-mono text-slate-400 break-all">
                          Resend Message ID: {log.resend_email_id}
                        </div>
                      )}
                      {log.error_message && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400 break-words">
                          Error: {log.error_message}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Inline Destructive Action Confirmation */}
            {confirmAction && (
              <div className="p-3.5 sm:p-4 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-rose-900 dark:text-rose-200 space-y-1">
                    <div className="font-bold">
                      {confirmAction === "suspend"
                        ? `Suspend / Ban "${selectedReport.app_name || selectedReport.app_id}"?`
                        : `Delete fraud report #${selectedReport.id} permanently?`}
                    </div>
                    <p className="text-rose-700 dark:text-rose-300">
                      {confirmAction === "suspend"
                        ? "This will suspend the application from public store visibility and mark this fraud report as Resolved."
                        : "This will permanently remove the fraud report and its email audit history from Cloudflare D1."}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isProcessingDestructive}
                    onClick={confirmAction === "suspend" ? handleConfirmSuspendApp : handleConfirmDeleteReport}
                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {isProcessingDestructive && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {confirmAction === "suspend" ? "Confirm Suspend App" : "Confirm Permanent Delete"}
                  </button>
                  <button
                    type="button"
                    disabled={isProcessingDestructive}
                    onClick={() => setConfirmAction(null)}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Moderation Controls */}
            <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide block">
                Moderation Actions
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange("Reviewing")}
                  className="min-h-[42px] px-3.5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Clock className="h-4 w-4 shrink-0" />
                  <span>Mark Under Review</span>
                </button>

                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange("Resolved")}
                  className="min-h-[42px] px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Mark Resolved</span>
                </button>

                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange("Rejected")}
                  className="min-h-[42px] px-3.5 py-2.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 disabled:opacity-60 text-slate-800 dark:text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye className="h-4 w-4 shrink-0" />
                  <span>Reject Report</span>
                </button>

                <button
                  type="button"
                  disabled={isProcessingDestructive}
                  onClick={() => setConfirmAction("suspend")}
                  className="min-h-[42px] px-3.5 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Ban className="h-4 w-4 shrink-0" />
                  <span>Suspend / Ban App</span>
                </button>

                <button
                  type="button"
                  disabled={!hasValidReporterEmail}
                  onClick={openEmailComposer}
                  title={hasValidReporterEmail ? `Send email to ${reporterEmail}` : "No valid reporter email on this report"}
                  className="min-h-[42px] px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Mail className="h-4 w-4 shrink-0" />
                  <span>Email Reporter</span>
                </button>

                <button
                  type="button"
                  disabled={isProcessingDestructive}
                  onClick={() => setConfirmAction("delete")}
                  className="min-h-[42px] px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                  <span>Delete Report</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* INBUILT RESEND EMAIL COMPOSER MODAL */}
      {isComposerOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 bg-slate-900/70 backdrop-blur-sm animate-fade-in overflow-x-hidden"
          id="email-reporter-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="email-reporter-title"
        >
          <form
            onSubmit={handleSendEmail}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3
                  id="email-reporter-title"
                  className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2"
                >
                  <Mail className="h-4 w-4 text-indigo-500 shrink-0" />
                  <span>Email Fraud Reporter</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Sent directly from Tonygists Store via Resend
                </p>
              </div>
              <button
                type="button"
                disabled={isSendingEmail}
                onClick={() => setIsComposerOpen(false)}
                aria-label="Close email composer"
                className="shrink-0 min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 space-y-3.5">
              {composerError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="break-words">{composerError}</span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                  To (Reporter Email)
                </label>
                <input
                  type="email"
                  value={reporterEmail}
                  readOnly
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 font-semibold break-all"
                />
              </div>

              <div>
                <label
                  htmlFor="fraud-email-subject"
                  className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1"
                >
                  Subject
                </label>
                <input
                  id="fraud-email-subject"
                  type="text"
                  required
                  maxLength={200}
                  disabled={isSendingEmail}
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label
                  htmlFor="fraud-email-message"
                  className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1"
                >
                  Message
                </label>
                <textarea
                  id="fraud-email-message"
                  rows={7}
                  required
                  maxLength={10000}
                  disabled={isSendingEmail}
                  value={emailMessage}
                  onChange={(e) => setEmailMessage(e.target.value)}
                  className="w-full text-xs sm:text-sm p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="shrink-0 flex flex-col sm:flex-row gap-2 px-4 py-3.5 sm:px-6 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
              <button
                type="submit"
                disabled={isSendingEmail}
                className="flex-1 min-h-[42px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm cursor-pointer flex items-center justify-center gap-2"
              >
                {isSendingEmail ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Sending Email...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>Send Email</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={isSendingEmail}
                onClick={() => setIsComposerOpen(false)}
                className="min-h-[42px] px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs sm:text-sm font-bold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
