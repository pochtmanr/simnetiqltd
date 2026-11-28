"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button, Notice } from "@/components/business-os/ui/primitives";

export default function AdminError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="bos bos-app">
      <div className="flex flex-col items-start gap-3 p-6">
        <Notice tone="bad" action={<Button size="sm" onClick={() => retry()}>Try again</Button>}>
          This page hit an error and could not be shown.
        </Notice>
        <Link className="bos-caption bos-link" href="/admin">
          Back to admin
        </Link>
      </div>
    </div>
  );
}
