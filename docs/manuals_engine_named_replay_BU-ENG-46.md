# BU-ENG-46 - replay over every live value (1 Dec 2026, project csfllzzastacofsvcdsc)

Read-only replay of the new placement rule (`packages/vehicle-catalog-core/src/manualPlacement.ts`) over all 15,630 live values, against today's `version_ids` and the cars of each book's own scope. The old rule replayed here is the deployed worker v38 copy of `manual_placement.ts` (verified byte-identical below its first line), so the rule-level differences are exactly the BU-ENG-46 change.

## Summary

| Measure | Values | Pairs |
|---|---:|---:|
| Wrong-engine pairs today, task check (digit-start codes, except-rows out) | 96 | 111 |
| Wrong-engine pairs today, every printed code shape (adds M20A-FXS / letter-start) | 118 | 133 |
| Wrong-engine pairs after the new rule (both checks) | 0 | 0 |

| Replay vs the old rule | Values | Pairs |
|---|---:|---:|
| values that lose a pair | 99 | 108 |
| values that gain a pair | 1 | 1 |
| values that stop ticking entirely | 20 | - |
| values whose cars change outside an engine-named remark | 0 | - |
| of those, the "except <engine>" rows (engine-named, kept correct) | 3 | - |

| After the paste + worker (today's `version_ids` -> new rule) | Values | Pairs |
|---|---:|---:|
| values that lose at least one car | 249 | 374 |
| pairs removed: the wrong engine | 118 | 133 |
| pairs removed: the excluded engine of an "except <engine>" row | 3 | 6 |
| pairs removed: stale ticks the current rule already does not produce | - | 235 |
| values that gain a car (all already produced by the current rule) | 123 | 123 |
| values that stop ticking | 57 | - |
| ...caused by this change | 20 | - |
| ...already waiting under the current rule (stale live ticks) | 37 | - |
| values that start ticking (stale live ticks, not this change) | 108 | - |

Affected: 36 books (8 Toyota models), 1,784 values, 0 approved, 0 confirmed by hand. The paste queues 23 cars (36/36 books reached).

## The 118 engine-named values whose cars change (133 wrong pairs removed)

| Book | Kind | Remark | Removed (wrong engine) | Kept / new | Why |
|---|---|---|---|---|---|
| Toyota Probox 2012-4 | fluid | "1NZ-FE, A/T" | NCP50V 2NZ-FE | NCP55V 1NZ-FE, NCP51V 1NZ-FE | on its engine's car |
| Toyota Probox 2012-4 | fluid | "1NZ-FE, M/T" | NCP50V 2NZ-FE | NCP51V 1NZ-FE | on its engine's car |
| Toyota Probox 2012-4 | fluid | "2NZ-FE, A/T" | NCP55V 1NZ-FE, NCP51V 1NZ-FE | NCP50V 2NZ-FE | on its engine's car |
| Toyota Probox 2012-4 | fluid | "2NZ-FE, M/T" | NCP51V 1NZ-FE | NCP50V 2NZ-FE | on its engine's car |
| Toyota Probox 2012-4 | fluid | "2NZ-FE, FF" | NCP52V 1NZ-FNE, NCP51V 1NZ-FE, NCP58G 1NZ-FE | NCP50V 2NZ-FE | on its engine's car |
| Toyota Probox 2013-10 | fluid | "1NZ-FE, A/T" | NCP50V 2NZ-FE | NCP55V 1NZ-FE, NCP51V 1NZ-FE | on its engine's car |
| Toyota Probox 2013-10 | fluid | "1NZ-FE, M/T" | NCP50V 2NZ-FE | NCP51V 1NZ-FE | on its engine's car |
| Toyota Probox 2013-10 | fluid | "2NZ-FE, A/T" | NCP55V 1NZ-FE, NCP51V 1NZ-FE | NCP50V 2NZ-FE | on its engine's car |
| Toyota Probox 2013-10 | fluid | "2NZ-FE, M/T" | NCP51V 1NZ-FE | NCP50V 2NZ-FE | on its engine's car |
| Toyota Probox 2016-8 | fluid | "1NR-FE, FF" | NCP160V 1NZ-FE | NSP160V 1NR-FE | on its engine's car |
| Toyota Probox 2016-8 | fluid | "1NZ-FE, FF" | NSP160V 1NR-FE | NCP160V 1NZ-FE | on its engine's car |
| Toyota Probox 2014-9 | fluid | "CVT, 1NR-FE, 2WD" | NCP160V 1NZ-FE | NSP160V 1NR-FE | on its engine's car |
| Toyota Probox 2014-9 | fluid | "CVT, 1NZ-FE, 2WD" | NSP160V 1NR-FE | NCP160V 1NZ-FE | on its engine's car |
| Toyota Probox 2020-8 | fluid | "1NR-FE, FF" | NCP160V 1NZ-FE | NSP160V 1NR-FE | on its engine's car |
| Toyota Probox 2020-8 | fluid | "1NZ-FE, FF" | NSP160V 1NR-FE | NCP160V 1NZ-FE | on its engine's car |
| Toyota Probox 2018-11 | fluid | "1NR-FE, FF" | NCP160V 1NZ-FE | NSP160V 1NR-FE | on its engine's car |
| Toyota Probox 2018-11 | fluid | "1NZ-FE, FF" | NSP160V 1NR-FE | NCP160V 1NZ-FE | on its engine's car |
| Toyota Probox 2021-12 | fluid | "1NR-FE, FF" | NCP160V 1NZ-FE | NSP160V 1NR-FE | on its engine's car |
| Toyota Probox 2021-12 | fluid | "1NZ-FE, FF" | NSP160V 1NR-FE | NCP160V 1NZ-FE | on its engine's car |
| Toyota Vitz 2011-9 | fluid | "1NR-FE, 2WD" | KSP130 1KR-FE | - | missing 1NR-FE |
| Toyota Vitz 2011-9 | fluid | "1NZ-FE, 2WD" | KSP130 1KR-FE | - | missing 1NZ-FE |
| Toyota Probox 2024-3 | fluid | "1NR-FE, FF" | NCP160V 1NZ-FE | NSP160V 1NR-FE | on its engine's car |
| Toyota Probox 2024-3 | fluid | "1NZ-FE, FF" | NSP160V 1NR-FE | NCP160V 1NZ-FE | on its engine's car |
| Toyota Probox 2010-6 | fluid | "1NZ-FE, A/T" | NCP50V 2NZ-FE | NCP55V 1NZ-FE, NCP51V 1NZ-FE | on its engine's car |
| Toyota Probox 2010-6 | fluid | "1NZ-FE, M/T" | NCP50V 2NZ-FE | NCP51V 1NZ-FE | on its engine's car |
| Toyota Probox 2010-6 | fluid | "2NZ-FE, A/T" | NCP55V 1NZ-FE, NCP51V 1NZ-FE | NCP50V 2NZ-FE | on its engine's car |
| Toyota Probox 2010-6 | fluid | "2NZ-FE, M/T" | NCP51V 1NZ-FE | NCP50V 2NZ-FE | on its engine's car |
| Toyota Probox 2010-6 | fluid | "2NZ-FE, FF" | NCP52V 1NZ-FNE, NCP51V 1NZ-FE, NCP58G 1NZ-FE | NCP50V 2NZ-FE | on its engine's car |
| Toyota Hiace 2012-4 | fluid | "Automatic transmission, 1KD-FTV" | TRH200V 1TR-FE | KDH201V 1KD-FTV | on its engine's car |
| Toyota Hiace 2012-4 | fluid | "Automatic transmission, 1TR-FE" | KDH201V 1KD-FTV | TRH200V 1TR-FE | on its engine's car |
| Toyota Hiace 2012-4 | fluid | "Automatic transmission, 2TR-FE" | TRH200V 1TR-FE, KDH201V 1KD-FTV | - | ask none-in-scope |
| Toyota Hiace 2013-11 | fluid | "Automatic transmission, 1KD-FTV" | TRH200V 1TR-FE | KDH201V 1KD-FTV | on its engine's car |
| Toyota Hiace 2013-11 | fluid | "Automatic transmission, 1TR-FE" | KDH201V 1KD-FTV | TRH200V 1TR-FE | on its engine's car |
| Toyota Hiace 2013-11 | fluid | "Automatic transmission, 2TR-FE" | TRH200V 1TR-FE, KDH201V 1KD-FTV | - | ask none-in-scope |
| Toyota Probox 2013-10 | fluid | "2NZ-FE, FF" | NCP52V 1NZ-FNE, NCP51V 1NZ-FE, NCP58G 1NZ-FE | NCP50V 2NZ-FE | on its engine's car |
| Toyota Vitz 2014-4 | fluid | "1NZ-FE, automatic transmission" | KSP130 1KR-FE | - | missing 1NZ-FE |
| Toyota Vitz 2014-4 | fluid | "1NR-FKE, FF" | KSP130 1KR-FE | - | missing 1NR-FKE |
| Toyota Vitz 2014-4 | fluid | "1NZ-FE, FF" | KSP130 1KR-FE | - | missing 1NZ-FE |
| Toyota Vitz 2012-5 | fluid | "1NZ-FE, automatic transmission" | KSP130 1KR-FE | - | missing 1NZ-FE |
| Toyota Vitz 2012-5 | fluid | "Automatic transmission, 1NR-FE, FF" | KSP130 1KR-FE | - | missing 1NR-FE |
| Toyota Vitz 2012-5 | fluid | "Automatic transmission, 1NZ-FE, FF" | KSP130 1KR-FE | - | missing 1NZ-FE |
| Toyota Vitz 2015-6 | fluid | "1NZ-FE, automatic transmission" | KSP130 1KR-FE | - | missing 1NZ-FE |
| Toyota Vitz 2015-6 | fluid | "1NR-FKE, FF" | KSP130 1KR-FE | - | missing 1NR-FKE |
| Toyota Vitz 2015-6 | fluid | "1NZ-FE, FF" | KSP130 1KR-FE | - | missing 1NZ-FE |
| Toyota Vitz 2010-8 | fluid | "1NZ-FE, FF" | KSP90 1KR-FE | - | missing 1NZ-FE |
| Toyota Vitz 2010-12 | fluid | "Automatic transmission, 1NR-FE, FF" | KSP130 1KR-FE | - | missing 1NR-FE |
| Toyota Vitz 2010-12 | fluid | "Automatic transmission, 1NZ-FE, FF" | KSP130 1KR-FE | - | missing 1NZ-FE |
| Toyota Vitz 2011-7 | fluid | "1NR-FE, FF" | KSP130 1KR-FE | - | missing 1NR-FE |
| Toyota Vitz 2011-7 | fluid | "1NZ-FE, FF" | KSP130 1KR-FE | - | missing 1NZ-FE |
| Toyota Corolla Axio 2016-5 | tyre | "2NR-FKE engine vehicles" | NZE164 1NZ-FE | NRE161 2NR-FKE | on its engine's car |
| Toyota Corolla Axio 2016-5 | tyre | "2NR-FKE engine vehicles" | NZE164 1NZ-FE | NRE161 2NR-FKE | on its engine's car |
| Toyota Corolla Axio 2017-10 | fluid | "1NZ-FE, automatic transmission" | NRE161 2NR-FKE | NZE164 1NZ-FE | on its engine's car |
| Toyota Corolla Axio 2017-10 | fluid | "1NR-FE, automatic transmission" | NZE164 1NZ-FE, NRE161 2NR-FKE | - | missing 1NR-FE |
| Toyota Corolla Axio 2017-10 | fluid | "1NZ-FE, automatic transmission" | NRE161 2NR-FKE | NZE164 1NZ-FE | on its engine's car |
| Toyota Corolla Axio 2017-10 | fluid | "2NR-FKE, automatic transmission" | NZE164 1NZ-FE | NRE161 2NR-FKE | on its engine's car |
| Toyota Corolla Axio 2019-9 | fluid | "1NZ-FE, automatic transmission" | NRE161 2NR-FKE | NZE164 1NZ-FE | on its engine's car |
| Toyota Regiusace 2012-4 | fluid | "Automatic transmission, 1TR-FE" | KDH201V 1KD-FTV | - | missing AUTOMATIC GEARBOX |
| Toyota Regiusace 2012-4 | fluid | "Automatic transmission, 2TR-FE" | KDH201V 1KD-FTV | - | missing AUTOMATIC GEARBOX |
| Toyota Corolla Axio 2021-9 | fluid | "1NZ-FE, automatic transmission" | NRE161 2NR-FKE | NZE164 1NZ-FE | on its engine's car |
| Toyota Corolla Axio 2021-9 | fluid | "Automatic transmission, 1NZ-FE" | NRE161 2NR-FKE | NZE164 1NZ-FE | on its engine's car |
| Toyota Corolla Axio 2021-9 | fluid | "Automatic transmission, 2NR-FKE" | NZE164 1NZ-FE | NRE161 2NR-FKE | on its engine's car |
| Toyota Corolla Axio 2020-9 | fluid | "1NZ-FE, automatic transmission" | NRE161 2NR-FKE | NZE164 1NZ-FE | on its engine's car |
| Toyota Corolla Axio 2020-9 | fluid | "1NZ-FE, automatic transmission" | NRE161 2NR-FKE | NZE164 1NZ-FE | on its engine's car |
| Toyota Corolla Axio 2020-9 | fluid | "2NR-FKE, automatic transmission" | NZE164 1NZ-FE | NRE161 2NR-FKE | on its engine's car |
| Toyota Corolla Axio 2019-9 | fluid | "Automatic transmission, 1NZ-FE" | NRE161 2NR-FKE | NZE164 1NZ-FE | on its engine's car |
| Toyota Corolla Axio 2019-9 | fluid | "Automatic transmission, 2NR-FKE" | NZE164 1NZ-FE | NRE161 2NR-FKE | on its engine's car |
| Toyota Prius 2025-2 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2025-2 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2025-2 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2025-2 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2025-2 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2026-7 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2025-2 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2025-2 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2025-2 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Corolla Fielder 2012-5 | fluid | "1NZ-FE, automatic transmission" | ZRE162G 2ZR-FAE | NZE161G 1NZ-FE, NZE164G 1NZ-FE | on its engine's car |
| Toyota Corolla Fielder 2012-5 | fluid | "Automatic transmission, 1NZ-FE, FF" | ZRE162G 2ZR-FAE | NZE161G 1NZ-FE | on its engine's car |
| Toyota Corolla Fielder 2012-5 | fluid | "Automatic transmission, 2ZR-FAE, FF" | NZE161G 1NZ-FE | ZRE162G 2ZR-FAE | on its engine's car |
| Toyota Corolla Fielder 2020-9 | fluid | "1NZ-FE, automatic transmission" | NRE161G 2NR-FKE | NZE164G 1NZ-FE | on its engine's car |
| Toyota Corolla Fielder 2020-9 | fluid | "1NZ-FE, automatic transmission" | NRE161G 2NR-FKE | NZE164G 1NZ-FE | on its engine's car |
| Toyota Corolla Fielder 2020-9 | fluid | "2NR-FKE, automatic transmission" | NZE164G 1NZ-FE | NRE161G 2NR-FKE | on its engine's car |
| Toyota Prius 2024-4 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2023-1 | tyre | "M20A-FXS, standard tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2023-1 | tyre | "M20A-FXS, standard tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2023-1 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2023-1 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2023-1 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2023-1 | tyre | "M20A-FXS, standard tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2023-1 | tyre | "M20A-FXS, standard tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2023-1 | tyre | "M20A-FXS, emergency tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Corolla Axio 2012-5 | fluid | "1NR-FE" | NZE161 1NZ-FE, NZE164 1NZ-FE | - | missing 1NR-FE |
| Toyota Corolla Axio 2015-3 | tyre | "2NR-FKE engine" | NZE161 1NZ-FE, NZE164 1NZ-FE | NRE161 2NR-FKE | on its engine's car |
| Toyota Corolla Axio 2015-3 | tyre | "2NR-FKE engine" | NZE161 1NZ-FE, NZE164 1NZ-FE | NRE161 2NR-FKE | on its engine's car |
| Toyota Corolla Axio 2016-5 | fluid | "1NZ-FE, automatic transmission" | NRE161 2NR-FKE | NZE164 1NZ-FE | on its engine's car |
| Toyota Corolla Axio 2015-3 | fluid | "1NZ-FE, automatic transmission" | NRE161 2NR-FKE | NZE164 1NZ-FE, NZE161 1NZ-FE | on its engine's car |
| Toyota Prius 2024-4 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2024-4 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2024-4 | tyre | "M20A-FXS, standard tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2024-4 | tyre | "M20A-FXS, standard tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2024-4 | tyre | "M20A-FXS, standard tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2024-4 | tyre | "M20A-FXS, standard tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2024-4 | tyre | "M20A-FXS, emergency tyre" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2026-7 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2026-7 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2026-7 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2026-7 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2026-7 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2023-1 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2023-1 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2023-1 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2023-1 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Prius 2023-1 | tyre | "2ZR-FXE" | MXWH60 M20A-FXS | ZVW60 2ZR-FXE | on its engine's car |
| Toyota Prius 2023-1 | tyre | "M20A-FXS" | ZVW60 2ZR-FXE | MXWH60 M20A-FXS | on its engine's car |
| Toyota Yaris 2022-7 | fluid | "1KR-FE" | MXPA10 M15A-FKS | - | missing 1KR-FE |
| Toyota Regiusace 2011-1 | fluid | "Automatic transmission, 1TR-FE" | KDH201V 1KD-FTV | - | missing AUTOMATIC GEARBOX |
| Toyota Regiusace 2011-1 | fluid | "Automatic transmission, 2TR-FE" | KDH201V 1KD-FTV | - | missing AUTOMATIC GEARBOX |
| Toyota Regiusace 2013-11 | fluid | "Automatic transmission, 1TR-FE" | KDH201V 1KD-FTV | - | missing AUTOMATIC GEARBOX |
| Toyota Regiusace 2013-11 | fluid | "Automatic transmission, 2TR-FE" | KDH201V 1KD-FTV | - | missing AUTOMATIC GEARBOX |

## The 3 "except <engine>" rows (the excluded engine comes off, the other cars stay)

| Book | Remark | Was | Now |
|---|---|---|---|
| Toyota Corolla Axio 2016-5 | "Except 2NR-FKE engine vehicles, FF (front-wheel drive)" | NZE164 1NZ-FE, NRE161 2NR-FKE (includes 2NR-FKE) | ask none-in-scope |
| Toyota Corolla Axio 2016-5 | "Except 2NR-FKE engine vehicles, FF (front-wheel drive)" | NZE164 1NZ-FE, NRE161 2NR-FKE (includes 2NR-FKE) | ask none-in-scope |
| Toyota Corolla Axio 2015-3 | "Except 2NR-FKE engine, FF" | NRE161 2NR-FKE (the excluded engine) | NZE161 1NZ-FE |

## Values that stop ticking

### Caused by this change (20)

| Book | Kind | Remark | Was | Now |
|---|---|---|---|---|
| Toyota Hiace 2012-4 | fluid | "Automatic transmission, 2TR-FE" | TRH200V 1TR-FE, KDH201V 1KD-FTV | ask none-in-scope |
| Toyota Hiace 2013-11 | fluid | "Automatic transmission, 2TR-FE" | TRH200V 1TR-FE, KDH201V 1KD-FTV | ask none-in-scope |
| Toyota Vitz 2014-4 | fluid | "1NZ-FE, automatic transmission" | KSP130 1KR-FE | missing 1NZ-FE |
| Toyota Vitz 2012-5 | fluid | "1NZ-FE, automatic transmission" | KSP130 1KR-FE | missing 1NZ-FE |
| Toyota Vitz 2012-5 | fluid | "Automatic transmission, 1NR-FE, FF" | KSP130 1KR-FE | missing 1NR-FE |
| Toyota Vitz 2012-5 | fluid | "Automatic transmission, 1NZ-FE, FF" | KSP130 1KR-FE | missing 1NZ-FE |
| Toyota Vitz 2015-6 | fluid | "1NZ-FE, automatic transmission" | KSP130 1KR-FE | missing 1NZ-FE |
| Toyota Vitz 2010-12 | fluid | "Automatic transmission, 1NR-FE, FF" | KSP130 1KR-FE | missing 1NR-FE |
| Toyota Vitz 2010-12 | fluid | "Automatic transmission, 1NZ-FE, FF" | KSP130 1KR-FE | missing 1NZ-FE |
| Toyota Corolla Axio 2016-5 | tyre | "Except 2NR-FKE engine vehicles, FF (front-wheel drive)" | NZE164 1NZ-FE, NRE161 2NR-FKE | ask none-in-scope |
| Toyota Corolla Axio 2017-10 | fluid | "1NR-FE, automatic transmission" | NZE164 1NZ-FE, NRE161 2NR-FKE | missing 1NR-FE |
| Toyota Regiusace 2012-4 | fluid | "Automatic transmission, 1TR-FE" | KDH201V 1KD-FTV | missing AUTOMATIC GEARBOX |
| Toyota Regiusace 2012-4 | fluid | "Automatic transmission, 2TR-FE" | KDH201V 1KD-FTV | missing AUTOMATIC GEARBOX |
| Toyota Corolla Axio 2016-5 | tyre | "Except 2NR-FKE engine vehicles, FF (front-wheel drive)" | NZE164 1NZ-FE, NRE161 2NR-FKE | ask none-in-scope |
| Toyota Corolla Axio 2012-5 | fluid | "1NR-FE" | NZE161 1NZ-FE, NZE164 1NZ-FE | missing 1NR-FE |
| Toyota Yaris 2022-7 | fluid | "1KR-FE" | MXPA10 M15A-FKS | missing 1KR-FE |
| Toyota Regiusace 2011-1 | fluid | "Automatic transmission, 1TR-FE" | KDH201V 1KD-FTV | missing AUTOMATIC GEARBOX |
| Toyota Regiusace 2011-1 | fluid | "Automatic transmission, 2TR-FE" | KDH201V 1KD-FTV | missing AUTOMATIC GEARBOX |
| Toyota Regiusace 2013-11 | fluid | "Automatic transmission, 1TR-FE" | KDH201V 1KD-FTV | missing AUTOMATIC GEARBOX |
| Toyota Regiusace 2013-11 | fluid | "Automatic transmission, 2TR-FE" | KDH201V 1KD-FTV | missing AUTOMATIC GEARBOX |

### Already waiting under the current rule - stale live ticks refreshed by re-placing the book (37)

| Book | Kind | Remark |
|---|---|---|
| Toyota Probox 2012-4 | tyre | "Van, loaded (1.5L gasoline FF AT)" |
| Toyota Probox 2012-4 | tyre | "Van, loaded (except 1.5L gasoline FF AT)" |
| Toyota Probox 2012-4 | tyre | "Van, loaded (1.5L gasoline FF AT)" |
| Toyota Probox 2013-10 | tyre | "100 kg or more load (or 4 or more passengers), except 1.5L gasoline FF automatic" |
| Toyota Probox 2013-10 | tyre | "1.5L gasoline FF automatic, 100 kg or more load (or 4 or more passengers)" |
| Toyota Vitz 2011-9 | fluid | "1NR-FE, 2WD" |
| Toyota Vitz 2011-9 | fluid | "1NZ-FE, 2WD" |
| Toyota Probox 2010-6 | tyre | "Van, 1.5L gasoline FF automatic, 100kg or more load (or 4 or more occupants)" |
| Toyota Probox 2010-6 | tyre | "Van, 100kg or more load (or 4 or more occupants)" |
| Toyota Probox 2010-6 | tyre | "Van, 100kg or more load (or 4 or more occupants)" |
| Toyota Probox 2010-6 | tyre | "Van, 1.5L gasoline FF automatic, 100kg or more load (or 4 or more occupants)" |
| Toyota Probox 2012-4 | tyre | "Van, loaded (except 1.5L gasoline FF AT)" |
| Toyota Probox 2013-10 | tyre | "1.5L gasoline FF automatic, 100 kg or more load (or 4 or more passengers)" |
| Toyota Probox 2013-10 | tyre | "100 kg or more load (or 4 or more passengers), except 1.5L gasoline FF automatic" |
| Toyota Succeed 2013-10 | tyre | "100kg or more load (or 4 or more occupants), FF automatic" |
| Toyota Succeed 2013-10 | tyre | "100kg or more load (or 4 or more occupants), FF automatic" |
| Toyota Succeed 2012-4 | tyre | "Van, 100kg or more load (or 4 or more passengers), FF automatic" |
| Toyota Succeed 2010-6 | tyre | "Wagon, 100kg or more load (or 4+ occupants)" |
| Toyota Succeed 2018-11 | tyre | "4WD, unladen" |
| Toyota Succeed 2012-4 | tyre | "Van, 100kg or more load (or 4 or more passengers)" |
| Toyota Succeed 2010-6 | tyre | "Van, 100kg or more load (or 4+ occupants)" |
| Toyota Succeed 2014-9 | tyre | "4WD, unladen" |
| Toyota Succeed 2012-4 | tyre | "Van, 100kg or more load (or 4 or more passengers), FF automatic" |
| Toyota Succeed 2010-6 | tyre | "Van, 100kg or more load (or 4+ occupants), FF automatic" |
| Toyota Succeed 2010-6 | tyre | "Wagon, 100kg or more load (or 4+ occupants)" |
| Toyota Succeed 2016-8 | tyre | "4WD, unladen" |
| Toyota Succeed 2010-6 | tyre | "Van, 100kg or more load (or 4+ occupants), FF automatic" |
| Toyota Vitz 2014-4 | fluid | "1NR-FKE, FF" |
| Toyota Vitz 2014-4 | fluid | "1NZ-FE, FF" |
| Toyota Vitz 2015-6 | fluid | "1NR-FKE, FF" |
| Toyota Vitz 2015-6 | fluid | "1NZ-FE, FF" |
| Toyota Vitz 2010-8 | fluid | "1NZ-FE, FF" |
| Toyota Vitz 2010-8 | tyre | "4WD" |
| Toyota Vitz 2010-8 | tyre | "4WD" |
| Toyota Vitz 2010-8 | tyre | "4WD" |
| Toyota Vitz 2011-7 | fluid | "1NR-FE, FF" |
| Toyota Vitz 2011-7 | fluid | "1NZ-FE, FF" |

## Values that gain a car (123) - every one already produced by the current rule

| Book | Kind | Remark | Car gained |
|---|---|---|---|
| Toyota C-HR 2020-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fuel | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fuel | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | tyre | "Emergency tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | fuel | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | fuel | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | tyre | "Emergency tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | fluid | "engine" | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | fuel | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | fuel | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2020-8 | fluid | "FF" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fuel | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fluid | "Engine" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fluid | "FF" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | fluid | "engine" | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2019-10 | fluid | "FF" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fuel | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | tyre | "Standard tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | tyre | "Emergency tyre" | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2021-6 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fluid | "engine" | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fluid | "FF" | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | fluid | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | tyre | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | tyre | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | tyre | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | tyre | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | tyre | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | tyre | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | tyre | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | bulb | null | NGX10 8NR-FTS |
| Toyota C-HR 2022-8 | bulb | null | NGX10 8NR-FTS |
| Toyota Succeed 2018-11 | fluid | "Inverter" | NHP160V 1NZ-FXE |
| Toyota Voxy 2014-2 | fluid | "Inverter" | ZWR80W 2ZR-FXE |
| Toyota Voxy 2016-7 | fluid | "Inverter" | ZWR80W 2ZR-FXE |
| Toyota Voxy 2017-7 | fluid | "Power control unit" | ZWR80W 2ZR-FXE |
| Toyota Voxy 2017-11 | fluid | "Power control unit" | ZWR80W 2ZR-FXE |
| Toyota Voxy 2020- | fluid | "Power control unit" | ZWR80W 2ZR-FXE |
| Toyota Voxy 2023-12 | fluid | "Power control unit" | ZWR80W 2ZR-FXE |
| Toyota Voxy 2016-1 | fluid | "Inverter" | ZWR80W 2ZR-FXE |
| Toyota Townace 2020-6 | fluid | "Rear" | S403M 2NR-VE |
| Toyota Townace 2025-6 | fluid | "with rear heater" | S403M 2NR-VE |
| Toyota Townace 2025-6 | fluid | "without rear heater" | S403M 2NR-VE |
| Toyota Corolla Sport 2021-7 | fluid | "Power control unit" | ZWE213H 2ZR-FXE |
| Toyota Corolla Sport 2026-7 | fluid | "Power control unit" | ZWE213H 2ZR-FXE |
| Toyota Corolla Sport 2021-11 | fluid | "Power control unit" | ZWE213H 2ZR-FXE |
| Toyota Corolla Sport 2022-10 | fluid | "Power control unit" | ZWE213H 2ZR-FXE |
| Toyota Corolla Sport 2023-8 | fluid | "Power control unit" | ZWE213H 2ZR-FXE |
| Toyota Corolla Sport 2025-5 | fluid | "Power control unit" | ZWE213H 2ZR-FXE |
| Toyota Corolla Sport 2024-4 | fluid | "Power control unit" | ZWE213H 2ZR-FXE |
| Toyota Corolla Sport 2025-9 | fluid | "Power control unit" | ZWE213H 2ZR-FXE |

## The 36 affected books

| Book | Engine-named values |
|---|---:|
| Toyota Probox 2012-4 | 5 |
| Toyota Probox 2013-10 | 5 |
| Toyota Probox 2016-8 | 2 |
| Toyota Probox 2014-9 | 2 |
| Toyota Probox 2020-8 | 2 |
| Toyota Probox 2018-11 | 2 |
| Toyota Probox 2021-12 | 2 |
| Toyota Vitz 2011-9 | 2 |
| Toyota Probox 2024-3 | 2 |
| Toyota Probox 2010-6 | 5 |
| Toyota Hiace 2012-4 | 3 |
| Toyota Hiace 2013-11 | 3 |
| Toyota Vitz 2014-4 | 3 |
| Toyota Vitz 2012-5 | 3 |
| Toyota Vitz 2015-6 | 3 |
| Toyota Vitz 2010-8 | 1 |
| Toyota Vitz 2010-12 | 2 |
| Toyota Vitz 2011-7 | 2 |
| Toyota Corolla Axio 2016-5 | 3 |
| Toyota Corolla Axio 2017-10 | 4 |
| Toyota Corolla Axio 2019-9 | 3 |
| Toyota Regiusace 2012-4 | 2 |
| Toyota Corolla Axio 2021-9 | 3 |
| Toyota Corolla Axio 2020-9 | 3 |
| Toyota Prius 2025-2 | 8 |
| Toyota Prius 2026-7 | 6 |
| Toyota Corolla Fielder 2012-5 | 3 |
| Toyota Corolla Fielder 2020-9 | 3 |
| Toyota Prius 2024-4 | 8 |
| Toyota Prius 2023-1 | 8 |
| Toyota Corolla Axio 2012-5 | 1 |
| Toyota Corolla Axio 2015-3 | 3 |
| Toyota Prius 2023-1 | 6 |
| Toyota Yaris 2022-7 | 1 |
| Toyota Regiusace 2011-1 | 2 |
| Toyota Regiusace 2013-11 | 2 |
