import { createElement, type ReactElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { BosI18nProvider } from "@/components/business-os/i18n-provider";
import type { BosDictionary } from "@/lib/business-os/t";
import en from "@/messages/business-os/en.json";

export function bosWrap(children: ReactElement): ReactElement {
  return createElement(BosI18nProvider, { locale: "en", dictionary: en as BosDictionary }, children);
}

export async function bosStaticMarkup(element: ReactElement): Promise<string> {
  const stream = await renderToReadableStream(bosWrap(element));
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let html = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    html += decoder.decode(value);
  }
  return html;
}