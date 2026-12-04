import { createContext, useContext } from "react";

import type { GearServices } from "@/Application/Gear/Interfaces/GearServices";

export const GearContext = createContext<GearServices | null>(null);

export function useGear(): GearServices | null
{
  return useContext(GearContext);
}
