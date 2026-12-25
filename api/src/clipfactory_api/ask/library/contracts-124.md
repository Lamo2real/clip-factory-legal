## 124. Own keys: anyone sets up posting like the owner did (owner request, 2026-12-25)

Members bring their own developer app (BR-116, ADR-189).

The owner: "the same process I had setting this up, Clip Factory, for myself ... any other person should be able to do
it the same". Changes §109 M2 and §110 S1 for posting keys only. The owner's secret names, data, tokens and flow do not
change, and nothing a person already connected changes.

- K1. A member's app: `cf-prod/platforms/users/{sub}/{platform}/app`. No new AWS grant.
- K2. Members only: each platform of `GET /v1/setup` and `GET /v1/setup/{p}` adds `keysMode` ("shared"|"own") and `sharedAvailable`.
- K3. `sharedAvailable`: the owner's keys are saved, no shared gate is "action", and for instagram and facebook (meta) and tiktok the review word is "approved".
- K4. No stored choice: "own" if the member saved keys; else "shared" if available or already connected through the shared app; else "own".
- K5. `PATCH /v1/setup/{p} {keysMode}`: members only (owner 400). "shared" with neither availability nor a shared connection: 409. Ticking a step or saving keys in own mode stores "own".
- K6. Own mode: keys, ticks, gates and files are the member's. Shared mode: `keys` is `{saved}`, and PUT/DELETE keys is 409 `shared_mode`.
- K7. New or deleted own keys disconnect only an account connected through the own app.
- K8. A member's tokens carry `appChoice` and `appClientId` from the single-use OAuth state item; no stamp means shared. An own-app Account has `appChoice: "own"`.
- K9. A token is used, refreshed, revoked and kept alive only with its app. App gone or replaced: `needs_reconnect`, never another app.
- K10. Own-app budgets are `RATE#{platform}#{sub}`; the shared app stays `RATE#{platform}`.
- K11. Members also claim the handle (`ACCTOWNER tiktok#{handle}`, `instagram#@{handle}`) and are compared with the owner's, including the Mac helper's. Own-app TikTok with no handle: `no_accounts`.
- K12. Verification file, members: the one line `tiktok-developers-site-verification=…`, `ACCTOWNER ttfile#{name}`, never the owner's name, at most 3, delete only their own.
- K13. Deleting a person: revoke, then delete app secrets, their files and their budget items.
- K14. Ask gives a member in own mode the setup steps.
- K15. "Allow payment reading" is owner only (403 `owner_only`).
- K16. A claim that is refused (a handle, or a Facebook login that is someone else's) leaves the person's old connection
  and its claims exactly as they were. A member never gets the owner's scope: without the owner pointer the keys routes
  answer 503.

Screens (members):

- W1. Shared mode: one tap **Connect** is the main button, with a quiet "Use my own keys" under it.
- W2. Own mode, or no one tap yet: "Set up {platform}" opens the owner's guide (same step ids, order and titles, ring,
  keys, Check it, TikTok's file). No Get paid. "Use one tap instead" shows when it is possible.
- W3. TikTok: "Set up on my Mac" stays first. A TikTok that posts from the Mac keeps the simple page.
- W4. The floating list reminds a member only of places they started with their own app. A skipped one can be un-skipped.
- W5. A member's guide never speaks as the owner and never names Money, campaigns or the owner. `values.ownerEmail` is
  the member's own.
