/*
 * 콘솔의 API 예시를 백엔드 OpenAPI 스냅샷(`backend/openapi.json`)과 대조하는 검사기.
 * 규칙은 docs/031-api-openapi-snapshot/spec.md "대조 규칙"을 그대로 옮겼다. 스키마보다 엄격하다:
 * 스키마에 없는 필드와 빠진 선택 필드도 실패이고, 모르는 키워드·format을 만나면 지나치지 않고 실패한다.
 */

import type { ApiExample } from '../src/types/apiExample.ts';

/** 스키마 노드 하나와 그 자리의 값. `path`는 실패 메시지의 JSON 경로(`$.items[0].name`). */
type Target = { schema: unknown; value: unknown; path: string };

type Node = Record<string, unknown>;

/** 검증하는 키워드. 여기 없는 키워드는 실패한다(백엔드가 새 제약을 더했는데 모르고 지나가지 않게). */
const VALIDATION_KEYWORDS = new Set([
  '$ref',
  'anyOf',
  'type',
  'enum',
  'const',
  'properties',
  'required',
  'items',
  'format',
  'minimum',
  'minLength',
  'maxLength',
  'pattern',
]);
/** 값에 영향이 없는 주석 키워드. */
const ANNOTATION_KEYWORDS = new Set([
  'title',
  'description',
  'default',
  'examples',
  'example',
]);

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME =
  /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function child(value: unknown, key: string): unknown {
  return isNode(value) ? value[key] : undefined;
}

/** 응답·요청 객체의 JSON 본문 스키마. 본문이 없으면 undefined. */
function jsonSchema(holder: unknown): unknown {
  return child(child(child(holder, 'content'), 'application/json'), 'schema');
}

function isRealDate(text: string): boolean {
  const match = DATE.exec(text);
  if (match === null) return false;
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  // Date.UTC는 0~99년을 1900년대로 바꾸므로 setUTCFullYear로 연도를 그대로 넣는다.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** 백엔드(Python) 정규식을 JS로 컴파일한다. `\Z`처럼 JS에 없는 문법이면 null. */
function compilePattern(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'u');
  } catch {
    return null;
  }
}

/** JSON 타입 판정. `integer`는 `Number.isInteger`라 파싱 뒤의 `1.0`과 `1`은 구분하지 못한다. */
function hasType(value: unknown, type: unknown): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'integer':
      return Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isNode(value);
    default:
      return false;
  }
}

class Checker {
  readonly problems: string[] = [];
  private readonly document: unknown;
  private readonly label: string;

  constructor(document: unknown, label: string) {
    this.document = document;
    this.label = label;
  }

  private report(path: string, rule: string): void {
    this.problems.push(`${this.label} ${path}: ${rule}`);
  }

  /** 스키마 노드 하나와 값을 대조한다. */
  check({ schema, value, path }: Target): void {
    if (!isNode(schema)) {
      this.report(path, '스키마가 객체가 아니다');
      return;
    }
    if ('$ref' in schema) {
      this.checkRef({ schema, value, path });
      return;
    }
    for (const key of Object.keys(schema)) {
      if (!VALIDATION_KEYWORDS.has(key) && !ANNOTATION_KEYWORDS.has(key)) {
        this.report(path, `모르는 키워드 ${key}`);
      }
    }
    if (Array.isArray(schema.anyOf)) {
      const matched = schema.anyOf.some((option) => {
        const trial = new Checker(this.document, this.label);
        trial.check({ schema: option, value, path });
        return trial.problems.length === 0;
      });
      if (!matched) this.report(path, 'anyOf 중 맞는 스키마가 없다');
    }
    if (schema.type !== undefined && !hasType(value, schema.type)) {
      this.report(path, `${String(schema.type)}가 아니다`);
      return;
    }
    if ('const' in schema && value !== schema.const) {
      this.report(path, `값이 ${String(schema.const)}이 아니다`);
    }
    if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
      this.report(path, `허용 값(${schema.enum.join(', ')})이 아니다`);
    }
    if (typeof value === 'string') this.checkString({ schema, value, path });
    if (
      typeof value === 'number' &&
      typeof schema.minimum === 'number' &&
      value < schema.minimum
    ) {
      this.report(path, `${schema.minimum}보다 작다`);
    }
    if (Array.isArray(value) && 'items' in schema) {
      value.forEach((item, index) =>
        this.check({
          schema: schema.items,
          value: item,
          path: `${path}[${index}]`,
        }),
      );
    }
    // type 없이 properties·required만 있어도 객체 규칙을 본다.
    if (
      isNode(value) &&
      (schema.type === 'object' ||
        'properties' in schema ||
        'required' in schema)
    ) {
      this.checkObject({ schema, value, path });
    }
  }

  private checkRef({ schema, value, path }: Target & { schema: Node }): void {
    for (const key of Object.keys(schema)) {
      if (key !== '$ref' && !ANNOTATION_KEYWORDS.has(key)) {
        this.report(path, `$ref 옆의 모르는 키워드 ${key}`);
      }
    }
    const ref = String(schema.$ref);
    const prefix = '#/components/schemas/';
    const target = ref.startsWith(prefix)
      ? child(
          child(child(this.document, 'components'), 'schemas'),
          ref.slice(prefix.length),
        )
      : undefined;
    if (target === undefined) {
      this.report(path, `$ref ${ref}를 찾을 수 없다`);
      return;
    }
    this.check({ schema: target, value, path });
  }

  private checkString({
    schema,
    value,
    path,
  }: Target & { schema: Node; value: string }): void {
    // Python의 len과 같게 코드 포인트로 센다.
    const length = [...value].length;
    if (typeof schema.minLength === 'number' && length < schema.minLength) {
      this.report(path, `길이가 ${schema.minLength}보다 짧다`);
    }
    if (typeof schema.maxLength === 'number' && length > schema.maxLength) {
      this.report(path, `길이가 ${schema.maxLength}보다 길다`);
    }
    if (typeof schema.pattern === 'string') {
      const pattern = compilePattern(schema.pattern);
      if (pattern === null) {
        this.report(path, `지원하지 않는 pattern ${schema.pattern}`);
      } else if (!pattern.test(value)) {
        this.report(path, `패턴 ${schema.pattern}와 맞지 않는다`);
      }
    }
    if (schema.format === undefined) return;
    if (schema.format === 'date') {
      if (!isRealDate(value)) this.report(path, 'date 형식이 아니다');
    } else if (schema.format === 'date-time') {
      const match = DATE_TIME.exec(value);
      if (match === null || !isRealDate(match[1])) {
        this.report(path, 'date-time 형식이 아니다');
      }
    } else {
      this.report(path, `모르는 format ${String(schema.format)}`);
    }
  }

  /** 필수·선택 필드가 모두 있고 스키마에 없는 필드가 없는지 본 뒤 필드마다 내려간다. */
  private checkObject({
    schema,
    value,
    path,
  }: Target & { schema: Node; value: Node }): void {
    const properties = isNode(schema.properties) ? schema.properties : {};
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const name of required) {
      if (
        typeof name === 'string' &&
        !(name in properties) &&
        !(name in value)
      ) {
        this.report(path, `필수 필드 ${name}가 없다`);
      }
    }
    for (const name of Object.keys(properties)) {
      if (name in value) continue;
      this.report(
        path,
        required.includes(name)
          ? `필수 필드 ${name}가 없다`
          : `선택 필드 ${name}가 없다(예시는 모든 필드를 채운다)`,
      );
    }
    for (const name of Object.keys(value)) {
      if (!(name in properties))
        this.report(path, `스키마에 없는 필드 ${name}`);
    }
    for (const [name, propertySchema] of Object.entries(properties)) {
      if (name in value)
        this.check({
          schema: propertySchema,
          value: value[name],
          path: `${path}.${name}`,
        });
    }
  }
}

