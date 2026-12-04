// BEGIN/COMMIT across execute calls is unsafe (connection pool): use runTransaction. Encode booleans, arrays, objects.

export type SqlValue = string | number | null;
