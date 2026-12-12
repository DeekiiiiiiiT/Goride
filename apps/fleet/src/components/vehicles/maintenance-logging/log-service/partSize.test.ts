import { describe, expect, it } from "vitest";
import {
  carSizeFromNotListed,
  differentSizeText,
  makerFromNotListed,
  partSizeCheck,
  pickSizeCheck,
  sizeReasonLabel,
} from "./partSize";

describe("partSizeCheck — batteries", () => {
  it("M-42 car with an N55 / 70B24L battery is a bigger case", () => {
    const c = partSizeCheck("M-42 · EFB", "Tropical SE-N55 70B24L EFB");
    expect(c.match).toBe("different");
    expect(c.carSize).toBe("M-42 · EFB (B20 case)");
    expect(c.usedSize).toBe("B24 case · EFB");
    expect(c.direction).toBe("bigger");
  });

  it("old JIS NS60L is a B24 case", () => {
    expect(partSizeCheck("M-42 · EFB", "Interstate PF-NS60L-5-INTL").match).toBe("different");
  });

  it("55B20L fits an M-42 car", () => {
    expect(partSizeCheck("M-42 · EFB", "GS 55B20L EFB").match).toBe("same");
  });

  it("an M-55 is the same B20 case as M-42", () => {
    expect(partSizeCheck("M-42 · EFB", "Yuasa ECO.R M-55").match).toBe("same");
  });

  it("EFB where AGM is listed is different; AGM where EFB is listed is fine", () => {
    expect(partSizeCheck("70B24L · AGM", "Brand 70B24L EFB").match).toBe("different");
    expect(partSizeCheck("70B24L · EFB", "Brand 70B24L AGM").match).toBe("same");
  });

  it("an unreadable battery name is unknown", () => {
    expect(partSizeCheck("M-42 · EFB", "Big battery from the shop").match).toBe("unknown");
  });
});

describe("partSizeCheck — tyres", () => {
  it("165/65R14 car with a 185/60R14 tyre is wider, lower", () => {
    const c = partSizeCheck("165/65R14", "Yeada YDA-216 185/60R14");
    expect(c.match).toBe("different");
    expect(c.usedSize).toBe("185/60R14");
    expect(c.direction).toBe("wider, lower sidewall");
  });

  it("same size with load index is the same", () => {
    expect(partSizeCheck("165/65R14", "Bridgestone 165/65 R14 79S").match).toBe("same");
  });

  it("no size on the part is unknown", () => {
    expect(partSizeCheck("165/65R14", "Yeada tyre").match).toBe("unknown");
  });
});

describe("old saved lines", () => {
  const line = "Not what Toyota lists (Battery size: M-42 · EFB).";
  it("reads the size and the maker", () => {
    expect(carSizeFromNotListed(line)).toBe("M-42 · EFB");
    expect(makerFromNotListed(line)).toBe("Toyota");
    expect(carSizeFromNotListed("Not on the parts list for this car.")).toBeNull();
  });

  it("checks a saved pick", () => {
    const c = pickSizeCheck({ name: "Yeada YDA-216 185/60R14", notListedFor: "Not what Toyota lists (Tire size: 165/65R14)." });
    expect(c.match).toBe("different");
    expect(differentSizeText(c, "Toyota")).toBe("Toyota lists 165/65R14 — fitted 185/60R14 (wider, lower sidewall)");
  });

  it("a part with no size on file is unknown", () => {
    expect(pickSizeCheck({ name: "QTS-10009 Ceramic", notListedFor: "Not on the parts list for this car." }).match).toBe("unknown");
  });

  it("reason labels", () => {
    expect(sizeReasonLabel("not_available")).toBe("Right size not available");
    expect(sizeReasonLabel(null)).toBeNull();
  });
});
