import { DocumentStoreError } from "@/Application/Errors/DocumentStoreError";

export class ProjectFieldReader
{
  static object(value: unknown, allowedFields?: readonly string[]): Record<string, unknown>
  {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new DocumentStoreError("schema_error", "expected a project metadata object");
    }

    if (allowedFields !== undefined && Object.keys(value).some((field) => !allowedFields.includes(field))) {
      throw new DocumentStoreError("schema_error", "unknown project metadata field");
    }

    return value as Record<string, unknown>;
  }

  static text(value: unknown, limit = 131072): string
  {
    if (typeof value !== "string" || value.length > limit) {
      throw new DocumentStoreError("schema_error", "invalid or oversized text field");
    }

    return value;
  }

  static flag(value: unknown): boolean
  {
    if (typeof value !== "boolean") {
      throw new DocumentStoreError("schema_error", "expected a boolean field");
    }

    return value;
  }

  static integer(value: unknown): number
  {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      throw new DocumentStoreError("schema_error", "expected a non-negative integer");
    }

    return value;
  }

  static array(value: unknown, limit = 128): unknown[]
  {
    if (!Array.isArray(value) || value.length > limit) {
      throw new DocumentStoreError("schema_error", "invalid or oversized metadata list");
    }

    return value;
  }

  static nullableText(value: unknown): string | null
  {
    return value === null ? null : ProjectFieldReader.text(value);
  }
}
