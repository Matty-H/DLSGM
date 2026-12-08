---
paths:
  - "src/main/wishlist.ts"
  - "src/main/followed-circles.ts"
  - "src/renderer/src/lib/collections.ts"
  - "src/renderer/src/lib/creators.ts"
  - "src/renderer/src/lib/filterManager.ts"
  - "src/renderer/src/lib/wishlist.ts"
  - "src/renderer/src/lib/followedCircles.ts"
  - "src/renderer/src/components/Collection*/**"
  - "src/renderer/src/components/WishlistScreen/**"
  - "src/renderer/src/components/FollowedCircles/**"
  - "src/renderer/src/components/HomeScreen/**"
---

# Collections, liste de souhaits, cercles suivis

- Collections: the ordered list lives in settings (`collections: {id, name}[]`), membership in each cache entry (`collections: string[]`). Deleting a collection only removes it from the list; stale IDs in entries are ignored (IDs are random and never reused), so no whole-cache rewrite is needed. "À finir" (play time > 0 and not `completed`), "Jamais lancés" and "Finis" are computed (`lib/collections.ts`), not stored. A user collection may also carry `rules` (`{ groups: CollectionCondition[][], exclude: CollectionCondition[] }`): a game is in it if added by hand **or** it matches (some group whose conditions — "avec"/"sans" on DLsite tag by Japanese key, personal tag, work type, `completed`, `playTime` (value = threshold in minutes: at least, or less than with `negate`) or a creator field, circle/brand by `maker_id` — all hold) and no exclusion. No non-empty group = the rules add nothing (never the whole library). Rule-only members can't be unticked by hand (game page / picker show them locked). Membership is always computed through `isInUserCollection` (library filter, home shelves), never by reading `entry.collections` alone. Collection content, rules and home-shelf display (`homeShelves`: hidden / card size per shelf key) are edited in Settings › Collections et tags (with the tag translation editor below them); the manual game picker writes to entries immediately, the rest waits for "Enregistrer". `lib/creators.ts` holds the creator-field helpers so `collections.ts` and `filterManager.ts` don't import each other (a cycle there silently empties `RULE_FIELD_LABELS`).
- Wishlist (`src/main/wishlist.ts`): its own store (`wishlist.db`, one document per ID), never the game cache — a cache entry means a library game and is never purged. An ID leaves the list manually, or automatically in `Wishlist.list()` as soon as `<destinationFolder>/<ID>` exists; adding an ID already in the library is refused. A failed fetch (region lock, unknown ID) keeps the ID with its `error` for a retry. Covers live in `img_cache/_wishlist/<ID>.jpg`; `reset-image-cache` skips `_`-prefixed dirs (never a game ID).
- Followed circles (`src/main/followed-circles.ts`, `followed-circles.db` one doc per maker ID, Wishlist tab › `FollowedCircles`): announces and new releases read from the circle's **public DLsite profile page** (`/<site>/circle/profile/=/maker_id/<id>.html?locale=ja_JP`, no account; site = the game's `platform`): `dt.work_name` with an `/announce/` link + `.expected_date` = announce, `li[data-list_item_product_id]` = on sale, newest first (parser checked on real pages). **The first check of a circle only records a baseline** — its existing catalogue never shows as new; announces are always shown. A failed check keeps known works and notes the error. Checked one circle at a time, 2 s apart, at most once a day (one minute after startup, then hourly re-evaluation), or « Vérifier maintenant »; concurrent calls share the running check. `followLibraryCircles` (off by default) auto-follows the circles of present games; unfollowing an auto-followed circle keeps it as `muted` so it isn't re-added. Games already in the library are hidden from the feed; « Ajouter aux souhaits » goes through the wishlist.
