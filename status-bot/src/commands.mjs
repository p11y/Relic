import { MIN_ACCOUNT_DAYS, MIN_MEMBER_HOURS, PARTS, STATES } from "./config.mjs";
import { api, isStaff } from "./discord.mjs";
import { addReport, board, overview, publish, reportsFor } from "./status.mjs";
import { read, write, remove } from "./store.mjs";

const HIDDEN = 64; // only the person who used the command sees the answer
const say = (content) => ({ type: 4, data: { content, flags: HIDDEN, allowed_mentions: { parse: [] } } });

const option = (i, name) => i.data.options?.find((o) => o.name === name)?.value;
const partById = (id) => PARTS.find((p) => p.id === id);

const pickPart = {
  type: 4,
  data: {
    content: "What isn't working?",
    flags: HIDDEN,
    components: [{
      type: 1,
      components: [{
        type: 3, custom_id: "report-part", placeholder: "Pick a part of Relic",
        options: PARTS.map((p) => ({ label: p.name, value: p.id })),
      }],
    }],
  },
};

const reportForm = (part) => ({
  type: 9,
  data: {
    custom_id: `report:${part.id}`,
    title: `Problem with ${part.name}`.slice(0, 45),
    components: [{
      type: 1,
      components: [{
        type: 4, custom_id: "text", style: 2, label: "What happened?", min_length: 10, max_length: 1000,
        placeholder: "What you were doing, what went wrong, and your Relic version",
      }],
    }],
  },
});

// New accounts and people who just joined can still report. They just can't push a part to Down.
function counts(member) {
  const made = Number(BigInt(member.user.id) >> 22n) + 1420070400000;
  return Date.now() - made > MIN_ACCOUNT_DAYS * 864e5 && Date.now() - Date.parse(member.joined_at) > MIN_MEMBER_HOURS * 36e5;
}

async function setup(i, app) {
  if (i.member.user.id !== app.owner) return "Only the owner of this bot can set it up.";
  const old = await read("home");
  const channel = option(i, "channel");
  const changes = option(i, "changes") ?? null;
  let message;
  try {
    message = await api("POST", `/channels/${channel}/messages`, board(await overview()));
  } catch (e) {
    if (e.status !== 403) throw e;
    return `I can't post in <#${channel}>. In that channel's permissions, let me View Channel, Send Messages and Embed Links, then try again.`;
  }
  await write("home", { guild: i.guild_id, channel, message: message.id, changes });
  if (old) await api("DELETE", `/channels/${old.channel}/messages/${old.message}`).catch(() => {});
  return `The status board is in <#${channel}>.` + (changes ? ` Changes get posted in <#${changes}>.` : "") + " It updates itself from now on.";
}

async function setStatus(i) {
  const [id, state, note] = ["part", "status", "note"].map((n) => option(i, n));
  const parts = id === "all" ? PARTS : [partById(id)];
  if (state === "online") await remove(...parts.flatMap((p) => [`manual/${p.id}`, `flag/${p.id}`, `reports/${p.id}/`]));
  else for (const p of parts) await write(`manual/${p.id}`, { state, note });
  await publish();
  const name = id === "all" ? "Everything" : parts[0].name;
  if (state !== "online") return `${name} now shows as **${STATES[state].name}**. It stays that way until you set it to Online.`;
  const stuck = (await overview()).parts.filter((p) => parts.some((q) => q.id === p.id) && p.state !== "online");
  if (stuck.length) return `${stuck.map((p) => p.name).join(", ")} still shows as Down, because the automatic check is failing: ${stuck[0].note}`;
  return `${name} is back to **Online**, and changes by itself again if something breaks.`;
}

async function listReports() {
  const found = await Promise.all(PARTS.map(async (p) => ({ p, list: await reportsFor(p.id) })));
  const text = found
    .filter((f) => f.list.length)
    .map(({ p, list }) =>
      `**${p.name}** (${list.length})\n` + list.slice(0, 5).map((r) => `- <@${r.user}> <t:${r.at}:R>: ${r.text.replace(/\s+/g, " ").slice(0, 200)}`).join("\n"))
    .join("\n\n");
  return text.slice(0, 2000) || "No bug reports in the last 24 hours.";
}

async function sendReport(i) {
  const part = partById(i.data.custom_id.split(":")[1]);
  const text = i.data.components[0].components[0].value;
  await addReport(part, i.member.user.id, text, counts(i.member));
  return `Thanks! Your report about **${part.name}** was sent.`;
}

// Discord wants an answer within 3 seconds, so slower work says "thinking" first and finishes after.
function later(i, waitUntil, work) {
  waitUntil(
    (async () => {
      let answer;
      try {
        answer = await work();
      } catch (e) {
        console.error(e);
        answer = "Something went wrong on my side. Try again in a minute.";
      }
      const body = typeof answer === "string" ? { content: answer, allowed_mentions: { parse: [] } } : answer;
      await api("PATCH", `/webhooks/${i.application_id}/${i.token}/messages/@original`, body).catch((e) => console.error(e.message));
    })(),
  );
  return { type: 5, data: { flags: HIDDEN } };
}

export async function handle(i, app, waitUntil) {
  if (i.type === 1) return { type: 1 };
  if (!i.guild_id || !i.member) return say("Use this in the Relic server.");
  const name = i.type === 2 ? i.data.name : i.data.custom_id;

  if (name === "setup") return isStaff(i.member) ? later(i, waitUntil, () => setup(i, app)) : say("Only staff can use this.");
  const home = await read("home");
  if (home?.guild !== i.guild_id) return say(home ? "This bot only works in the Relic server." : "This bot isn't set up yet. Its owner can use `/setup`.");

  if (name === "status") return later(i, waitUntil, async () => board(await overview()));
  if (name === "report") return pickPart;
  if (name === "report-part") return reportForm(partById(i.data.values[0]));
  if (name.startsWith("report:")) return later(i, waitUntil, () => sendReport(i));
  if (!isStaff(i.member)) return say("Only staff can use this.");
  if (name === "setstatus") return later(i, waitUntil, () => setStatus(i));
  if (name === "reports") return later(i, waitUntil, listReports);
  return say("I don't know that one.");
}
