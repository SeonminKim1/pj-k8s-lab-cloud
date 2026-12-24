import { describe, expect, it } from 'vitest';
import type { ApiExample } from '../src/types/apiExample.ts';
import { checkErrorResponses, checkExample } from './openapiContract.ts';

/*
 * 대조 규칙(docs/031-api-openapi-snapshot/spec.md "대조 규칙")을 작은 가짜 문서로 확인한다.
 * 스키마 모양은 실제 스냅샷(backend/openapi.json)에서 Pydantic이 만든 것을 줄여 옮겼다.
 */

const error = { $ref: '#/components/schemas/ErrorResponse' };
const json = (schema: unknown) => ({
  content: { 'application/json': { schema } },
});

const document = {
  paths: {
    '/api/v1/items': {
      get: {
        responses: {
          '200': json({ $ref: '#/components/schemas/ItemList' }),
          '401': json(error),
        },
      },
      post: {
        requestBody: json({ $ref: '#/components/schemas/CreateItem' }),
        responses: {
          '201': json({ $ref: '#/components/schemas/Item' }),
          '400': json(error),
        },
      },
    },
    '/api/v1/items/{name}': {
      delete: { responses: { '204': { description: 'Successful Response' } } },
    },
  },
  components: {
    schemas: {
      Status: { type: 'string', enum: ['running', 'stopped'], title: 'S' },
      Item: {
        type: 'object',
        title: 'Item',
        description: '항목',
        required: ['name', 'status', 'reason', 'count', 'day'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 5 },
          status: { $ref: '#/components/schemas/Status', description: '상태' },
          reason: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          count: { type: 'integer', minimum: 0 },
          day: { type: 'string', format: 'date' },
          kind: { type: 'string', const: 'notebook', default: 'notebook' },
        },
      },
      ItemList: {
        type: 'object',
        required: ['items'],
        properties: {
          items: {
            type: 'array',
            items: { $ref: '#/components/schemas/Item' },
          },
        },
      },
      CreateItem: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string', pattern: '^[a-z]+$' } },
      },
      ErrorResponse: {
        type: 'object',
        required: ['code', 'message'],
        properties: { code: { type: 'string' }, message: { type: 'string' } },
      },
    },
  },
};

const item = {
  name: 'abc',
  status: 'running',
  reason: null,
  count: 3,
  day: '2026-02-02',
  kind: 'notebook',
};

const listExample = (body: unknown): ApiExample => ({
  operation: 'GET /api/v1/items',
  direction: 'response',
  status: 200,
  body,
});

const itemExample = (patch: Record<string, unknown>): ApiExample =>
  listExample({ items: [{ ...item, ...patch }] });

function withoutKey(key: keyof typeof item): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...item };
  delete copy[key];
  return copy;
}

describe('checkExample: 통과', () => {
  it('모든 규칙을 지킨 응답·요청·에러·본문 없는 응답', () => {
    expect(checkExample(document, itemExample({}))).toEqual([]);
    expect(
      checkExample(document, itemExample({ reason: 'quota_exceeded' })),
    ).toEqual([]);
    expect(
      checkExample(document, {
        operation: 'POST /api/v1/items',
        direction: 'request',
        body: { name: 'abc' },
      }),
    ).toEqual([]);
    expect(
      checkExample(document, {
        schema: 'ErrorResponse',
        body: { code: 'x', message: 'y' },
      }),
    ).toEqual([]);
    expect(
      checkExample(document, {
        operation: 'DELETE /api/v1/items/{name}',
        direction: 'response',
        status: 204,
      }),
    ).toEqual([]);
  });
});

