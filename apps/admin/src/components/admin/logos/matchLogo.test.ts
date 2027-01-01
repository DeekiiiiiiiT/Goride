import { describe, expect, it } from "vitest";
import { companyForFile } from "./matchLogo";
import type { Company } from "./logosApi";

const make = (group: Company["group"], name: string, aliases: string[] = []): Company => ({ group, id: name, name, aliases, logo: null, uses: 0 });
const all = [
  make("car_maker", "Toyota"), make("car_maker", "Mercedes-Benz"), make("car_maker", "Citroën"), make("car_maker", "Smart"),
  make("gas_station", "First"), make("bank", "First Global Bank", ["FGB"]), make("gas_station", "TotalEnergies", ["Total"]),
  make("bank", "NCB", ["National Commercial Bank"]), make("part_brand", "Smart"),
];
const name = (file: string) => companyForFile(file, all)?.name ?? null;

describe("companyForFile", () => {
  it("reads the company off the file name", () => {
    expect(name("toyota.png")).toBe("Toyota");
    expect(name("Toyota-Logo-2020 (1).PNG")).toBe("Toyota");
    expect(name("mercedes_benz_logo.svg")).toBe("Mercedes-Benz");
    expect(name("MercedesBenz.webp")).toBe("Mercedes-Benz");
    expect(name("citroën.png")).toBe("Citroën");
    expect(name("total_512x512.png")).toBe("TotalEnergies");
    expect(name("NCB Jamaica Ltd.jpg")).toBe("NCB");
    expect(name("TotalEnergies.svg")).toBe("TotalEnergies");
  });
  it("never guesses", () => {
    expect(name("first-global.png")).toBeNull();
    expect(name("toyota-corolla.png")).toBeNull();
    expect(name("logo.png")).toBeNull();
    expect(name("IMG_2034.jpg")).toBeNull();
    expect(name("smart.png")).toBeNull(); // a car maker and a parts brand
  });
});
