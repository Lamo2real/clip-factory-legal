// The small editor for the owner's emails (docs/CONTRACTS.md §112): bold, italic, a link, a list and one big heading.
// It is a plain editable box (no library). Pasted text goes in as plain text, so no stray styles come along. What it makes
// is simple HTML (p br b strong i em a ul ol li h2); the server cleans it again, so nothing here is trusted.
import { useId, useRef, useState } from "react";
import { Button } from "../../../components/ui.tsx";

/** True when a link is something an email may carry: https only. */
export function linkProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return "Type the web address.";
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
    if (u.protocol !== "https:") return "Links must start with https://";
    if (!u.hostname.includes(".")) return "That does not look like a web address.";
    return null;
  } catch {
    return "That does not look like a web address.";
  }
}

export function normalLink(text: string): string {
  const t = text.trim();
  return /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
}

/** True when the HTML has no words in it (an empty box, or only empty paragraphs and breaks). */
export function bodyEmpty(html: string): boolean {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent ?? "").trim().length === 0;
}

export function RichText({ onChange, label }: { onChange: (html: string) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);
  const [linking, setLinking] = useState(false);
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();

  const report = () => onChange(box.current?.innerHTML ?? "");
  function run(command: string, value?: string) {
    box.current?.focus();
    try {
      document.execCommand(command, false, value);
    } catch {
      /* a browser without it: the box still takes plain typing */
    }
    report();
  }
  function remember() {
    const sel = window.getSelection();
    saved.current = sel && sel.rangeCount && box.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
  }
  function addLink() {
    const bad = linkProblem(address);
    if (bad) {
      setProblem(bad);
      return;
    }
    box.current?.focus();
    const sel = window.getSelection();
    if (saved.current && sel) {
      sel.removeAllRanges();
      sel.addRange(saved.current);
    }
    const href = normalLink(address);
    if (sel && sel.isCollapsed) run("insertHTML", `<a href="${href.replace(/"/g, "%22")}">${href.replace(/[<>&]/g, "")}</a>`);
    else run("createLink", href);
    setLinking(false);
    setAddress("");
    setProblem(null);
  }

  // The buttons never take the focus (so the words picked in the box stay picked).
  const keep = { onMouseDown: (e: React.MouseEvent) => e.preventDefault() };
  return (
    <div className="rte">
      <div className="rte__bar" role="toolbar" aria-label="Format">
        <Button size="sm" variant="glass" aria-label="Bold" onClick={() => run("bold")} {...keep}>
          <b>B</b>
        </Button>
        <Button size="sm" variant="glass" aria-label="Italic" onClick={() => run("italic")} {...keep}>
          <i>I</i>
        </Button>
        <Button size="sm" variant="glass" onClick={() => run("formatBlock", "h2")} {...keep}>
          Big
        </Button>
        <Button size="sm" variant="glass" onClick={() => run("insertUnorderedList")} {...keep}>
          List
        </Button>
        <Button
          size="sm"
          variant="glass"
          icon="link"
          onClick={() => {
            remember();
            setLinking((v) => !v);
          }}
          {...keep}
        >
          Link
        </Button>
      </div>
      {linking ? (
        <div className="rte__link">
          <label className="field__label" htmlFor={`${id}-a`}>
            Web address
          </label>
          <input
            id={`${id}-a`}
            className="input"
            type="url"
            inputMode="url"
            autoCapitalize="off"
            placeholder="https://"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addLink();
              }
            }}
          />
          {problem ? <p className="form-error">{problem}</p> : null}
          <Button size="sm" variant="primary" onClick={addLink}>
            Add link
          </Button>
        </div>
      ) : null}
      <div
        ref={box}
        className="rte__edit user-text"
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        spellCheck
        data-placeholder="Write your email here"
        onInput={report}
        onBlur={report}
        onPaste={(e) => {
          e.preventDefault();
          const text = e.clipboardData.getData("text/plain");
          if (text) run("insertText", text);
        }}
      />
    </div>
  );
}

/** Empties the box (after a send). */
export function clearRichText(root: ParentNode | null) {
  const el = root?.querySelector<HTMLElement>(".rte__edit");
  el?.replaceChildren();
}