/** 예시를 가리키는 이름(실패 메시지와 테스트 이름). */
export function exampleLabel(example: ApiExample): string {
  if ('schema' in example) return example.schema;
  return example.direction === 'request'
    ? `${example.operation} 요청`
    : `${example.operation} ${example.status} 응답`;
}

/** 예시 하나를 스냅샷과 대조해 어긴 규칙을 돌려준다. 문제없으면 빈 배열. */
export function checkExample(document: unknown, example: ApiExample): string[] {
  const label = exampleLabel(example);
  const checker = new Checker(document, label);
  if ('schema' in example) {
    const schema = child(
      child(child(document, 'components'), 'schemas'),
      example.schema,
    );
    if (schema === undefined) return [`${label}: 스냅샷에 스키마가 없다`];
    checker.check({ schema, value: example.body, path: '$' });
    return checker.problems;
  }

  const [method = '', path = ''] = example.operation.split(' ');
  const operation = child(
    child(child(document, 'paths'), path),
    method.toLowerCase(),
  );
  if (!isNode(operation)) return [`${label}: 스냅샷에 operation이 없다`];

  let schema: unknown;
  if (example.direction === 'request') {
    schema = jsonSchema(operation.requestBody);
  } else {
    const response = child(operation.responses, String(example.status));
    if (response === undefined) {
      return [`${label}: 스냅샷에 상태 코드 ${example.status}이 없다`];
    }
    schema = jsonSchema(response);
  }
  const hasBody = example.body !== undefined;
  if (schema === undefined) {
    return hasBody ? [`${label}: 스냅샷에는 본문이 없다`] : [];
  }
  if (!hasBody) return [`${label}: 스냅샷에는 본문이 있는데 예시에 없다`];
  checker.check({ schema, value: example.body, path: '$' });
  return checker.problems;
}

/** 스냅샷의 모든 4xx·5xx 응답이 `ErrorResponse`를 가리키는지 본다(콘솔은 모든 에러를 한 모양으로 읽는다). */
export function checkErrorResponses(document: unknown): string[] {
  const problems: string[] = [];
  const paths = child(document, 'paths');
  if (!isNode(paths)) return ['스냅샷에 paths가 없다'];
  for (const [path, item] of Object.entries(paths)) {
    if (!isNode(item)) continue;
    for (const [method, operation] of Object.entries(item)) {
      const responses = child(operation, 'responses');
      if (!isNode(responses)) continue;
      for (const [status, response] of Object.entries(responses)) {
        if (!/^[45]/.test(status)) continue;
        if (
          child(jsonSchema(response), '$ref') !==
          '#/components/schemas/ErrorResponse'
        ) {
          problems.push(
            `${method.toUpperCase()} ${path} ${status}: ErrorResponse가 아니다`,
          );
        }
      }
    }
  }
  return problems;
}
