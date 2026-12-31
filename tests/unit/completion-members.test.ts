/**
 * Member completion after a dot.
 *
 * When the cursor follows `.` or `?.`, the engine resolves the receiver chain
 * through the ContextSchema and returns only that receiver's members, filtered
 * by the member prefix. The replacement range starts at the member prefix, so
 * the receiver and the dot stay in the expression.
 */
import { describe, expect, it } from 'vitest';
import { CompletionKind, SpelCompletionEngine } from '../../src/index.js';
import type { ContextSchema } from '../../src/index.js';

const schema: ContextSchema = {
  root: {
    name: 'rootOrder',
    type: 'Order',
    fields: {
      total: { type: 'number', description: 'Order total' },
      customer: {
        type: 'object',
        description: 'Buyer',
        fields: {
          name: { type: 'string', description: 'Customer name' },
          address: {
            type: 'object',
            fields: { city: { type: 'string' }, zip: { type: 'string' } },
          },
        },
      },
      details: { type: 'object', spelType: 'com.example.Details' },
      holder: { type: 'object', spelType: 'Details' },
      mixed: {
        type: 'object',
        spelType: 'Details',
        fields: { extra: { type: 'string' }, note: { type: 'number' } },
      },
      items: { type: 'array', elementType: 'Item' },
      bundled: { type: 'object', spelType: 'Item', elementType: 'Missing' },
    },
    methods: {
      getCustomer: { returnType: 'Customer', description: 'Returns the customer', params: [] },
      findItem: { returnType: 'Item', params: [{ name: 'id', type: 'string' }] },
      ping: { returnType: '' },
    },
  },
  variables: {
    StringUtils: { type: 'org.springframework.util.StringUtils' },
    typeless: { type: '' },
    order: { type: 'Order' },
    orphan: { type: 'NoSuchType' },
    remote: { type: 'com.example.RemoteThing' },
    widget: { type: 'Widget' },
  },
  beans: {
    validator: { type: 'Validator' },
  },
  types: {
    StringUtils: {
      className: 'org.springframework.util.StringUtils',
      methods: {
        isEmpty: { returnType: 'boolean', description: 'True when empty', params: [] },
        isNotBlank: { returnType: 'boolean', params: [] },
        trim: { returnType: 'string' },
        reset: { returnType: '' },
        concat: { returnType: 'string', params: [{ name: 'other', type: 'string' }] },
        compare: {
          returnType: 'number',
          params: [
            { name: 'other', type: 'string' },
            { name: 'ignoreCase', type: 'boolean' },
          ],
        },
      },
      staticMethods: {
        join: { returnType: 'string', params: [{ name: 'values', type: 'array' }] },
        hasLength: { returnType: 'boolean', params: [] },
      },
    },
    Order: {
      className: 'com.example.Order',
      fields: {
        customer: { type: 'object', spelType: 'Customer' },
        total: { type: 'number' },
        items: { type: 'array', elementType: 'Item' },
      },
      methods: {
        getCustomer: { returnType: 'Customer', params: [] },
      },
      staticMethods: {
        create: { returnType: 'Customer', params: [] },
      },
    },
    Customer: {
      className: 'com.example.Customer',
      fields: {
        name: { type: 'string', description: 'Customer name' },
        address: { type: 'object', fields: { city: { type: 'string' } } },
      },
      methods: {
        display: { returnType: 'string', params: [] },
      },
    },
    Item: {
      fields: { sku: { type: 'string' }, qty: { type: 'number' } },
    },
    Details: {
      fields: { note: { type: 'string' } },
      methods: { summary: { returnType: 'string', params: [] } },
    },
    Validator: {
      fields: { strict: { type: 'boolean' } },
      methods: {
        validate: { returnType: 'boolean', params: [{ name: 'value', type: 'string' }] },
      },
    },
    Remote: {
      className: 'com.example.RemoteThing',
      fields: { pong: { type: 'boolean' } },
    },
    SimpleByClass: {
      className: 'com.example.Widget',
      fields: { size: { type: 'number' } },
    },
    EmptyType: {},
  },
  functions: {
    makeCustomer: { returnType: 'Customer', params: [] },
    makeWithArgs: { returnType: 'Customer', params: [{ name: 'id', type: 'string' }] },
  },
};

