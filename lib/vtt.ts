/** Pure WebVTT helpers. Safe to import from client components. */

export type VttCue = { start: number; end: number; text: string };

export function formatVttTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const whole = Math.floor(sec);
  const ms = Math.round((sec - whole) * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(whole)}.${pad(ms, 3)}`;
}

export function parseVttTime(raw: string): number {
  const parts = raw.trim().split(":");
  if (parts.length < 2) return 0;
  const secPart = parts[parts.length - 1];
  const min = Number(parts[parts.length - 2] || 0);
  const hour = parts.length > 2 ? Number(parts[parts.length - 3] || 0) : 0;
  const sec = Number(secPart.replace(",", "."));
  if (![hour, min, sec].every((n) => Number.isFinite(n))) return 0;
  return hour * 3600 + min * 60 + sec;
}

export function vttFromText(text: string, durationSeconds = 3): string {
  const body = text.trim();
  if (!body) return "WEBVTT\n\n";
  const end = formatVttTime(Math.max(durationSeconds, 1));
  return `WEBVTT\n\n00:00:00.000 --> ${end}\n${body}\n`;
}

export function vttFromSegments(segments: Array<{ start: number; end: number; text: string }>): string {
  const cues = segments
    .map((s) => ({
      start: Math.max(0, s.start),
      end: Math.max(s.start, s.end),
      text: s.text.trim(),
    }))
    .filter((s) => s.text);
  if (!cues.length) return "WEBVTT\n\n";
  const lines = ["WEBVTT", ""];
  for (const cue of cues) {
    const end = cue.end > cue.start ? cue.end : cue.start + 0.4;
    lines.push(`${formatVttTime(cue.start)} --> ${formatVttTime(end)}`);
    lines.push(cue.text);
    lines.push("");
  }
  return lines.join("\n");
}

export function parseVttCues(vtt: string): VttCue[] {
  const cues: VttCue[] = [];
  const normalized = vtt.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trimEnd()).filter((l) => l.length > 0);
    if (!lines.length) continue;
    if (/^WEBVTT/i.test(lines[0]) || /^NOTE\b/i.test(lines[0]) || /^STYLE\b/i.test(lines[0]) || /^REGION\b/i.test(lines[0])) {
      continue;
    }
    let ts = lines[0];
    if (lines.length > 1 && !/-->/.test(ts) && /-->/.test(lines[1])) {
      ts = lines[1];
    }
    const m = ts.match(/([0-9:.]+)\s*-->\s*([0-9:.]+)/);
    if (!m) continue;
    const start = parseVttTime(m[1]);
    const end = parseVttTime(m[2]);
    const text = lines
      .slice(lines[0] === ts ? 1 : 2)
      .join("\n")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (text) cues.push({ start, end: end > start ? end : start + 0.4, text });
  }
  return cues;
}

export function textFromVtt(vtt: string): string {
  return parseVttCues(vtt)
    .map((c) => c.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
