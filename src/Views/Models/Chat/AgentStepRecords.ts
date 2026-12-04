import type { NoDawAgentStepRecord } from "@/Application/Agents/Interfaces/NoDawAgentStepRecord";

export class AgentStepRecords
{
  static build(stepText: ReadonlyMap<number, string>, stepToolCalls: ReadonlyMap<number, readonly NoDawAgentStepRecord["toolCalls"][number][]>): readonly NoDawAgentStepRecord[]
  {
    const numbers = new Set([...stepText.keys(), ...stepToolCalls.keys()]);

    return [...numbers]
      .sort((left, right) => left - right)
      .map((number) => ({
        stepNumber: number,
        text: stepText.get(number) ?? "",
        toolCalls: stepToolCalls.get(number) ?? [],
      }));
  }
}