describe('checkExample: operation·상태 코드·본문 유무', () => {
  it('스냅샷에 없는 경로·메서드', () => {
    expect(
      checkExample(document, {
        ...listExample({}),
        operation: 'GET /api/v1/itemz',
      }),
    ).toEqual(['GET /api/v1/itemz 200 응답: 스냅샷에 operation이 없다']);
    expect(
      checkExample(document, {
        ...listExample({}),
        operation: 'PUT /api/v1/items',
      }),
    ).toEqual(['PUT /api/v1/items 200 응답: 스냅샷에 operation이 없다']);
  });

  it('operation에 없는 상태 코드', () => {
    expect(
      checkExample(document, {
        operation: 'POST /api/v1/items',
        direction: 'response',
        status: 200,
        body: item,
      }),
    ).toEqual(['POST /api/v1/items 200 응답: 스냅샷에 상태 코드 200이 없다']);
  });

  it('본문 없는 응답에 본문, 본문 있는 응답에 본문 없음', () => {
    expect(
      checkExample(document, {
        operation: 'DELETE /api/v1/items/{name}',
        direction: 'response',
        status: 204,
        body: {},
      }),
    ).toEqual(['DELETE /api/v1/items/{name} 204 응답: 스냅샷에는 본문이 없다']);
    expect(
      checkExample(document, {
        operation: 'GET /api/v1/items',
        direction: 'response',
        status: 200,
      }),
    ).toEqual([
      'GET /api/v1/items 200 응답: 스냅샷에는 본문이 있는데 예시에 없다',
    ]);
  });

  it('요청 본문이 없는 operation의 요청 예시', () => {
    expect(
      checkExample(document, {
        operation: 'GET /api/v1/items',
        direction: 'request',
        body: {},
      }),
    ).toEqual(['GET /api/v1/items 요청: 스냅샷에는 본문이 없다']);
  });

  it('없는 스키마 이름', () => {
    expect(checkExample(document, { schema: 'Nope', body: {} })).toEqual([
      'Nope: 스냅샷에 스키마가 없다',
    ]);
  });
});

describe('checkExample: 필드', () => {
  const at = (path: string, rule: string) =>
    `GET /api/v1/items 200 응답 $.items[0]${path}: ${rule}`;

  it('필수 필드가 빠짐', () => {
    expect(
      checkExample(document, listExample({ items: [withoutKey('count')] })),
    ).toEqual([at('', '필수 필드 count가 없다')]);
  });

  it('선택 필드가 빠짐(예시는 모든 필드를 채운다)', () => {
    expect(
      checkExample(document, listExample({ items: [withoutKey('kind')] })),
    ).toEqual([at('', '선택 필드 kind가 없다(예시는 모든 필드를 채운다)')]);
  });

  it('스키마에 없는 필드', () => {
    expect(checkExample(document, itemExample({ size: 'small' }))).toEqual([
      at('', '스키마에 없는 필드 size'),
    ]);
  });

  it('타입', () => {
    expect(checkExample(document, itemExample({ count: '3' }))).toEqual([
      at('.count', 'integer가 아니다'),
    ]);
    expect(checkExample(document, itemExample({ count: 1.5 }))).toEqual([
      at('.count', 'integer가 아니다'),
    ]);
    expect(checkExample(document, listExample({ items: {} }))).toEqual([
      'GET /api/v1/items 200 응답 $.items: array가 아니다',
    ]);
    expect(checkExample(document, listExample([]))).toEqual([
      'GET /api/v1/items 200 응답 $: object가 아니다',
    ]);
  });

  it('enum·const', () => {
    expect(checkExample(document, itemExample({ status: 'paused' }))).toEqual([
      at('.status', '허용 값(running, stopped)이 아니다'),
    ]);
    expect(checkExample(document, itemExample({ kind: 'lab' }))).toEqual([
      at('.kind', '값이 notebook이 아니다'),
    ]);
  });

  it('anyOf는 하나 이상과 맞는다', () => {
    expect(checkExample(document, itemExample({ reason: 3 }))).toEqual([
      at('.reason', 'anyOf 중 맞는 스키마가 없다'),
    ]);
  });

  it('format date·date-time', () => {
    expect(checkExample(document, itemExample({ day: '2026/02/02' }))).toEqual([
      at('.day', 'date 형식이 아니다'),
    ]);
    expect(checkExample(document, itemExample({ day: '2026-02-30' }))).toEqual([
      at('.day', 'date 형식이 아니다'),
    ]);
    const dateTime = {
      ...document,
      components: {
        schemas: {
          ...document.components.schemas,
          Item: {
            ...document.components.schemas.Item,
            properties: {
              ...document.components.schemas.Item.properties,
              day: { type: 'string', format: 'date-time' },
            },
          },
        },
      },
    };
    expect(
      checkExample(dateTime, itemExample({ day: '2026-12-17T09:30:00.000Z' })),
    ).toEqual([]);
    expect(checkExample(dateTime, itemExample({ day: '2026-12-17' }))).toEqual([
      at('.day', 'date-time 형식이 아니다'),
    ]);
  });

  it('minLength·maxLength·minimum·pattern', () => {
    expect(checkExample(document, itemExample({ name: '' }))).toEqual([
      at('.name', '길이가 1보다 짧다'),
    ]);
    expect(checkExample(document, itemExample({ name: 'abcdef' }))).toEqual([
      at('.name', '길이가 5보다 길다'),
    ]);
    expect(checkExample(document, itemExample({ count: -1 }))).toEqual([
      at('.count', '0보다 작다'),
    ]);
    expect(
      checkExample(document, {
        operation: 'POST /api/v1/items',
        direction: 'request',
        body: { name: 'ABC' },
      }),
    ).toEqual(['POST /api/v1/items 요청 $.name: 패턴 ^[a-z]+$와 맞지 않는다']);
  });
});

