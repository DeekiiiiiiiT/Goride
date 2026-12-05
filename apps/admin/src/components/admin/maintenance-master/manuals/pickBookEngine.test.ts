import { describe, expect, it } from "vitest";
import { pickBookEngine } from "./manualsApi";

// The Japanese 2022 C-HR book (29 Nov): its matched cars are the 2.0 hybrid (MAXH10) and the turbo (NGX10).
const chr = [
  { code: "8NR-FTS", type: "Turbo", cars: 1 },
  { code: "M20A-FXS", type: "Hybrid (2.0L)", cars: 1 },
];

describe("pickBookEngine", () => {
  it("the book says 'hybrid' and only one of its cars is a hybrid: that engine, nobody is asked", () => {
    expect(pickBookEngine({ engine: "hybrid", engine_codes: [], engines: chr })).toEqual(["M20A-FXS"]);
    expect(pickBookEngine({ engine: "ハイブリッド", engines: chr })).toEqual(["M20A-FXS"]);
  });

  it("an engine code the book prints wins", () => {
    expect(pickBookEngine({ engine: "hybrid", engine_codes: ["8nr-fts"], engines: chr })).toEqual(["8NR-FTS"]);
  });

  it("two hybrids: the size the book prints picks one; without it the owner is asked", () => {
    const two = [{ code: "2ZR-FXE", type: "Hybrid (1.8L)", cars: 3 }, ...chr];
    expect(pickBookEngine({ engine: "2.0L hybrid", engines: two })).toEqual(["M20A-FXS"]);
    expect(pickBookEngine({ engine: "hybrid", engines: two })).toBeNull();
  });

  it("the book says nothing about the engine: asked", () => {
    expect(pickBookEngine({ engine: null, engine_codes: [], engines: chr })).toBeNull();
  });

  it("one engine offered: that one", () => {
    expect(pickBookEngine({ engine: null, engines: [chr[0]] })).toEqual(["8NR-FTS"]);
  });

  it("the book's words fit no offered engine: asked, never a guess", () => {
    expect(pickBookEngine({ engine: "diesel", engines: chr })).toBeNull();
  });

  it("BU-ENG-34: a printed engine code the catalogue's cars lack is still the book's answer", () => {
    // The Regius Ace book prints 1TR-FE; the family it matched offers only the Hiace's 1GD-FTV. The catalogue is raw
    // data the book corrects, so the printed code is kept and the missing car is offered by the book.
    expect(pickBookEngine({ engine: null, engine_codes: ["1TR-FE"], engines: [{ code: "1GD-FTV", type: "Diesel", cars: 1 }] })).toEqual(["1TR-FE"]);
    expect(pickBookEngine({ engine: null, engine_codes: ["1gd-ftv", "1tr-fe"], engines: [{ code: "1GD-FTV", type: "Diesel", cars: 1 }] })).toEqual([
      "1GD-FTV",
      "1TR-FE",
    ]);
  });
});

describe("the book's own engine codes narrow the model codes (BU-ENG-17)", () => {
  // The one-engine Probox 1.5: its 型式 table lists the whole line (NCP50V 2NZ-FE / NCP51V 1NZ-FE), and the book
  // prints its own 1NZ-FE. Both engines are offered by the model codes; only the printed code is the book's.
  const line = [
    { code: "1NZ-FE", type: "Petrol", cars: 2, litres: 1.5, fuel: "Petrol", models: ["NCP50V", "NCP51V"] },
    { code: "2NZ-FE", type: "Petrol", cars: 1, litres: 1.3, fuel: "Petrol", models: ["NCP50V"] },
  ];

  it("both: the printed engine code intersects the model-code engines", () => {
    expect(pickBookEngine({ engine: null, model_codes: ["NCP50V", "NCP51V"], engine_codes: ["1nz-fe"], engines: line })).toEqual(["1NZ-FE"]);
  });

  it("engine codes only: the printed code decides without model codes", () => {
    expect(pickBookEngine({ engine: null, model_codes: [], engine_codes: ["2NZ-FE"], engines: line })).toEqual(["2NZ-FE"]);
  });

  it("model codes only: every engine of the printed codes, as before BU-ENG-01", () => {
    expect(pickBookEngine({ engine: null, model_codes: ["NCP50V", "NCP51V"], engine_codes: [], engines: line })).toEqual(["1NZ-FE", "2NZ-FE"]);
  });

  it("an empty intersection: the printed engine code stands", () => {
    const split = [
      { code: "AAA", type: "Petrol", cars: 1, litres: 1.2, fuel: "Petrol", models: ["MODEL1"] },
      { code: "BBB", type: "Petrol", cars: 1, litres: 1.5, fuel: "Petrol", models: ["MODEL2"] },
    ];
    expect(pickBookEngine({ engine: null, model_codes: ["MODEL1"], engine_codes: ["BBB"], engines: split })).toEqual(["BBB"]);
  });

  it("the 2010 Probox (six printed model codes, three printed engines) keeps all three", () => {
    const offered = [
      { code: "1NZ-FE", type: "Petrol", cars: 4, litres: 1.5, fuel: "Petrol", models: ["NCP51V", "NCP55V", "NCP58G", "NCP59G"] },
      { code: "2NZ-FE", type: "Petrol", cars: 1, litres: 1.3, fuel: "Petrol", models: ["NCP50V"] },
      { code: "1NZ-FNE", type: "Petrol", cars: 1, litres: 1.5, fuel: "CNG", models: ["NCP52V"] },
    ];
    expect(
      pickBookEngine({
        engine: null,
        model_codes: ["NCP50V", "NCP51V", "NCP52V", "NCP55V", "NCP58G", "NCP59G"],
        engine_codes: ["1NZ-FE", "2NZ-FE", "1NZ-FNE"],
        engines: offered,
      }),
    ).toEqual(["1NZ-FE", "2NZ-FE", "1NZ-FNE"]);
  });
});
