/**
 * Single source of truth for the v1 REST surface.
 *
 * Every endpoint registers its Zod request/response schemas + agent-facing
 * metadata (description, use-when, do-not-use-for, pitfalls, example) +
 * OpenAPI `x-*` extensions (`x-action-risk`, `x-idempotent`, `x-reversible`,
 * `x-dry-run-supported`).
 *
 * Three artefacts are derived from this registry:
 *   1. The OpenAPI 3.1 spec at /api/v1/openapi.json (this file).
 *   2. The MCP tool list (future — Phase 5).
 *   3. Runtime validators (Zod itself, used by handlers).
 *
 */

import { z, type ZodTypeAny } from 'zod'
import type { ApiKeyScope } from '@/lib/auth/api-keys'
import { API_V1_VERSION } from './version'

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export type ActionRisk = 'low' | 'medium' | 'high'

export interface EndpointDefinition {
  /** HTTP method + path pattern, e.g. 'GET /api/v1/companies'. */
  operation: string
  method: HttpMethod
  path: string

  /** One-sentence summary; first sentence of the OpenAPI description. */
  summary: string

  /** Longer prose for the docs and the registered MCP tool description. */
  description: string

  /** Positive trigger — when should an agent reach for this endpoint? */
  useWhen: string

  /** Negative trigger — what looks similar but isn't this. */
  doNotUseFor: string

  /** Common pitfalls. Bullet-list style; agents see this in tool docs. */
  pitfalls: string[]

  /** One worked example (used by the contract-test suite). */
  example: {
    request?: Record<string, unknown>
    response: Record<string, unknown>
  }

  /** Required scope; null for public endpoints. */
  scope: ApiKeyScope | null

  /** Action risk — informs whether the agent should confirm before calling. */
  risk: ActionRisk

  /** True for GET requests and well-known idempotent writes. */
  idempotent: boolean

  /** True for writes that can be undone by a single subsequent call (e.g. credit invoice). */
  reversible: boolean

  /** True for write endpoints that accept ?dry_run=true. */
  dryRunSupported: boolean

  /** Optional Zod schemas. */
  request?: {
    requireIdempotencyKey?: boolean
    /** Path params (companyId, id, ...). */
    params?: ZodTypeAny
    /** Query params. */
    query?: ZodTypeAny
    /** Request body. */
    body?: ZodTypeAny
    /**
     * Body content-type. Defaults to 'application/json' when omitted.
     * Set to 'multipart/form-data' for upload endpoints (Phase 4 PR-3:
     * documents). The OpenAPI generator emits the appropriate schema
     * (`{ type: 'string', format: 'binary' }` for the file part) so
     * code generators produce correct multipart clients.
     */
    contentType?: 'application/json' | 'multipart/form-data'
  }
  response: {
    status?: 200 | 201 | 202 | 204
    /** Legacy creation routes return their preview with 201 and a synthetic ID. */
    createdPreview?: ZodTypeAny
    /** Successful response body. */
    success: ZodTypeAny
    /** Stable error codes this endpoint can emit (cross-referenced with the docs). */
    errorCodes?: string[]
    /**
     * Override the default 'application/json' content type for non-JSON
     * responses (e.g. binary downloads). When set to 'application/pdf', the
     * OpenAPI generator emits a `{ type: 'string', format: 'binary' }` schema
     * instead of deriving from `success`. The `success` schema is still
     * required (use `z.unknown()` as a marker) so existing registry consumers
     * don't need to handle a missing field.
     */
    contentType?: string
  }
}

const ENDPOINTS = new Map<string, EndpointDefinition>()
const requiredKeys = new Set<string>()

/** Record the wrapper's actual option at module load without duplicating
 * the policy in each endpoint's documentation object. */
export function requireKeyInSpec(operation: string) {
  requiredKeys.add(operation)
}

/**
 * Register an endpoint. Called from the route file at module load time:
 *
 *   registerEndpoint({
 *     operation: 'companies.list',
 *     method: 'GET',
 *     path: '/api/v1/companies',
 *     ...
 *   })
 *
 * The wrapper does not depend on registration — scope resolution lives in
 * `lib/auth/scopes.ts` so a missing register() call only affects docs, not
 * runtime auth. CI test asserts every wrapped route appears in the registry.
 */
