import { describe, expect, it } from "vitest";
import { createApiCatalog, validateOperationArguments } from "./catalog.mjs";

function operation(name, { tier = 1, loggedIn = false, readOnly = true } = {}) {
  return {
    name,
    minTier: tier,
    learnedLoggedIn: loggedIn,
    description: `${name} research search`,
    readOnly,
    params: {
      type: "object",
      properties: {
        query: { type: "string", description: "Research topic", maxLength: 200 },
        limit: { type: "integer", minimum: 1, maximum: 25 },
      },
      required: ["query"],
      additionalProperties: false,
    },
  };
}

describe("API Anything dynamic read catalog", () => {
  it("exposes only installed bundled, public, read-only tier-one operations", () => {
    const catalog = createApiCatalog({
      sites: ["papers", "login", "write", "deep", "credential", "registry"],
      loader: (name) => {
        if (name === "registry") return { source: "registry", site: { name, operations: [operation("search")] } };
        const blocked = name === "login";
        const op = name === "write" ? operation("search", { readOnly: false })
          : name === "deep" ? operation("search", { tier: 2 })
            : operation("search");
        if (name === "credential") {
          op.params.properties.token = { type: "string" };
          op.params.required.push("token");
        }
        return {
          source: "bundled",
          site: { name, displayName: "Public research", description: "Research articles", loginCookies: blocked ? ["session"] : [], operations: [op] },
        };
      },
      describer: (site, name) => ({
        site: site.name, op: name, description: "Search public research", readOnly: site.name !== "write",
        params: site.operations[0].params,
      }),
    });

    expect(catalog.size).toBe(1);
    expect(catalog.get("api:papers.search")).toMatchObject({ readOnly: true, minTier: 1 });
    expect(catalog.shortlist("university research")).toContainEqual(expect.objectContaining({ id: "api:papers.search" }));
  });

  it("validates actual operation JSON schemas and rejects credential and extra arguments", () => {
    const schema = {
      type: "object",
      properties: { query: { type: "string", maxLength: 5 }, limit: { type: "integer", minimum: 1, maximum: 25 } },
      required: ["query"],
      additionalProperties: false,
    };

    expect(validateOperationArguments(schema, { query: "cloud", limit: 5 })).toBeNull();
    expect(validateOperationArguments(schema, { query: "too-long" })).toContain("too long");
    expect(validateOperationArguments(schema, { query: "cloud", token: "secret" })).toContain("unsafe");
    expect(validateOperationArguments(schema, { query: "cloud", other: true })).toContain("not supported");
  });
});
