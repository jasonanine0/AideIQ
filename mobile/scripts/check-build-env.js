// Runs on the EAS build server before anything is installed (the eas-build-pre-install hook).
// A store build with no API address would quietly talk to localhost, so it stops here instead.
const url = process.env.EXPO_PUBLIC_API_URL ?? "";
if (!/^https:\/\/[^/\s]+/.test(url)) {
  console.error(
    "EXPO_PUBLIC_API_URL must be the API's https address for this build. " +
      "Set it with: eas env:create --environment <preview|production> --name EXPO_PUBLIC_API_URL --value https://... --visibility plaintext",
  );
  process.exit(1);
}
console.log(`Building against ${url}`);
