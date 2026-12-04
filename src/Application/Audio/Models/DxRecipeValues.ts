import { StrictDecimal } from "@/Shared/Lib/Models/StrictDecimal";

import { DX_SCALING_CURVES } from "../Config/DxRecipeConfig";

export class DxRecipeValues
{
  static integer(value: string, low: number, high: number, set: (parsed: number) => void): string | null
  {
    const parsed = StrictDecimal.parse(value);

    if (parsed === null || !Number.isInteger(parsed) || parsed < low || parsed > high) {
      return `must be a whole number within ${low}..${high}`;
    }

    set(parsed);

    return null;
  }

  static decimal(value: string, low: number, high: number, set: (parsed: number) => void): string | null
  {
    const parsed = StrictDecimal.parse(value);

    if (parsed === null || parsed < low || parsed > high) {
      return `must be within ${low}..${high}`;
    }

    set(parsed);

    return null;
  }

  static flag(value: string, set: (parsed: boolean) => void): string | null
  {
    if (value !== "on" && value !== "off") {
      return "must be on or off";
    }

    set(value === "on");

    return null;
  }

  static named(value: string, names: readonly string[], set: (parsed: number) => void): string | null
  {
    const index = names.indexOf(value);

    if (index < 0) {
      return `must be one of ${names.join(", ")}`;
    }

    set(index);

    return null;
  }

  static side(value: string, set: (depth: number, curve: number) => void): string | null
  {
    const [depthText = "", curveText = "", extra] = value.split(",");
    const depth = StrictDecimal.parse(depthText);
    const curve = DX_SCALING_CURVES.indexOf(curveText);

    if (extra !== undefined || depth === null || !Number.isInteger(depth) || depth < 0 || depth > 99 || curve < 0) {
      return `must be depth,curve with a depth within 0..99 and a curve of ${DX_SCALING_CURVES.join(", ")}`;
    }

    set(depth, curve);

    return null;
  }

  static quad(value: string, set: (parsed: [number, number, number, number]) => void): string | null
  {
    const parsed = value.split(",").map((part) => StrictDecimal.parse(part));
    const valid = parsed.length === 4 && parsed.every((part) => part !== null && Number.isInteger(part) && part >= 0 && part <= 99);
    const [first, second, third, fourth] = parsed;

    if (!valid) {
      return "must be four whole numbers within 0..99, e.g. 99,50,35,60";
    }

    set([first ?? 0, second ?? 0, third ?? 0, fourth ?? 0]);

    return null;
  }
}
