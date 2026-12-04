import { ScoreTextArguments } from "../../Models/ScoreTextArguments";
import { PI_ARGUMENT_WORD_SEPARATOR, PI_RUNTIME_OWNED_ARGUMENTS } from "../Config/PiToolIoRules";

export class PiToolArgumentNormalizer
{
  static normalize(args: unknown, schema: Readonly<Record<string, unknown>>): unknown
  {
    if (typeof args !== "object" || args === null || Array.isArray(args)) {
      return args;
    }

    const properties = PiToolArgumentNormalizer.properties(schema);
    const normalized: Record<string, unknown> = {};

    for (const [rawKey, value] of Object.entries(args)) {
      if (PI_RUNTIME_OWNED_ARGUMENTS.has(rawKey)) {
        continue;
      }

      const key = PiToolArgumentNormalizer.resolveKey(rawKey, properties);

      if (key === null || normalized[key] !== undefined) {
        continue;
      }

      const parsed = ScoreTextArguments.read(PiToolArgumentNormalizer.parseEmbeddedJson(value, properties[key]), properties[key]);

      normalized[key] = PiToolArgumentNormalizer.nested(parsed, properties[key]);
    }

    return normalized;
  }

  private static nested(value: unknown, schema: unknown): unknown
  {
    if (typeof schema !== "object" || schema === null) {
      return value;
    }

    const record = schema as Record<string, unknown>;

    if (Array.isArray(value)) {
      return value.map((item) => PiToolArgumentNormalizer.nested(item, record["items"]));
    }

    const only = PiToolArgumentNormalizer.onlyRequiredString(record);

    if (typeof value === "string" && only !== null) {
      return { [only]: value };
    }

    if (typeof value !== "object" || value === null) {
      return value;
    }

    const properties = PiToolArgumentNormalizer.properties(record);
    const object: Record<string, unknown> = {};
    const strays: Record<string, unknown> = {};

    for (const [written, entry] of Object.entries(value)) {
      const alias = Object.hasOwn(properties, written) ? null : PiToolArgumentNormalizer.aliasOf(written, properties);
      const key = alias !== null && !Object.hasOwn(value, alias) ? alias : written;
      const known = Object.hasOwn(properties, key);
      const scalar = typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean";

      if (!known && scalar && Object.hasOwn(properties, "params")) {
        strays[key] = entry;
        continue;
      }

      object[key] = known ? PiToolArgumentNormalizer.nested(entry, properties[key]) : entry;
    }

    if (Object.keys(strays).length > 0) {
      const params = typeof object["params"] === "object" && object["params"] !== null ? object["params"] as Record<string, unknown> : {};

      object["params"] = { ...strays, ...params };
    }

    return object;
  }

  private static aliasOf(key: string, properties: Readonly<Record<string, unknown>>): string | null
  {
    const found = Object.entries(properties).find(([, schema]) => {
      const aliases = typeof schema === "object" && schema !== null ? (schema as Record<string, unknown>)["x-aliases"] : undefined;

      return Array.isArray(aliases) && aliases.includes(key);
    });

    return found?.[0] ?? null;
  }

  private static onlyRequiredString(schema: Readonly<Record<string, unknown>>): string | null
  {
    const required = schema["required"];

    if (schema["type"] !== "object" || !Array.isArray(required) || required.length !== 1 || typeof required[0] !== "string") {
      return null;
    }

    const property = PiToolArgumentNormalizer.properties(schema)[required[0]];

    return typeof property === "object" && property !== null && (property as Record<string, unknown>)["type"] === "string" ? required[0] : null;
  }

  private static properties(schema: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>
  {
    const properties = schema["properties"];

    return typeof properties === "object" && properties !== null ? properties as Record<string, unknown> : {};
  }

  private static resolveKey(rawKey: string, properties: Readonly<Record<string, unknown>>): string | null
  {
    if (Object.hasOwn(properties, rawKey)) {
      return rawKey;
    }

    const camel = rawKey.replace(PI_ARGUMENT_WORD_SEPARATOR, (_match, letter: string) => letter.toUpperCase());

    return Object.hasOwn(properties, camel) ? camel : null;
  }

  private static parseEmbeddedJson(value: unknown, propertySchema: unknown): unknown
  {
    if (typeof value !== "string" || typeof propertySchema !== "object" || propertySchema === null) {
      return value;
    }

    const expected = (propertySchema as Record<string, unknown>)["type"];
    const wantsArray = expected === "array";
    const wantsObject = expected === "object";

    if (!wantsArray && !wantsObject) {
      return value;
    }

    const parsed = PiToolArgumentNormalizer.parseLenient(value.trim());
    const matches = wantsArray ? Array.isArray(parsed) : typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);

    return matches ? parsed : value;
  }

  private static parseLenient(text: string): unknown
  {
    for (let cut = 0; cut <= 2; cut += 1) {
      const candidate = text.slice(0, text.length - cut);

      if (cut > 0 && !/[\]}]$/u.test(text.slice(text.length - cut))) {
        return undefined;
      }

      try {
        return JSON.parse(candidate) as unknown;
      } catch {
        continue;
      }
    }

    return undefined;
  }
}
