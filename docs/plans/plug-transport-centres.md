# Transport centres and the taxi stands inside them (Roam Plug)

Owner's go-ahead: 28 Dec 2026. "We have the whole transportation section, then we pin the exact taxi stand." Replaces rule 1 and the step order of [plug-pin-a-stand.md](plug-pin-a-stand.md).

## The order
Dominion → Places and Maps → Routes → **Taxi stands**

1. **Transport centre**: the whole place where taxis and buses park (Spanish Town Bus Terminus). Pin, town, name. Pinned once.
2. **Taxi stand inside it**: open the centre, **Add a taxi stand**, tap the exact spot where those taxis wait.
3. **Where they go**: each place with its kind and fare (Sydenham Villa, Magil Palms). **Each place gets its own stand**, even on the same spot ("everything should be kept separate").
4. **The stand**: photos, name (offered from where they go), how to find it, hours.

**From a route's own page** (Choose a stand, New stand): the transport centre, the exact spot or "Same spot as another stand", and the name already filled in.

A stand on the roadside, in no centre, is pinned on its own with **Roadside stand**.

## Rules
1. A centre is a place of its own kind (`transport_centre`). It is not a stand: no route leaves from it, and a stand near it is never asked "is it the same?".
2. The town belongs to the centre. Its stands leave from that town and are not asked for it. It can't change while there are stands inside.
3. One name once in a town. Saving it again opens the one already there.
4. A stand says its centre in Roam Plug ("In Spanish Town Bus Terminus"). A new name for the centre reaches its stands.
5. Only an empty centre is deleted. An unfinished stand can be deleted from every list, after a question.
6. With no signal, the centre and its stands are kept on the phone and send themselves, centre first.
7. Saving never publishes a route.
8. A stand close by is only asked about when its taxis go to the same place, or it says nothing. Bus stops are never the same as a taxi stand.

## Scenarios
| # | What | Where |
|---|---|---|
| 1 | Centre, then stand, then places and fares, then name; saved in the right place, nothing published | `dominionroads-centre` 1 |
| 2 | Missing pin, town, name; the found name is offered; the same name again | 2 |
| 3 | The bin on the list, roadside and in a centre: cancel, delete, still gone after a reload | 3 |
| 4 | Change a centre: name reaches its stands, town fixed, a taken name refused | 4 |
| 5 | Delete an empty centre; one with stands has no bin | 5, 4 |
| 6 | No signal: both kept, both sent, once | 6 |
| 7 | A saved stand put in a centre, taken out, refused for another town | 7 |
| 8 | Neighbours on the map, Google opens at this stand, location used when asked, a wrong address | 8 |
| 9 | The server refuses or fails: said, nothing lost | 9 |
| 10 | Phone, tablet, desktop, light and dark | 10 |
| 10b | From the route's page: centre made there, name filled in, two routes on one spot kept apart, a failed save not doubled | `dominionroads-centre` 11 |
| 11 | View-only staff don't get the button or the page | `dominionroads-pages` 6 |
| 12 | Roadside stands: everything they did before | `dominionroads-pin` |
| 13 | Joining two stands or two centres; who may call what | `plug_transport_centres_checks.sql` |

## Communities (the owner, 28 Dec 2026)

- People in a community don't go to a stand: they get the taxi anywhere in it. So one end of a route has either stands or **Anywhere in <community>**, never both.
- Dominion: one tap under **Leaves from**. It counts as the stand, so the way can be published. Choosing a stand later takes over.
- Roam Plug: only the community's name, with its area on the map. Its border when we have one, a circle of 500 m round its middle when we don't. No pin and no "Walk to the stand".
- The area is only a picture. It never stops anyone.
- Checks: `supabase/tests/plug_anywhere_checks.sql`, `e2e/dominionroads-work.spec.ts` 10b, `e2e/plugroad-go.spec.ts` "a community with no stand".
