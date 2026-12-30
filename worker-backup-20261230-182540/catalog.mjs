
import {
  describeOperation,
  listSites,
  loadSite,
} from "api-anything";

const SECRET_PARAM =
  /^(authorization|cookie|cookies|password|passwd|secret|token|api[_-]?key|headers?)$/i;

const SEARCH_OPERATION =
  /search|find|query|list|works|papers|studies|projects|opportunities|articles/i;

const PROVIDER_CANDIDATES = [
  {
    id: "provider:nih_reporter",
    kind: "provider",
    label: "NIH RePORTER",
    description:
      "Official US NIH database of funded research projects, institutions, investigators and awards.",
    params: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Research topic or keywords",
        },
        affiliation: {
          type: "string",
          description: "Optional university or institution",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    id: "provider:europe_pmc",
    kind: "provider",
    label: "Europe PMC",
    description:
      "Official biomedical literature database with publication, author, affiliation and grant metadata.",
    params: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Biomedical research topic or keywords",
        },
        affiliation: {
          type: "string",
          description: "Optional institution",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    id: "provider:clinical_trials",
    kind: "provider",
    label: "ClinicalTrials.gov",
    description:
      "Official public registry of clinical studies and trial sponsors.",
    params: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Condition, intervention or research topic",
        },
        affiliation: {
          type: "string",
          description: "Optional location or institution",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    id: "provider:crossref",
    kind: "provider",
    label: "Crossref",
    description:
      "Official scholarly metadata registry with publications, authors, funders and affiliations.",
    params: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Publication or research topic",
        },
        affiliation: {
          type: "string",
          description: "Optional researcher affiliation",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    id: "provider:grants_gov",
    kind: "provider",
    label: "Grants.gov",
    description:
      "Official US federal grant opportunity listings and sponsoring agencies.",
    params: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Grant topic or keywords",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
];

function tokens(value) {
  return (
    String(value ?? "")
      .toLowerCase()
      .match(/[a-z0-9][a-z0-9-]{2,}/g) ?? []
  );
}

function publicParams(schema, depth = 0) {
  if (
    !schema ||
    typeof schema !== "object" ||
    depth > 5
  ) {
    return {};
  }

  const result = {};

  for (const [key, value] of Object.entries(schema)) {
    if (SECRET_PARAM.test(key)) continue;

    if (
      key === "properties" &&
      value &&
      typeof value === "object"
    ) {
      result.properties = Object.fromEntries(
        Object.entries(value)
          .filter(([name]) => !SECRET_PARAM.test(name))
          .slice(0, 40)
          .map(([name, property]) => [
            name,
            publicParams(property, depth + 1),
          ])
      );
    } else if (
      key === "items" &&
      value &&
      typeof value === "object"
    ) {
      result.items = publicParams(value, depth + 1);
    } else if (
      [
        "required",
        "enum",
        "type",
        "description",
        "minimum",
        "maximum",
        "minLength",
        "maxLength",
        "additionalProperties",
      ].includes(key)
    ) {
      if (key !== "required" || Array.isArray(value)) {
        result[key] =
          key === "required"
            ? value.filter(
                (name) => !SECRET_PARAM.test(name)
              )
            : value;
      }
    }
  }

  return result;
}

function schemaHasCredentialInput(schema) {
  if (!schema || typeof schema !== "object") {
    return false;
  }

  const properties = schema.properties;

  if (properties && typeof properties === "object") {
    for (const [name, property] of Object.entries(
      properties
    )) {
      if (
        SECRET_PARAM.test(name) ||
        schemaHasCredentialInput(property)
      ) {
        return true;
      }
    }
  }

  if (
    schema.items &&
    schemaHasCredentialInput(schema.items)
  ) {
    return true;
  }

  return false;
}

function safeArguments(value, depth = 0) {
  if (depth > 8) return false;

  if (Array.isArray(value)) {
    return (
      value.length <= 100 &&
      value.every((item) =>
        safeArguments(item, depth + 1)
      )
    );
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value);

    return (
      entries.length <= 100 &&
      entries.every(
        ([key, item]) =>
          !SECRET_PARAM.test(key) &&
          safeArguments(item, depth + 1)
      )
    );
  }

  return (
    value === null ||
    ["string", "number", "boolean"].includes(typeof value)
  );
}

