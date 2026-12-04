import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { Instrument } from "@/Application/Instruments/Types/Instrument";
import type { InstrumentFamily } from "@/Application/Instruments/Types/InstrumentFamily";

import type { InstrumentLabels } from "./Interfaces/InstrumentLabels";

export function useInstrumentLabels(): InstrumentLabels
{
  const { t, i18n } = useTranslation("instruments");

  return useMemo(() => ({
    instrument: (instrument: Instrument) => t(`instrument.${instrument}`),
    family: (family: InstrumentFamily) => t(`family.${family}`),
    role: (role: string) => (i18n.exists(`role.${role}`, { ns: "instruments" }) ? t(`role.${role}` as "role.drums") : role),
  }), [i18n, t]);
}
