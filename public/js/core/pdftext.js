export function pdfTextItemsToLayoutItems(pdfItems, page) {
  const items = [];
  for (const it of pdfItems) {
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
    });
  }
  return items;
}
