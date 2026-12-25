// The automatic tests. Each one answers { ok: true }, { ok: false, why } or { ok: null } for "can't tell right now".
import { DOWNLOAD, FEED, OPEN_TEST } from "./config.mjs";

const get = (url, headers = {}) =>
  fetch(url, { headers: { "User-Agent": "RelicStatus", ...headers }, signal: AbortSignal.timeout(8000) });

// GitHub sometimes tells busy servers to slow down. That says nothing about Relic.
const unsure = (r) => r.status === 429 || r.status === 403;
const size = (r) => Number(r.headers.get("content-range")?.split("/")[1] ?? r.headers.get("content-length"));

// Reads the first few bytes of a file without downloading all of it.
async function peek(url) {
  const r = await get(url, { Range: "bytes=0-3" });
  if (!r.ok) {
    await r.body?.cancel();
    return { r };
  }
  const reader = r.body.getReader();
  const { value } = await reader.read();
  await reader.cancel().catch(() => {});
  return { r, bytes: value ?? new Uint8Array(), size: size(r) };
}

async function download() {
  const { r, bytes } = await peek(DOWNLOAD);
  if (unsure(r)) return { ok: null };
  if (r.status === 404) return { ok: false, why: "The download file is missing." };
  if (!r.ok) return { ok: false, why: "GitHub isn't giving out the download right now." };
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  return isZip ? { ok: true } : { ok: false, why: "The download isn't a working zip file." };
}

async function updates() {
  const r = await get(FEED + "feed.bin");
  if (unsure(r)) return { ok: null };
  if (!r.ok) return { ok: false, why: "Relic can't look for new versions right now." };
  let feed;
  try {
    feed = JSON.parse((await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).json()).data);
    if (!feed.latest || !feed.pack.file) throw 0;
  } catch {
    return { ok: false, why: "The update list is damaged." };
  }
  const file = await peek(FEED + feed.pack.file);
  if (unsure(file.r)) return { ok: null, latest: feed.latest };
  if (!file.r.ok || file.size !== feed.pack.size)
    return { ok: false, latest: feed.latest, why: `The ${feed.latest} update file is missing or damaged.` };
  return { ok: true, latest: feed.latest };
}

// The result of the "Relic opens" test, which starts the real Relic.exe on a Windows machine (GitHub Actions).
async function opens() {
  const r = await get(OPEN_TEST);
  if (!r.ok) return { ok: null };
  const svg = await r.text();
  if (/\bpassing\b/.test(svg)) return { ok: true };
  if (/\bfailing\b/.test(svg)) return { ok: false, why: "The latest version didn't open in the automatic test." };
  return { ok: null };
}

const tests = { download, updates, opens };

export async function runChecks() {
  const results = await Promise.all(
    Object.entries(tests).map(async ([id, test]) => {
      try {
        return [id, await test()];
      } catch {
        return [id, id === "opens" ? { ok: null } : { ok: false, why: "GitHub isn't answering right now." }];
      }
    }),
  );
  return Object.fromEntries(results);
}
