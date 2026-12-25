import { PARTS, STATES } from "./config.mjs";
import { env, read, write } from "./store.mjs";

const VERSION = 1; // raise this after changing the commands, so Discord gets the new list
const MANAGE_SERVER = 1n << 5n;
const ADMIN = 1n << 3n;

export async function api(method, path, body, retry = true) {
  const r = await fetch("https://discord.com/api/v10" + path, {
    method,
    headers: {
      Authorization: "Bot " + env("DISCORD_TOKEN").trim(),
      "Content-Type": "application/json",
      "User-Agent": "DiscordBot (https://github.com/p11y/Relic, 1.0)",
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (r.ok) return r.status === 204 ? null : r.json();
  const info = await r.json().catch(() => ({}));
  if (r.status === 429 && retry && info.retry_after < 3) {
    await new Promise((done) => setTimeout(done, info.retry_after * 1000 + 100));
    return api(method, path, body, false);
  }
  throw Object.assign(new Error(`Discord said ${r.status} to ${method} ${path.replace(/webhooks\/.*/, "webhooks/...")}: ${info.message}`), {
    status: r.status,
    code: info.code,
  });
}

const partChoices = PARTS.map((p) => ({ name: p.name, value: p.id }));
const serverOnly = { contexts: [0], integration_types: [0] };
const staffOnly = { ...serverOnly, default_member_permissions: String(MANAGE_SERVER) };

const COMMANDS = [
  { name: "status", description: "See if Relic is online, down or being worked on", ...serverOnly },
  { name: "report", description: "Tell us something in Relic isn't working", ...serverOnly },
  {
    name: "setstatus",
    description: "Change the status of a part of Relic",
    ...staffOnly,
    options: [
      { type: 3, name: "part", description: "Which part", required: true, choices: [...partChoices, { name: "Everything", value: "all" }] },
      {
        type: 3, name: "status", description: "Its new status", required: true,
        choices: Object.entries(STATES).map(([value, s]) => ({ name: s.name, value })),
      },
      { type: 3, name: "note", description: "A short note people will see, like \"Fix coming tonight\"", max_length: 200 },
    ],
  },
  { name: "reports", description: "Read the latest bug reports", ...staffOnly },
  {
    name: "setup",
    description: "Put the status board in a channel (bot owner only)",
    ...staffOnly,
    options: [
      { type: 7, name: "channel", description: "Where the status board goes", required: true, channel_types: [0, 5] },
      { type: 7, name: "changes", description: "Also post a message here each time something changes", channel_types: [0, 5] },
    ],
  },
];

// Introduces the bot to Discord: its commands and the address Discord sends them to. Only does anything the first time.
export async function connect(site) {
  const token = env("DISCORD_TOKEN")?.trim();
  if (!token) return null;
  const old = await read("app");
  const id = atob(token.split(".")[0]);
  if (old?.ready && old.id === id && old.site === site && old.version === VERSION) return old;
  const me = await api("GET", "/applications/@me");
  const app = { id: me.id, key: me.verify_key, owner: me.team?.owner_user_id ?? me.owner.id, site, version: VERSION };
  await write("app", app); // Discord calls us back to check the key while the next step is still running
  await api("PUT", `/applications/${me.id}/commands`, COMMANDS);
  await api("PATCH", "/applications/@me", { interactions_endpoint_url: site + "/discord" });
  await write("app", { ...app, ready: true });
  return { ...app, ready: true };
}

const bytes = (hex) => Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));

export async function signedByDiscord(key, signature, timestamp, body) {
  if (!key || !/^[0-9a-f]{128}$/i.test(signature ?? "") || !timestamp) return false;
  const publicKey = await crypto.subtle.importKey("raw", bytes(key), "Ed25519", false, ["verify"]);
  return crypto.subtle.verify("Ed25519", publicKey, bytes(signature), new TextEncoder().encode(timestamp + body));
}

export const isStaff = (member) => (BigInt(member?.permissions ?? 0) & (MANAGE_SERVER | ADMIN)) !== 0n;

export async function messageOwner(content) {
  try {
    const { owner } = await read("app");
    const dm = await api("POST", "/users/@me/channels", { recipient_id: owner });
    await api("POST", `/channels/${dm.id}/messages`, { content: content.slice(0, 2000), allowed_mentions: { parse: [] } });
  } catch (e) {
    console.log("Couldn't message the owner:", e.message); // their DMs may be closed
  }
}
