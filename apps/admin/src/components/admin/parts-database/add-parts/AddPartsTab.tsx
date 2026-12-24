// Add parts tab: home (A1) and its four flows. The old one-part wizard was removed (F-25);
// "Just one part" runs the catalogue flow in single-part mode.
import "../partsDatabase.css";
import { useEffect, useState } from "react";
import { ImportByAreaFlow } from "../import/ImportByAreaFlow";
import { Btn } from "../kit/pdbKit";
import { writeCatalogSearch } from "../partsCatalogUrl";
import { AddPartsHome } from "./AddPartsHome";
import { CatalogAddPartsFlow } from "./catalog/CatalogAddPartsFlow";
import { ShopRequests } from "./ShopRequests";
import { SwapsToCheck } from "./SwapsToCheck";
import type { ShopPartRequest } from "./addPartsApi";
import { ExtendPartFlow } from "./flows/ExtendPartFlow";
import { FluidPartFlow } from "./flows/FluidPartFlow";
import { PartTypesSettings } from "./part-types/PartTypesSettings";

type Screen = "home" | "catalog" | "catalogOne" | "fluid" | "extend" | "bulk" | "partTypes" | "shops" | "swaps";

/** Opens Find parts in the app, without reloading the page. */
function goFindParts() {
  writeCatalogSearch({ tab: "Find parts", fp: "home" }, "push");
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** Old capture links (addPartsCapture=…) still open the matching flow. */
function screenFromUrl(): Screen | null {
  const params = new URLSearchParams(window.location.search);
  if (params.get("vehiclesPreselectVehicleId")?.trim()) return "catalog";
  const cap = params.get("addPartsCapture");
  if (!cap) return null;
  if (cap === "add_parts_home_hub") return "home";
  if (cap === "add_more_cars_to_a_part_already_on_file") return "extend";
  if (cap === "fluid_oil_or_size_part_and_which_cars_use_it") return "fluid";
  if (cap === "step_3_just_one_part") return "catalogOne";
  if (cap.startsWith("step_") || ["phone_390px_parts_intake_mobile", "saved_confirmation_next_steps", "dark_mode_parts_table_review", "help_built_into_the_page"].includes(cap)) return "catalog";
  return null;
}

export function AddPartsTab({ owner }: { owner: boolean }) {
  const [screen, setScreen] = useState<Screen>("home");
  /** The part a shop asked for, while it's being added. */
  const [asked, setAsked] = useState<ShopPartRequest | null>(null);
  const home = () => setScreen("home");

  useEffect(() => {
    const s = screenFromUrl();
    if (s) setScreen(s);
  }, []);

  if (screen === "partTypes") return <PartTypesSettings owner={owner} fullPage onClose={home} />;

  if (screen === "bulk") {
    return (
      <div className="flex flex-col gap-4">
        <div><Btn icon="arrow_back" onClick={home}>Back to Add parts</Btn></div>
        <ImportByAreaFlow />
      </div>
    );
  }

  if (screen === "shops") {
    return <ShopRequests onBack={() => { setAsked(null); home(); }} onAdd={(r) => { setAsked(r); setScreen("catalogOne"); }} />;
  }

  if (screen === "swaps") return <SwapsToCheck onBack={home} />;

  if (screen === "catalogOne" && asked) {
    const back = () => { setAsked(null); setScreen("shops"); };
    return <CatalogAddPartsFlow key={asked.id} singlePart asked={asked} owner={owner} onHome={back} onFindParts={goFindParts} />;
  }

  if (screen === "catalog" || screen === "catalogOne") {
    return <CatalogAddPartsFlow singlePart={screen === "catalogOne"} owner={owner} onHome={home} onFindParts={goFindParts} />;
  }

  if (screen === "fluid") return <FluidPartFlow onHome={home} />;

  if (screen === "extend") return <ExtendPartFlow owner={owner} onHome={home} onFindParts={goFindParts} />;

  return (
    <AddPartsHome
      owner={owner}
      onCatalog={() => setScreen("catalog")}
      onExtend={() => setScreen("extend")}
      onFluid={() => setScreen("fluid")}
      onJustOne={() => setScreen("catalogOne")}
      onBulk={() => setScreen("bulk")}
      onPartTypes={() => setScreen("partTypes")}
      onShopRequests={() => setScreen("shops")}
      onSwaps={() => setScreen("swaps")}
    />
  );
}
