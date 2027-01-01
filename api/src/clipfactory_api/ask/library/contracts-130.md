## 130. TikTok from a Windows PC (owner request, 2027-01-01)

PC or Mac.

The owner's words: "can you make sure that it's on my PC instead ... it's a Windows machine". The same helper
(`mac/tiktok-helper`, names unchanged), version 1.5.0, runs on Windows 10 (2018) or newer. §47, §110, §119 and §128
hold as written (never twice, account checks, separate accounts). The Mac behaves as before. This replaces "Mac only"
in §110.

* **Download.** `/helper/Clip-Factory-TikTok-Helper-Windows.zip` holds `Install TikTok on my PC.cmd`, which fetches
  `windows/install-for-me.ps1` from main. It needs Google Chrome, brings a pinned Node (checked against SHASUMS) and
  needs no admin. Unsigned: "More info", then "Run anyway". Built and checked by the §110 scripts.
* **Folder.** `%LOCALAPPDATA%\Clip Factory TikTok`: `app\`, `node\`, `chrome\` profiles, `videos\` (deleted after
  posting), `secrets\`, `state.json`, `settings.json`, `helper.log`, `events.log`, `member`. `CF_TT_*` still override.
  The installer always writes `member`.
* **Secrets.** DPAPI (CurrentUser) through PowerShell, one file per account, only over stdin and stdout.
* **Timer.** Task Scheduler task `Clip Factory TikTok helper`: every minute, only while signed in, no admin, one at a
  time, on battery too, 2 hour limit, no window (`conhost --headless`). An update or removal waits for a running post.
* **Chrome.** It says truthfully that it is Windows (1920×1080, scale 1). Only the owner's own turn shows a window.
  While it works, the PC does not idle-sleep.
* **Device and words.** A PC's device id is `pc-<uuid>` (a Mac's `mac-<uuid>`). Both public helper objects carry
  `computer: "mac" | "windows"`, read from the id (a stop names the computer that stopped); nothing new is stored or
  pinged. The wire and stored texts keep saying "Mac"; only what a person reads says "PC" (web `forComputer`, helper
  `forPerson`, API `helper_words`).
* **The PC must be on, awake, online and signed in**, or nothing posts. Set sleep to Never while plugged in.
* **One computer.** Never both. Switching, in this order:
  1. On the Mac, wait until nothing says Posting and nothing needs the owner.
  2. Turn the Mac's helper off, keeping its logins:
     `"$HOME/Library/Application Support/Clip Factory TikTok/app/uninstall.sh"`. Pausing is not enough: a paused
     helper still checks in.
  3. On the PC: Settings › Posting › Your Mac posts TikTok › Use another computer › Download for Windows. Open the
     zip, double-click the file, log in to TikTok and to Clip Factory.
  4. Wait for the check-in, then post one clip as the test. Not working? Remove the PC's helper
     (in PowerShell: `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Clip Factory TikTok\app\windows\uninstall.ps1"`),
     then set the Mac up again.
* **A new computer starts empty.** Its ledger, spacing, backlog hold and Clips Funded earlier ids are its own. The
  3-post trial (lifted by the owner) does not apply on a PC. A Mac post that was pressed and not confirmed is not
  looked for by the PC: settle it before switching.
* **Not proven.** CI (`windows-helper`) installs, runs the timer and one signed-out tick and removes it. The login
  window, a real post and the notification are checked on the owner's PC. Offline coverage:
  `mac/tiktok-helper/test/windows.test.js`, `web/test/computerWords.test.ts`, `api/tests/test_tiktok_mac.py`.
