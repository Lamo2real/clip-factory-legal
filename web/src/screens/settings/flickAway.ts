// Throw away from a list (the owner's recording, 2026-12-21): a copy of the row tips and fades off while the rows under
// it glide up into its place. Only a picture: the throw itself already happened, and calm motion shows none of it.
export function flickAway(row: Element | null | undefined) {
  if (!(row instanceof HTMLElement) || typeof row.animate !== "function") return;
  if (document.documentElement.classList.contains("reduce-motion") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = row.getBoundingClientRect();
  const ghost = row.cloneNode(true) as HTMLElement;
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  for (const el of [ghost, ...ghost.querySelectorAll("[id], [data-clip], [data-help]")]) {
    el.removeAttribute("id");
    el.removeAttribute("data-clip");
    el.removeAttribute("data-help");
  }
  const list = row.parentElement;
  if (!list) return;
  // The list's parent holds the copy, so React's own rows are left alone.
  const holder = list.parentElement ?? list;
  holder.style.position ||= "relative";
  const hold = holder.getBoundingClientRect();
  Object.assign(ghost.style, { position: "absolute", left: `${box.left - hold.left}px`, top: `${box.top - hold.top}px`, width: `${box.width}px`, margin: "0", pointerEvents: "none", listStyle: "none" });
  const below: Element[] = [];
  for (let next = row.nextElementSibling; next; next = next.nextElementSibling) below.push(next);
  holder.appendChild(ghost);
  const out = ghost.animate(
    [
      { opacity: 1, transform: "none" },
      { opacity: 0, transform: "translateX(-28px) rotate(-3deg)" },
    ],
    { duration: 240, easing: "cubic-bezier(.2,.7,.2,1)", fill: "forwards" },
  );
  out.onfinish = () => ghost.remove();
  for (const el of below) el.animate([{ translate: `0 ${box.height}px` }, { translate: "0 0" }], { duration: 240, easing: "cubic-bezier(.2,.7,.2,1)" });
}
