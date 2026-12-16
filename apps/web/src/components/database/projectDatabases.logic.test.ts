import type { WorkspaceEnvironment } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  databaseChoice,
  environmentsWithDatabases,
  MANUAL_CHOICE,
  parseDatabaseChoice,
  validChoice,
} from "./projectDatabases.logic";

const database = (id: string) => ({ id, label: id, repo: ".kov", source: "url" as const });
const environment = (name: string, ids: string[]): WorkspaceEnvironment =>
  ({
    name,
    readOnly: name === "production",
    databases: ids.map(database),
  }) as unknown as WorkspaceEnvironment;

describe("projectDatabases.logic", () => {
  it("orders environments dev, homolog, production, others, local and drops empty ones", () => {
    const ordered = environmentsWithDatabases([
      environment("local", ["api:env-url"]),
      environment("production", [".kov:A"]),
      environment("sandbox", ["x"]),
      environment("homolog", [".kov:A"]),
      environment("staging", []),
      environment("development", [".kov:A"]),
    ]);
    expect(ordered.map((item) => item.name)).toEqual([
      "development",
      "homolog",
      "production",
      "sandbox",
      "local",
    ]);
  });

  it("round-trips a choice whose database id has colons", () => {
    const choice = databaseChoice("production", ".kov:PORTAL_DATABASE_URL");
    expect(parseDatabaseChoice(choice)).toEqual({
      environment: "production",
      databaseId: ".kov:PORTAL_DATABASE_URL",
    });
    expect(parseDatabaseChoice("nothing")).toBeNull();
  });

  it("keeps a remembered choice only while it still exists", () => {
    const environments = [environment("production", [".kov:A"])];
    expect(validChoice(databaseChoice("production", ".kov:A"), environments)).toBe(
      "production|.kov:A",
    );
    expect(validChoice(databaseChoice("production", ".kov:B"), environments)).toBeNull();
    expect(validChoice(databaseChoice("homolog", ".kov:A"), environments)).toBeNull();
    expect(validChoice(MANUAL_CHOICE, environments)).toBe(MANUAL_CHOICE);
    expect(validChoice(null, environments)).toBeNull();
  });
});
