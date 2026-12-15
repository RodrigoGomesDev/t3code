/**
 * Splits a SQL script on top-level semicolons. Quotes, dollar-quoted bodies and comments
 * are kept intact, so `;` inside them does not end a statement.
 */
export const splitSqlStatements = (script: string): ReadonlyArray<string> => {
  const statements: string[] = [];
  let start = 0;
  let index = 0;
  const push = (end: number) => {
    const statement = script.slice(start, end).trim();
    if (statement !== "") statements.push(statement);
  };
  while (index < script.length) {
    const char = script[index];
    const next = script[index + 1];
    if (char === "-" && next === "-") {
      const end = script.indexOf("\n", index);
      index = end === -1 ? script.length : end + 1;
    } else if (char === "/" && next === "*") {
      const end = script.indexOf("*/", index + 2);
      index = end === -1 ? script.length : end + 2;
    } else if (char === "'" || char === '"') {
      let cursor = index + 1;
      while (cursor < script.length) {
        if (script[cursor] === char) {
          if (script[cursor + 1] === char) cursor += 2;
          else break;
        } else cursor += 1;
      }
      index = cursor + 1;
    } else if (char === "$") {
      const tag = /^\$[A-Za-z_]?[A-Za-z0-9_]*\$/.exec(script.slice(index))?.[0];
      if (tag === undefined) {
        index += 1;
      } else {
        const end = script.indexOf(tag, index + tag.length);
        index = end === -1 ? script.length : end + tag.length;
      }
    } else if (char === ";") {
      push(index);
      index += 1;
      start = index;
    } else {
      index += 1;
    }
  }
  push(script.length);
  return statements;
};
