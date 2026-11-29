/**
 * A fixed address for the AI agent: https://cord-dapp.vercel.app/agent
 *
 * The agent (owner dashboard) holds ProcureBot's key, so it runs on the owner's computer and is reached through a
 * Cloudflare quick tunnel whose address changes on every restart. To spare judges (and Vercel settings) the new
 * address each time:
 *   - `npm run remote` publishes the current tunnel address to the `agent-link` branch of this repo
 *     (file agent-link.json, one small commit, force-pushed; Vercel doesn't build that branch, see vercel.json);
 *   - GET /agent on the public site reads that file, checks the tunnel answers, and redirects there,
 *     or shows a short "agent offline" page that points to the judge view.
 *
 * Settings (all optional): AGENT_LINK_REPO (default grahamaine/cord-dapp), AGENT_LINK_BRANCH (default agent-link),
 * GITHUB_TOKEN on Vercel (raises GitHub's rate limit; not needed for a few judges).
 */
import { Router } from "express";

export const AGENT_LINK_REPO = process.env.AGENT_LINK_REPO || "grahamaine/cord-dapp";
export const AGENT_LINK_BRANCH = process.env.AGENT_LINK_BRANCH || "agent-link";
export const AGENT_LINK_FILE = "agent-link.json";

/** Where the site's "Open the AI agent" buttons go. On Vercel: the fixed /agent address. Locally: this computer. */
export const agentUrl = () => process.env.AGENT_URL || (process.env.VERCEL ? "/agent" : "http://localhost:4030/#agent");
/** Where the agent runs on the owner's computer (shown in the page text). */
export const AGENT_LOCAL_LABEL = "localhost:4030";

type Link = { url: string; updatedAt?: string };
let cache: { at: number; link: Link | null } | undefined;
const CACHE_MS = 20_000;

async function fetchJson(url: string, headers: Record<string, string> = {}) {
  const r = await fetch(url, { headers: { "user-agent": "kakasa-agent-link", ...headers }, signal: AbortSignal.timeout(5000), cache: "no-store" });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json() as Promise<Link>;
}

/** The tunnel address `npm run remote` last published (cached briefly). */
export async function currentLink(): Promise<Link | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.link;
  const auth: Record<string, string> = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  let link: Link | null = null;
  try {
    // GitHub's contents API is fresh (raw.githubusercontent.com can lag a few minutes); fall back to raw if rate-limited.
    link = await fetchJson(`https://api.github.com/repos/${AGENT_LINK_REPO}/contents/${AGENT_LINK_FILE}?ref=${AGENT_LINK_BRANCH}`,
      { accept: "application/vnd.github.raw+json", ...auth });
  } catch {
    try { link = await fetchJson(`https://raw.githubusercontent.com/${AGENT_LINK_REPO}/${AGENT_LINK_BRANCH}/${AGENT_LINK_FILE}?t=${Date.now()}`); }
    catch { link = null; }
  }
  if (link && !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(link.url || "")) link = null; // only ever redirect to a quick tunnel
  cache = { at: Date.now(), link };
  return link;
}

/** Does the tunnel answer with the dashboard? (A closed quick tunnel answers 530 from Cloudflare.) */
async function alive(url: string) {
  try {
    const r = await fetch(`${url}/api/session`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    return r.ok;
  } catch { return false; }
}

const offlinePage = (appName: string, updatedAt?: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${appName} AI agent: offline</title>
<link rel="stylesheet" href="/assets/cord.css"></head><body><main class="wrap" style="max-width:640px;margin:3rem auto;padding:0 1rem">
<h1 class="h">The AI agent is offline right now</h1>
<p>The agent holds ProcureBot's signing key, so it runs on the owner's computer, not on Vercel. That computer isn't
running it at the moment${updatedAt ? ` (last online link published ${new Date(updatedAt).toUTCString()})` : ""}.</p>
<p>Everything it has done is still public and checked against Concordium:</p>
<p><a class="btn btn-primary" href="/judge">Open the judge view</a> <a class="btn btn-outline" href="/">About ${appName}</a>
<a class="btn btn-outline" href="https://codespaces.new/grahamaine/cord-dapp?quickstart=1">Run it in Codespaces</a>
<a class="btn btn-outline" href="https://github.com/grahamaine/cord-dapp#run-it-testnet">Run it on your computer</a></p>
<p class="muted">This page tries again each time you open it, so it works as soon as the agent is back.</p>
</main></body></html>`;

/** GET /agent: redirect to the live agent, or explain it's offline. */
export function agentLinkRouter(appName: string) {
  const r = Router();
  r.get(["/agent", "/agent/"], async (_req, res) => {
    res.set("cache-control", "no-store");
    const link = await currentLink();
    if (link && (await alive(link.url))) return res.redirect(302, `${link.url}/#agent`);
    if (link) cache = undefined; // the owner may have just restarted: look again next time
    res.status(503).type("html").send(offlinePage(appName, link?.updatedAt));
  });
  r.get("/api/public/agent-link", async (_req, res) => {
    const link = await currentLink();
    res.set("cache-control", "no-store").json({ online: Boolean(link && (await alive(link.url))), updatedAt: link?.updatedAt ?? null });
  });
  return r;
}