function matchesType(value, type) {
  if (type === "string") {
    return typeof value === "string";
  }

  if (type === "integer") {
    return Number.isInteger(value);
  }

  if (type === "number") {
    return (
      typeof value === "number" &&
      Number.isFinite(value)
    );
  }

  if (type === "boolean") {
    return typeof value === "boolean";
  }

  if (type === "array") {
    return Array.isArray(value);
  }

  if (type === "object") {
    return Boolean(
      value &&
        typeof value === "object" &&
        !Array.isArray(value)
    );
  }

  return true;
}

export function validateOperationArguments(
  schema,
  value,
  path = "arguments"
) {
  if (
    !schema ||
    schema.type !== "object" ||
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return `${path} must be a JSON object`;
  }

  if (!safeArguments(value)) {
    return `${path} contains unsafe or unsupported values`;
  }

  const properties = schema.properties ?? {};

  const required = Array.isArray(schema.required)
    ? schema.required
    : [];

  for (const name of required) {
    if (!(name in value)) {
      return `${path}.${name} is required`;
    }
  }

  for (const [name, item] of Object.entries(value)) {
    if (SECRET_PARAM.test(name)) {
      return `${path}.${name} is not permitted`;
    }

    const property = properties[name];

    if (!property) {
      if (schema.additionalProperties === false) {
        return `${path}.${name} is not supported`;
      }

      continue;
    }

    if (!matchesType(item, property.type)) {
      return `${path}.${name} must be ${property.type}`;
    }

    if (
      typeof item === "string" &&
      property.maxLength &&
      item.length > property.maxLength
    ) {
      return `${path}.${name} is too long`;
    }

    if (
      typeof item === "number" &&
      (
        (
          property.minimum !== undefined &&
          item < property.minimum
        ) ||
        (
          property.maximum !== undefined &&
          item > property.maximum
        )
      )
    ) {
      return `${path}.${name} is outside the supported range`;
    }

    if (
      Array.isArray(property.enum) &&
      !property.enum.includes(item)
    ) {
      return `${path}.${name} is not an allowed value`;
    }

    if (property.type === "object") {
      const nestedError = validateOperationArguments(
        property,
        item,
        `${path}.${name}`
      );

      if (nestedError) {
        return nestedError;
      }
    }

    if (
      property.type === "array" &&
      property.items &&
      item.some(
        (entry) =>
          !matchesType(entry, property.items.type)
      )
    ) {
      return `${path}.${name} contains an invalid item`;
    }
  }

  return null;
}

function operationText(operation) {
  return `${operation.label} ${operation.description} ${operation.id} ${JSON.stringify(
    operation.params
  )}`;
}

function rankOperation(operation, searchText) {
  const queryTokens = new Set(tokens(searchText));

  const textTokens = new Set(
    tokens(operationText(operation))
  );

  let score =
    [...queryTokens].filter((token) =>
      textTokens.has(token)
    ).length * 3;

  if (SEARCH_OPERATION.test(operation.id)) {
    score += 1;
  }

  if (
    /\b(research|university|academic|study|clinical|grant|publication|journal|scholar|health)\b/i.test(
      operationText(operation)
    )
  ) {
    score += 3;
  }

  return score;
}

