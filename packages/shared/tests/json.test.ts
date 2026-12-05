import { describe, expect, it } from "vitest";
import { reviveDates } from "../src/json";

const parse = (value: unknown) =>
  JSON.parse(JSON.stringify(value), reviveDates);

describe("reviveDates", () => {
  it("turns the API's date fields back into Dates", () => {
    const at = new Date("2026-03-01T12:34:56.789Z");
    const result = parse({ createdAt: at, approvedAt: at, origCreatedAt: at });

    expect(result.createdAt).toBeInstanceOf(Date);
    expect(result.createdAt.getTime()).toBe(at.getTime());
    expect(result.approvedAt).toBeInstanceOf(Date);
    expect(result.origCreatedAt).toBeInstanceOf(Date);
  });

  it("revives dates nested in arrays", () => {
    const result = parse({
      posts: [{ createdAt: new Date("2026-01-01T00:00:00.000Z") }],
    });

    expect(result.posts[0].createdAt).toBeInstanceOf(Date);
  });

  it("leaves null dates null", () => {
    expect(parse({ approvedAt: null }).approvedAt).toBeNull();
  });

  /* A post whose text is exactly a timestamp is still text. */
  it("leaves date-shaped strings under other keys alone", () => {
    const result = parse({ content: "2026-01-01T00:00:00.000Z" });

    expect(result.content).toBe("2026-01-01T00:00:00.000Z");
  });

  it("leaves a non-date string under a date key alone", () => {
    expect(parse({ createdAt: "yesterday" }).createdAt).toBe("yesterday");
  });
});
