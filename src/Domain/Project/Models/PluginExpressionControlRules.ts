import type { PluginExpressionControl } from "../Types/PluginExpressionControl";

export class PluginExpressionControlRules
{
  static readonly DEFAULT_CC = 11;
  static readonly MAX_CC = 119;
  static readonly MAX_FINE_CC = 31;
  static readonly LSB_OFFSET = 32;

  static problem(control: { readonly cc: unknown; readonly fine: unknown }): string | null
  {
    const { cc, fine } = control;

    if (typeof cc !== "number" || !Number.isInteger(cc) || cc < 1 || cc > PluginExpressionControlRules.MAX_CC) {
      return `the expression controller is a CC number from 1 to ${PluginExpressionControlRules.MAX_CC}`;
    }

    if (typeof fine !== "boolean") {
      return "fine is true (14-bit) or false (7-bit)";
    }

    return fine && cc > PluginExpressionControlRules.MAX_FINE_CC ? `14-bit expression needs a CC from 1 to ${PluginExpressionControlRules.MAX_FINE_CC} (its fine part goes to CC+32)` : null;
  }

  static read(value: unknown): PluginExpressionControl | null
  {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }

    const record = value as Record<string, unknown>;

    if (Object.keys(record).some((key) => key !== "cc" && key !== "fine")) {
      return null;
    }

    const control = { cc: record["cc"], fine: record["fine"] ?? false };

    return PluginExpressionControlRules.problem(control) === null ? { cc: control.cc as number, fine: control.fine as boolean } : null;
  }

  static isDefault(control: PluginExpressionControl): boolean
  {
    return control.cc === PluginExpressionControlRules.DEFAULT_CC && !control.fine;
  }
}
