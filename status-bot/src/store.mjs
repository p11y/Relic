// The bot's memory: one small Cloudflare storage object.
import { DurableObject } from "cloudflare:workers";

export class Store extends DurableObject {
  read(key) { return this.ctx.storage.get(key).then((v) => v ?? null); }
  write(key, value) { return this.ctx.storage.put(key, value); }
  async list(prefix) { return Object.fromEntries(await this.ctx.storage.list({ prefix })); }
  // Removes everything that starts with one of these.
  async remove(prefixes) {
    for (const prefix of prefixes) for (const key of (await this.ctx.storage.list({ prefix })).keys()) await this.ctx.storage.delete(key);
  }
}

let settings;
export const use = (env) => void (settings = env);
const db = () => settings.STORE.get(settings.STORE.idFromName("status"));

export const env = (name) => settings[name];
export const read = (key) => db().read(key);
export const write = (key, value) => db().write(key, value);
export const list = (prefix) => db().list(prefix);
export const remove = (...prefixes) => db().remove(prefixes);
