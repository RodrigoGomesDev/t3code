import type {
  DatabaseQueryResult,
  EnvironmentId,
  ProjectId,
  WorkspaceDatabase,
} from "@t3tools/contracts";
import { useGT } from "gt-react";

import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import type { AccessModel } from "./access.logic";

export type RowRecord = ReadonlyMap<string, string | null>;

export interface DatabaseTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly envName: string;
  readonly readOnly: boolean;
  readonly database: WorkspaceDatabase;
}

/** Runs read-only SQL against the target database; a transport failure comes back as Failed. */
export function useReadQuery(target: DatabaseTarget) {
  const runQuery = useAtomCommand(serverEnvironment.workspaceToolsQuery);
  const gt = useGT();
  const failedMessage = gt`The server could not run this query.`;
  return async (sql: string): Promise<DatabaseQueryResult> => {
    const response = await runQuery({
      environmentId: target.environmentId,
      input: {
        projectId: target.projectId,
        environment: target.envName,
        databaseId: target.database.id,
        sql,
        allowWrites: false,
      },
    });
    return response._tag === "Success"
      ? response.value
      : { _tag: "Failed", message: failedMessage };
  };
}

/** The first human identity of a user row, or its key. */
export const userLabel = (model: AccessModel, user: RowRecord) =>
  model.identityColumns.map((column) => user.get(column)).find((value) => value) ??
  user.get(model.keyColumn) ??
  "";
