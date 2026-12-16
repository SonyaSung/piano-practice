# Virtuoso iPhone beta

This branch contains the Xcode project and the Capacitor iOS bridge. No development team, certificate, signing profile, App Store Connect credential, or practice media is included. A successful web build or Capacitor sync does **not** make a TestFlight build.

## From a Mac

1. Use Node 22+ and Xcode 26+ (current upload requirements are linked below).
2. From the repository root: `npm ci && npm run build && npx cap sync ios && npx cap open ios`.
3. Select the authorized Apple Developer team in the iOS target; verify the registered bundle ID (proposed: `com.sonyasung.virtuoso`). Run on a physical iPhone first. No App Store release is authorized.
4. Validate the checklist below before archiving. Review dependency privacy manifests and any required-reason API declarations; do not sign off from Linux. Add the app in App Store Connect if needed. For a private standalone tester use a private external group if she is not an App Store Connect user. Submit the first external build to Beta App Review, then invite Sonia only once the build is available. No public links or other invitations.

## iPhone checklist

- Select a short local clip through the File/Photos picker, then replay and loop it without an upload. Test portrait and landscape, and use an actual iPhone/iOS Safari build as a separate baseline.
- Approve mic/speech only on demand. With Mandarin Taiwan, speak a short range, a loop, a speed, and 「請往回播放前面五秒」. Test headset/speaker, interruptions, and resuming after microphone use. Native speech uses Apple's framework and may need the network; media is never passed to that API.
- Save, recall and zoom both hand views, without a seek. Pick the same file again and check bookmark persistence.
- Use a synthetic tone pair with known detuning, then use a guqin pair of clearly isolated open strings. Confirm unchanged playback rate and duration, check dry versus shifted timing with a generated flash-and-click clip at 1× and 0.75× (including after rewind and at loop entry), check the overtone warning with a deliberately mismatched pair, and restore dry audio. Deny mic permission once and confirm manual playback still works.
- Check that the iOS help overlay closes without losing the selected video. No API key, credentials, or personal media in the project.

[Apple SDK requirements](https://developer.apple.com/support/upcoming-requirements/) · [Upload builds](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/) · [TestFlight](https://developer.apple.com/testflight/) · [Capacitor iOS](https://capacitorjs.com/docs/v8/ios)
