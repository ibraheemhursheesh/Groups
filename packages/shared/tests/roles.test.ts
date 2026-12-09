import { describe, expect, it } from "vitest";
import {
  canChangeRole,
  canKick,
  canTransferOwnership,
  isAssignableRole,
  isModerator,
  roleRank,
} from "../src/roles";

describe("isModerator", () => {
  it("covers admins and subadmins only", () => {
    expect(isModerator("admin")).toBe(true);
    expect(isModerator("subadmin")).toBe(true);
    expect(isModerator("member")).toBe(false);
    expect(isModerator(null)).toBe(false);
    expect(isModerator(undefined)).toBe(false);
  });
});

describe("canKick", () => {
  it("lets the admin remove subadmins and members, but not an admin", () => {
    expect(canKick("admin", "member")).toBe(true);
    expect(canKick("admin", "subadmin")).toBe(true);
    expect(canKick("admin", "admin")).toBe(false);
  });

  it("lets a subadmin remove plain members only", () => {
    expect(canKick("subadmin", "member")).toBe(true);
    expect(canKick("subadmin", "subadmin")).toBe(false);
    expect(canKick("subadmin", "admin")).toBe(false);
  });

  it("gives members and outsiders no say", () => {
    expect(canKick("member", "member")).toBe(false);
    expect(canKick(null, "member")).toBe(false);
  });

  it("refuses a role it does not know", () => {
    expect(canKick("admin", "owner")).toBe(false);
  });
});

describe("canChangeRole", () => {
  it("is the admin's alone, and never over an admin", () => {
    expect(canChangeRole("admin", "member")).toBe(true);
    expect(canChangeRole("admin", "subadmin")).toBe(true);
    expect(canChangeRole("admin", "admin")).toBe(false);
    expect(canChangeRole("subadmin", "member")).toBe(false);
    expect(canChangeRole("subadmin", "subadmin")).toBe(false);
    expect(canChangeRole("member", "member")).toBe(false);
  });
});

describe("canTransferOwnership", () => {
  it("lets the admin hand the group to a subadmin or a member", () => {
    expect(canTransferOwnership("admin", "subadmin")).toBe(true);
    expect(canTransferOwnership("admin", "member")).toBe(true);
  });

  it("never to an admin, and never by anyone else", () => {
    expect(canTransferOwnership("admin", "admin")).toBe(false);
    expect(canTransferOwnership("subadmin", "member")).toBe(false);
    expect(canTransferOwnership("member", "subadmin")).toBe(false);
    expect(canTransferOwnership(null, "member")).toBe(false);
  });
});

describe("isAssignableRole", () => {
  it("accepts member and subadmin, never admin", () => {
    expect(isAssignableRole("member")).toBe(true);
    expect(isAssignableRole("subadmin")).toBe(true);
    expect(isAssignableRole("admin")).toBe(false);
    expect(isAssignableRole(undefined)).toBe(false);
  });
});

describe("roleRank", () => {
  it("orders admin, subadmin, then members", () => {
    const sorted = ["member", "subadmin", "admin", "member"].sort(
      (a, b) => roleRank(a) - roleRank(b),
    );
    expect(sorted).toEqual(["admin", "subadmin", "member", "member"]);
  });
});
