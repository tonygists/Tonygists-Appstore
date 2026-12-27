/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Star, ThumbsUp, Trash2, ShieldCheck, MessageSquare, CheckCircle, Edit3, X, ChevronDown, Sparkles, FileText } from "lucide-react";
import { Review, AppDetails } from "../types";
import { getReviews, addReview, deleteReview, updateReview, voteHelpfulReview } from "../firebase";
import { motion, AnimatePresence } from "motion/react";

interface ReviewSectionProps {
  app: AppDetails;
  currentUserId?: string;
  currentUserName?: string;
  currentUserEmail?: string;
  currentUserPhoto?: string;
  currentUserRole?: string;
  onRatingChanged?: () => void;
}

const REVIEWS_PAGE_SIZE = 6;

export default function ReviewSection({
  app,
  currentUserId,
  currentUserName,
  currentUserEmail,
  currentUserPhoto,
  currentUserRole,
  onRatingChanged
}: ReviewSectionProps) {
  const { t } = useTranslation();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(REVIEWS_PAGE_SIZE);

  // Helpful voting local tracking to prevent repeat abuse
  const [votedHelpful, setVotedHelpful] = useState<Record<string, boolean>>(() => {
    try {
      const stored = localStorage.getItem(`tonygists_helpful_${app.id}`);
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  // Inline editing state
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [editRating, setEditRating] = useState(5);
  const [editComment, setEditComment] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);

  useEffect(() => {
    loadReviews();
  }, [app.id]);

  async function loadReviews() {
    setLoading(true);
    try {
      const list = await getReviews(app.id);
      const safeList = Array.isArray(list) ? list : [];
      setReviews(safeList);
    } catch (e) {
      console.warn("Could not load reviews for app", app.id, e);
      setReviews([]);
    } finally {
      setLoading(false);
    }
  }

  // Authoritative Review Statistics calculated directly from saved database records (published only)
  const stats = useMemo(() => {
    const publishedReviews = reviews.filter((r) => !r.status || r.status === "published");
    const total = publishedReviews.length;
    if (total === 0) {
      return {
        count: 0,
        systemEditorialCount: 0,
        aiEditorialCount: 0,
        officialEditorialCount: 0,
        customerCount: 0,
        average: Number(app.averageRating) || 5.0,
        distribution: [0, 0, 0, 0, 0],
        percentages: [0, 0, 0, 0, 0]
      };
    }
    const dist = [0, 0, 0, 0, 0]; // 1-star (index 0) to 5-star (index 4)
    let sum = 0;
    let systemEditorialCount = 0;
    let aiEditorialCount = 0;
    let officialEditorialCount = 0;
    let customerCount = 0;
    publishedReviews.forEach((r) => {
      const rScore = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5)));
      dist[rScore - 1]++;
      sum += Number(r.rating) || 5;
      const isSystemEd = r.reviewType === "system_editorial" && !r.aiGenerated;
      const isAi = !isSystemEd && Boolean(r.aiGenerated || r.reviewType === "ai_editorial");
      const isEd = !isSystemEd && !isAi && Boolean(r.isEditorial || r.reviewType === "editorial");
      if (isSystemEd) systemEditorialCount++;
      else if (isAi) aiEditorialCount++;
      else if (isEd) officialEditorialCount++;
      else customerCount++;
    });
    const avg = Math.round((sum / total) * 10) / 10;
    const pcts = dist.map((count) => Math.round((count / total) * 100));
    return {
      count: total,
      systemEditorialCount,
      aiEditorialCount,
      officialEditorialCount,
      customerCount,
      average: avg,
      distribution: dist,
      percentages: pcts
    };
  }, [reviews, app.averageRating]);

  // Determine legitimate display name for the current authenticated user
  const effectiveUserName = useMemo(() => {
    if (currentUserName && currentUserName.trim()) return currentUserName.trim();
    if (currentUserEmail && currentUserEmail.trim()) {
      const prefix = currentUserEmail.split("@")[0];
      return prefix || "Store Member";
    }
    return "Verified User";
  }, [currentUserName, currentUserEmail]);

  // Determine user avatar
  const effectiveUserPhoto = useMemo(() => {
    if (currentUserPhoto && currentUserPhoto.trim()) return currentUserPhoto;
    return `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(effectiveUserName)}`;
  }, [currentUserPhoto, effectiveUserName]);

  // Check if current user already reviewed this app
  const existingUserReview = useMemo(() => {
    if (!currentUserId && !currentUserEmail) return null;
    return reviews.find(
      (r) =>
        (currentUserId && r.userId === currentUserId) ||
        (currentUserEmail && r.userEmail && r.userEmail.toLowerCase() === currentUserEmail.toLowerCase())
    );
  }, [reviews, currentUserId, currentUserEmail]);

  const isAdminOrSuperAdmin = currentUserRole === "admin" || currentUserRole === "super_admin";

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    if (!currentUserId && !currentUserEmail) {
      setError(t("Please sign in to write a review.", "Please sign in to write a review."));
      return;
    }
    const cleanComment = comment.trim();
    if (cleanComment.length < 3) {
      setError(t("Please write a review comment (minimum 3 characters).", "Please write a review comment (minimum 3 characters)."));
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    const newReview: Review = {
      id: `review-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      appId: app.id,
      userId: currentUserId || `user-${Date.now()}`,
      userEmail: currentUserEmail || undefined,
      userName: effectiveUserName,
      userPhoto: effectiveUserPhoto,
      rating,
      comment: cleanComment,
      createdAt: new Date().toISOString(),
      helpfulCount: 0,
      helpfulUsers: []
    };

    try {
      await addReview(app.id, newReview);
      setComment("");
      setRating(5);
      setSuccessMsg(t("Your review has been submitted successfully!", "Your review has been submitted successfully!"));
      await loadReviews();
      if (onRatingChanged) onRatingChanged();
      setTimeout(() => setSuccessMsg(null), 5000);
    } catch (err: any) {
      setError(err?.message || t("Failed to submit review. Please try again.", "Failed to submit review. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStartEdit(rev: Review) {
    setEditingReviewId(rev.id);
    setEditRating(rev.rating || 5);
    setEditComment(rev.comment || "");
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingReviewId || isUpdating) return;
    const cleanComment = editComment.trim();
    if (cleanComment.length < 3) {
      setError(t("Comment must be at least 3 characters.", "Comment must be at least 3 characters."));
      return;
    }

    setError(null);
    setIsUpdating(true);
    try {
      await updateReview(app.id, editingReviewId, {
        rating: editRating,
        comment: cleanComment,
        userId: currentUserId,
        userEmail: currentUserEmail,
        updatedAt: new Date().toISOString()
      });
      setEditingReviewId(null);
      await loadReviews();
      if (onRatingChanged) onRatingChanged();
    } catch (err: any) {
      setError(err?.message || t("Failed to update review.", "Failed to update review."));
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleDeleteReview(reviewId: string) {
    if (!confirm(t("Are you sure you want to delete this review?", "Are you sure you want to delete this review?"))) return;
    setError(null);
    try {
      await deleteReview(app.id, reviewId, { uid: currentUserId, email: currentUserEmail });
      await loadReviews();
      if (onRatingChanged) onRatingChanged();
    } catch (err: any) {
      setError(err?.message || t("Failed to delete review", "Failed to delete review"));
    }
  }

  async function handleHelpfulClick(revId: string) {
    if (votedHelpful[revId]) return;

    // Optimistically increment
    setReviews((prev) =>
      prev.map((r) => (r.id === revId ? { ...r, helpfulCount: (r.helpfulCount || 0) + 1 } : r))
    );
    const updatedVotes = { ...votedHelpful, [revId]: true };
    setVotedHelpful(updatedVotes);
    try {
      localStorage.setItem(`tonygists_helpful_${app.id}`, JSON.stringify(updatedVotes));
    } catch {}

    try {
      await voteHelpfulReview(app.id, revId, currentUserId);
    } catch (e) {
      console.warn("Helpful vote sync warning:", e);
    }
  }

  const visibleReviews = reviews.slice(0, visibleCount);

  return (
    <div
      className="bg-white dark:bg-slate-900 rounded-3xl p-6 md:p-8 shadow-sm border border-slate-100 dark:border-slate-800 transition-colors space-y-8"
      id="reviews-container"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-5">
        <h3 className="text-xl font-black text-slate-950 dark:text-white flex items-center gap-2.5" id="reviews-heading">
          <MessageSquare className="h-5 w-5 text-indigo-500" />
          {t("Ratings and Reviews", "Ratings and Reviews")}
        </h3>
        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80 px-3 py-1 rounded-full">
          {stats.count.toLocaleString()} {t("verified reviews", "verified reviews")}
        </span>
      </div>

      {/* Ratings Dashboard Grid */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center" id="rating-dashboard">
        {/* Rating Score Card */}
        <div
          className="col-span-1 md:col-span-4 flex flex-col items-center justify-center text-center p-6 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800/60"
          id="rating-summary-card"
        >
          <span className="text-6xl font-black tracking-tight text-slate-900 dark:text-white" id="avg-rating-value">
            {stats.average.toFixed(1)}
          </span>
          <div className="flex gap-1 my-3" id="avg-rating-stars">
            {[1, 2, 3, 4, 5].map((s) => (
              <Star
                key={s}
                className={`h-5 w-5 ${
                  s <= Math.round(stats.average)
                    ? "fill-amber-400 text-amber-400"
                    : "text-slate-250 dark:text-slate-700"
                }`}
              />
            ))}
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold" id="reviews-total-count">
            {stats.count === 0 ? t("No reviews yet", "No reviews yet") : `${stats.count.toLocaleString()} ${t("total ratings", "total ratings")}`}
          </span>
        </div>

        {/* 5-star to 1-star distribution bars */}
        <div className="col-span-1 md:col-span-8 flex flex-col gap-2.5" id="rating-distribution-bars">
          {[5, 4, 3, 2, 1].map((stars) => {
            const index = stars - 1;
            const pct = stats.percentages[index];
            const starCount = stats.distribution[index];
            return (
              <div key={stars} className="flex items-center gap-3 text-xs" id={`bar-${stars}-star`}>
                <div className="w-12 flex items-center justify-end gap-1 font-bold text-slate-600 dark:text-slate-400">
                  <span>{stars}</span>
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                </div>
                <div className="flex-1 h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.8, ease: "easeOut" }}
                    className="h-full bg-indigo-600 dark:bg-indigo-500 rounded-full"
                  />
                </div>
                <span className="w-16 text-right text-[11px] text-slate-400 font-mono font-semibold">
                  {starCount} ({pct}%)
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Review Submission Section */}
      <div className="border-t border-slate-100 dark:border-slate-800 pt-6" id="write-review-section">
        <h4 className="text-base font-bold text-slate-900 dark:text-white mb-4">
          {currentUserId || currentUserEmail
            ? t("Share your experience with this app", "Share your experience with this app")
            : t("Sign in to write a review", "Sign in to write a review")}
        </h4>

        {successMsg && (
          <div className="p-4 mb-4 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-2xl flex items-center gap-2.5 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
            <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {currentUserId || currentUserEmail ? (
          <form onSubmit={handleSubmitReview} className="space-y-4" id="review-form">
            <div className="flex flex-wrap items-center gap-3" id="star-selector-container">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
                {t("Your rating", "Your rating")}:
              </span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(null)}
                    className="p-1 hover:scale-125 transition-transform focus:outline-none cursor-pointer"
                    id={`btn-star-select-${star}`}
                    aria-label={`${star} star rating`}
                  >
                    <Star
                      className={`h-6 w-6 transition-colors ${
                        star <= (hoverRating ?? rating)
                          ? "fill-amber-400 text-amber-400"
                          : "text-slate-250 dark:text-slate-700"
                      }`}
                    />
                  </button>
                ))}
              </div>
              <span className="text-xs font-black text-indigo-600 dark:text-indigo-400 ml-1">
                {{
                  1: t("Hated it", "Hated it"),
                  2: t("Disliked it", "Disliked it"),
                  3: t("It's okay", "It's okay"),
                  4: t("Liked it", "Liked it"),
                  5: t("Loved it", "Loved it")
                }[hoverRating ?? rating]}
              </span>
              <span className="text-xs text-slate-400 ml-auto">
                {t("Posting as", "Posting as")}: <strong className="text-slate-700 dark:text-slate-200">{effectiveUserName}</strong>
              </span>
            </div>

            <div>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={2000}
                placeholder={t(
                  "Describe your genuine experience, what features worked well, or any issues you encountered...",
                  "Describe your genuine experience, what features worked well, or any issues you encountered..."
                )}
                rows={3}
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-4 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 placeholder-slate-400 focus:outline-none transition-all"
                id="comment-textarea"
                disabled={submitting}
              />
              <div className="flex justify-between items-center text-[10px] text-slate-400 mt-1 px-1">
                <span>{t("Minimum 3 characters", "Minimum 3 characters")}</span>
                <span>{comment.length} / 2000</span>
              </div>
            </div>

            {error && <p className="text-xs font-bold text-rose-500" id="review-error">{error}</p>}

            <div className="flex justify-end gap-3 items-center">
              <button
                type="submit"
                disabled={submitting || comment.trim().length < 3}
                className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white text-xs font-bold transition-all shadow-sm active:scale-95 disabled:opacity-50 cursor-pointer"
                id="submit-review-btn"
              >
                {submitting ? t("Submitting Review...", "Submitting Review...") : t("Submit Review", "Submit Review")}
              </button>
            </div>
          </form>
        ) : (
          <div
            className="p-5 bg-indigo-50/50 dark:bg-indigo-950/20 rounded-2xl border border-indigo-100/40 dark:border-indigo-900/40 text-center text-xs text-slate-600 dark:text-slate-400"
            id="signin-to-review-alert"
          >
            {t(
              "Sign in to write a verified review and share your ratings with the community.",
              "Sign in to write a verified review and share your ratings with the community."
            )}
          </div>
        )}
      </div>

      {/* Reviews List */}
      <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800" id="reviews-list-wrapper">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="space-y-0.5">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              {t("Reviews & Editorial Notes", "Reviews & Editorial Notes")}
            </h4>
            {stats.count > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {stats.count} published
                {stats.customerCount > 0 ? ` · ${stats.customerCount} customer` : ""}
                {stats.officialEditorialCount > 0 ? ` · ${stats.officialEditorialCount} editorial` : ""}
                {stats.systemEditorialCount > 0 ? ` · ${stats.systemEditorialCount} system editorial` : ""}
                {stats.aiEditorialCount > 0 ? ` · ${stats.aiEditorialCount} AI editorial` : ""}
              </p>
            )}
          </div>
          <span className="text-xs text-slate-400">
            {reviews.length > 0 && `${visibleReviews.length} of ${reviews.length}`}
          </span>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs font-bold text-rose-600 dark:text-rose-400" id="review-action-error">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400 animate-pulse" id="reviews-loading">
            {t("Loading feedback...", "Loading feedback...")}
          </div>
        ) : reviews.length === 0 ? (
          <div
            className="py-12 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl"
            id="no-reviews"
          >
            {t("No reviews yet. Be the first to write a review!", "No reviews yet. Be the first to write a review!")}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800" id="reviews-list">
            <AnimatePresence initial={false}>
              {visibleReviews.map((rev) => {
                const isAuthor =
                  Boolean(currentUserId && rev.userId === currentUserId) ||
                  Boolean(currentUserEmail && rev.userEmail && rev.userEmail.toLowerCase() === currentUserEmail.toLowerCase());
                const canModerate = isAuthor || isAdminOrSuperAdmin;
                const isEditing = editingReviewId === rev.id;

                // Safe display name: Never default to "Administrator" unless genuine editorial
                const authorDisplay = rev.userName && rev.userName.trim() ? rev.userName.trim() : "Verified User";
                const avatarUrl =
                  rev.userPhoto && rev.userPhoto.trim()
                    ? rev.userPhoto
                    : `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(authorDisplay)}`;

                return (
                  <motion.div
                    key={rev.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    className="py-6 flex gap-4 first:pt-2 last:pb-2"
                    id={`review-card-${rev.id}`}
                  >
                    <img
                      src={avatarUrl}
                      alt={authorDisplay}
                      className="h-10 w-10 rounded-full object-cover shrink-0 border border-slate-100 dark:border-slate-800 shadow-xs"
                      referrerPolicy="no-referrer"
                      id={`review-avatar-${rev.id}`}
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(authorDisplay)}`;
                      }}
                    />
                    <div className="flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="text-xs font-bold text-slate-900 dark:text-white" id={`review-author-${rev.id}`}>
                            {authorDisplay}
                          </span>

                          {rev.reviewType === "system_editorial" && !rev.aiGenerated ? (
                            <span
                              className="inline-flex items-center gap-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-indigo-200/70 dark:border-indigo-800/60 leading-snug"
                              id={`system-editorial-badge-${rev.id}`}
                            >
                              <FileText className="h-3 w-3 shrink-0" />
                              <span>
                                {!rev.editorialTitle || rev.editorialTitle.trim().toLowerCase() === "system-generated editorial"
                                  ? t("Our editorial team takes a closer look at this application.", "Our editorial team takes a closer look at this application.")
                                  : rev.editorialTitle}
                              </span>
                            </span>
                          ) : Boolean(rev.aiGenerated || rev.reviewType === "ai_editorial") ? (
                            <span
                              className="inline-flex items-center gap-1 bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-violet-200/70 dark:border-violet-800/60"
                              id={`ai-editorial-badge-${rev.id}`}
                            >
                              <Sparkles className="h-3 w-3" />
                              {rev.editorialTitle || t("AI-Generated Editorial Review", "AI-Generated Editorial Review")}
                            </span>
                          ) : rev.isEditorial || rev.reviewType === "editorial" ? (
                            <span
                              className="inline-flex items-center gap-1 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 text-[10px] font-black px-2 py-0.5 rounded-full border border-amber-200/50 dark:border-amber-900/50"
                              id={`editorial-badge-${rev.id}`}
                            >
                              <ShieldCheck className="h-3 w-3" />
                              {rev.editorialTitle || t("Official Store Editorial", "Official Store Editorial")}
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                              id={`verified-reviewer-${rev.id}`}
                            >
                              <CheckCircle className="h-2.5 w-2.5" />
                              {t("Customer Review", "Customer Review")}
                            </span>
                          )}
                        </div>

                        <span className="text-[11px] text-slate-400 font-medium" id={`review-date-${rev.id}`}>
                          {new Date(rev.createdAt).toLocaleDateString(undefined, {
                            year: "numeric",
                            month: "short",
                            day: "numeric"
                          })}
                        </span>
                      </div>

                      {rev.reviewType === "system_editorial" && !rev.aiGenerated && (
                        <p className="text-[10px] text-indigo-600/90 dark:text-indigo-300/80 font-medium">
                          {t(
                            "Our editorial team takes a closer look at this application, highlighting its key features, usability, strengths, and areas worth considering before downloading",
                            "Our editorial team takes a closer look at this application, highlighting its key features, usability, strengths, and areas worth considering before downloading"
                          )}
                        </p>
                      )}

                      {Boolean(rev.aiGenerated || rev.reviewType === "ai_editorial") && (
                        <p className="text-[10px] text-violet-600/90 dark:text-violet-300/80 font-medium">
                          {t(
                            "AI-assisted editorial summary based on published app metadata — not a verified customer purchase review.",
                            "AI-assisted editorial summary based on published app metadata — not a verified customer purchase review."
                          )}
                        </p>
                      )}

                      {/* Stars */}
                      {!isEditing && (
                        <div className="flex items-center gap-1" id={`review-stars-${rev.id}`}>
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`h-3.5 w-3.5 ${
                                s <= rev.rating
                                  ? "fill-amber-400 text-amber-400"
                                  : "text-slate-200 dark:text-slate-700"
                              }`}
                            />
                          ))}
                        </div>
                      )}

                      {/* Review Comment or Edit Form */}
                      {isEditing ? (
                        <form onSubmit={handleSaveEdit} className="space-y-3 pt-2" id={`edit-form-${rev.id}`}>
                          <div className="flex gap-1 items-center">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <button
                                key={s}
                                type="button"
                                onClick={() => setEditRating(s)}
                                className="p-0.5"
                              >
                                <Star
                                  className={`h-5 w-5 ${
                                    s <= editRating ? "fill-amber-400 text-amber-400" : "text-slate-300"
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                          <textarea
                            value={editComment}
                            onChange={(e) => setEditComment(e.target.value)}
                            rows={3}
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                          <div className="flex gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => setEditingReviewId(null)}
                              className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400"
                            >
                              {t("Cancel", "Cancel")}
                            </button>
                            <button
                              type="submit"
                              disabled={isUpdating}
                              className="px-4 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-bold"
                            >
                              {isUpdating ? t("Saving...", "Saving...") : t("Save Changes", "Save Changes")}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <p
                          className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line"
                          id={`review-comment-${rev.id}`}
                        >
                          {rev.comment}
                        </p>
                      )}

                      {/* Helpful and Actions Strip */}
                      {!isEditing && (
                        <div className="flex items-center gap-5 pt-2 text-xs text-slate-400">
                          <button
                            type="button"
                            onClick={() => handleHelpfulClick(rev.id)}
                            disabled={votedHelpful[rev.id]}
                            className={`flex items-center gap-1.5 font-bold transition-colors cursor-pointer ${
                              votedHelpful[rev.id]
                                ? "text-indigo-600 dark:text-indigo-400"
                                : "hover:text-indigo-600 dark:hover:text-indigo-400"
                            }`}
                            id={`like-btn-${rev.id}`}
                          >
                            <ThumbsUp className={`h-3.5 w-3.5 ${votedHelpful[rev.id] ? "fill-current" : ""}`} />
                            <span>
                              {votedHelpful[rev.id] ? t("Helpful", "Helpful") : t("Helpful", "Helpful")} ({rev.helpfulCount || 0})
                            </span>
                          </button>

                          {isAuthor && (
                            <button
                              type="button"
                              onClick={() => handleStartEdit(rev)}
                              className="flex items-center gap-1 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors font-medium"
                              id={`edit-btn-${rev.id}`}
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>{t("Edit", "Edit")}</span>
                            </button>
                          )}

                          {canModerate && (
                            <button
                              type="button"
                              onClick={() => handleDeleteReview(rev.id)}
                              className="flex items-center gap-1 text-rose-500 hover:text-rose-600 transition-colors font-medium ml-auto"
                              id={`delete-btn-${rev.id}`}
                              title={isAdminOrSuperAdmin && !isAuthor ? t("Moderate Review", "Moderate Review") : t("Delete Review", "Delete Review")}
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>{isAdminOrSuperAdmin && !isAuthor ? t("Moderate", "Moderate") : t("Delete", "Delete")}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>

            {/* Pagination / Load More button */}
            {reviews.length > visibleCount && (
              <div className="pt-6 text-center" id="load-more-reviews-container">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + REVIEWS_PAGE_SIZE)}
                  className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-850 text-xs font-bold text-slate-700 dark:text-slate-300 transition-all inline-flex items-center gap-2 cursor-pointer"
                  id="btn-load-more-reviews"
                >
                  <ChevronDown className="h-4 w-4" />
                  <span>{t("Load More Reviews", "Load More Reviews")} ({reviews.length - visibleCount} {t("remaining", "remaining")})</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
