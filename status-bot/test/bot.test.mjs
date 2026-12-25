import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { gzipSync } from "node:zlib";
import { Miniflare, Response } from "miniflare"; // Cloudflare's real runtime, running locally

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const KEY = publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("hex");
const APP = "1111111111", OWNER = "222222222222222222", GUILD = "99";
const SITE = "https://relic-status.example.workers.dev";

// Stand-in GitHub and Discord
const gh = { zip: 206, feed: 200, pack: 206, packSize: 500, badge: "failing", latest: "1.8.0" };
const dc = { messages: new Map(), dms: [], replies: [], calls: [], deny: false, next: 1 };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
const internet = async (req) => {
  const url = req.url, init = { method: req.method, body: await req.text() };
  if (url.includes("RelicSoftware.zip")) {
    if (gh.zip === "offline") return new Response("", { status: 503 });
    return new Response(gh.zip < 300 ? new Uint8Array([0x50, 0x4b, 3, 4]) : "no", { status: gh.zip });
  }
  if (url.endsWith("feed.bin"))
    return new Response(gzipSync(JSON.stringify({ data: JSON.stringify({ latest: gh.latest, pack: { file: "p.bin", size: 500 } }), sig: "" })), { status: gh.feed });
  if (url.endsWith("p.bin")) return new Response("abcd", { status: gh.pack, headers: { "content-range": `bytes 0-3/${gh.packSize}` } });
  if (url.endsWith("badge.svg")) return gh.badge ? new Response(`<svg><title>Relic opens - ${gh.badge}</title></svg>`) : new Response("", { status: 404 });
  const path = url.replace("https://discord.com/api/v10", ""), body = init.body && JSON.parse(init.body);
  dc.calls.push(`${init.method} ${path}`);
  if (path === "/applications/@me") {
    if (init.method === "PATCH") { // Discord checks the address right away, with a good and a bad signature
      assert.equal(body.interactions_endpoint_url, SITE + "/discord");
      assert.equal((await send({ type: 1 })).type, 1);
      assert.equal((await post({ type: 1 }, "00".repeat(64))).status, 401);
    }
    return json({ id: APP, verify_key: KEY, owner: { id: OWNER }, team: null });
  }
  if (path.endsWith("/commands")) { dc.commands = body; return json(body); }
  if (path === "/users/@me/channels") return json({ id: "dm" });
  if (path.startsWith("/webhooks/")) { dc.replies.push(body); return json({}); }
  const [, channel, id] = path.match(/^\/channels\/(\w+)\/messages(?:\/(\w+))?/);
  if (init.method === "POST") {
    if (dc.deny) return json({ code: 50013, message: "Missing Permissions" }, 403);
    if (channel === "dm") { dc.dms.push(body.content); return json({ id: "d" }); }
    const m = "m" + dc.next++;
    dc.messages.set(m, { channel, ...body });
    return json({ id: m });
  }
  if (!dc.messages.has(id)) return json({ code: 10008, message: "Unknown Message" }, 404);
  if (init.method === "DELETE") { dc.messages.delete(id); return new Response(null, { status: 204 }); }
  dc.messages.set(id, { channel, ...body });
  return json({ id });
};

let mf;
const post = (i, badSig) => {
  const body = JSON.stringify(i), ts = "1700000000";
  const signature = badSig ?? sign(null, Buffer.from(ts + body), privateKey).toString("hex");
  return mf.dispatchFetch(SITE + "/discord", { method: "POST", body, headers: { "x-signature-ed25519": signature, "x-signature-timestamp": ts } });
};
const send = async (i) => {
  const n = dc.replies.length;
  const r = await (await post(i)).json();
  if (r.type === 5) while (dc.replies.length === n) await new Promise((done) => setTimeout(done, 5)); // work after the "thinking" answer
  return r;
};
const invite = () => mf.dispatchFetch(SITE + "/", { redirect: "manual" });
const old = (n) => String(300000000000000000n + BigInt(n)); // accounts from 2017
const member = (id, permissions = "0", joined = "2025-01-01T00:00:00Z") => ({ user: { id }, permissions, joined_at: joined });
const staff = member(OWNER, "32");
const command = async (name, options = {}, who = staff, guild = GUILD) => {
  const n = dc.replies.length;
  const r = await send({ type: 2, guild_id: guild, member: who, application_id: APP, token: "t", data: { name, options: Object.entries(options).map(([name, value]) => ({ name, value })) } });
  return dc.replies[n] ?? r.data;
};
const report = (part, who, text = "Export freezes at 50%") =>
  send({ type: 5, guild_id: GUILD, member: who, application_id: APP, token: "t", data: { custom_id: "report:" + part, components: [{ components: [{ value: text }] }] } });
const theBoard = () => [...dc.messages.values()].filter((m) => m.channel === "50").at(-1).embeds[0];
const posts = () => [...dc.messages.values()].filter((m) => m.channel === "60").map((m) => m.embeds[0].description);
const run = async (n = 1) => { while (n--) assert.equal((await (await mf.getWorker()).scheduled({ cron: "*/5 * * * *" })).outcome, "ok"); };
const snowflakeNow = () => String((BigInt(Date.now()) - 1420070400000n) << 22n);

before(() => {
  mf = new Miniflare({
    modules: true, scriptPath: ".test/worker.mjs", compatibilityDate: "2026-08-01",
    durableObjects: { STORE: { className: "Store", useSQLite: true } },
    bindings: { DISCORD_TOKEN: Buffer.from(APP).toString("base64") + ".x.y" },
    outboundService: internet,
  });
});
after(() => mf.dispose());

