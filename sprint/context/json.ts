import { visit } from "jsonc-parser";

// JSON.parse alone silently replaces duplicate fields and rounds some fractions.
export function decode(json: string): unknown {
  const value: unknown = JSON.parse(json);
  const stack: Set<string>[] = [];
  visit(json, {
    onObjectBegin() {
      stack.push(new Set());
    },
    onObjectEnd() {
      stack.pop();
    },
    onObjectProperty(key) {
      const keys = stack.at(-1)!;
      if (keys.has(key)) throw Error("Duplicate JSON property");
      keys.add(key);
    },
    onLiteralValue(value, offset, length) {
      if (
        typeof value === "number" &&
        (!Number.isSafeInteger(value) ||
          !/^-?\d+$/.test(json.slice(offset, offset + length)))
      )
        throw Error("Expected integer");
    },
  });
  return value;
}
