// While an answer streams, markdown that has opened but not closed yet is held back (docs/CONTRACTS.md §79): a `**`
// with no partner, a lone `*`, a half `[words](` link. Without this a word flashes in bold, plain, then bold again, or
// a link's raw brackets show for a moment. The held part appears the moment it closes, and nothing is held once the
// answer is done. Code (fenced or inline) is left alone: a `*` inside code is just a star.

/** The streamed text up to the last point where every bold, italic and link has closed. */
export function settledMarkdown(text: string): string {
  let cut = text.length;
  let inFence = false;
  let inCode = false;
  let bold = -1;
  let italic = -1;
  let link = -1;
  let lineStart = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (lineStart && text.startsWith("```", i)) {
      inFence = !inFence;
      i += 2;
      lineStart = false;
      continue;
    }
    if (c === "\n") {
      lineStart = true;
      continue;
    }
    const atStart = lineStart;
    lineStart = false;
    if (inFence) continue;
    if (c === "`") {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "*") {
      if (text[i + 1] === "*") {
        bold = bold < 0 ? i : -1;
        i++;
        continue;
      }
      // "* item" at the start of a line is a list bullet, not an italic.
      if (atStart && text[i + 1] === " ") continue;
      italic = italic < 0 ? i : -1;
      continue;
    }
    if (c === "[" && link < 0) {
      link = i;
      continue;
    }
    if (c === "]" && link >= 0) {
      // "[1]" (a source chip) or "[words]" closes here; "[words](" waits for its ")".
      if (text[i + 1] !== "(") link = -1;
      continue;
    }
    if (c === ")" && link >= 0) link = -1;
  }
  for (const at of [bold, italic, link]) if (at >= 0 && at < cut) cut = at;
  return cut < text.length ? text.slice(0, cut).trimEnd() : text;
}
