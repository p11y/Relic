import { handle } from "./commands.mjs";
import { connect, signedByDiscord } from "./discord.mjs";
import { check } from "./status.mjs";
import { read, use } from "./store.mjs";
export { Store } from "./store.mjs";

const PERMISSIONS = 1024 + 2048 + 16384 + 65536; // View Channel, Send Messages, Embed Links, Read Message History

// Opening the bot's address finishes its setup and sends you to the page that adds it to your server.
async function invite(site) {
  try {
    const app = await connect(site);
    if (app) return Response.redirect(`https://discord.com/oauth2/authorize?client_id=${app.id}&scope=bot+applications.commands&permissions=${PERMISSIONS}`, 302);
    return new Response("Almost there. Add a secret named DISCORD_TOKEN in this Worker's settings on Cloudflare, then refresh this page.");
  } catch (e) {
    console.error(e.message);
    const hint = e.status === 401
      ? "Discord didn't accept the token. Reset it on the Discord developer page, update DISCORD_TOKEN in this Worker's settings, then refresh this page."
      : "Couldn't reach Discord. Refresh this page in a minute.";
    return new Response(hint, { status: 500 });
  }
}

// Discord sends every command and button press here.
async function discord(req, ctx) {
  const body = await req.text();
  const app = await read("app");
  const signed = await signedByDiscord(app?.key, req.headers.get("x-signature-ed25519"), req.headers.get("x-signature-timestamp"), body);
  if (!signed) return new Response("Not from Discord", { status: 401 });
  return Response.json(await handle(JSON.parse(body), app, (work) => ctx.waitUntil(work)));
}

export default {
  async fetch(req, env, ctx) {
    use(env);
    const { origin, pathname } = new URL(req.url);
    if (pathname === "/" && req.method === "GET") return invite(origin);
    if (pathname === "/discord" && req.method === "POST") return discord(req, ctx);
    return new Response("Not found", { status: 404 });
  },
  // Runs by itself every 5 minutes.
  async scheduled(event, env) {
    use(env);
    if ((await read("app"))?.ready) await check();
  },
};
