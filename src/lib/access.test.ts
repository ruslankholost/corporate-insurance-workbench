import { describe, expect, it, vi } from "vitest";
import { AccessDenied, isOwner, previewing, requireOwner } from "./access";

const sessionOf = (email: string | null) => ({
  getUser: async () => ({ data: { user: email === null ? null : { email } } }),
  signOut: vi.fn(async () => ({})),
});

describe("isOwner", () => {
  it("lets the owner in", () => expect(isOwner("owner@example.com", "owner@example.com")).toBe(true));
  it("refuses another address", () => expect(isOwner("other@example.com", "owner@example.com")).toBe(false));
  it("ignores case and surrounding spaces on both sides", () => {
    expect(isOwner("  Owner@Example.COM ", "owner@example.com")).toBe(true);
    expect(isOwner("owner@example.com", " OWNER@example.com  ")).toBe(true);
  });
  it("refuses everyone when OWNER_EMAIL is empty or missing", () => {
    expect(isOwner("owner@example.com", "")).toBe(false);
    expect(isOwner("", "")).toBe(false);
    expect(isOwner("  ", "  ")).toBe(false);
    expect(isOwner("owner@example.com", undefined)).toBe(false);
    expect(isOwner(undefined, "owner@example.com")).toBe(false);
  });
});

describe("requireOwner (the gate in front of every page and operation)", () => {
  it("returns the owner's email for an owner session", async () => {
    await expect(requireOwner(sessionOf("Owner@example.com"), "owner@example.com")).resolves.toBe("owner@example.com");
  });
  it("refuses a signed-out request", async () => {
    await expect(requireOwner(sessionOf(null), "owner@example.com")).rejects.toBeInstanceOf(AccessDenied);
  });
  it("refuses another account and signs it out", async () => {
    const auth = sessionOf("other@example.com");
    await expect(requireOwner(auth, "owner@example.com")).rejects.toBeInstanceOf(AccessDenied);
    expect(auth.signOut).toHaveBeenCalledOnce();
  });
  it("refuses everyone when OWNER_EMAIL is empty", async () => {
    const auth = sessionOf("owner@example.com");
    await expect(requireOwner(auth, "")).rejects.toBeInstanceOf(AccessDenied);
    expect(auth.signOut).toHaveBeenCalledOnce();
  });
});

describe("the local preview without login", () => {
  const asked = { PREVIEW_WITHOUT_LOGIN: "1", NODE_ENV: "development" };
  it("is on when the switch is set on a machine that runs the app for development", () => expect(previewing(asked)).toBe(true));
  it("is off when nobody set the switch", () => {
    expect(previewing({ NODE_ENV: "development" })).toBe(false);
    expect(previewing({ ...asked, PREVIEW_WITHOUT_LOGIN: "" })).toBe(false);
    expect(previewing({ ...asked, PREVIEW_WITHOUT_LOGIN: "0" })).toBe(false);
  });
  it("does nothing in an app built for production", () => expect(previewing({ ...asked, NODE_ENV: "production" })).toBe(false));
  it("does nothing on the host, whatever the host says of the build", () => {
    expect(previewing({ ...asked, VERCEL: "1" })).toBe(false);
    expect(previewing({ ...asked, VERCEL_ENV: "preview" })).toBe(false);
  });
});