describe('checkExample: 처음 보는 키워드', () => {
  const withSchema = (schema: unknown) => ({
    ...document,
    components: {
      schemas: { ...document.components.schemas, ErrorResponse: schema },
    },
  });
  const errorExample: ApiExample = {
    schema: 'ErrorResponse',
    body: { code: 'x', message: 'y' },
  };

  it('모르는 키워드·format은 실패한다', () => {
    const base = document.components.schemas.ErrorResponse;
    expect(
      checkExample(
        withSchema({ ...base, additionalProperties: true }),
        errorExample,
      ),
    ).toEqual(['ErrorResponse $: 모르는 키워드 additionalProperties']);
    expect(
      checkExample(
        withSchema({
          ...base,
          properties: {
            ...base.properties,
            code: { type: 'string', format: 'email' },
          },
        }),
        errorExample,
      ),
    ).toEqual(['ErrorResponse $.code: 모르는 format email']);
  });

  it('$ref 옆에는 주석 키워드만 둔다', () => {
    const base = document.components.schemas.Item;
    const doc = {
      ...document,
      components: {
        schemas: {
          ...document.components.schemas,
          Item: {
            ...base,
            properties: {
              ...base.properties,
              status: { $ref: '#/components/schemas/Status', maxLength: 3 },
            },
          },
        },
      },
    };
    expect(checkExample(doc, itemExample({}))).toEqual([
      'GET /api/v1/items 200 응답 $.items[0].status: $ref 옆의 모르는 키워드 maxLength',
    ]);
  });

  it('필드 이름이 키워드와 같아도 키워드로 보지 않는다', () => {
    const doc = withSchema({
      type: 'object',
      required: ['type', 'items'],
      properties: { type: { type: 'string' }, items: { type: 'string' } },
    });
    expect(
      checkExample(doc, {
        schema: 'ErrorResponse',
        body: { type: 'a', items: 'b' },
      }),
    ).toEqual([]);
  });
});

describe('checkErrorResponses', () => {
  it('모든 4xx·5xx가 ErrorResponse를 가리키면 문제없다', () => {
    expect(checkErrorResponses(document)).toEqual([]);
  });

  it('다른 스키마나 본문 없는 에러 응답을 짚는다', () => {
    const doc = {
      ...document,
      paths: {
        ...document.paths,
        '/api/v1/items/{name}': {
          delete: {
            responses: {
              '204': { description: 'ok' },
              '404': json({ $ref: '#/components/schemas/Item' }),
              '500': { description: 'error' },
            },
          },
        },
      },
    };
    expect(checkErrorResponses(doc)).toEqual([
      'DELETE /api/v1/items/{name} 404: ErrorResponse가 아니다',
      'DELETE /api/v1/items/{name} 500: ErrorResponse가 아니다',
    ]);
  });
});

describe('checkExample: 리뷰에서 찾은 경계', () => {
  const withError = (schema: unknown) => ({
    ...document,
    components: {
      schemas: { ...document.components.schemas, ErrorResponse: schema },
    },
  });
  const check = (schema: unknown, body: unknown) =>
    checkExample(withError(schema), { schema: 'ErrorResponse', body });

  it('0000~0099년 날짜도 날짜다(Date.UTC는 0~99를 1900년대로 바꾼다)', () => {
    expect(checkExample(document, itemExample({ day: '0050-01-01' }))).toEqual(
      [],
    );
  });

  it('JS가 컴파일하지 못하는 pattern은 예외 대신 문제로 알린다', () => {
    expect(check({ type: 'string', pattern: '^[a-z]+\\Z' }, 'abc')).toEqual([
      'ErrorResponse $: 지원하지 않는 pattern ^[a-z]+\\Z',
    ]);
  });

  it('properties에 없는 필수 필드도 짚는다', () => {
    expect(
      check({ type: 'object', required: ['id'], properties: {} }, {}),
    ).toEqual(['ErrorResponse $: 필수 필드 id가 없다']);
  });

  it('type 없이 properties만 있어도 객체 규칙을 본다', () => {
    expect(
      check(
        { properties: { a: { type: 'string' } }, required: ['a'] },
        { b: 1 },
      ),
    ).toEqual([
      'ErrorResponse $: 필수 필드 a가 없다',
      'ErrorResponse $: 스키마에 없는 필드 b',
    ]);
  });
});
