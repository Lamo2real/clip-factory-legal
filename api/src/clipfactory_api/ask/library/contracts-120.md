## 120. GPT 6.3 Astra for clip jobs (2026-12-23)

Settings offers it after Opus 5.6 (§23.1), on Converse. Its `requestShape` in `config/models.json` sets: no cache
points or forced `toolChoice`; tools refused at any turn become a plain JSON request, and a JSON text answer then
counts (Claude is held to its tool call); retries send no reasoning block or toolResult `status`; no Agent SDK; every
call asks for at least 16,000 output tokens. Its first call carries a nested schema and a picture, and any failure of
it (not only an unavailable model) gives way to the default model (`modelWanted`). The moment search asks for enough
moments for the owner's clip target and names the video's language. Refused pictures or documents are dropped before
any words, and the captions step says so. A refused captions request or a full answer gives the template captions. The
API reads "GPT couldn't check the campaign's rules" as unchecked, like Claude's (§38.13). A PDF goes as its words and JPEG pictures, after
the owner's images, and the job says when part is unread. A missing Marketplace subscription falls back like any
unavailable model. A call above 272,000 input tokens is priced on its own `-long` line. Step words say GPT.
