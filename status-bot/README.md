# Relic Status

A Discord bot that keeps a status board for Relic. It runs on Cloudflare Workers (free), so no computer has to stay on.

## Set it up

1. On https://discord.com/developers/applications press **New Application** and name it Relic Status. Open **Bot**, press **Reset Token** and copy the token. Don't share it with anyone.
2. Press the button, sign in to Cloudflare, and paste the token as `DISCORD_TOKEN`.

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/p11y/Relic/tree/main/status-bot)
3. Open the address Cloudflare gives you (it ends in workers.dev). It connects the bot and sends you to the page that adds it to your server.
4. In your server, use `/setup` and pick the channel for the board.

If the board's channel is locked, let the bot View Channel, Send Messages and Embed Links there.

## Commands

| Command | Who | What it does |
|---|---|---|
| `/status` | Everyone | Shows the status |
| `/report` | Everyone | Reports a problem with a part of Relic |
| `/setstatus` | Staff (Manage Server) | Sets a part to Online, Being worked on or Down, with an optional note |
| `/reports` | Staff | Shows bug reports from the last 24 hours |
| `/setup` | You | Puts the board in a channel |

## Change things

The parts, how many reports it takes, and the other numbers are in `src/config.mjs`. If you change the parts, raise `VERSION` in `src/discord.mjs` by one so Discord gets the new list. `npm install` and `npm test` run the tests.
