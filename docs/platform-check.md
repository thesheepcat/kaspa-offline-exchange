# Platform check on a real device

Use a real phone and a Testnet 10 node on the same Wi-Fi network. No coins are needed.

The node must run with `--testnet --utxoindex --rpclisten-borsh=0.0.0.0`, and the computer's firewall must allow
TCP port 17210.

1. Install the APK from the `android` artifact of the GitHub Actions run, or the one that `npm run android:debug` puts
   in `android/app/build/outputs/apk/debug/`, for example with `adb install -r <file>`.
2. Open the app and tap "Platform check" on the first screen. **Kaspa SDK** and
   **Verification engine** must both say "contract self-test passed".
3. **Public node**: tap "Test connection". It must pass.
4. **Your Kaspa node**: enter the node's LAN address, for example `192.168.1.250`. Check that the app shows
   `ws://192.168.1.250:17210`, then tap "Test connection". It must pass. This is the most important check: if it fails,
   it must be solved before the first release, because the app's origin cannot change later.
5. **Camera**: tap "Scan a QR code", allow the camera, and scan the code shown by the app on another device. Check that
   the rear camera is used and that the camera indicator disappears after the scan.
6. Scan in the other direction: the desktop app reads the phone's code.
7. Try a screenshot. Android must refuse it, and the app preview in the recent apps list must be blank.
8. Tap "Copy report" and keep the text.
9. Set a password, open "Settings", then press Android's back button. It must return to the exchange list, and a second
   press must leave the app without closing it.

Repeat steps 2 to 6 on Windows.
