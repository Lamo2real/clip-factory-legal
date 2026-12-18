// Saves a text the page made (the People list as a CSV) as a file, in the browser. Nothing is sent anywhere.

/** A byte-order mark first, so a spreadsheet reads names with accents right. */
export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  const blob = new Blob(["﻿", text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // The click has started the save; the address can go a moment later.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
