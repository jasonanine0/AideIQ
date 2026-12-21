// The usual test environment, plus setPhoneZone(zone) for tests that pretend the phone is set to
// another time zone. Setting process.env.TZ inside a test changes only the test's copy of it, so
// the clock never moves. This sets it on the real process, which Node passes on to Date.
const ReactNativeEnvironment = require("jest-expo/src/preset/nativeEnvironment");

class PhoneZoneEnvironment extends ReactNativeEnvironment {
  constructor(config, context) {
    super(config, context);
    const before = process.env.TZ;
    this.global.setPhoneZone = (zone) => {
      process.env.TZ = zone;
    };
    this.restoreZone = () => {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    };
  }

  async teardown() {
    this.restoreZone();
    await super.teardown();
  }
}

module.exports = PhoneZoneEnvironment;
module.exports.TestEnvironment = PhoneZoneEnvironment;
