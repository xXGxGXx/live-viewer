# Adding entries to data.json

Only **direct media files** are accepted for new entries:

- a URL whose path ends in `.mp4`, `.webm`, `.mov`, `.m4v`, `.gif`, `.jpg`, `.jpeg`, `.png`, `.webp` or `.svg`, or
- an image/video `data:` URI.

Embeds and page links (a site's watch page, an `embedframe`/`iframe` URL, `mediaType: "link"`) are rejected with:

> Only direct media files are accepted (MP4, WebM, GIF, image, or data URI). Embeds and page links are rejected.

Entries already in `data.json` are grandfathered and stay as they are. The rule applies only to new additions.

## Add an entry (the only supported way)

```
node scripts/add-entry.mjs --file data.json --json '{"id":"my-clip","title":"My clip","category":"Mine","code":"c1","mediaType":"video/mp4","mediaUrl":"https://example.com/clip.mp4","posterUrl":"","thumbUrl":""}'
```

A rejected entry is never written: `data.json` is left byte-for-byte unchanged and the command exits with status 1.
Optional fields the viewer understands: `source`, `generator`, `posterUrl`, `thumbUrl`.

## Check a data.json before committing

```
node scripts/validate-entries.mjs data.json --baseline-git HEAD     # checks only entries not in HEAD
node --test scripts/validate-entries.test.mjs
```

There is no CI check (the old workflows were removed because they failed on every push), so run the validator before you commit.
