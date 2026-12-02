import { describe, expect, it } from "vitest";
import { decide } from "./decide.ts";

const HOUR = 3600_000;
const base = { offRequested: false, sessionExists: false, running: false, idleMs: 0, idleLimitMs: 3 * HOUR };

describe("decide", () => {
  it("leaves things alone until the switch is first flipped", () => {
    expect(decide({ ...base, wanted: null, sessionExists: true, running: true, idleMs: 9 * HOUR })).toEqual({ action: "none", autoOff: false });
  });

  it("starts Omzig when it should be on and isn't", () => {
    expect(decide({ ...base, wanted: "on" })).toEqual({ action: "start", autoOff: false });
  });

  it("waits while the server is still booting", () => {
    expect(decide({ ...base, wanted: "on", sessionExists: true, running: false })).toEqual({ action: "none", autoOff: false });
  });

  it("stops Omzig when the switch is flipped off", () => {
    expect(decide({ ...base, wanted: "off", offRequested: true, sessionExists: true, running: true })).toEqual({ action: "stop", autoOff: false });
  });

  it("leaves a server started by hand alone while the switch stays off", () => {
    expect(decide({ ...base, wanted: "off", sessionExists: true, running: true, idleMs: 9 * HOUR })).toEqual({ action: "none", autoOff: false });
  });

  it("does nothing when off and already stopped", () => {
    expect(decide({ ...base, wanted: "off" })).toEqual({ action: "none", autoOff: false });
  });

  it("turns itself off after sitting idle past the limit", () => {
    const on = { ...base, wanted: "on" as const, sessionExists: true, running: true };
    expect(decide({ ...on, idleMs: 3 * HOUR - 1 })).toEqual({ action: "none", autoOff: false });
    expect(decide({ ...on, idleMs: 3 * HOUR })).toEqual({ action: "stop", autoOff: true });
  });
});
