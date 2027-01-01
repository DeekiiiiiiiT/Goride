import { monogram } from "@roam/platform-ops-ui/places/categories/categoriesFormat.ts";
import type { CSSProperties } from "react";
import { groupOf, type Company } from "./logosApi";

/** What shows until a company has a logo: its letters on its group's colour. */
export const Initials = ({ company, big = false }: { company: Company; big?: boolean }) => (
  <span className={`lg-letters${big ? " lg-letters-big" : ""}`} style={{ "--pm-group": groupOf(company.group).colour } as CSSProperties} aria-hidden="true">{monogram(company.name)}</span>
);