test("opening the site connects the bot and sends you to the invite, once", async () => {
  const r = await invite();
  assert.equal(r.status, 302);
  assert.match(r.headers.get("location"), new RegExp(`client_id=${APP}`));
  assert.deepEqual(dc.commands.map((c) => c.name), ["status", "report", "setstatus", "reports", "setup"]);
  const n = dc.calls.length;
  await invite();
  assert.equal(dc.calls.length, n);
});

test("setup is for the owner only, and explains missing permissions", async () => {
  assert.match((await command("status")).content, /isn't set up yet/);
  assert.match((await command("setup", { channel: "50" }, member(old(1), "8"))).content, /Only the owner/);
  assert.match((await command("setup", { channel: "50" }, member(OWNER))).content, /Only staff/);
  dc.deny = true;
  assert.match((await command("setup", { channel: "50" })).content, /can't post/);
  dc.deny = false;
  await run(3); // the open test has never passed yet, so its failure isn't believed
  assert.match((await command("setup", { channel: "50", changes: "60" })).content, /status board is in/);
  assert.equal(theBoard().title, "Everything in Relic is online");
  assert.match(theBoard().description, /1\.8\.0/);
  gh.badge = "passing";
  await run();
});

test("a broken download goes Down after two checks and comes back by itself", async () => {
  gh.zip = 404;
  await run();
  assert.match(theBoard().description, /🟢 \*\*Download/);
  await run();
  assert.match(theBoard().description, /🔴 \*\*Download\*\*: Down\n> The download file is missing/);
  assert.equal(theBoard().title, "Part of Relic is down");
  assert.equal(posts().length, 1);
  assert.equal(dc.dms.length, 1);
  await run(3);
  assert.equal(posts().length, 1);
  assert.equal(dc.dms.length, 1);
  assert.match((await command("setstatus", { part: "download", status: "online" })).content, /still shows as Down/);
  gh.zip = 206;
  await run();
  assert.match(theBoard().description, /🟢 \*\*Download/);
  assert.match(posts().at(-1), /Online/);
});

test("GitHub being unreachable counts, GitHub being busy doesn't", async () => {
  gh.zip = "offline"; await run(2);
  assert.match(theBoard().description, /🔴 \*\*Download/);
  gh.zip = 206; await run();
  gh.zip = 429; await run(4);
  assert.match(theBoard().description, /🟢 \*\*Download/);
  gh.zip = 206; await run();
});

test("a damaged update file and a failed open test go Down", async () => {
  gh.packSize = 499; gh.badge = "failing"; await run(2);
  assert.match(theBoard().description, /🔴 \*\*Relic app/);
  assert.match(theBoard().description, /🔴 \*\*In-app updates\*\*: Down\n> The 1\.8\.0 update file/);
  gh.packSize = 500; gh.badge = "passing"; await run();
  assert.equal(theBoard().title, "Everything in Relic is online");
});

test("reports from three people put a part Down; repeats and new accounts don't count", async () => {
  dc.dms.length = 0;
  assert.equal((await command("report", {}, member(old(1)))).components[0].components[0].options.length, 6);
  const form = await send({ type: 3, guild_id: GUILD, member: member(old(1)), data: { custom_id: "report-part", values: ["export"] } });
  assert.equal(form.type, 9);
  await report("export", member(old(1)));
  await report("export", member(old(1)));
  await report("export", member(old(2)));
  await report("export", member(snowflakeNow()));
  await report("export", member(old(3), "0", new Date().toISOString()));
  assert.match(theBoard().description, /🟢 \*\*Export/);
  await report("export", member(old(4)));
  assert.match(theBoard().description, /🔴 \*\*Export/);
  assert.equal(dc.dms.length, 1);
  assert.match(dc.dms[0], /3 people reported a problem with \*\*Export/);
  await run(2);
  assert.match(theBoard().description, /🔴 \*\*Export/);
  assert.match((await command("reports")).content, /\*\*Export\*\* \(5\)/);
});

test("a new version clears old reports", async () => {
  gh.latest = "1.8.1"; await run();
  assert.match(theBoard().description, /🟢 \*\*Export/);
  assert.match((await command("reports")).content, /No bug reports/);
});

test("staff can set Being worked on, members can't", async () => {
  assert.match((await command("setstatus", { part: "ai", status: "down" }, member(old(5)))).content, /Only staff/);
  await command("setstatus", { part: "ai", status: "working", note: "Fix coming tonight" });
  await run(2);
  assert.match(theBoard().description, /🟡 \*\*AI tools \(Copy and Refiner\)\*\*: Being worked on\n> Fix coming tonight/);
  assert.equal(theBoard().title, "Relic is being worked on");
  await command("setstatus", { part: "all", status: "down" });
  assert.equal((theBoard().description.match(/🔴/g) ?? []).length, 6);
  assert.match((await command("setstatus", { part: "all", status: "online" })).content, /Everything is back/);
  assert.equal(theBoard().title, "Everything in Relic is online");
});

test("a deleted board comes back, and other servers are refused", async () => {
  for (const [id, m] of dc.messages) if (m.channel === "50") dc.messages.delete(id);
  await run();
  assert.ok(theBoard());
  assert.match((await command("setstatus", { part: "all", status: "down" }, member(old(6), "8"), "12")).content, /only works in the Relic server/);
  assert.equal((await command("status", {}, member(old(1)))).embeds.length, 1);
});
