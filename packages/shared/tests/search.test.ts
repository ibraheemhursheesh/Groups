import { describe, expect, it } from "vitest";
import { containsPattern, MAX_SEARCH_TERMS, searchTerms } from "../src/search";

describe("searchTerms", () => {
  it("splits on any run of whitespace", () => {
    expect(searchTerms("  team\tmeeting \n notes ")).toEqual([
      "team",
      "meeting",
      "notes",
    ]);
  });

  it("is empty when there is nothing but whitespace", () => {
    expect(searchTerms("")).toEqual([]);
    expect(searchTerms("   \n ")).toEqual([]);
  });

  it("drops a word repeated in another case", () => {
    expect(searchTerms("Book book BOOK club")).toEqual(["Book", "club"]);
  });

  it("keeps Arabic words as they are", () => {
    expect(searchTerms("اجتماع  الفريق")).toEqual(["اجتماع", "الفريق"]);
  });

  it(`stops at ${MAX_SEARCH_TERMS} words`, () => {
    const words = Array.from({ length: MAX_SEARCH_TERMS + 5 }, (_, i) => `w${i}`);
    expect(searchTerms(words.join(" "))).toEqual(words.slice(0, MAX_SEARCH_TERMS));
  });
});

describe("containsPattern", () => {
  it("matches the term anywhere", () => {
    expect(containsPattern("meet")).toBe("%meet%");
  });

  it("escapes LIKE's wildcards and its escape character", () => {
    expect(containsPattern("50%")).toBe("%50\\%%");
    expect(containsPattern("snake_case")).toBe("%snake\\_case%");
    expect(containsPattern("C:\\path")).toBe("%C:\\\\path%");
  });
});
