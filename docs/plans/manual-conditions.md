# Manual conditions: store what a line depends on, compare it with each car

Status: building on branch `claude/manual-conditions`. Nothing live.

## Problem
A service line's condition ("CVT only", "3-electrode plug") is free text that word rules in `maintenance_rule_fits_car`
try to recognise. Wording no rule knows is ignored, so the line goes to every car in the book. Each new booklet then
needs new code.

## Design
One fact, one place. A condition is data, and so is a new kind of fact.

| Piece | What it holds |
|---|---|
| `car_fact_kind` | The kinds of fact (gearbox, drive, oil monitor...), the plain question, and the allowed answers |
| `car_fact` | One car's answer that the catalogue does not already hold, with who or which manual page said so |
| `condition_phrase` | Each printed wording once: is it about the car, the part, or only words; and the checks it means |
| `private.car_fact_values(car, kind)` | Everything the car may be. Answer first, then the catalogue columns. Empty = not known |
| `private.mm_rule_verdict(job, book, car)` | The one matching rule: `fits`, `no`, or `ask` with what is missing |

Matching rule, in order:
1. The book must cover the car (unchanged gate).
2. Wording nobody has explained yet: `ask`. Never "every car".
3. Every check must be true for everything the car may be. One false = `no`. Otherwise `ask`.
4. Wording about the part ("iridium plug") is ignored while the book prints only one line for that part. When it prints
   two, it is a real choice and is checked like any other fact.
5. When the book also prints a narrower line for the same part ("4WD" and "4WD, viscous"), the narrower line wins. When nobody
   has explained that other line's wording, this line waits too.
6. A list that reads two ways ("Except CVT and turbo", "4WD or turbo") is not guessed: it waits to be explained.
7. Two books whose waiting lines could both be right for one car clash when they are approved, not when the answer comes.

`maintenance_rule_fits_car` keeps its name and callers and returns true only for `fits`, so a held line reaches no app.
Held lines are worked out, never stored: filling one fact sorts every line that waits on it.

Ranges: `interval_months_max`, `severe_interval_months_max`, `interval_is_guide`. Due dates use the earlier figure.

New wording: matched against known phrases first, then two AI reads that must agree, then the owner.

Every answer on file is listed under Questions → Answers given, each with "Ask again", Roam's own readings included
(`car_fact_set` with no value, `condition_phrase_clear`).

## Left out on purpose
- Specs (oil amounts, tyres, bulbs) keep their own placement: unknown wording there is already a labelled option and
  never overwrites the car's figure.
- Showing the A-F severe driving list, and lines with no number at all.

## Done when
- No line with unknown wording reaches a car; "5 to 7 years as a guide" is stored whole.
- A new wording and a new fact work without a code or table change (tested with made-up ones).
- All 212 booklets' printed conditions are sorted or held, including three booklets not used to write the list.
- Live rules: a before/after list of every car and line that changes, shown to the owner before anything goes live.
