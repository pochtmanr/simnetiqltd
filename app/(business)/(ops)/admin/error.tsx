"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { Button, Notice } from "@/components/business-os/ui/primitives";

export default function AdminError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useBosT();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="bos bos-app">
      <div className="flex flex-col items-start gap-3 p-6">
        <Notice tone="bad" action={<Button size="sm" onClick={() => retry()}>{t("errors.admin.retry")}</Button>}>
          {t("errors.admin.body")}
        </Notice>
        <Link className="bos-caption bos-link" href="/admin">
          {t("errors.admin.back")}
        </Link>
      </div>
    </div>
  );
}