import { describe, expect, it } from "vitest";
import { effectiveAppointmentStatus as eff, initialAppointmentStatus as init } from "../appointmentStatus";

describe("appointment status by date", () => {
  it("Waiting only today", () => {
    expect(eff("Waiting", "2026-12-06", "2026-12-06")).toBe("Waiting");
    expect(eff("Waiting", "2026-12-07", "2026-12-06")).toBe("Scheduled");
    expect(eff("Waiting", "2026-12-05", "2026-12-06")).toBe("No-show");
  });
  it("leaves other statuses and bad dates alone", () => {
    expect(eff("Completed", "2026-12-05", "2026-12-06")).toBe("Completed");
    expect(eff("In consultation", "2026-12-07", "2026-12-06")).toBe("In consultation");
    expect(eff("Waiting", "1902-10-16T00:00", "2026-12-06")).toBe("No-show");
    expect(eff("Waiting", "16/10/1902", "2026-12-06")).toBe("Waiting");
  });
  it("new bookings", () => {
    expect(init("2026-12-07", "2026-12-06")).toBe("Scheduled");
    expect(init("2026-12-06", "2026-12-06")).toBe("Waiting");
    expect(init("2026-12-05", "2026-12-06")).toBe("Waiting");
  });
});
