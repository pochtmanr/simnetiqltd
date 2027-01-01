"use client";

import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { useToast } from "@/components/business-os/ui/overlay";

export function useAdminLogout() {
  const toast = useToast();
  const t = useBosT();
  return async () => {
    const result = await businessPost("/api/business-os/auth/logout", {}).catch(() => null);
    if (!result?.ok) return toast(t("auth.errors.logoutFailed"), "bad");
    // Discard the private document and its router cache after the server clears the cookies.
    window.location.replace("/login?next=/admin");
  };
}
