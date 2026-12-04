import "server-only";
import { jsonError } from "@/lib/business-os/auth/http";

/** HTTP answer for an Ask store error code. */
export function askError(code: string) {
  if (code === "thread_missing") return jsonError(code, 404);
  if (code === "forbidden") return jsonError(code, 403);
  if (code === "unavailable") return jsonError(code, 500);
  return jsonError(code, 400);
}
