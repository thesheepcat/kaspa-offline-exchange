# Release checklist

Complete this by hand before publishing a draft release. Use the packages of that draft, not a local build.
It takes a little over one day, because of the refund.

Version: ________  Date: ________

| Device | System and version | Package | Used in |
|---|---|---|---|
| Linux | | AppImage or `.deb` | |
| Windows | | Installer or portable `.exe` | |
| Android | | Signed APK | |

Each of the three must take part in test 2 or 3. A good split is Android and Linux for test 2, and Windows for test 3.

## 1. Before the tests

- [ ] On your own private node: `npm run test:simnet` passes.
- [ ] On the same node: `KOX_SIMNET=ws://127.0.0.1:27510 npm run test:e2e -- full-flow` passes.
- [ ] The GitHub Actions run of this version is green.
- [ ] `sha256sum -c SHA256SUMS` passes for the downloaded packages.
- [ ] The [platform check](platform-check.md) passes on the phone and on Windows.
- [ ] "Settings", "About" shows the new version on each device.
- [ ] You have a Testnet 10 wallet with a few test KAS.

## 2. One exchange, offline at the meeting

A buys on one device and B sells on the other. Both use **Testnet 10**.

- [ ] B: "Sell", 2 KAS. Save the backup, then send the temporary address to A.
- [ ] A: "Buy" with that address, 2 KAS and 3 days. Save the backup.
- [ ] A: pay the exact amount from the wallet. The app finds the payment.
- [ ] A: send the contract text to B.
- [ ] B: import the contract, set the payout address and save the new backup. "Ready to meet" appears after about 10 minutes.
- [ ] **Both devices: airplane mode on, Wi-Fi off.** Close and reopen both apps.
- [ ] B: "Check the secret" with the first word of the 24 changed. The result is **red**.
- [ ] A: "Reveal the secret". B scans the QR code. The result is **green**.
- [ ] B: close the app completely, still offline, and open it again. "Collect the coins" is offered.
- [ ] B: online again, "Collect coins". The amount minus the fee arrives in the payout wallet.
- [ ] A: online again. The exchange says that the seller collected the coins.

## 3. One refund

- [ ] Create another exchange the same way, with an expiry of **1 day**, and pay it. The seller does not collect the coins.
- [ ] A, before the expiry: no refund is offered.
- [ ] A: install the app on a clean device or profile and restore A's backup there. The exchange appears.
- [ ] A, a few minutes after the expiry: "Send refund" on that device. The amount minus the fee arrives in the wallet.

## 4. QR codes in both directions

- [ ] The phone scans a code from the laptop screen.
- [ ] The laptop's camera scans a code from the phone.

## 5. Android only

- [ ] The launcher icon and the start screen show the app's padlock.
- [ ] Both themes: the clock and battery of the status bar are readable and do not cover the app.
- [ ] The keyboard does not cover the field you type in.
- [ ] From the second release on: installing the new APK over the old one keeps the exchanges.

## Result

Publish the release only if every box is ticked. Otherwise note here what failed, and on which device:
