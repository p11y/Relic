import { FAILS_NEEDED, PARTS, RELEASE_PAGE, REPORTS_NEEDED, REPORT_HOURS, STATES } from "./config.mjs";
import { runChecks } from "./checks.mjs";
import { api, messageOwner } from "./discord.mjs";
import { list, read, remove, write } from "./store.mjs";

const NONE = { parse: [] };
const now = () => Math.floor(Date.now() / 1000);

// What a part shows, in order: what you set by hand, a failed check, bug reports, and otherwise Online.
function current(part, { checks, manuals, flags }) {
  const manual = manuals[`manual/${part.id}`];
  if (manual) return { state: manual.state, note: manual.note };
  const check = checks?.[part.check];
  if (check?.fails >= FAILS_NEEDED) return { state: "down", note: check.why };
  if (flags[`flag/${part.id}`]) return { state: "down", note: "Several people reported a problem. We're looking into it." };
  return { state: "online" };
}

export async function overview() {
  const [checks, manuals, flags] = await Promise.all([read("checks"), list("manual/"), list("flag/")]);
  return { checks, parts: PARTS.map((p) => ({ ...p, ...current(p, { checks, manuals, flags }) })) };
}

const line = (p) => `${STATES[p.state].dot} **${p.name}**: ${STATES[p.state].name}${p.note ? `\n> ${p.note}` : ""}`;

export function board({ checks, parts }) {
  const worst = ["down", "working", "online"].find((s) => parts.some((p) => p.state === s));
  const title = { online: "Everything in Relic is online", working: "Relic is being worked on", down: "Part of Relic is down" }[worst];
  const facts = [checks?.latest && `Newest version: **${checks.latest}**`, checks?.at && `Last checked <t:${checks.at}:R>`].filter(Boolean);
  return {
    embeds: [{ title, color: STATES[worst].color, description: parts.map(line).join("\n") + "\n\n" + facts.join("\n") }],
    components: [{
      type: 1,
      components: [
        { type: 2, style: 2, label: "Report a problem", custom_id: "report" },
        { type: 2, style: 5, label: "Download Relic", url: RELEASE_PAGE },
      ],
    }],
    allowed_mentions: NONE,
  };
}

// Brings the board in Discord up to date, and posts what changed if you picked a channel for that.
export async function publish() {
  const home = await read("home");
  if (!home) return;
  const view = await overview();
  try {
    await api("PATCH", `/channels/${home.channel}/messages/${home.message}`, board(view));
  } catch (e) {
    if (e.code !== 10008) throw e; // 10008: someone deleted the board, so put up a new one
    const message = await api("POST", `/channels/${home.channel}/messages`, board(view));
    await write("home", { ...home, message: message.id });
  }
  const shown = (await read("shown")) ?? {};
  const changed = view.parts.filter((p) => (shown[p.id] ?? "online") !== p.state);
  if (!changed.length) return;
  await write("shown", Object.fromEntries(view.parts.map((p) => [p.id, p.state])));
  if (home.changes)
    await api("POST", `/channels/${home.changes}/messages`, {
      embeds: [{ color: STATES[changed[0].state].color, description: changed.map(line).join("\n") }],
      allowed_mentions: NONE,
    });
}

// Runs every 5 minutes.
export async function check() {
  const old = (await read("checks")) ?? {};
  const results = await runChecks();
  const next = { at: now(), latest: results.updates.latest ?? old.latest };
  const broke = [];
  for (const [id, r] of Object.entries(results)) {
    const was = old[id] ?? { fails: 0 };
    if (r.ok === null) next[id] = was;
    else if (r.ok) next[id] = { fails: 0, worked: true };
    // A test that has never passed is more likely to be a bad test than a broken Relic.
    else next[id] = { fails: was.worked ? was.fails + 1 : 0, worked: was.worked, why: r.why };
    if (next[id].fails === FAILS_NEEDED && was.fails < FAILS_NEEDED) broke.push([id, r.why]);
  }
  await write("checks", next);
  // A new version usually brings the fix, so old bug reports stop counting.
  if (old.latest && next.latest !== old.latest) await remove("flag/", "reports/");
  await publish();
  for (const [id, why] of broke) {
    const part = PARTS.find((p) => p.check === id);
    await messageOwner(`🔴 **${part.name}** just stopped working: ${why}\nIt goes back to Online by itself once the check passes.`);
  }
}

export async function reportsFor(part) {
  const cutoff = now() - REPORT_HOURS * 3600;
  return Object.values(await list(`reports/${part}/`)).filter((r) => r.at >= cutoff).sort((a, b) => b.at - a.at);
}

// One report per person and part. Enough different people, and the part goes Down by itself.
export async function addReport(part, user, text, counts) {
  await write(`reports/${part.id}/${user}`, { user, text, counts, at: now() });
  const counted = (await reportsFor(part.id)).filter((r) => r.counts);
  if (counted.length < REPORTS_NEEDED || (await read(`flag/${part.id}`))) return;
  await write(`flag/${part.id}`, { at: now() });
  await publish();
  const quotes = counted.slice(0, 5).map((r) => `> ${r.text.replace(/\s+/g, " ").slice(0, 250)}`).join("\n");
  await messageOwner(
    `🔴 ${counted.length} people reported a problem with **${part.name}**.\n${quotes}\n` +
      "It shows as Down until you release a new version or use `/setstatus`. If it's a false alarm, set it to Online.",
  );
}
