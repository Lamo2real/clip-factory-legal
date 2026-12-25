## 127. Phone install steps

Owner request, 2026-12-25.

- The steps match the browser in hand (`iosWay` in `web/src/lib/device.ts`, from Safari's own `Version/`; the "OS 18_7" part is frozen):
  - iPhone, Safari 27 and later: the lines at the left of the address, Share, View More, Add to Home Screen, Add, open it. Tapped through on iOS 27.2 in the simulator.
  - iPhone, Safari 26: the three dots at the right of the address, then Share (from published guides, not tapped through).
  - iPad and older iPhones: Share itself. Chrome on iPhone: its own Share. A page inside another app: "Open this page in Safari first" and Copy the link.
  - Android: the one Install button when the browser offers it, else the menu steps; Samsung Internet has its own.
- Gone once it is there: inside the installed app always, and after `appinstalled` on Android. Safari never tells a page that it was added, so the steps end with "It's on my phone", which hides every Get the app in that browser (`cf.installed`). `/get-app` can take it back.
- "Show me" on Home no longer hides the banner for 30 days; only "Not now" does.