export function registerEndpoint(def: EndpointDefinition): void {
  const key = `${def.method} ${def.path}`
  if (ENDPOINTS.has(key)) {
    // Duplicate registration is a bug — log loudly. Throwing during a route
    // module's top-level eval would break unrelated routes; warn instead.
    // eslint-disable-next-line no-console
    console.warn(`[api/v1/registry] duplicate endpoint registration: ${key}`)
  }
  ENDPOINTS.set(key, def)
}

export function listEndpoints(): EndpointDefinition[] {
  return Array.from(ENDPOINTS.values())
}

export function getEndpoint(method: HttpMethod, path: string): EndpointDefinition | undefined {
  return ENDPOINTS.get(`${method} ${path}`)
}

// ──────────────────────────────────────────────────────────────────
// HTTP wire schemas. Use Zod's native converter to keep nullable fields,
// enum values and list shapes intact. Input semantics allow additional
// fields (e.g. optional expansions) while still enforcing required keys.
function jsonSchema(schema: ZodTypeAny) {
  const result = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })
  delete result.$schema
  return result
}

function queryParameters(schema?: ZodTypeAny) {
  if (!schema) return []
  const query = jsonSchema(schema)
  const required = new Set(query.required ?? [])
  return Object.entries(query.properties ?? {}).map(([name, field]) => ({
    name, in: 'query', required: required.has(name), schema: field,
  }))
}

const metadata = z.object({
  request_id: z.string(),
  api_version: z.string(),
  next_cursor: z.string().optional(),
  audit: z.object({
    voucher_number: z.string().optional(), voucher_url: z.string().optional(),
    audit_trail_url: z.string().optional(), immutable_at: z.string().optional(),
  }).optional(),
  partial_expansions: z.array(z.string()).optional(),
})

const errorSchema = jsonSchema(z.object({
  error: z.object({
    code: z.string(), message: z.string(), message_en: z.string().optional(),
    request_id: z.string().optional(), recovery_hint: z.string().optional(),
    docs_url: z.string().optional(), details: z.unknown().optional(),
    valid_alternatives: z.record(z.string(), z.unknown()).optional(),
  }),
}))

const preview = z.object({ dry_run: z.literal(true), preview: z.unknown() })

function successSchema(def: EndpointDefinition) {
  const data = def.response.createdPreview
    ? z.union([def.response.success, def.response.createdPreview])
    : def.dryRunSupported && (def.response.status ?? 200) === 200
    ? z.union([def.response.success, preview])
    : def.response.success
  return jsonSchema(z.object({ data, meta: metadata }))
}

// OpenAPI 3.1 spec generation
// ──────────────────────────────────────────────────────────────────

interface OpenApiSpec {
  openapi: '3.1.0'
  info: { title: string; version: string; description: string }
  servers: Array<{ url: string }>
  components: { securitySchemes: Record<string, unknown>; responses: Record<string, unknown> }
  security: Array<Record<string, unknown[]>>
  paths: Record<string, Record<string, unknown>>
}

const SCHEME_NAME = 'ApiKey'