const resultAt = (expression: string, contextSchema: ContextSchema | undefined = schema) =>
  SpelCompletionEngine.getCompletionResult(expression, expression.length, contextSchema);

const labelsAt = (expression: string, contextSchema: ContextSchema | undefined = schema) =>
  resultAt(expression, contextSchema).items.map((item) => item.label);

describe('member completion after a dot', () => {
  it('offers the receiver methods with an empty member prefix', () => {
    const result = resultAt('#StringUtils.');
    expect(result.from).toBe('#StringUtils.'.length);
    expect(result.prefix).toBe('');
    expect(result.items.map((item) => item.label)).toEqual([
      'compare()',
      'concat()',
      'isEmpty()',
      'isNotBlank()',
      'reset()',
      'trim()',
    ]);
    expect(result.items.every((item) => item.kind === CompletionKind.METHOD)).toBe(true);
  });

  it('filters members by the member prefix only', () => {
    const result = resultAt('#StringUtils.is');
    expect(result.from).toBe('#StringUtils.'.length);
    expect(result.prefix).toBe('is');
    expect(result.items.map((item) => item.label)).toEqual(['isEmpty()', 'isNotBlank()']);
  });

  it('keeps the receiver and dot outside the replacement range', () => {
    const expression = '1 + #StringUtils.is';
    const result = SpelCompletionEngine.getCompletionResult(expression, expression.length, schema);
    expect(result.from).toBe(expression.indexOf('is', expression.indexOf('.')));
    expect(result.prefix).toBe('is');
  });

  it('describes fields and methods with schema details', () => {
    const member = resultAt('#order.customer.').items.find((item) => item.label === 'name');
    expect(member).toMatchObject({
      kind: CompletionKind.PROPERTY,
      detail: 'Field (string)',
      documentation: 'Customer name',
      insertText: 'name',
    });
    const method = resultAt('#order.customer.').items.find((item) => item.label === 'display()');
    expect(method).toMatchObject({ kind: CompletionKind.METHOD, insertText: 'display()' });
  });

  it('gives a parameterless method a plain insertion and a parameterized one a placeholder', () => {
    const items = resultAt('#StringUtils.').items;
    expect(items.find((item) => item.label === 'isEmpty()')?.insertText).toBe('isEmpty()');
    expect(items.find((item) => item.label === 'concat()')?.insertText).toBe('concat($1)');
    expect(items.find((item) => item.label === 'compare()')?.insertText).toBe('compare($1, $2)');
    expect(items.find((item) => item.label === 'trim()')?.detail).toBe('→ string');
    expect(items.find((item) => item.label === 'reset()')?.detail).toBe('Method');
  });

  it('does not mix flat suggestions into a member list', () => {
    const labels = labelsAt('#StringUtils.');
    expect(labels).not.toContain('#this');
    expect(labels).not.toContain('and (&&)');
  });
});

