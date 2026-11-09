/**
 * npm run doctor — checks .env and the three testnet accounts before a demo run:
 * addresses are valid and distinct, accounts exist on chain, balances, and that each
 * private key actually controls its account (derived public key == on-chain verifyKey).
 */
import { createPrivateKey, createPublicKey } from "node:crypto";
import { AccountAddress, CcdAmount } from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";
import { getExplorerAccountUrl } from "@x402/concordium";
import { config } from "../lib/config.js";
import { checkBadge } from "../lib/badge.js";

const client = new ConcordiumGRPCNodeClient(config.grpc.host, config.grpc.port, credentials.createSsl());
let failed = false;
const ok = (m: string) => console.log(`  ok   ${m}`);
const bad = (m: string) => { failed = true; console.log(`  FAIL ${m}`); };
const warn = (m: string) => console.log(`  warn ${m}`);

function pubFromSeed(hex: string): string {
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(hex, "hex")]);
  const pub = createPublicKey(createPrivateKey({ key: der, format: "der", type: "pkcs8" }));
  return Buffer.from(pub.export({ format: "der", type: "spki" })).subarray(-32).toString("hex");
}

async function account(label: string, addr: string | undefined, key: string | undefined, minCcd: number) {
  console.log(`\n${label}`);
  if (!addr) return bad("address missing in .env");
  let a: AccountAddress.Type;
  try { a = AccountAddress.fromBase58(addr); } catch { return bad(`invalid address ${addr}`); }
  try {
    const info: any = await client.getAccountInfo(a);
    const ccd = Number(CcdAmount.toMicroCcd(info.accountAmount)) / 1e6;
    (ccd >= minCcd ? ok : bad)(`balance ${ccd} CCD (need >= ${minCcd})  ${getExplorerAccountUrl(config.network, addr)}`);
    if (key) {
      const onChain = Object.values(info.accountCredentials ?? {}).flatMap((c: any) =>
        Object.values(c?.value?.contents?.credentialPublicKeys?.keys ?? {}).map((k: any) => String(k.verifyKey).toLowerCase()));
      const derived = pubFromSeed(key);
      (onChain.some((k) => k.endsWith(derived)) ? ok : bad)("private key controls this account");
    }
  } catch (e) {
    bad(`account not found on ${config.network}: ${(e as Error).message.split("\n")[0]}`);
  }
}

console.log(`Network ${config.network} via ${config.grpc.host}:${config.grpc.port}`);
const env = process.env;
await account("Facilitator (sponsor, pays fees)", env.CCD_FACILITATOR_ADDRESS, env.CCD_FACILITATOR_PRIVATE_KEY, 1);
await account("Buyer (ProcureBot)", env.CCD_ADDRESS, env.CCD_PRIVATE_KEY, 1);
await account("Seller payTo (TenderScout)", env.SELLER_PAY_TO, undefined, 0);

console.log("\nChecks");
const addrs = [env.CCD_FACILITATOR_ADDRESS, env.CCD_ADDRESS, env.SELLER_PAY_TO].filter(Boolean);
(new Set(addrs).size === addrs.length ? ok : bad)("all three accounts are different (x402 rule 9)");
if (config.buyer.requireSellerBadge || config.seller.requireBuyerBadge) {
  for (const [name, b] of [["seller", config.seller.badge], ["buyer", config.buyer.badge]] as const) {
    if (!b) warn(`${name} badge not set yet — set REQUIRE_SELLER_BADGE/REQUIRE_BUYER_BADGE=false until agents are registered`);
    else ((await checkBadge(b)).verified ? ok : bad)(`${name} badge ${b} verified`);
  }
} else warn("badge gates are OFF (fine for the first run)");

console.log(failed ? "\nNot ready — fix the FAIL lines above." : "\nReady. Start: npm run facilitator | npm run seller | npm run buyer -- tenders hospitality");
process.exit(failed ? 1 : 0);
