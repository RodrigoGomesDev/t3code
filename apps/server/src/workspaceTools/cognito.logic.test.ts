import { describe, expect, it } from "vite-plus/test";

import {
  cognitoFilterFor,
  cognitoPoolsOf,
  listUsersBody,
  parseCognitoUsers,
  parseExportedCredentials,
  parseGroupNames,
  parseUserPoolsPage,
  pickPools,
} from "./cognito.logic.ts";

describe("cognitoFilterFor", () => {
  it("matches a full email exactly, a sub by sub, and anything else by email prefix", () => {
    expect(cognitoFilterFor(" Ana@Example.com ")).toBe('email = "ana@example.com"');
    expect(cognitoFilterFor("0e9b6a6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b")).toBe(
      'sub = "0e9b6a6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b"',
    );
    expect(cognitoFilterFor("wendell")).toBe('email ^= "wendell"');
  });

  it("refuses what could break out of the filter", () => {
    expect(cognitoFilterFor("")).toBeUndefined();
    expect(cognitoFilterFor('a" or "b')).toBeUndefined();
    expect(cognitoFilterFor("a\\b")).toBeUndefined();
  });
});

describe("credentials", () => {
  it("reads export-credentials output and refuses anything else", () => {
    expect(
      parseExportedCredentials(
        JSON.stringify({ Version: 1, AccessKeyId: "AK", SecretAccessKey: "SK", SessionToken: "T" }),
      ),
    ).toEqual({ accessKeyId: "AK", secretAccessKey: "SK", sessionToken: "T" });
    expect(parseExportedCredentials(JSON.stringify({ AccessKeyId: "AK" }))).toBeUndefined();
    expect(parseExportedCredentials("oops")).toBeUndefined();
  });
});

describe("pools", () => {
  const pools = [
    { id: "us-east-1_A", name: "Admin - Production" },
    { id: "us-east-1_B", name: "Students - Production" },
  ];

  it("reads AWS_COGNITO_POOLS and picks pools by id or name", () => {
    expect(cognitoPoolsOf({ AWS_COGNITO_POOLS: "us-east-1_A, Students - Production" })).toEqual([
      "us-east-1_A",
      "Students - Production",
    ]);
    expect(pickPools(pools, ["us-east-1_A", "Students - Production"])).toEqual(pools);
    expect(pickPools(pools, ["us-east-1_B"])).toEqual([pools[1]]);
    expect(pickPools(pools, [])).toEqual(pools);
  });

  it("parses a ListUserPools page, dropping odd ids", () => {
    expect(
      parseUserPoolsPage({
        UserPools: [
          { Id: "us-east-1_B", Name: "Students" },
          { Id: "bad id", Name: "Broken" },
        ],
        NextToken: "next",
      }),
    ).toEqual({ pools: [{ id: "us-east-1_B", name: "Students" }], nextToken: "next" });
    expect(parseUserPoolsPage({ UserPools: [] })).toEqual({ pools: [], nextToken: undefined });
    expect(parseUserPoolsPage("nope")).toBeUndefined();
  });
});

describe("users", () => {
  it("asks for a few users per pool", () => {
    expect(listUsersBody("us-east-1_A", 'email = "a@b.co"')).toEqual({
      UserPoolId: "us-east-1_A",
      Filter: 'email = "a@b.co"',
      Limit: 10,
    });
  });

  it("parses users, their attributes and epoch-second times", () => {
    expect(
      parseCognitoUsers({
        Users: [
          {
            Username: "abc",
            UserStatus: "FORCE_CHANGE_PASSWORD",
            Enabled: false,
            UserCreateDate: 1767355200.5,
            UserLastModifiedDate: "2026-01-02T10:00:00-03:00",
            Attributes: [
              { Name: "email", Value: "a@b.co" },
              { Name: "email_verified", Value: "true" },
              { Name: "sub", Value: "abc" },
            ],
          },
        ],
      }),
    ).toEqual([
      {
        username: "abc",
        status: "FORCE_CHANGE_PASSWORD",
        enabled: false,
        email: "a@b.co",
        emailVerified: true,
        name: null,
        sub: "abc",
        created: "2026-01-02T12:00:00.500Z",
        modified: "2026-01-02T10:00:00-03:00",
      },
    ]);
    expect(parseGroupNames({ Groups: [{ GroupName: "b" }, { GroupName: "a" }] })).toEqual([
      "a",
      "b",
    ]);
    expect(parseGroupNames(undefined)).toEqual([]);
  });
});
