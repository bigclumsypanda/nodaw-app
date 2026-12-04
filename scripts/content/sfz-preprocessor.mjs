import fs from "node:fs";
import path from "node:path";

const IDENTIFIER = /[A-Za-z0-9_]/u;
const MAX_INCLUDE_DEPTH = 8;
const MAX_EXPANSION_PASSES = 16;

export function preprocessSfz(entry, options = {})
{
  const readFile = options.readFile ?? ((file) => fs.readFileSync(file, "utf8"));
  const resolveInclude = options.resolveInclude ?? ((reference) => path.resolve(path.dirname(entry), reference));
  const definitions = new Map(options.definitions ?? []);
  const omitted = new Set(options.omitIncludes ?? []);
  const unused = new Set(omitted);
  const output = [];

  const expand = (text, where) => {
    let current = text;

    for (let pass = 0; pass < MAX_EXPANSION_PASSES; pass += 1) {
      if (!current.includes("$")) {
        return current;
      }

      current = expandOnce(current, definitions, where);
    }

    throw new Error(`SFZ variables expand without end in ${where}`);
  };

  const read = (file, depth) => {
    if (depth > MAX_INCLUDE_DEPTH) {
      throw new Error(`SFZ include depth exceeded: ${file}`);
    }

    const text = stripComments(readFile(file).replaceAll("\r\n", "\n"));

    for (const line of text.split("\n")) {
      readLine(line, file, depth);
    }
  };

  const readLine = (line, file, depth) => {
    let rest = line;

    while (true) {
      const directive = /#(define|include)\b\s*/u.exec(rest);

      if (directive === null) {
        break;
      }

      emit(rest.slice(0, directive.index), file);
      rest = rest.slice(directive.index + directive[0].length);

      if (directive[1] === "define") {
        const define = /^\$([A-Za-z0-9_]+)[ \t]*([^ \t]*)/u.exec(rest);

        if (define === null) {
          throw new Error(`Expected $identifier after #define in ${file}`);
        }

        definitions.set(define[1], define[2]);
        rest = rest.slice(define[0].length);
        continue;
      }

      const include = /^"([^"\n]*)"/u.exec(rest);

      if (include === null) {
        throw new Error(`Expected "file" after #include in ${file}`);
      }

      const reference = expand(include[1], file).replaceAll("\\", "/");

      rest = rest.slice(include[0].length);
      unused.delete(reference);

      if (!omitted.has(reference)) {
        read(resolveInclude(reference), depth + 1);
      }
    }

    emit(rest, file);
  };

  const emit = (text, file) => {
    if (text.trim() !== "") {
      output.push(expand(text, file).replaceAll("\\", "/"));
    }
  };

  read(entry, 0);

  if (unused.size > 0) {
    throw new Error(`Omitted SFZ includes are not referenced: ${[...unused].join(", ")}`);
  }

  return output.join("\n");
}

function expandOnce(text, definitions, where)
{
  let result = "";
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    index += 1;

    if (char !== "$") {
      result += char;
      continue;
    }

    let name = "";

    while (index < text.length && IDENTIFIER.test(text[index]) && !definitions.has(name)) {
      name += text[index];
      index += 1;
    }

    if (!definitions.has(name)) {
      throw new Error(`SFZ variable \`$${name}\` is not defined in ${where}`);
    }

    result += definitions.get(name);
  }

  return result;
}

function stripComments(text)
{
  return text.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/\/\/[^\n]*/gu, "");
}