export function createApiCatalog({
  sites = listSites(),
  loader = loadSite,
  describer = describeOperation,
} = {}) {
  const operations = [];

  for (const siteName of sites) {
    const resolved = loader(siteName);

    // Only allow bundled API Anything integrations.
    if (!resolved || resolved.source !== "bundled") {
      continue;
    }

    const site = resolved.site;

    if (!site) continue;

    // Never allow operations requiring login cookies.
    if (site.loginCookies?.length) {
      continue;
    }

    for (const operation of site.operations ?? []) {
      // Preserve Tier 1 and authentication restrictions.
      if (
        operation.learnedLoggedIn ||
        (operation.minTier ?? 1) > 1
      ) {
        continue;
      }

      const described = describer(
        site,
        operation.name
      );

      // Only allow read-only operations with safe schemas.
      if (
        !described ||
        !described.readOnly ||
        described.params?.type !== "object" ||
        schemaHasCredentialInput(described.params)
      ) {
        continue;
      }

      const params = publicParams(described.params);

      const id = `api:${site.name}.${operation.name}`;

      operations.push({
        id,
        kind: "api",
        site: site.name,
        operation: operation.name,

        label: `${site.displayName ?? site.name} · ${operation.name}`,

        description:
          described.description ??
          site.description ??
          "",

        params,
        readOnly: true,
        minTier: operation.minTier ?? 1,
      });
    }
  }

  const byId = new Map(
    operations.map((operation) => [
      operation.id,
      operation,
    ])
  );

  return {
    size: operations.length,

    shortlist(query, categories = [], limit = 18) {
      const context = [
        query,

        ...categories.flatMap(
          ({ name, description, keywords }) => [
            name,
            description,

            ...(Array.isArray(keywords)
              ? keywords
              : []),
          ]
        ),
      ].join(" ");

      const ranked = operations
        .map((operation) => ({
          operation,
          score: rankOperation(operation, context),
        }))
        .sort(
          (left, right) =>
            right.score - left.score ||
            left.operation.id.localeCompare(
              right.operation.id
            )
        );

      const relevant = ranked
        .filter(({ score }) => score > 0)
        .slice(0, limit)
        .map(({ operation }) => operation);

      // FIX:
      // Return actual operation objects instead of
      // ranked wrapper objects containing operation and score.
      const fallback = ranked
        .filter(({ operation }) =>
          SEARCH_OPERATION.test(operation.id)
        )
        .slice(0, Math.min(5, limit))
        .map(({ operation }) => operation);

      // Merge valid operations and remove duplicates.
      const combined = new Map(
        [...fallback, ...relevant]
          .filter(
            (operation) =>
              operation &&
              typeof operation.id === "string" &&
              operation.id.length > 0
          )
          .map((operation) => [
            operation.id,
            operation,
          ])
      );

      return [...combined.values()].slice(0, limit);
    },

    get(id) {
      return byId.get(id);
    },
  };
}

export function researchCandidates(
  query,
  categories,
  catalog
) {
  const rankedProviders = PROVIDER_CANDIDATES
    .map((provider) => ({
      provider,

      score: rankOperation(
        provider,
        `${query} ${categories
          .map(
            (category) =>
              `${category.name} ${category.description} ${(category.keywords ?? []).join(" ")}`
          )
          .join(" ")}`
      ),
    }))
    .sort(
      (left, right) => right.score - left.score
    );

  const providerLimit =
    /\b(grant|funding|award|scholarship)\b/i.test(
      `${query} ${categories
        .map((category) => category.name)
        .join(" ")}`
    )
      ? 5
      : 4;

  const providers = rankedProviders
    .slice(0, providerLimit)
    .map(({ provider }) => provider);

  const apiOperations = catalog
    .shortlist(query, categories)
    .filter(
      (operation) =>
        operation &&
        typeof operation.id === "string" &&
        operation.kind === "api" &&
        operation.readOnly === true &&
        operation.minTier <= 1
    );

  return [
    ...providers,
    ...apiOperations,
  ];
}

export function validatePlannedOperation(
  candidate,
  args,
  catalog
) {
  // Reject missing or malformed candidates.
  if (
    !candidate ||
    typeof candidate.id !== "string" ||
    !candidate.id.trim()
  ) {
    return "Invalid research operation";
  }

  if (candidate.kind === "provider") {
    const provider = PROVIDER_CANDIDATES.find(
      (item) => item.id === candidate.id
    );

    if (!provider) {
      return "Unsupported research provider";
    }

    return validateOperationArguments(
      provider.params,
      args
    );
  }

  if (candidate.kind !== "api") {
    return "Unsupported research operation type";
  }

  const operation = catalog.get(candidate.id);

  if (
    !operation ||
    !operation.readOnly ||
    operation.minTier > 1
  ) {
    return "Unsupported API Anything read operation";
  }

  return validateOperationArguments(
    operation.params,
    args
  );
}

export function getProviderName(id) {
  return (
    PROVIDER_CANDIDATES.find(
      (provider) => provider.id === id
    )?.label ?? ""
  );
}
