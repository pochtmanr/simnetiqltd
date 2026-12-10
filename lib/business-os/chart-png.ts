/**
 * A chart on screen as a PNG, without a library. The chart's colours live in CSS
 * (custom properties and class rules), which a standalone SVG cannot see, so the
 * computed values are written onto a copy before it is drawn on a canvas.
 */

const COPIED = ["fill", "fill-opacity", "stroke", "stroke-opacity", "stroke-width", "stroke-dasharray", "stop-color", "stop-opacity", "opacity", "font-size", "font-weight", "text-anchor"];
const SYSTEM_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export type ChartPngLegend = { label: string; /** A CSS colour or var(), resolved against the chart. */ color: string; dashed?: boolean };

function solidBackground(from: Element): string {
  for (let node: Element | null = from; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor;
    if (color && color !== "transparent" && !/,\s*0\)$/.test(color) && !/\/\s*0\)$/.test(color)) return color;
  }
  return "#fff";
}

/** Resolves var() and other CSS-only colours to something a canvas accepts. */
function resolveColor(root: HTMLElement, color: string): string {
  const probe = document.createElement("span");
  probe.style.color = color;
  root.appendChild(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  return resolved;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("chart image failed to load"));
    image.src = src;
  });
}

/** Draws the chart inside `root` with a title, a subtitle and a legend above it. */
export async function chartPng(root: HTMLElement, options: { title: string; subtitle?: string; legend?: ChartPngLegend[] }): Promise<Blob> {
  const svg = root.querySelector<SVGSVGElement>("svg.recharts-surface");
  if (!svg) throw new Error("no chart to draw");
  const box = svg.getBoundingClientRect();
  const width = Math.round(box.width);
  const height = Math.round(box.height);

  const clone = svg.cloneNode(true) as SVGSVGElement;
  const live = [svg, ...svg.querySelectorAll<SVGElement>("*")];
  const copy = [clone, ...clone.querySelectorAll<SVGElement>("*")];
  live.forEach((node, i) => {
    const style = getComputedStyle(node);
    for (const property of COPIED) copy[i].style.setProperty(property, style.getPropertyValue(property));
  });
  clone.querySelectorAll(".recharts-tooltip-cursor, .recharts-active-dot").forEach((node) => node.remove());
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.style.fontFamily = SYSTEM_FONT;
  const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`);

  const frame = root.closest<HTMLElement>(".bos-sheet__panel, .bos-card") ?? root;
  const ink = getComputedStyle(frame).color;
  const dim = getComputedStyle(root).color;
  const font = getComputedStyle(frame).fontFamily || SYSTEM_FONT;
  const legend = options.legend ?? [];
  const pad = 24;
  const head = 28 + (options.subtitle ? 20 : 0) + (legend.length ? 26 : 0) + 8;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = (width + pad * 2) * scale;
  canvas.height = (height + head + pad * 2) * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.scale(scale, scale);
  ctx.fillStyle = solidBackground(frame);
  ctx.fillRect(0, 0, width + pad * 2, height + head + pad * 2);
  ctx.textBaseline = "middle";

  let y = pad + 12;
  ctx.fillStyle = ink;
  ctx.font = `600 16px ${font}`;
  ctx.fillText(options.title, pad, y);
  y += 24;
  if (options.subtitle) {
    ctx.fillStyle = dim;
    ctx.font = `400 12px ${font}`;
    ctx.fillText(options.subtitle, pad, y);
    y += 20;
  }
  if (legend.length) {
    ctx.font = `400 12px ${font}`;
    let x = pad;
    for (const item of legend) {
      const color = resolveColor(root, item.color);
      if (item.dashed) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 14, y);
        ctx.stroke();
        ctx.setLineDash([]);
        x += 20;
      } else {
        ctx.fillStyle = color;
        ctx.fillRect(x, y - 4, 8, 8);
        x += 14;
      }
      ctx.fillStyle = dim;
      ctx.fillText(item.label, x, y);
      x += ctx.measureText(item.label).width + 16;
    }
  }
  ctx.drawImage(image, pad, pad + head, width, height);

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no image"))), "image/png"));
}
