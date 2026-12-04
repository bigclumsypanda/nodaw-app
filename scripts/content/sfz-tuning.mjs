const HEADER = /<(\w+)>/gu;
const LEVELS = ["global", "master", "group"];
const DEFAULT_KEYCENTER = 60;

const NOTE_NAMES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

export function sfzKey(value)
{
  if (/^-?[0-9.]+$/u.test(value)) {
    return Number(value);
  }

  const name = /^([a-g])([#b]?)(-?\d)$/iu.exec(value);

  if (name === null) {
    return null;
  }

  const accidental = { "#": 1, b: -1 }[name[2].toLowerCase()] ?? 0;

  return (Number(name[3]) + 1) * 12 + NOTE_NAMES[name[1].toLowerCase()] + accidental;
}

function opcode(text, name)
{
  const matches = [...text.matchAll(new RegExp(`(?:^|\\s)${name}=(\\S+)`, "gu"))];
  const last = matches.at(-1);

  return last === undefined ? null : sfzKey(last[1]);
}

function inherited(levels, region, names)
{
  for (const text of [region, levels.group, levels.master, levels.global]) {
    for (const name of names) {
      const value = opcode(text, name);

      if (value !== null) {
        return value;
      }
    }
  }

  return null;
}

export function retuneRegions(text, corrections)
{
  if (Object.keys(corrections).length === 0) {
    return text;
  }

  const parts = text.split(HEADER);
  const levels = { global: "", master: "", group: "" };
  const output = [parts[0]];

  for (let index = 1; index < parts.length; index += 2) {
    const header = parts[index];
    let body = parts[index + 1] ?? "";

    if (LEVELS.includes(header)) {
      levels[header] = body;

      if (header !== "group") {
        levels.group = "";
      }

      if (header === "global") {
        levels.master = "";
      }
    }

    if (header === "region") {
      const keycenter = inherited(levels, body, ["pitch_keycenter", "key"]) ?? DEFAULT_KEYCENTER;
      const correction = corrections[keycenter];

      if (correction !== undefined) {
        const tune = (inherited(levels, body, ["tune"]) ?? 0) + correction;

        body = `${body.replace(/\s*$/u, "")}\ntune=${Math.round(tune)}\n`;
      }
    }

    output.push(`<${header}>`, body);
  }

  return output.join("");
}
