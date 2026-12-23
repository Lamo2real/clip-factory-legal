// One soft highlight over the box a value was just pasted into (styles/setup.css .paste-flash). It goes right after the
// input, takes the input's own place and size, fades once and is only a picture: nothing waits for it.
function place(el: HTMLSpanElement | null) {
  const box = el?.previousElementSibling;
  if (!el || !(box instanceof HTMLElement)) return;
  Object.assign(el.style, { left: `${box.offsetLeft}px`, top: `${box.offsetTop}px`, width: `${box.offsetWidth}px`, height: `${box.offsetHeight}px` });
}

export function PasteFlash() {
  return <span className="paste-flash" ref={place} aria-hidden="true" />;
}
