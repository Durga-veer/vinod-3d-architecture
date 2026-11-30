import { describe, expect, it } from "vitest";
import { waLink, waNumber } from "./whatsapp";

describe("waNumber", () => {
  it("keeps numbers that already have a country code", () => {
    expect(waNumber("+91 98490 12345")).toBe("919849012345");
  });
  it("adds 91 to 10-digit Indian numbers", () => {
    expect(waNumber("98765 43210")).toBe("919876543210");
  });
  it("swaps a leading 0 for 91", () => {
    expect(waNumber("098765-43210")).toBe("919876543210");
  });
});

describe("waLink", () => {
  it("links to the given phone with an encoded message", () => {
    expect(waLink("Hi there", "98765 43210")).toBe("https://wa.me/919876543210?text=Hi%20there");
  });
});
