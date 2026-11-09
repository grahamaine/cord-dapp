# First real payment on Concordium testnet (about 20 minutes)

You need **three different testnet accounts**. The x402 facilitator refuses a payment where
the sponsor is also the payer or the payee, so they cannot be shared.

| Role | Signs? | Needs CCD? |
|---|---|---|
| Facilitator (Cord operator) | yes, as sponsor | yes, it pays every network fee |
| Buyer (ProcureBot) | yes, as sender | yes, it pays the price (0.1–0.25 CCD a call) |
| Seller (TenderScout) | no, receives only | no |

## 1. Wallet and accounts
1. Install **Concordium Wallet for Web** (Chrome Web Store), create a wallet and switch the network to **Testnet**.
2. Create a testnet identity (the test identity provider issues one instantly), then create **three accounts** on it. Name them `facilitator`, `buyer` and `seller`.
3. For **each** account: Activity → **Request CCD** (20,000 test CCD). Do this before sending anything to the account, because the faucet only works for accounts with no incoming transactions.

## 2. Put the keys in `.env` (keys never leave your PC)
For the facilitator and the buyer: Account settings → **Export private key** → export to a file in this folder, then:
```
npm run import-key -- facilitator.export facilitator
npm run import-key -- buyer.export buyer
npm run import-key -- <seller account address> seller
```
(If you copied the raw key instead of exporting a file: `npm run import-key -- <address> buyer` and paste it when asked.)
Delete the `.export` files afterwards. `*.export` and `.env` are git-ignored.

For the first run, open `.env` and set:
```
REQUIRE_SELLER_BADGE=false
REQUIRE_BUYER_BADGE=false
```

## 3. Install and check (Windows PowerShell, in this folder)
```
npm install
npm run doctor
```
`doctor` confirms all three accounts exist on testnet, shows the balances, checks that each key really controls its account, and checks that the accounts are all different.

## 4. Run (three terminals)
```
npm run facilitator
npm run card -- seller
npm run seller
npm run buyer -- tenders hospitality
```
The buyer prints the data, a **CCDExplorer link** to the finalized transaction and a receipt
hash. On the explorer you should see the buyer as sender, the seller as receiver and the
**facilitator as sponsor** paying the fee. Save that link: it goes in the submission.

Then: `npm run buyer -- benchmark "rice (25kg)"` and `npm run audit:verify`.
