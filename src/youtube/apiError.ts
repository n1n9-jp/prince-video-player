export const QUOTA_EXCEEDED_MESSAGE =
  "YouTube Data API の本日の割り当てを使い切りました。太平洋時間の午前0時にリセットされます。";

const QUOTA_REASONS = new Set(["quotaExceeded", "dailyLimitExceeded"]);

export type YoutubeErrorBody = {
  error?: { message?: string; errors?: { reason?: string }[] } | string;
};

// Google の直接応答も Worker 代理の応答も、割り当て超過は 403 と error.errors[].reason で届く。
export function isQuotaExceeded(status: number, body: YoutubeErrorBody | null | undefined): boolean {
  if (status !== 403) return false;
  const error = body?.error;
  if (!error || typeof error !== "object" || !Array.isArray(error.errors)) return false;
  return error.errors.some((entry) => typeof entry?.reason === "string" && QUOTA_REASONS.has(entry.reason));
}

export function youtubeErrorMessage(body: YoutubeErrorBody, status: number, fallback: string): string {
  if (isQuotaExceeded(status, body)) return QUOTA_EXCEEDED_MESSAGE;
  const error = body.error;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object" && error.message?.trim()) return error.message;
  return `${fallback}（${status}）`;
}
