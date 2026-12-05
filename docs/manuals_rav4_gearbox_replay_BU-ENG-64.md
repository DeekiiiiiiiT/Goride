# BU-ENG-64 replay — the five petrol-book CVT Fluid FE rows reach MXAA52 / MXAA54

Live project `csfllzzastacofsvcdsc`, read-only, 1 Dec 2026. The replay loads the 23 live RAV4 books and their 572 live values, applies the paste's five gearbox words **in memory** (MXAA52 / MXAA54 = `CVT`; AXAP54 / AXAN64 / AXAP64 = `eCVT`; the live cars are still NULL), re-places every draft with the one rule, and compares the result with the live `version_ids`. It writes nothing. 0 of the 572 values is approved.

## The 5 waiting rows

| book | value | before | after |
| --- | --- | --- | --- |
| Toyota RAV4 2019 owner's manual | Toyota Genuine CVT Fluid FE | no car | **MXAA52, MXAA54** |
| Toyota RAV4 2020 owner's manual | Toyota Genuine CVT Fluid FE | no car | **MXAA52, MXAA54** |
| Toyota RAV4 2021 owner's manual | Toyota Genuine CVT Fluid FE | no car | **MXAA52, MXAA54** |
| Toyota RAV4 2023 owner's manual | Toyota Genuine CVT Fluid FE | no car | **MXAA52, MXAA54** |
| Toyota RAV4 2024 owner's manual | Toyota Genuine CVT Fluid FE | no car | **MXAA54** (this book prints only MXAA54) |

## The whole RAV4 replay

- 572 draft values; **7 values change**, 11 (value, car) pairs gained, **0 pairs lost** (two of the seven changed rows add no new pair: the rule writes the same cars once where the live array held a duplicate).
- 7 values name a gearbox in their own words; **every car they tick has that gearbox — 0 violations**:
  - the five `CVT Fluid FE` rows tick only `CVT` cars (MXAA52 / MXAA54), never an `eCVT` car (AXAH52 / AXAH54 / AXAP54 / AXAN64 / AXAP64) and never the 6AT / 8AT petrol cars;
  - the two remaining gearbox-named values already ticked only their own gearbox before the change.
- 0 approved values are touched (the replay reads drafts; the paste changes no value).

## How it is run

The commit carries only the rule and its tests; this replay read live with the project's service key and was deleted after this file was written. The paste `docs/manuals_rav4_gearbox_LIVE_apply.sql` applies the same five words on live, guarded and with its own trial run (`raise exception`), then queues exactly those five cars.