describe('receiver resolution', () => {
  it('resolves a variable through its type fields and methods', () => {
    expect(labelsAt('#order.customer.')).toEqual(['address', 'name', 'display()']);
    expect(labelsAt('#order.customer.na')).toEqual(['name']);
    expect(labelsAt('#order.customer.address.')).toEqual(['city']);
  });

  it('resolves a chain rooted at a root field', () => {
    expect(labelsAt('customer.')).toEqual(['address', 'name']);
    expect(labelsAt('customer.address.')).toEqual(['city', 'zip']);
    expect(labelsAt('details.')).toEqual(['note', 'summary()']);
    expect(labelsAt('holder.')).toEqual(['note', 'summary()']);
  });

  it('merges type members with inline field metadata, letting the field win', () => {
    const items = resultAt('mixed.').items;
    expect(items.find((item) => item.label === 'extra')?.detail).toBe('Field (string)');
    expect(items.find((item) => item.label === 'note')?.detail).toBe('Field (number)');
  });

  it('resolves a root method return type', () => {
    expect(labelsAt('getCustomer().')).toEqual(['address', 'name', 'display()']);
    expect(labelsAt('#order.getCustomer().dis')).toEqual(['display()']);
    expect(labelsAt('findItem(id1).')).toEqual(['qty', 'sku']);
    expect(labelsAt("findItem('a(b').")).toEqual(['qty', 'sku']);
    expect(labelsAt("findItem('a''b)').")).toEqual(['qty', 'sku']);
    expect(labelsAt('findItem(wrap(1)).')).toEqual(['qty', 'sku']);
  });

  it('resolves a collection field to its element type', () => {
    expect(labelsAt('items.')).toEqual(['qty', 'sku']);
    expect(labelsAt('#order.items.')).toEqual(['qty', 'sku']);
    expect(labelsAt('#order.items[0].')).toEqual(['qty', 'sku']);
    expect(labelsAt('#order.items[0].s')).toEqual(['sku']);
    expect(labelsAt('#order.items[0][1].')).toEqual(['qty', 'sku']);
    expect(labelsAt("items['a]b'].")).toEqual(['qty', 'sku']);
    expect(labelsAt('items.+[0].')).toEqual([]);
  });

  it('narrows to the element type after first or last selection', () => {
    expect(labelsAt('#order.items.^[qty > 1].')).toEqual(['qty', 'sku']);
    expect(labelsAt('#order.items.$[qty > 1].')).toEqual(['qty', 'sku']);
    expect(labelsAt('#order.items.$[qty > 1].sk')).toEqual(['sku']);
    expect(labelsAt('#order.items.^[qty > 1].sku.')).toEqual([]);
  });

  it('does not resolve an element member after select-all, projection or the invalid star modifier', () => {
    expect(labelsAt('#order.items.?[qty > 1].')).toEqual([]);
    expect(labelsAt('#order.items.![qty].')).toEqual([]);
    expect(labelsAt('#order.items.*[qty > 1].')).toEqual([]);
  });

  it('falls back to the field type when elementType is unknown', () => {
    expect(labelsAt('bundled.')).toEqual(['qty', 'sku']);
  });

  it('resolves a bean through its type', () => {
    expect(labelsAt('@validator.')).toEqual(['strict', 'validate()']);
    expect(labelsAt('@validator.valid')).toEqual(['validate()']);
  });

  it('resolves static methods on a type reference', () => {
    expect(labelsAt('T(StringUtils).')).toEqual(['hasLength()', 'join()']);
    expect(labelsAt('T(StringUtils).jo')).toEqual(['join()']);
    expect(labelsAt('T(org.springframework.util.StringUtils).')).toEqual(['hasLength()', 'join()']);
    expect(labelsAt('T(Order).create().na')).toEqual(['name']);
    expect(labelsAt('T(StringUtils).hasLength().')).toEqual([]);
  });

  it('resolves a function call return type', () => {
    expect(labelsAt('#makeCustomer().')).toEqual(['address', 'name', 'display()']);
    expect(labelsAt('#makeCustomer().na')).toEqual(['name']);
  });

  it('resolves the root object through #root, #this and its root name', () => {
    expect(labelsAt('#root.customer.')).toEqual(['address', 'name']);
    expect(labelsAt('#this.')).toContain('total');
    expect(labelsAt('#rootOrder.')).toContain('customer');
  });

  it('supports safe navigation separators', () => {
    expect(labelsAt('#order?.customer?.')).toEqual(['address', 'name', 'display()']);
    expect(labelsAt('#order?.customer?.na')).toEqual(['name']);
  });

  it('matches registered types by key, class name or simple class name', () => {
    expect(labelsAt('#remote.')).toEqual(['pong']);
    expect(labelsAt('#widget.')).toEqual(['size']);
  });

  it('resolves chained members after a static method call', () => {
    expect(labelsAt('T(Order).create().na')).toEqual(['name']);
  });
});

