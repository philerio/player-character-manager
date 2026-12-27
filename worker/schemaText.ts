// SQLite records the object definition after all ALTER statements. Ignore
// formatting between tokens, but preserve spaces inside quoted SQL values.
export function schemaText(sql: string) {
  return sql
    .trim()
    .replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|\s+/g, (part) =>
      /^\s/.test(part) ? " " : part,
    );
}
