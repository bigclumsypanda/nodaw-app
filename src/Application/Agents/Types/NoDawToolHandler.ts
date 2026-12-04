import type { NoDawToolHandlerContext } from "../Interfaces/NoDawToolHandlerContext";
import type { NoDawToolInput } from "./NoDawToolInput";
import type { NoDawToolOutcome } from "./NoDawToolOutcome";

export type NoDawToolHandler = (input: NoDawToolInput, context: NoDawToolHandlerContext) => Promise<NoDawToolOutcome>;