describe('unresolved receivers and malformed chains', () => {
  it('returns no members for an unknown variable, bean, function, type or field', () => {
    expect(labelsAt('#unknown.')).toEqual([]);
    expect(labelsAt('#orphan.')).toEqual([]);
    expect(labelsAt('#typeless.')).toEqual([]);
    expect(labelsAt('@missing.')).toEqual([]);
    expect(labelsAt('#missingFn().')).toEqual([]);
    expect(labelsAt('#unknownFn().')).toEqual([]);
    expect(labelsAt('T(Missing).')).toEqual([]);
    expect(labelsAt('T(EmptyType).')).toEqual([]);
    expect(labelsAt('missing.')).toEqual([]);
    expect(labelsAt('missing().')).toEqual([]);
    expect(labelsAt('#order.missing.')).toEqual([]);
    expect(labelsAt('#order.missing().')).toEqual([]);
  });

  it('returns no members when the receiver step does not expose one', () => {
    expect(labelsAt('#order.total.')).toEqual([]);
  });

  it('getContextCompletions resolves members after a dot', () => {
    expect(
      SpelCompletionEngine.getContextCompletions('#StringUtils.', 13, schema).map(
        (item) => item.label,
      ),
    ).toEqual(['compare()', 'concat()', 'isEmpty()', 'isNotBlank()', 'reset()', 'trim()']);
    expect(
      SpelCompletionEngine.getContextCompletions('#StringUtils.is', 15, schema).map(
        (item) => item.label,
      ),
    ).toEqual(['isEmpty()', 'isNotBlank()']);
    expect(SpelCompletionEngine.getContextCompletions('#missing.', 9, schema)).toEqual([]);
    expect(SpelCompletionEngine.getContextCompletions('#order.findItem(.', 17, schema)).toEqual([]);
  });

  it('getContextCompletions keeps flat context entities outside member access', () => {
    expect(
      SpelCompletionEngine.getContextCompletions('#ord', 4, schema).map((item) => item.label),
    ).toEqual(['#order']);
    expect(
      SpelCompletionEngine.getContextCompletions('', 0, schema).some(
        (item) => item.label === '@validator',
      ),
    ).toBe(true);
  });

  it('rejects an unclosed index bracket', () => {
    expect(labelsAt('items[0.')).toEqual([]);
    expect(labelsAt("items['a].")).toEqual([]);
    expect(labelsAt('[0].')).toEqual([]);
    expect(labelsAt('items].')).toEqual([]);
  });

  it('falls back to flat completion when the receiver cannot be parsed', () => {
    const decimal = SpelCompletionEngine.getCompletionResult('1.5', 3, schema);
    expect(decimal).toEqual({ from: 2, prefix: '5', items: [] });
    expect(resultAt('.').prefix).toBe('.');
    expect(resultAt('.').items.some((item) => item.label === '.?[]')).toBe(true);
    const doubled = SpelCompletionEngine.getCompletionResult('#a..b', 5, schema);
    expect(doubled.from).toBe(0);
    expect(doubled.items).toEqual([]);
    expect(resultAt('.foo').items).toEqual([]);
    expect(resultAt('().').items).toEqual([]);
    expect(resultAt('#order.findItem(.')).toEqual({ from: 17, prefix: '', items: [] });
  });

  it('rejects malformed type references in T()', () => {
    expect(labelsAt('T(123).')).toEqual([]);
    expect(labelsAt('T(a..b).')).toEqual([]);
    expect(labelsAt('T().')).toEqual([]);
    expect(labelsAt('T(a b).')).toEqual([]);
    expect(labelsAt('T(StringUtils.).')).toEqual([]);
    expect(labelsAt("T('x').")).toEqual([]);
  });

  it('rejects a receiver segment with a broken introducer', () => {
    expect(resultAt('x#y.').items).toEqual([]);
    expect(resultAt('#order.T(StringUtils).').items).toEqual([]);
    expect(resultAt('#T(StringUtils).').items).toEqual([]);
    expect(resultAt('x T(StringUtils).').items).toEqual([]);
    expect(resultAt('x#fn().').items).toEqual([]);
    expect(resultAt('a.#fn().').items).toEqual([]);
    expect(resultAt('(#fn().').items).toEqual([]);
    expect(resultAt('a . #order.').items).toEqual([]);
    expect(resultAt('#a..b.c.').items).toEqual([]);
    expect(resultAt(')abc.').items).toEqual([]);
    expect(resultAt('#order.findItem).').items).toEqual([]);
  });

  it('rejects an unclosed parenthesis or quote in a receiver argument', () => {
    expect(resultAt("#order.findItem('x).").items).toEqual([]);
    expect(resultAt('#order.findItem(x).').items).toEqual([]);
  });
});

