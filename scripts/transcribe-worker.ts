/**
 * Box-side transcript worker.
 *   npx tsx scripts/transcribe-worker.ts           # one job, then exit (idle is 0)
 *   npx tsx scripts/transcribe-worker.ts --loop    # poll until stopped
 */
import { spawn } from "child_process";
import { access, mkdir, readFile, readFileSync, rm, writeFile } from "fs";
import { access as accessP, mkdir as mkdirP, readFile as readFileP, rm as rmP, writeFile as writeFileP } from "fs/promises";
import { tmpdir } from "os";
import { resolve } from "path";

const ROOT = resolve(__dirname, "..");
const DEFAULT_ORIGIN = "https://live-viewer-ten.vercel.app";
const DEFAULT_CMD = "/workspace/live-viewer-ops/whisper/run.sh";
const POLL_MS = 30_000;

try {
  for (const line of readFileSync(resolve(ROOT, ".env.local"), "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
} catch {
  /* env may already be set */
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i >= 0) return process.argv[i + 1];
  return undefined;
}

function run(cmd: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolveP, reject) => {
    const child = spawn(cmd, args, { env: process.env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => resolveP({ code: code ?? 1, stdout, stderr }));
  });
}

async function api(origin: string, secret: string, pathname: string, init?: RequestInit) {
  const res = await fetch(`${origin}${pathname}`, {
    ...init,
    headers: {
      authorization: `Bearer ${secret}`,
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { ok: res.ok, status: res.status, json, text };
}

type Segment = { start: number; end: number; text: string };
type Job = { jobId: string; id: string };

async function failJob(origin: string, secret: string, jobId: string, error: string) {
  await api(origin, secret, "/api/queues/transcripts/finish", {
    method: "POST",
    body: JSON.stringify({ jobId, status: "failed", error: error.slice(0, 500) }),
  });
}

async function processOne(origin: string, secret: string, cmd: string): Promise<"did" | "idle" | "no-whisper"> {
  try {
    await accessP(cmd);
  } catch {
    console.log(JSON.stringify({ ok: false, error: `whisper command not found: ${cmd}` }));
    return "no-whisper";
  }

  const claimed = await api(origin, secret, "/api/queues/transcripts/claim", {
    method: "POST",
    body: JSON.stringify({ worker: "box-whisper" }),
  });
  if (!claimed.ok) throw new Error(`claim failed ${claimed.status}: ${claimed.text.slice(0, 200)}`);
  const job = (claimed.json as { job?: Job | null }).job;
  if (!job) return "idle";

  const work = resolve(tmpdir(), `live-viewer-transcript-${job.id}`);
  await mkdirP(work, { recursive: true });
  try {
    const dl = await fetch(`${origin}/api/download/${encodeURIComponent(job.id)}`, {
      headers: { authorization: `Bearer ${secret}` },
    });
    if (!dl.ok) throw new Error(`download failed ${dl.status}`);
    const src = resolve(work, "source.bin");
    const wav = resolve(work, "audio.wav");
    const out = resolve(work, "out.json");
    await writeFileP(src, Buffer.from(await dl.arrayBuffer()));
    const probe = await run("ffprobe", [
      "-v", "error",
      "-select_streams", "a",
      "-show_entries", "stream=codec_type",
      "-of", "csv=p=0",
      src,
    ]);
    const hasAudio = probe.code === 0 && probe.stdout.trim().length > 0;
    let result: { text?: string; language?: string; segments?: Segment[]; source?: string } = {
      text: "",
      language: "en",
      segments: [],
      source: "whisper",
    };
    if (!hasAudio) {
      result = { text: "", language: "en", segments: [], source: "whisper-no-audio" };
    } else {
      const ff = await run("ffmpeg", ["-y", "-i", src, "-ac", "1", "-ar", "16000", "-vn", wav]);
      if (ff.code !== 0) throw new Error(`ffmpeg failed: ${ff.stderr.slice(-400)}`);
      const whisper = await run(cmd, [wav, out]);
      if (whisper.code !== 0) {
        throw new Error(`whisper failed (${whisper.code}): ${(whisper.stderr || whisper.stdout).slice(0, 400)}`);
      }
      const parsed = JSON.parse(await readFileP(out, "utf8")) as { text?: string; language?: string; segments?: Segment[] };
      result = { ...parsed, source: "whisper" };
    }
    const posted = await api(origin, secret, "/api/transcripts", {
      method: "POST",
      body: JSON.stringify({
        id: job.id,
        jobId: job.jobId,
        language: result.language || "en",
        text: result.text || "",
        segments: result.segments,
        source: result.source || "whisper",
      }),
    });
    if (!posted.ok) throw new Error(`write failed ${posted.status}: ${posted.text.slice(0, 200)}`);
    console.log(JSON.stringify({ ok: true, id: job.id, jobId: job.jobId, chars: (result.text || "").length }));
    return "did";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await failJob(origin, secret, job.jobId, message);
    console.log(JSON.stringify({ ok: false, id: job.id, jobId: job.jobId, error: message }));
    throw err;
  } finally {
    await rmP(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function main() {
  const origin = (arg("--origin") || process.env.VIEWER_ORIGIN || DEFAULT_ORIGIN).replace(/\/$/, "");
  const secret = process.env.INGEST_SECRET || process.env.VIEWER_TOKEN || "";
  if (!secret) {
    console.error("INGEST_SECRET or VIEWER_TOKEN is required");
    process.exit(1);
  }
  const cmd = process.env.WHISPER_CMD || arg("--cmd") || DEFAULT_CMD;
  const loop = process.argv.includes("--loop");

  if (!loop) {
    const result = await processOne(origin, secret, cmd);
    if (result === "no-whisper") process.exit(2);
    process.exit(0);
  }

  for (;;) {
    try {
      const result = await processOne(origin, secret, cmd);
      if (result === "no-whisper") process.exit(2);
      if (result === "idle") await new Promise((r) => setTimeout(r, POLL_MS));
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
