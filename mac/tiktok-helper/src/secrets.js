// 1.5.0: the helper's secrets on Windows (a Mac keeps them in its Keychain: auth.js and login.js). One file per item,
// locked by DPAPI to this Windows account (CurrentUser). The secret only ever goes through PowerShell's stdin and
// stdout: never a command line, an environment variable, a temporary file or a log.
import fs from "node:fs";
import path from "node:path";

import { packText, retryHeld, runPowerShell, unpackText } from "./platform.js";

const script = (verb) =>
  [
    "Add-Type -AssemblyName System.Security",
    "$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())",
    `$out = [Security.Cryptography.ProtectedData]::${verb}($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    "[Console]::Out.Write([Convert]::ToBase64String($out))",
  ].join("\n");
export const PROTECT = script("Protect");
export const UNPROTECT = script("Unprotect");

/**
 * The same three answers as the Keychain code: read() gives the item, null when there is none, undefined when it
 * could not be read. ``run`` is platform.js runPowerShell (a fake in tests).
 */
export function dpapiStore(dir, { run = runPowerShell } = {}) {
  const fileOf = (account) => {
    if (!/^[a-z0-9-]+$/.test(account)) throw new Error("Not an item name.");
    return path.join(dir, `${account}.dpapi`);
  };
  return {
    async read(account) {
      const file = fileOf(account); // a bad name is a bug: it throws
      let locked;
      try {
        locked = retryHeld(() => fs.readFileSync(file, "utf8")).trim();
      } catch (e) {
        return e.code === "ENOENT" ? null : undefined;
      }
      try {
        return unpackText(await run(UNPROTECT, { input: locked })) || undefined;
      } catch {
        return undefined;
      }
    },
    /** Written whole or not at all (temporary file of the locked bytes, then rename). */
    async write(account, value) {
      const file = fileOf(account);
      const locked = await run(PROTECT, { input: packText(value) });
      if (!locked) throw new Error("Windows did not lock it.");
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, locked, { mode: 0o600 });
      retryHeld(() => fs.renameSync(tmp, file));
    },
    async remove(account) {
      retryHeld(() => fs.rmSync(fileOf(account), { force: true }));
    },
  };
}
