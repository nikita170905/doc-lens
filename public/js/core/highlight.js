export function highlightVerticalExtent(baseline, fontSize) {
  return [baseline - 0.2 * fontSize, baseline + 0.85 * fontSize];
}

export function highlightPercentRect(x1, y1, x2, y2, width, height) {
  return {
    left: `${(Math.min(x1, x2) / width) * 100}%`,
    top: `${(Math.min(y1, y2) / height) * 100}%`,
    width: `${(Math.abs(x2 - x1) / width) * 100}%`,
    height: `${(Math.abs(y2 - y1) / height) * 100}%`,
  };
}
