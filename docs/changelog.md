# Live viewer changelog

Running record of shipped work. Times are Australia/Brisbane (UTC+10).

## 2026-12-01

- **Bulk-select mode.** Long-press a feed or gallery card (~450ms, haptic, cancelled by movement/scroll) or tap **Select** on a rail header (selects that rail). In select mode, taps toggle a checkmark and accent outline. Selection is keyed by item id and survives tab changes. A safe-area thumb-zone bar offers Select all / Clear / Done, sequential same-origin **Download** (Content-Disposition, no signed URLs), **Share/Save** when the Web Share API accepts files (≤5 files, ≤20MB when size is known), **Send to sourcing** and **Queue for Canva** (CAS Blob queues, see `docs/queues.md`), and **Favourite** (localStorage, smart toggle, heart on cards). Android Back exits select mode first via the History API. Toasts report results. Link-only items are skipped for download/share with a note.
