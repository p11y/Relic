// Everything you might want to change is in this file.

export const REPO = "p11y/Relic";
export const DOWNLOAD = `https://github.com/${REPO}/releases/latest/download/RelicSoftware.zip`;
export const RELEASE_PAGE = `https://github.com/${REPO}/releases/latest`;
export const FEED = `https://raw.githubusercontent.com/${REPO}/main/updates/`;
export const OPEN_TEST = `https://github.com/${REPO}/actions/workflows/relic-opens.yml/badge.svg`;

// The parts on the status board, in order. "check" names an automatic test in checks.mjs.
// Parts without one change through bug reports and /setstatus.
export const PARTS = [
  { id: "app", name: "Relic app", check: "opens" },
  { id: "download", name: "Download", check: "download" },
  { id: "updates", name: "In-app updates", check: "updates" },
  { id: "effects", name: "Effects and editing" },
  { id: "export", name: "Export" },
  { id: "ai", name: "AI tools (Copy and Refiner)" },
];

export const FAILS_NEEDED = 2; // failed checks in a row before a part shows as Down
export const REPORTS_NEEDED = 3; // different people reporting the same part...
export const REPORT_HOURS = 24; // ...within this many hours, before it shows as Down
export const MIN_ACCOUNT_DAYS = 7; // newer Discord accounts can report, but don't count
export const MIN_MEMBER_HOURS = 1; // same for people who only just joined the server

export const STATES = {
  online: { name: "Online", dot: "🟢", color: 0x3ba55d },
  working: { name: "Being worked on", dot: "🟡", color: 0xdcb058 },
  down: { name: "Down", dot: "🔴", color: 0xed4245 },
};