export function generateOpenApiSpec(serverUrl: string): OpenApiSpec {
  const paths: OpenApiSpec['paths'] = {}

  for (const def of ENDPOINTS.values()) {
    // OpenAPI path syntax: {param} instead of :param.
    const openApiPath = def.path.replace(/:([^/]+)/g, '{$1}')

    // Binary responses (e.g. application/pdf) declare a `format: binary`
    // schema rather than deriving from the Zod success type.
    const successContent = def.response.contentType && def.response.contentType !== 'application/json'
      ? { [def.response.contentType]: { schema: { type: 'string', format: 'binary' } } }
      : { 'application/json': { schema: successSchema(def) } }

    const status = def.response.status ?? 200
    const separatePreview = def.dryRunSupported && status !== 200 && !def.response.createdPreview
    const operationDef: Record<string, unknown> = {
      operationId: def.operation,
      ...(def.scope === null ? { security: [] } : {}),
      parameters: [
        ...[...openApiPath.matchAll(/\{([^}]+)\}/g)].map(([, name]) => ({
          name, in: 'path', required: true, schema: { type: 'string' },
        })),
        ...queryParameters(def.request?.query),
        ...(def.dryRunSupported ? [{
          name: 'dry_run', in: 'query', required: false, schema: { type: 'boolean' },
          description: 'Validate and preview the operation without committing it.',
        }] : []),
        ...(def.request?.requireIdempotencyKey || requiredKeys.has(def.operation) ? [{
          name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' },
        }] : []),
      ],
      summary: def.summary,
      description: [
        def.description,
        '',
        `**Use when:** ${def.useWhen}`,
        `**Do not use for:** ${def.doNotUseFor}`,
        ...(def.pitfalls.length > 0 ? ['', '**Pitfalls:**', ...def.pitfalls.map((p) => `- ${p}`)] : []),
      ].join('\n'),
      'x-action-risk': def.risk,
      'x-idempotent': def.idempotent,
      'x-reversible': def.reversible,
      'x-dry-run-supported': def.dryRunSupported,
      ...(def.scope ? { 'x-required-scope': def.scope } : {}),
      responses: {
        [status]: status === 204 ? { description: 'No Content' } : {
          description: status === 202 ? 'Accepted' : status === 201 ? 'Created' : 'Success',
          content: successContent,
        },
        ...(separatePreview ? {
          200: {
            description: 'Dry-run preview',
            content: { 'application/json': { schema: jsonSchema(z.object({ data: preview, meta: metadata })) } },
          },
        } : {}),
        '400': { description: 'Validation error', $ref: '#/components/responses/Error' },
        '401': { description: 'Unauthorized', $ref: '#/components/responses/Error' },
        ...(['employees.create', 'salary-runs.create', 'salary-runs.calculate'].includes(def.operation) ? {
          402: { description: 'Plan limit reached', $ref: '#/components/responses/Error' },
        } : {}),
        '403': { description: 'Insufficient scope', $ref: '#/components/responses/Error' },
        '404': { description: 'Not found', $ref: '#/components/responses/Error' },
        '409': { description: 'Conflict', $ref: '#/components/responses/Error' },
        '422': { description: 'Unprocessable entity', $ref: '#/components/responses/Error' },
        '503': { description: 'Service unavailable', $ref: '#/components/responses/Error' },
        '429': { description: 'Rate limited', $ref: '#/components/responses/Error' },
        '500': { description: 'Internal error', $ref: '#/components/responses/Error' },
      },
    }

    if (def.request?.body) {
      operationDef.requestBody = {
        required: !def.request.body.isOptional(),
        content: { [def.request.contentType ?? 'application/json']: { schema: jsonSchema(def.request.body) } },
      }
    }

    if (!paths[openApiPath]) paths[openApiPath] = {}
    paths[openApiPath][def.method.toLowerCase()] = operationDef
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Nordklart API',
      version: API_V1_VERSION,
      description:
        'Public REST API for Nordklart — Swedish double-entry bookkeeping. ' +
        'Use `?dry_run=true` only for writes with x-dry-run-supported. Authenticated requests require ' +
        '`Authorization: Bearer nordklart_sk_...`. See /docs/api for the cookbook.',
    },
    servers: [{ url: serverUrl }],
    components: {
      responses: {
        Error: { description: 'API error', content: { 'application/json': { schema: errorSchema } } },
      },
      securitySchemes: {
        [SCHEME_NAME]: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'nordklart_sk_<live|test>_<random>',
        },
      },
    },
    security: [{ [SCHEME_NAME]: [] }],
    paths,
  }
}

/**
 * Test-only escape hatch. Clears the registry — used in unit tests so a test
 * that registers a fake endpoint doesn't leak into the next test.
 */
export function _resetRegistryForTests(): void {
  ENDPOINTS.clear()
  requiredKeys.clear()
}
