# Tells a Discord channel about a new version of Relic. The channel's address comes from the DISCORD_WEBHOOK secret.
import gzip, json, os, re, subprocess, sys, urllib.error, urllib.request

REPO = os.environ["GITHUB_REPOSITORY"]
RAW = f"https://raw.githubusercontent.com/{REPO}/main/images/"
LATEST = f"https://github.com/{REPO}/releases/latest"


def read(data):
    return json.loads(json.loads(gzip.decompress(data))["data"])


def before():
    """The version that was live before this upload, or None."""
    old = os.environ.get("BEFORE", "")
    if not old.strip("0"):
        return None
    r = subprocess.run(["git", "show", f"{old}:updates/feed.bin"], capture_output=True)
    return read(r.stdout)["latest"] if r.returncode == 0 else None


def main():
    feed = read(open("updates/feed.bin", "rb").read())
    version, test = feed["latest"], os.environ.get("TEST") == "true"
    if not test and before() == version:
        return print(f"Still {version}, nothing to post.")
    hook = os.environ.get("DISCORD_WEBHOOK", "").strip()
    if not hook:
        sys.exit("Add your Discord webhook as a repository secret named DISCORD_WEBHOOK, then run this again.")
    if not re.match(r"https://(\w+\.)?discord(app)?\.com/api/(v\d+/)?webhooks/\d+/[\w-]+", hook):
        sys.exit("The DISCORD_WEBHOOK secret isn't a Discord webhook address. Copy it again from Discord and update the secret.")
    notes = next((n["items"] for n in feed["notes"] if n["v"] == version), [])
    text = "\n".join("- " + n for n in notes)[:3000]
    body = {
        "username": "Relic",
        "avatar_url": RAW + "icon.png",
        "allowed_mentions": {"parse": []},
        "embeds": [{
            "title": f"Relic {version} is out",
            "url": LATEST,
            "color": 0xDCB058,
            "description": f"**What's new**\n{text}\n\n**Already have Relic?** Open it and press **Update**.\n**New here?** [Download Relic]({LATEST})",
            "image": {"url": RAW + "banner.jpg"},
            **({"footer": {"text": "This is a test message."}} if test else {}),
        }],
    }
    req = urllib.request.Request(hook + ("&" if "?" in hook else "?") + "wait=true", json.dumps(body).encode(),
                                 {"Content-Type": "application/json", "User-Agent": "RelicUpdates (https://github.com, 1.0)"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            print(f"Posted Relic {version} to Discord ({r.status}).")
    except urllib.error.HTTPError as e:
        sys.exit(f"Discord said no ({e.code}). Check that the webhook still exists and the secret is the whole address.")
    except urllib.error.URLError:
        sys.exit("Couldn't reach Discord. Try running this again in a few minutes.")


main()
