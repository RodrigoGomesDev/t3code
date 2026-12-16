import { describe, expect, it } from "vite-plus/test";

import {
  awsErrorMessage,
  awsLogsSettingsOf,
  describeLogGroupsArgs,
  filterLogEventsArgs,
  parseFilterLogEvents,
  parseLogGroupNames,
} from "./cloudWatchLogs.logic.ts";

describe("awsLogsSettingsOf", () => {
  it("needs a profile", () => {
    expect(awsLogsSettingsOf({ AWS_REGION: "us-east-1" })).toBeUndefined();
    expect(awsLogsSettingsOf({ AWS_PROFILE: "bad name; rm" })).toBeUndefined();
  });

  it("reads region, groups and prefix, dropping invalid values", () => {
    expect(
      awsLogsSettingsOf({
        AWS_PROFILE: "acme-dev",
        AWS_REGION: "sa-east-1",
        AWS_LOG_GROUPS: "/ecs/api, /aws/lambda/worker ,bad group",
        AWS_LOG_GROUP_PREFIX: "/ecs/",
      }),
    ).toEqual({
      profile: "acme-dev",
      region: "sa-east-1",
      groups: ["/ecs/api", "/aws/lambda/worker"],
      groupPrefix: "/ecs/",
    });
    expect(awsLogsSettingsOf({ AWS_PROFILE: "p", AWS_REGION: "--evil" })?.region).toBeUndefined();
  });
});

describe("aws arguments", () => {
  const settings = { profile: "p", region: "us-east-1", groups: [], groupPrefix: undefined };

  it("lists log groups", () => {
    expect(describeLogGroupsArgs(settings)).toEqual([
      "logs",
      "describe-log-groups",
      "--max-items",
      "500",
      "--query",
      "logGroups[].logGroupName",
      "--profile",
      "p",
      "--region",
      "us-east-1",
      "--output",
      "json",
      "--no-cli-pager",
    ]);
  });

  it("filters events in the period, clamping limits and skipping an empty pattern", () => {
    const now = 10_000_000;
    const args = filterLogEventsArgs(
      { ...settings, region: undefined },
      { logGroup: "/ecs/api", filterPattern: "  ", minutes: 15, limit: 5000 },
      now,
    );
    expect(args).toEqual([
      "logs",
      "filter-log-events",
      "--log-group-name",
      "/ecs/api",
      "--start-time",
      String(now - 15 * 60_000),
      "--max-items",
      "1000",
      "--profile",
      "p",
      "--output",
      "json",
      "--no-cli-pager",
    ]);
    expect(
      filterLogEventsArgs(
        settings,
        { logGroup: "/g", filterPattern: "ERROR", minutes: 0, limit: 10 },
        now,
      ),
    ).toContain("ERROR");
  });
});

describe("parsing", () => {
  it("sorts group names", () => {
    expect(parseLogGroupNames('["/b", "/a", 3]')).toEqual(["/a", "/b"]);
    expect(parseLogGroupNames("")).toEqual([]);
  });

  it("returns events newest first and notices more pages", () => {
    const result = parseFilterLogEvents(
      JSON.stringify({
        events: [
          { eventId: "e1", timestamp: 1, logStreamName: "s1", message: "first\n" },
          { eventId: "e3", timestamp: 3, logStreamName: "s2", message: "third" },
        ],
        NextToken: "abc",
      }),
    );
    expect(result).toEqual({
      events: [
        { id: "e3", timestamp: 3, stream: "s2", message: "third" },
        { id: "e1", timestamp: 1, stream: "s1", message: "first" },
      ],
      truncated: true,
    });
    expect(parseFilterLogEvents("")?.events).toEqual([]);
    expect(parseFilterLogEvents("not json")).toBeUndefined();
    expect(parseLogGroupNames("{}")).toBeUndefined();
  });

  it("explains an expired SSO sign-in", () => {
    expect(
      awsErrorMessage(
        "Error when retrieving token from sso: Token has expired and refresh failed",
        "p",
      ),
    ).toContain("aws sso login --profile p");
    expect(awsErrorMessage("\nAn error occurred (AccessDenied)\nmore", "p")).toBe(
      "An error occurred (AccessDenied)",
    );
  });
});
