/**
 * Import a Concordium Wallet for Web key export into .env, without ever printing the key.
 *   npm run import-key -- <wallet-export-file> <buyer|seller|facilitator>
 *   npm run import-key -- <account-address> <buyer|seller|facilitator>   (then paste the raw key when asked)
 * In the wallet: Account settings -> Export private key -> export to file (or copy the key).
 * buyer/facilitator: writes address + private key. seller: writes only SELLER_PAY_TO
 * (the seller just receives payments; it never signs).
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const [file, role] = process.argv.slice(2);
const roles = { buyer: ["CCD_ADDRESS", "CCD_PRIVATE_KEY"], facilitator: ["CCD_FACILITATOR_ADDRESS", "CCD_FACILITATOR_PRIVATE_KEY"], seller: ["SELLER_PAY_TO", null] } as const;
if (!file || !(role in roles)) {
  console.error("usage: npm run import-key -- <wallet-export-file> <buyer|seller|facilitator>");
  process.exit(1);
}

let address: string | undefined;
let signKey: string | undefined;
if (existsSync(file)) {
  const json = JSON.parse(readFileSync(file, "utf8"));
  const v = json.value ?? json;
  address = v.address ?? v.accountAddress;
  // wallet export: value.accountKeys.keys["0"].keys["0"].signKey
  signKey = v.accountKeys?.keys?.["0"]?.keys?.["0"]?.signKey ?? v.signKey;
} else {
  address = file; // an account address was given instead of a file
  if (role !== "seller") {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    signKey = (await rl.question(`Paste the ${role} private key (64 hex chars): `)).trim();
    rl.close();
  }
}
if (!address) throw new Error("no account address found in export file");
if (role !== "seller" && !/^[0-9a-f]{64}$/i.test(signKey ?? "")) throw new Error("no 32-byte hex signKey found in export file");

if (!existsSync(".env")) copyFileSync(".env.example", ".env");
let env = readFileSync(".env", "utf8");
const set = (k: string, val: string) => {
  const re = new RegExp(`^${k}=.*$`, "m");
  env = re.test(env) ? env.replace(re, `${k}=${val}`) : `${env.trimEnd()}\n${k}=${val}\n`;
};
const [addrKey, keyKey] = roles[role as keyof typeof roles];
set(addrKey, address);
if (keyKey) set(keyKey, signKey!);
writeFileSync(".env", env);
console.log(`${role}: set ${addrKey}=${address}${keyKey ? ` and ${keyKey} (hidden)` : ""}`);
console.log("You can now delete the export file.");
