## Make more like a hit

A follow-up job ([CONTRACTS.md §77](CONTRACTS.md#77-make-more-like-a-hit-when-a-clip-goes-viral-study-it-and-make-1-more-like-it-owner-request-2026-12-14))
carries an internal `followUp` (the hit, its numbers, a blueprint and the parts of the video already used), read by
`agent/src/clipfactory_agent/followup.py`. On the first try the agent copies the posted hit into `refs/` as a §57
reference video (`origin {kind: "viral"}`, at most 3 kept, never counted in the owner's own) and waits up to 5 minutes
for its analysis; then the hit's measured style is **pinned**: `editstyle.build(pin=refId)` uses that one reference
alone for the render, under its own heading, instead of the owner's mix. Every model call gets a `<your_hit>` section
after the skills; the agent picks one new moment scoring 6 or more that reuses no part already cut (`new_moment`), or
cuts the hit's own moment again (`same_moment`). The clip's `followUpOf` says which; it goes to Review and is never
posted by the agent.
