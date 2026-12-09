# Kaspa Offline Exchange

Trade an item for KAS face to face, even when neither person has internet access at the meeting.

Contents:

1. [The use case](#1-the-use-case)
2. [The solution](#2-the-solution)
3. [How it works](#3-how-it-works)
4. [Technical details](#4-technical-details)
5. [Using and building the software](#5-using-and-building-the-software)

## 1. The use case

Two people agree online to trade an item, such as a bicycle, for KAS, and then meet in person to hand it over.

- **A, the buyer**, does not want to pay before seeing the item.
- **B, the seller**, does not want to hand over the item before being sure of the payment.

With an ordinary transfer, one of them must trust the other. At the meeting, B would also need internet access to see
the payment arrive, which is often missing: in a basement, a market or abroad without roaming. The app removes both
problems: **nobody has to trust the other person, and nobody needs a connection at the meeting.**

## 2. The solution

Before the meeting, A locks the coins in an on-chain contract. The contract allows only two ways out:

| Who | When | What is needed |
|---|---|---|
| **B** collects the coins | At any time | A secret that only A knows, **and** B's own key |
| **A** takes them back | Only after an expiry date, for example 3 days later | A's own key |

At the meeting, A inspects the item and then reveals the secret on screen, as a QR code or 24 words. B's app checks
**offline** that the secret really unlocks the coins: it builds and signs B's transaction and runs it through the same
script engine that Kaspa nodes use. Only when the result is green does B hand over the item. Later, once online again,
B's app sends the transaction and the coins arrive in B's wallet.

Each person is protected:

- B cannot take the coins without the secret, and A reveals it only after seeing the item.
- A cannot take the coins back before the expiry, so they stay locked while B is offline. The network enforces this.
- A cannot redirect the coins, because spending them on B's side also needs B's key.
- If B never collects them, A gets the coins back after the expiry.

## 3. How it works

### The steps

```mermaid
sequenceDiagram
    autonumber
    participant A as App of user A (buyer)
    participant N as Kaspa node
    participant B as App of user B (seller)

    rect rgba(127, 127, 127, 0.12)
    Note over A,B: Before the meeting, online
    B->>B: Create a sale, a new temporary key and a backup
    B-->>A: Temporary address of B, sent by messaging app
    A->>A: Create a purchase, the secret, a refund key and a backup
    A->>A: Build the contract script and derive its address
    A->>N: Pay the exact amount to the contract address, from A's wallet
    A-->>B: Contract text with the terms, no secret, sent by messaging app
    B->>B: Rebuild the script from the terms and compare the address
    B->>N: Does this exact coin exist at the derived address
    N-->>B: Yes, with its amount and confirmations
    B->>B: Set the payout address and save a new backup
    B->>N: Check the confirmations and the network time
    N-->>B: 6000 confirmations, about 10 minutes
    B->>B: Ready to meet
    end

    rect rgba(255, 170, 0, 0.15)
    Note over A,B: At the meeting, offline
    A->>A: Inspect the item, then shares the secret
    A-->>B: Secret, as a QR code, text or 24 words
    B->>B: Check that the secret matches the hash in the contract
    B->>B: Build and sign the transaction that pays B
    B->>B: Run it through the script engine, check the time left
    B->>B: Store the secret and the signed transaction, encrypted
    B->>B: Green result
    B-->>A: Item handed over
    end

    rect rgba(127, 127, 127, 0.12)
    Note over A,B: After the meeting, online
    B->>N: Send the stored transaction before the expiry
    N-->>B: Accepted, the coins arrive at B's payout address
    A->>N: Check the contract
    N-->>A: The contract was spent by B, exchange finished
    end

    opt B never collects the coins
        A->>N: After the expiry, send the refund transaction
        N-->>A: Accepted, the coins return to A's wallet
    end
```

### What each person does

| # | Where | Who | Step |
|---|---|---|---|
| 1 | Online | A and B | Agree on the item, the amount and the network |
| 2 | Any | B | Creates a sale with the expected amount, saves the backup, gets a temporary address |
| 3 | Online | B → A | Sends the temporary address by messaging app |
| 4 | Any | A | Creates a purchase with B's address, the amount and the expiry, and saves the backup |
| 5 | Online | A | Pays the exact amount to the contract address from any Kaspa wallet |
| 6 | Online | A → B | Sends the contract text by messaging app |
| 7 | Online | B | Imports the contract, enters the payout address and waits for "Ready to meet" |
| 8 | **Offline** | A | Inspects the item, then reveals the secret |
| 9 | **Offline** | B | Scans or types the secret and waits for the **green** result |
| 10 | **Offline** | B | Hands over the item |
| 11 | Online | B | Collects the coins before the expiry |
| 12 | Online | A | Only if B never collected them: takes the refund after the expiry |

The two apps never connect to each other. Data passes only through texts that the users copy, share or scan, and none
of them contains a private key. The contract text also does not contain the secret.

### What B's screen shows at the meeting

| Result | When | What B does |
|---|---|---|
| **Green** | The secret unlocks the coins, and at least 24 hours are left | Hands over the item |
| **Amber** | The same, but only 6 to 24 hours are left | Hands it over only if B can get online in time |
| **Red** | Wrong secret, unconfirmed or changed contract, wrong clock, or less than 6 hours left | Does not hand over the item |

The result uses an icon and text as well as a color, and fills the whole screen.

## 4. Technical details

### 4.1 The contract script

The contract is a hash time-locked contract (HTLC), stored as a pay-to-script-hash (P2SH) output. It is built in
[src/core/htlc.ts](src/core/htlc.ts), and the same code runs in both apps: B's app never trusts a script it receives,
and always rebuilds it from the terms in the contract text.

| Term | Meaning |
|---|---|
| `secretHash` | SHA-256 of the 32-byte secret, which only A's app knows |
| `recipientPubKey` | B's temporary public key, 32 bytes, x-only (Schnorr) |
| `refundPubKey` | A's temporary public key, 32 bytes, x-only (Schnorr) |
| `expiryMs` | Expiry as a Unix time in milliseconds |

```text
OP_IF                                  ; which way out? the spender pushed TRUE (B) or FALSE (A) last
    OP_SIZE                            ; B: push the length of the secret, keeping the secret itself
    <32>                               ; push the number 32
    OP_EQUALVERIFY                     ; the secret must be exactly 32 bytes, or the script fails here
    OP_SHA256                          ; replace the secret with its SHA-256 hash
    <secretHash>                       ; push the hash written into the contract
    OP_EQUALVERIFY                     ; both hashes must be equal: only the right secret goes on
    <recipientPubKey>                  ; push B's public key
    OP_CHECKSIG                        ; the signature must be B's, over this exact transaction
OP_ELSE
    <expiryMs>                         ; A: push the expiry, a timestamp in milliseconds
    OP_CHECKLOCKTIMEVERIFY             ; the transaction's lock time must be a timestamp at or after the expiry
    <refundPubKey>                     ; push A's public key
    OP_CHECKSIG                        ; the signature must be A's, over this exact transaction
OP_ENDIF                               ; the result of OP_CHECKSIG is the result of the script
```

Unlike in Bitcoin, Kaspa's `OP_CHECKLOCKTIMEVERIFY` removes its operand from the stack, so no `OP_DROP` follows it.

The same script in bytes, from the test vector in [src/core/testVector.ts](src/core/testVector.ts) (secret `42` repeated
32 times, private keys `1` for A and `2` for B, expiry `1800000000000`, which is 15 January 2027):

| Bytes | Opcode | Comment |
|---|---|---|
| `63` | `OP_IF` | Start of B's branch |
| `82` | `OP_SIZE` | Length of the item on top of the stack |
| `01 20` | push 1 byte | The number 32 |
| `88` | `OP_EQUALVERIFY` | Stops unless the length is 32 |
| `a8` | `OP_SHA256` | Hash of the secret |
| `20 425ed4e4…55384c` | push 32 bytes | `secretHash` |
| `88` | `OP_EQUALVERIFY` | Stops unless the hashes are equal |
| `20 c6047f94…709ee5` | push 32 bytes | `recipientPubKey`, B |
| `ac` | `OP_CHECKSIG` | Checks B's Schnorr signature |
| `67` | `OP_ELSE` | Start of A's branch |
| `06 00505c18a301` | push 6 bytes | `expiryMs` as a little-endian number: `0x01a3185c5000` = 1800000000000 |
| `b0` | `OP_CHECKLOCKTIMEVERIFY` | Compares it with the lock time of the transaction |
| `20 79be667e…f81798` | push 32 bytes | `refundPubKey`, A |
| `ac` | `OP_CHECKSIG` | Checks A's Schnorr signature |
| `68` | `OP_ENDIF` | End |

That is 118 bytes in total. The coins are not sent to this script directly but to its hash. The contract address is a
`kaspa:p…` address (P2SH), whose locking script is:

```text
OP_BLAKE2B                             ; aa: hash the script that the spender reveals
<BLAKE2b-256 hash of the contract>     ; 20 <32 bytes>: the hash written in the address
OP_EQUAL                               ; 87: the revealed script must be exactly the contract
```

So nobody can see the terms on chain until the coins are spent, and the spender must reveal the exact script. Changing
any term, such as the expiry or a key, gives another address, and B's app would refuse the contract text.

### 4.2 The spending scripts

Both spending transactions have one input, the contract coin, and one output. They use transaction version 0, sequence
0 on the input and `sigOpCount` 1. The fee is taken from the locked amount.

**B collects the coins** (lock time 0, allowed at any time, also after the expiry while the coin is still there):

```text
<signature of B>                       ; 41 <64-byte Schnorr signature + 01>: signs the whole transaction (SIGHASH_ALL)
<secret>                               ; 20 <32 bytes>: the secret that A revealed
OP_TRUE                                ; 51: choose the OP_IF branch
<contract script>                      ; 4c 76 <118 bytes>: OP_PUSHDATA1, revealed for the P2SH check
```

The node first checks the revealed script against the hash in the address, then runs it with the stack that the
pushes above leave:

| Step | Stack after it, top on the right |
|---|---|
| Signature script pushes | `signature` `secret` `1` |
| `OP_IF` takes the 1 | `signature` `secret` |
| `OP_SIZE`, `<32>`, `OP_EQUALVERIFY` | `signature` `secret` |
| `OP_SHA256` | `signature` `hash` |
| `<secretHash>`, `OP_EQUALVERIFY` | `signature` |
| `<recipientPubKey>`, `OP_CHECKSIG` | `1`, success |

**A takes the refund** (lock time = `expiryMs`, allowed only after the expiry):

```text
<signature of A>                       ; 41 <64-byte Schnorr signature + 01>: signs the whole transaction, lock time included
OP_FALSE                               ; 00: pushes an empty item, choose the OP_ELSE branch
<contract script>                      ; 4c 76 <118 bytes>: revealed for the P2SH check
```

| Step | Stack after it, top on the right |
|---|---|
| Signature script pushes | `signature` `empty` |
| `OP_IF` takes the empty item and jumps to `OP_ELSE` | `signature` |
| `<expiryMs>`, `OP_CHECKLOCKTIMEVERIFY` | `signature` |
| `<refundPubKey>`, `OP_CHECKSIG` | `1`, success |

Two rules work together on A's side. The script demands that the transaction's lock time is at least `expiryMs`, and
the network accepts a transaction only when its lock time has passed, measured by the network's past median time. That
time runs about 2 to 2.5 minutes behind the clock, so a refund becomes possible a few minutes after the displayed
expiry. Setting the input's sequence to its maximum would switch the lock time off, and `OP_CHECKLOCKTIMEVERIFY` then fails.

Because each signature covers the whole transaction, nobody who sees it, such as a node, can change its destination,
amount or lock time without making it invalid.

### 4.3 How B can trust the green result without a connection

1. **Before the meeting**, online: B's app rebuilds the script from the terms, derives the address and asks a synced
   node with a UTXO index whether **that exact coin** is at **that address** with the expected amount. It must have
   6,000 confirmations (DAA score), about 10 minutes. From then on the coin can only move with the secret and B's key, or
   with A's key after the expiry.
2. **At the meeting**, offline: the app checks the secret against `secretHash`, builds the transaction that pays B, signs
   it, and runs it through [kaspa-txscript-engine-wasm](https://github.com/thesheepcat/kaspa-txscript-engine-wasm). This is
   Kaspa's own script engine (`kaspa-txscript` 2.2.0) compiled to WebAssembly, the code that nodes use to check scripts.
   [src/core/validate.ts](src/core/validate.ts) adds the checks that cover the rest of the transaction: version,
   recomputed ID, inputs, outputs, amounts and the script size limits of the network.
3. The app compares the transaction ID and the fee from the engine with its own, checks the device clock and the time
   left, and **stores the secret and the signed transaction, encrypted, before** it shows the result. If the app crashes
   after a green result, B can still collect the coins.

A correct result is never assumed: any exception, a missing engine, a failed write or an unexpected value gives red.
Without the engine, the app does not allow buying or selling at all.

The clock matters because the contract expires. At each online check, the app compares the device clock with the
network's time, and it refuses "Ready to meet" if they differ by more than 10 minutes. Offline, a clock that runs earlier
than at the last online check gives red.

### 4.4 Data passed between the users

| Text | Format | Content |
|---|---|---|
| B's temporary address | `kaspa:q…` | Gives A the public key for the contract. A new key for every exchange |
| Contract text | `KOX1.<base64url JSON>.<checksum>` | Network, amount, the four terms, contract address and coin. No secret, no key, no script |
| Secret | `KOXS1:<hash prefix>:<64 hex>` as QR code or text, or 24 words | Only shown at the meeting, after the password |
| Backup | `KOXB1.<base64url JSON>.<checksum>` | The exchange and its private data, encrypted with the password |

All imported text is treated as untrusted: it is limited to 10 KB, checked field by field and shown only as plain text.
The checksums only detect incomplete copies; the security comes from rebuilding and checking everything. The 24 words use
the BIP-39 word list, but the app labels them "Exchange secret, not a wallet recovery phrase".

### 4.5 Keys, storage and backups

- Every exchange uses **new temporary keys** created by the Kaspa SDK. Coins never stay at them: B's payout and A's
  refund go straight to the users' own wallets.
- Data is stored in IndexedDB with strict durability. Private keys, secrets and signed transactions are encrypted with
  AES-256-GCM using a data key, which is protected by the password through PBKDF2-SHA-256 with 600,000 iterations. All of
  this uses the Web Crypto API only.
- The app locks after 15 minutes without activity, and asks for the password again before showing a key or the secret.
  The secret is hidden after 2 minutes, or when the app goes to the background.
- **A backup must be saved before the contract address is shown**, so that a lost device never means lost coins. A
  backup can be restored on any device, and it is enough for A's refund or B's collection.
- On Android, screenshots and the app preview are blocked. The app never sends a key or the secret over the network and
  never logs them, except for the secret inside B's final transaction, as the contract requires.

### 4.6 Node access

- The app connects only to the node chosen in the settings: the public Kaspa resolver, or your own node. It checks that
  the node is on the expected network, synced and running with a UTXO index.
- It connects only while it needs data, and disconnects when locked or in the background.
- A node could lie about the contract. The app names the node it used and lets B check again with another one. Your own
  node needs `--utxoindex` and `--rpclisten-borsh=0.0.0.0`.
- Each transaction is stored before it is sent, so a retry after a timeout sends the same transaction. The app reads the
  node's answers: already submitted, conflict, fee too low, too early and so on.
- The network fee is twice the minimum, or more if the node reports a higher fee rate. It is about 0.0037 KAS for
  collecting or refunding.

### Tested on mainnet

On 8 and 9 December 2026, the packaged Linux app was used on mainnet, with real KAS and the owner's own node:

| Test | Result |
|---|---|
| Two complete exchanges of 1 KAS: payment, import, offline meeting, restart of B's app, collection | Passed. B received 0.996312 KAS each time, exactly as announced |
| Offline meeting with one word changed, and with another valid 24-word phrase | Red |
| B's app killed on the green screen and restarted offline | The collection was still offered and later succeeded |
| B's transaction with a wrong secret, sent straight to the node | Refused: `script ran, but verification failed` |
| A's refund before the expiry, sent straight to the node | Refused: `transaction input #0 is not finalized` |
| A claims an earlier lock time, leaves it out, or switches it off with the maximum sequence | Refused by `OP_CHECKLOCKTIMEVERIFY` |
| A uses B's branch with the real secret but A's own key | Refused: `false stack entry at end of script execution` |
| A's app with the computer clock set two days ahead | No refund offered: the app uses the network's time |
| A refund after the expiry, from a backup restored on a clean profile | Pending |

Example transactions: a [payment](https://explorer.kaspa.org/txs/54faa1806c42d41781e9cd5a424e02e55d1ffe7704e658818cf41325819199a0)
into a contract and its [collection](https://explorer.kaspa.org/txs/a6cd8aad6f5fe033d0a8ae72eb11bc2b21d1d22092466778e708ac08539d01bb).

## 5. Using and building the software

### Platforms

| System | Package | Notes |
|---|---|---|
| Linux x64 | AppImage and `.deb` | Built and tested locally, also on mainnet |
| Windows x64 | Installer and portable `.exe` | Built by GitHub Actions, which also tests it. Not run yet |
| Android | APK, Android 6 or later | Built with Capacitor and tested on an emulator. The [platform check](docs/platform-check.md) on a real phone is still open |

All three run the same React and TypeScript code. Each exchange stays on the device where it was made, unless a backup is
restored elsewhere. Packages come from GitHub Actions (see below); there is no app store release yet.

### WebAssembly modules

The app depends on two WebAssembly modules, which are committed to the repository so that builds are reproducible and
work offline:

| Folder | Source | Use |
|---|---|---|
| `src/wasm/kaspa` | Official Kaspa SDK v2.1.0, `web/kaspa` build | Keys, addresses, scripts, signing, node connection |
| `src/wasm/engine` | [kaspa-txscript-engine-wasm](https://github.com/thesheepcat/kaspa-txscript-engine-wasm) v0.2.0 | Runs the contract script offline |

`npm run fetch-wasm` downloads both again and verifies their SHA-256. If the engine cannot be loaded, the app blocks buying
and selling.

### Develop

Needs Node.js 22.12 or later, and for Android JDK 21 and the Android SDK (platform 35).

```bash
npm ci
npm run dev             # in a browser
npm run electron        # build and start the desktop app
npm run typecheck && npm run lint && npm test
npm run test:simnet     # contract tests, run by hand: start the private node below first
npm run test:e2e        # drives the real Electron app, in a special test build
npm run electron:linux  # packages in release/
npm run android:debug   # APK in android/app/build/outputs/apk/debug/
```

The private node is `kaspad` from the RustyKaspa v2.1.0 release:

```bash
kaspad --simnet --utxoindex --enable-unsynced-mining --nodnsseed --disable-upnp --yes \
  --listen=127.0.0.1:26511 --rpclisten=127.0.0.1:26510 --rpclisten-borsh=127.0.0.1:27510 --appdir=./.simnet
```

`npm run android:debug` needs `ANDROID_HOME`, for example `/usr/lib/android-sdk`, and `JAVA_HOME` pointing to JDK 21.

`npm run test:e2e` leaves a test build in `dist/`, marked by a red banner. It adds the private test network. Every
packaging command builds the normal app again.

Optional end-to-end checks: `KOX_ONLINE=1` uses the public resolver, and `KOX_NODE=192.168.1.250` uses a Testnet 10 node
on your network. `KOX_SIMNET=ws://127.0.0.1:27510 npm run test:e2e -- full-flow` runs a whole exchange between two users on
the private node. `KOX_ELECTRON=<path>` tests a packaged executable instead of the working copy.

All icons are drawn from `build/icon.svg` by `node scripts/make-icons.mjs`.

If `npx electron` stops with "Illegal instruction", the CPU has no AVX2, which Electron's unzip helper needs.
Run `scripts/install-electron-linux.sh` once instead.

### Code layout

| Folder | Content |
|---|---|
| `src/core` | Contract, formats, states, fees and validation. No React, browser or storage, so it runs in Node.js tests |
| `src/services` | WASM loading, node connection, storage, encryption |
| `src/features`, `src/components` | Screens |
| `electron/main.cjs` | Desktop shell: serves the app from `app://kox` with a strict content security policy |
| `android/` | Android shell |
| `tests/` | Unit tests, private-network tests and end-to-end tests of the real app |

### Packages from GitHub Actions

[build.yml](.github/workflows/build.yml) runs the checks on every pull request. A push to `dev` or `main` also builds the
Linux, Windows and Android packages, and tests the packaged desktop apps. Download them from the run's "Artifacts" section.

A push to `main` creates a **draft** release named after the version in `package.json`, with the text of
[release-notes.md](.github/release-notes.md). Complete the [release checklist](docs/release-checklist.md) with its
packages, then publish it by hand. No release is created while the Android signing key is missing, and a published
version is never overwritten.

Signed Android packages need these repository secrets. Without them the workflow builds a debug APK.

| Secret | Content |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | Output of `base64 -w0 release.keystore` |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Key alias |
| `ANDROID_KEY_PASSWORD` | Key password |

Create a new key for this app, keep a backup outside GitHub and never commit it. Android only installs updates signed
with the same key. Each CI debug APK has a different one, so uninstall the previous debug APK first.

### Platform check on a real device

See [docs/platform-check.md](docs/platform-check.md).

## License

[ISC](LICENSE). The WebAssembly modules have their own licenses in their folders.
