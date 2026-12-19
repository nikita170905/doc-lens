// Text on a page normally runs one way. Items running another way by more than this many degrees, when they
// are a minority of the page's characters, are overlays such as diagonal watermarks and are dropped.
const MAX_ANGLE_DIFFERENCE = 15;
const angleOf = (it) => (Math.atan2(it.transform[1], it.transform[0]) * 180) / Math.PI;
const angleGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

function dropMinorityOrientation(pdfItems) {
  const buckets = new Map();
  for (const it of pdfItems) {
    if (typeof it.str !== "string" || !it.str.trim()) continue;
    const bucket = Math.round(angleOf(it) / 10) * 10;
    buckets.set(bucket, (buckets.get(bucket) || 0) + it.str.trim().length);
  }
  if (buckets.size < 2) return pdfItems;
  const dominant = [...buckets.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return pdfItems.filter((it) => typeof it.str !== "string" || !it.str.trim() || angleGap(angleOf(it), dominant) <= MAX_ANGLE_DIFFERENCE);
}

export function pdfTextItemsToLayoutItems(pdfItems, page) {
  const items = [];
  for (const it of dropMinorityOrientation(pdfItems)) {
    if (typeof it.str !== "string") continue;
    const size = Math.hypot(it.transform[2], it.transform[3]);
    items.push({
      str: it.str,
      x: it.transform[4],
      y: it.transform[5],
      w: it.width,
      h: it.height || size,
      fontSize: size,
      page,
      ...(typeof it.fontName === "string" ? { font: it.fontName } : {}),
    });
  }
  return items;
}