describe('completions inside string literals', () => {
  it('offers nothing inside an unterminated single- or double-quoted literal', () => {
    expect(SpelCompletionEngine.getCompletionResult("'#order.", 8, schema)).toEqual({
      from: 8,
      prefix: '',
      items: [],
    });
    expect(SpelCompletionEngine.getCompletionResult('"#order.', 8, schema)).toEqual({
      from: 8,
      prefix: '',
      items: [],
    });
    expect(SpelCompletionEngine.getCompletionResult("'#ord", 5, schema).items).toEqual([]);
  });

  it('offers nothing before the closing quote of a closed literal', () => {
    expect(SpelCompletionEngine.getCompletionResult("'#order.'", 8, schema)).toEqual({
      from: 8,
      prefix: '',
      items: [],
    });
    expect(SpelCompletionEngine.getCompletionResult('"#order.amount"', 8, schema).items).toEqual(
      [],
    );
  });

  it('keeps the cursor inside a literal across doubled-quote escapes', () => {
    const escaped = "'it''s #order.";
    expect(SpelCompletionEngine.getCompletionResult(escaped, escaped.length, schema).items).toEqual(
      [],
    );
    const withApostrophe = '"it\'s #order.';
    expect(
      SpelCompletionEngine.getCompletionResult(withApostrophe, withApostrophe.length, schema).items,
    ).toEqual([]);
  });

  it('resumes member and flat completion after the literal closes', () => {
    expect(labelsAt("'a' + #order.")).toEqual(
      expect.arrayContaining(['items', 'total', 'getCustomer()']),
    );
    expect(labelsAt("'it''s' + #order.")).toEqual(expect.arrayContaining(['items']));
    const afterClosed = SpelCompletionEngine.getCompletionResult("'abc'", 5, schema);
    expect(afterClosed.from).toBe(5);
    expect(afterClosed.prefix).toBe('');
    expect(afterClosed.items.length).toBeGreaterThan(0);
    expect(labelsAt('"double" + #order.')).toContain('items');
  });

  it('getContextCompletions returns nothing inside a literal as well', () => {
    expect(SpelCompletionEngine.getContextCompletions("'#order.", 8, schema)).toEqual([]);
    expect(
      SpelCompletionEngine.getContextCompletions("'#order.", 8, schema, '#ord').map(
        (item) => item.label,
      ),
    ).toEqual(['#order']);
  });
});

