---
paths:
  - "src/main/dlsite-fetcher.ts"
  - "src/main/dlsite-net.ts"
  - "src/main/genre-translations.ts"
  - "src/renderer/src/lib/dataFetcher.ts"
  - "src/renderer/src/lib/genreNames.ts"
  - "tests/main/dlsite*.test.ts"
---

# Fiches DLsite

## Récupération

`fetchWork` (`src/main/dlsite-fetcher.ts`) fetches every work **in Japanese, the language of truth** (DLsite is a Japanese site with a mostly Japanese creator community), then optionally the English pages for translations only (`work_name_en`, `circle_en`, and genre pairs JP → EN matched by DLsite genre ID `/genre/<id>/`, never by position; an English failure never fails the fetch). Each locale does two unauthenticated HTTP requests — a JSON ajax endpoint (`.../product/info/ajax`) for core fields (name, image, age category, work type, registration date), then an HTML page fetch (`.../work/...` falling back to `.../announce/...` for not-yet-released titles) parsed with `cheerio` for the rest (circle/brand/publisher/label, genre, cast/staff lists, file format/size, sample images, description). Missing fields are `null` (verified against live DLsite responses and the original Python script's actual output — the `"N/A"` string some might expect never actually appears, since every field is a real, just-possibly-`None`, attribute upstream). DLsite redesigned the work page (seen 2026-12-16): `dt`/`dd` blocks (`.c-productInfo__item`) instead of the `work_maker` / `work_outline` tables, sample images in the JSON-LD `Product` block; both layouts are parsed. Works reserved to logged-in users (`work-restricted-message`) only give their maker (JSON-LD). A fetched page where no maker is found **fails the fetch** (else a site change silently empties entries), and an update never writes a `null` over a known maker, genre list, format, size or description. Every internet request of main goes through `appFetch` / `dlsiteFetch` (`src/main/dlsite-net.ts`, Electron's `net.fetch`), **never Node's `fetch`/`https`**, which ignore every proxy and report only "fetch failed" (VPN modes: `.claude/rules/reseau.md`). Exposed to the renderer via the `fetch-game-metadata` IPC channel; there is no more generic script-runner channel and no Python/pip prerequisite.

**A page that DLsite doesn't give is an error, never an empty record** (seen 2026-12-18 from France: RJ01145932 has an ajax answer but both HTML pages answer 404). `fetchWorkHtml` returns `null` only when `work` **and** `announce` are both 404, and `fetchWork` then throws `NoProductInfoError` (same class and same VPN-only handling as an empty ajax, `reseau.md`); any other status (5xx, 429, 403) is a plain error that says nothing about the work and flags nothing. Before this, a 404 gave a « successful » record with no maker, genre or sample images, which no VPN fallback ever saw (nothing had failed) and which a merge-only update could never fill.

**Records saved without a maker are completed by the scan** (`completeMissingCreators`, `lib/dataFetcher.ts`, called by `scanGames` after the new games): a DLsite entry (not Steam/Custom/maker ID, not `manuallyEdited`, not `fetchFailed`) with no `circle`/`brand`/`publisher`/`label` goes through `updateEntryMetadata` (merge: nothing known is erased, missing sample images are fetched), 2 at a time; a direct empty answer flags the entry `vpnOnly` and the call is repeated, which main then sends through the VPN. A failure leaves the entry as it was and is retried by the next scan — except an answer that stays empty **both directly and through the VPN**, which sets `absentFromDlsite` on the entry (`reseau.md`): `lacksCreator` then skips it, so a removed work no longer costs requests at every scan. Origin of those entries: records written on 2026-12-16 while the page redesign wasn't parsed yet (description = DLsite's generic one), and 404 pages as above.

## Mise à jour de toutes les fiches

"Mettre à jour toutes les fiches" (Settings › Storage, `updateAllMetadata` in `lib/dataFetcher.ts`) re-fetches every entry (JP + EN) after a `snapshot-cache` copy (`userData/db_backups`, last 5): merge-only, only on success, never touching `work_image`/`sample_images` (files and manual image edits stay aligned) or personal fields, and skipping `fetchFailed` entries and manually edited ones (`manuallyEdited`, set by ManualEditForm and cleared by a single-game forced refetch; older manual edits are recognized by `author` being a plain string, which DLsite never returns). Region-locked works (empty ajax response outside Japan) can only be updated through `dlsiteProxy`.

A `fetchFailed` entry carrying data (taken over from a maker ID, see `identification.md`) keeps its other fields when fetched again.
