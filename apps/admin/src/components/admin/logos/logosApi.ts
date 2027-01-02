import type { CompanyLogo, LogoGroup } from "@roam/roam-shared";
import { getJson, postJson } from "../parts-database/partsDatabaseApi";

export type Company = CompanyLogo & { id: string; /** Cars, places or parts that carry this name. */ uses: number };

export const LOGOS_KEY = ["company-logos"];
/** A request that never arrived says "Failed to fetch": not words for a person. */
const offline = (error: unknown) => { throw error instanceof TypeError ? new Error("No internet. Try again when you're back online.") : error; };
export const loadLogos = () => getJson<{ items: Company[] }>("logos").then((body) => body.items);
/** `picture: null` takes the logo away. */
export const saveLogo = (company: Pick<Company, "group" | "id">, picture: string | null) =>
  postJson<{ logo: string | null }>("logos", { group: company.group, id: company.id, picture }).catch(offline);

/** In the order they are on the page. `picture` is from public/icons/places. */
export const GROUPS: { id: LogoGroup; label: string; one: string; picture: string; colour: string; uses: [string, string] | null }[] = [
  { id: "gas_station", label: "Gas stations", one: "Gas station", picture: "fuel-pump", colour: "#ffe1c7", uses: ["place", "places"] },
  { id: "bank", label: "Banks", one: "Bank", picture: "bank", colour: "#d9e6ff", uses: ["ATM", "ATMs"] },
  { id: "car_maker", label: "Car makers", one: "Car maker", picture: "automobile", colour: "#ffd9df", uses: ["car", "cars"] },
  { id: "part_brand", label: "Parts brands", one: "Parts brand", picture: "nut-and-bolt", colour: "#e3ddff", uses: ["part", "parts"] },
  { id: "ride_app", label: "Ride apps", one: "Ride app", picture: "taxi", colour: "#fff0b8", uses: null },
  { id: "place", label: "Other places", one: "Place", picture: "convenience-store", colour: "#d5f2e1", uses: ["place", "places"] },
];
export const groupOf = (id: LogoGroup) => GROUPS.find((group) => group.id === id)!;
export const usesText = (company: Company) => {
  const words = groupOf(company.group).uses;
  return words && company.uses ? `${company.uses.toLocaleString("en-JM")} ${words[company.uses === 1 ? 0 : 1]}` : "";
};