describe('completion result boundary and flat regressions', () => {
  it('reports the whole token range outside member access', () => {
    expect(SpelCompletionEngine.getCompletionResult('#ord', 4, schema)).toMatchObject({
      from: 0,
      prefix: '#ord',
      items: [expect.objectContaining({ label: '#order' })],
    });
    expect(SpelCompletionEngine.getCompletionResult('  #ord', 6, schema)).toMatchObject({
      from: 2,
      prefix: '#ord',
    });
    expect(SpelCompletionEngine.getCompletionResult('@val', 4, schema)).toMatchObject({
      from: 0,
      prefix: '@val',
    });
    expect(SpelCompletionEngine.getCompletionResult('T(', 2, schema).from).toBe(0);
  });

  it('keeps static and context completions when no dot is present', () => {
    const items = SpelCompletionEngine.getCompletions('', 0, schema);
    expect(items.some((item) => item.label === 'null')).toBe(true);
    expect(items.some((item) => item.label === '#StringUtils')).toBe(true);
    expect(items.some((item) => item.label === '@validator')).toBe(true);
    expect(items.some((item) => item.label === 'T(StringUtils)')).toBe(true);
  });

  it('keeps the previous static-only prefix behaviour', () => {
    expect(SpelCompletionEngine.getCompletions('an', 2)).toEqual([
      expect.objectContaining({ label: 'and (&&)' }),
    ]);
    expect(SpelCompletionEngine.getCompletions('null', 4)[0]?.label).toBe('null');
  });

  it('gives flat methods and functions parameter-aware insertion text', () => {
    const rootMethod = SpelCompletionEngine.getCompletions('ping', 4, schema).find(
      (item) => item.label === 'ping()',
    );
    expect(rootMethod?.insertText).toBe('ping()');
    const parameterized = SpelCompletionEngine.getCompletions('findItem', 8, schema).find(
      (item) => item.label === 'findItem()',
    );
    expect(parameterized?.insertText).toBe('findItem($1)');
    const fn = SpelCompletionEngine.getCompletions('#makeWithArgs', 13, schema).find(
      (item) => item.label === '#makeWithArgs()',
    );
    expect(fn?.insertText).toBe('#makeWithArgs($1)');
  });

  it('clamps an out-of-range cursor to the expression', () => {
    expect(SpelCompletionEngine.getCompletionResult('abc', -5, schema).from).toBe(0);
    const atEnd = SpelCompletionEngine.getCompletionResult('abc', 999, schema);
    expect(atEnd.from).toBe(0);
    expect(atEnd.prefix).toBe('abc');
  });

  it('returns an empty member list without a schema', () => {
    expect(SpelCompletionEngine.getCompletionResult('#StringUtils.', 13, undefined)).toEqual({
      from: 13,
      prefix: '',
      items: [],
    });
  });

  it('handles a root-less schema and unicode identifiers', () => {
    const rootless: ContextSchema = {
      root: null,
      variables: { 订单: { type: 'Order' } },
      beans: {},
      types: { Order: schema.types.Order, Customer: schema.types.Customer },
      functions: {},
    };
    expect(
      SpelCompletionEngine.getCompletionResult('#订单.customer.', 13, rootless).items.map(
        (item) => item.label,
      ),
    ).toEqual(['address', 'name', 'display()']);
    expect(SpelCompletionEngine.getCompletionResult('#root.', 6, rootless).items).toEqual([]);
    expect(SpelCompletionEngine.getCompletionResult('customer.', 9, rootless).items).toEqual([]);
    expect(SpelCompletionEngine.getCompletions('#订单', 3, rootless).map((i) => i.label)).toEqual([
      '#订单',
    ]);
  });

  it('offers SpEL spellings for the collection-operator snippets', () => {
    const snippets = SpelCompletionEngine.getStaticCompletions().filter(
      (item) => item.kind === CompletionKind.SNIPPET,
    );
    const labels = snippets.map((item) => item.label);
    expect(labels).toContain('.$[]');
    expect(labels).toContain('.^[]');
    expect(labels).toContain('.?[]');
    expect(labels).toContain('.![]');
    expect(labels).not.toContain('.*[]');
    expect(snippets.find((item) => item.label === '.$[]')?.insertText).toBe('.$[$1]');
  });

  it('reads a long member prefix in one pass', { timeout: 2000 }, () => {
    const expression = `#StringUtils.${'a'.repeat(100_000)}`;
    expect(resultAt(expression).items).toEqual([]);
  });
});
