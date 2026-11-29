/**
 * npm run remote — open the owner dashboard on your phone through a private HTTPS link.
 *
 * Starts a Cloudflare quick tunnel (free, no account) to the dashboard on this computer and prints
 * the link + a QR code. The dashboard and the ProcureBot key stay on this computer; the tunnel only
 * forwards requests. Requires DASHBOARD_PASSWORD (12+ characters) so the link always asks to sign in.
 * The link changes every time; press Ctrl+C to close it. In judge mode (JUDGE_OPEN) it also points the fixed
 * address https://cord-dapp.vercel.app/agent at the new link, so judges never need a new one.
 *
 * Needs cloudflared:  winget install --id Cloudflare.cloudflared   (Windows)
 */
import { spawn } from "node:child_process";
import { AGENT_LINK_BRANCH, AGENT_LINK_FILE } from "../lib/agent-link.js";
import QRCode from "qrcode";
import "dotenv/config";

const PORT = Number(process.env.WEB_PORT || 4030);
const pw = process.env.DASHBOARD_PASSWORD || "";
const open = /^(1|true|yes|on)$/i.test(process.env.JUDGE_OPEN || "");
if (!open && pw.length < 12) {
  console.error(`✗ Set a strong DASHBOARD_PASSWORD (12+ characters) in .env first, then restart the dashboard (npm run web).
  It protects the link: anyone with the link must sign in before seeing anything.`);
  process.exit(1);
}

// The dashboard must be running AND have the login on (otherwise it would refuse tunnel requests anyway).
// On a slower PC the dashboard can take minutes to answer the first time, so wait for it (up to 10 minutes).
const WAIT_MS = 10 * 60 * 1000;
const started = Date.now();
let r: Response | undefined;
for (let tries = 0; ; tries++) {
  try { r = await fetch(`http://127.0.0.1:${PORT}/api/session`, { signal: AbortSignal.timeout(5000) }); break; }
  catch {
    if (Date.now() - started > WAIT_MS) {
      console.error(`✗ The dashboard isn't running on port ${PORT}. Start it first: npm run web`);
      process.exit(1);
    }
    if (tries % 4 === 0) console.log(`Waiting for the dashboard on port ${PORT} to answer… (${Math.round((Date.now() - started) / 1000)} s)`);
    await new Promise((ok) => setTimeout(ok, 5000));
  }
}
if (open) {
  const s = await r.json().catch(() => ({}));
  if (!s.open) {
    console.error("✗ The dashboard is running without JUDGE_OPEN. Restart it (Ctrl+C, then npm run all) so it picks it up.");
    process.exit(1);
  }
} else if (r.status !== 401) {
  console.error("✗ The dashboard is running without the login. Restart it (Ctrl+C, then npm run web) so it picks up DASHBOARD_PASSWORD.");
  process.exit(1);
}

/**
 * Judge mode: publish the tunnel address to the `agent-link` branch so the fixed address
 * https://cord-dapp.vercel.app/agent forwards to it (see src/lib/agent-link.ts). One small commit made with git
 * plumbing (your working folder and branch are untouched), force-pushed with your usual git sign-in.
 * Turn off with AGENT_LINK_PUBLISH=false.
 */
const SITE = (process.env.PUBLIC_SITE_URL || "https://cord-dapp.vercel.app").replace(/\/$/, "");
const publishOn = open && !/^(0|false|no|off)$/i.test(process.env.AGENT_LINK_PUBLISH || "");
async function publishLink(url: string) {
  const run = (args: string[], input?: string, env?: NodeJS.ProcessEnv) =>
    new Promise<string>((ok, fail) => {
      const p = spawn("git", args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } });
      let out = "", err = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      p.on("error", fail);
      p.on("close", (code) => (code === 0 ? ok(out.trim()) : fail(new Error(err.trim() || `git ${args[0]} exited with ${code}`))));
      p.stdin.end(input ?? "");
    });
  const body = JSON.stringify({ url, updatedAt: new Date().toISOString() }, null, 2) + "\n";
  const blob = await run(["hash-object", "-w", "--stdin"], body);
  const tree = await run(["mktree"], `100644 blob ${blob}\t${AGENT_LINK_FILE}\n`);
  const who = await run(["config", "user.name"]).catch(() => "");
  const id = who ? {} : { GIT_AUTHOR_NAME: "Kakasa agent link", GIT_AUTHOR_EMAIL: "agent-link@localhost", GIT_COMMITTER_NAME: "Kakasa agent link", GIT_COMMITTER_EMAIL: "agent-link@localhost" };
  const commit = await run(["commit-tree", tree, "-m", `Agent link ${new Date().toISOString()}`], undefined, id);
  await run(["push", "--force", "--quiet", "origin", `${commit}:refs/heads/${AGENT_LINK_BRANCH}`]);
}

console.log("Opening a private link to your dashboard…");
const cf = spawn("cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${PORT}`], { stdio: ["ignore", "pipe", "pipe"] });
cf.on("error", () => {
  console.error(`✗ cloudflared isn't installed. On Windows run:
    winget install --id Cloudflare.cloudflared
  then close and reopen PowerShell, and run npm run remote again.`);
  process.exit(1);
});
let shown = false;
const recent: string[] = [];
const onData = async (buf: Buffer) => {
  const text = buf.toString();
  recent.push(...text.split("\n").filter((l) => /ERR|error|failed/i.test(l)).map((l) => l.trim()));
  recent.splice(0, Math.max(0, recent.length - 5));
  // the tunnel's own address (never api.trycloudflare.com, which only appears in cloudflared's logs)
  const m = text.match(/https:\/\/(?!api\.)[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/);
  if (!m || shown) return;
  shown = true;
  console.log(open
    ? "\n✓ Judge link (no password: visitors are judges in capped demo mode; you are the owner on this computer):\n\n   " + m[0] + "/#agent\n"
    : "\n✓ Your private dashboard link (sign in with DASHBOARD_PASSWORD):\n\n   " + m[0] + "\n");
  console.log(await QRCode.toString(open ? m[0] + "/#agent" : m[0], { type: "terminal", small: true }));
  console.log("Scan the QR code with your phone's camera. Keep this window open; Ctrl+C closes the link.");
  if (!open) { console.log("Don't share the link publicly. Wrong passwords are locked out and recorded in the audit log.\n"); return; }
  if (!publishOn) { console.log("Send it to the judges (or set it as AGENT_URL in Vercel). It changes every time this window restarts.\n"); return; }
  console.log("Updating the fixed judge address…");
  try {
    await publishLink(m[0]);
    console.log(`✓ Judges can always use:  ${SITE}/agent\n  It now forwards to this link (give it about a minute). Nothing to change in Vercel.\n`);
  } catch (e) {
    console.error(`! Couldn't update ${SITE}/agent (${(e as Error).message.split("\n")[0]}).
  Judges can use the link above directly, or set it as AGENT_URL in Vercel.\n`);
  }
};
cf.stdout.on("data", onData);
cf.stderr.on("data", onData);
cf.on("exit", (code) => {
  if (!shown) console.error(`✗ Couldn't open the link. cloudflared said:\n  ${recent.join("\n  ") || "(no details)"}\n  Check your internet connection and try again.`);
  else console.log(`Link closed${code ? ` (cloudflared exited with ${code})` : ""}.`);
  process.exit(code ?? 0);
});
process.on("SIGINT", () => cf.kill());
