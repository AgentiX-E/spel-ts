import type {
  ContextSchema,
  FieldSchema,
  MethodSchema,
  TypeSchema,
} from '../types/context-schema.js';
import { isIdentifierPart } from '../tokenizer/char-flags.js';

/**
 * Category of a completion suggestion.
 */
export enum CompletionKind {
  KEYWORD = 'keyword',
  OPERATOR = 'operator',
  VARIABLE = 'variable',
  PROPERTY = 'property',
  METHOD = 'method',
  FUNCTION = 'function',
  BEAN = 'bean',
  TYPE = 'type',
  SNIPPET = 'snippet',
}

export interface CompletionItem {
  label: string;
  kind: CompletionKind;
  detail?: string;
  documentation?: string;
  insertText: string;
  sortPriority: number;
}

/**
 * Result of a completion request, including the range the caller replaces.
 */
export interface CompletionResult {
  /** Character offset where the completion replaces text. */
  from: number;
  /** The typed prefix this result filters by: a member prefix after a dot, or the whole reference. */
  prefix: string;
  /** Completion items sorted by priority and label. */
  items: CompletionItem[];
}

/**
 * Static completions that are always available regardless of context.
 */
const STATIC_COMPLETIONS: CompletionItem[] = [
  // Keywords
  {
    label: 'null',
    kind: CompletionKind.KEYWORD,
    detail: 'Null literal',
    insertText: 'null',
    sortPriority: 50,
  },
  {
    label: 'true',
    kind: CompletionKind.KEYWORD,
    detail: 'Boolean true',
    insertText: 'true',
    sortPriority: 50,
  },
  {
    label: 'false',
    kind: CompletionKind.KEYWORD,
    detail: 'Boolean false',
    insertText: 'false',
    sortPriority: 50,
  },
  {
    label: 'new',
    kind: CompletionKind.KEYWORD,
    detail: 'Constructor call',
    insertText: 'new ',
    sortPriority: 50,
  },
  {
    label: 'T()',
    kind: CompletionKind.KEYWORD,
    detail: 'Type reference',
    insertText: 'T($1)',
    sortPriority: 50,
  },

  // Operators
  {
    label: 'and (&&)',
    kind: CompletionKind.OPERATOR,
    detail: 'Logical AND',
    insertText: 'and ',
    sortPriority: 40,
  },
  {
    label: 'or (||)',
    kind: CompletionKind.OPERATOR,
    detail: 'Logical OR',
    insertText: 'or ',
    sortPriority: 40,
  },
  {
    label: 'not (!)',
    kind: CompletionKind.OPERATOR,
    detail: 'Logical NOT',
    insertText: 'not ',
    sortPriority: 40,
  },
  {
    label: '==',
    kind: CompletionKind.OPERATOR,
    detail: 'Equal to',
    insertText: '== ',
    sortPriority: 40,
  },
  {
    label: '!=',
    kind: CompletionKind.OPERATOR,
    detail: 'Not equal to',
    insertText: '!= ',
    sortPriority: 40,
  },
  {
    label: '>',
    kind: CompletionKind.OPERATOR,
    detail: 'Greater than',
    insertText: '> ',
    sortPriority: 40,
  },
  {
    label: '<',
    kind: CompletionKind.OPERATOR,
    detail: 'Less than',
    insertText: '< ',
    sortPriority: 40,
  },
  {
    label: '>=',
    kind: CompletionKind.OPERATOR,
    detail: 'Greater than or equal',
    insertText: '>= ',
    sortPriority: 40,
  },
  {
    label: '<=',
    kind: CompletionKind.OPERATOR,
    detail: 'Less than or equal',
    insertText: '<= ',
    sortPriority: 40,
  },
  {
    label: 'matches',
    kind: CompletionKind.OPERATOR,
    detail: 'Regex match',
    insertText: "matches '$1'",
    sortPriority: 40,
  },
  {
    label: 'between',
    kind: CompletionKind.OPERATOR,
    detail: 'Range check',
    insertText: 'between {$1, $2}',
    sortPriority: 40,
  },
  {
    label: 'instanceof',
    kind: CompletionKind.OPERATOR,
    detail: 'Type check',
    insertText: 'instanceof ',
    sortPriority: 40,
  },
  {
    label: '?:',
    kind: CompletionKind.OPERATOR,
    detail: 'Elvis (null-safe default)',
    insertText: '?: $1',
    sortPriority: 40,
  },

  // Snippets
  {
    label: '?: ternary',
    kind: CompletionKind.SNIPPET,
    detail: 'Ternary conditional',
    insertText: '$1 ? $2 : $3',
    sortPriority: 20,
  },
  {
    label: '.?[]',
    kind: CompletionKind.SNIPPET,
    detail: 'Collection selection (all)',
    insertText: '.?[$1]',
    sortPriority: 20,
  },
  {
    label: '.![]',
    kind: CompletionKind.SNIPPET,
    detail: 'Collection projection',
    insertText: '.![$1]',
    sortPriority: 20,
  },
  {
    label: '.^[]',
    kind: CompletionKind.SNIPPET,
    detail: 'Collection selection (first)',
    insertText: '.^[$1]',
    sortPriority: 20,
  },
  {
    label: '.$[]',
    kind: CompletionKind.SNIPPET,
    detail: 'Collection selection (last)',
    insertText: '.$[$1]',
    sortPriority: 20,
  },
  {
    label: '#this',
    kind: CompletionKind.SNIPPET,
    detail: 'Current element reference',
    insertText: '#this',
    sortPriority: 30,
  },
];

/**
 * Completion engine for SpEL expressions.
 *
 * Provides context-aware auto-completion suggestions for editors.
 * When a ContextSchema is available, suggestions include variable names,
 * property names, method names, bean names, and type names.
 *
 * After a dot, the receiver at the cursor is resolved through the schema and
 * only its members are offered, filtered by the member prefix. The result's
 * `from` offset starts at the member prefix so a caller replaces the member
 * name while keeping the receiver and the dot in place.
 */
export namespace SpelCompletionEngine {
  /**
   * Get completion suggestions at a given cursor position.
   *
   * @param expression The current expression text
   * @param position Cursor position (character offset)
   * @param contextSchema Optional context schema for context-aware completions
   * @returns Sorted list of completion items
   */
  export function getCompletions(
    expression: string,
    position: number,
    contextSchema?: ContextSchema,
  ): CompletionItem[] {
    return getCompletionResult(expression, position, contextSchema).items;
  }

  /**
   * Get completion items together with the range they replace.
   *
   * After a member-access dot the receiver is resolved at the cursor and the
   * result starts at the member prefix, so the receiver and dot stay outside
   * the replaced range. Everywhere else the result starts at the whole
   * reference token, including its `#`, `@` or `T(` introducer.
   *
   * @param expression The current expression text
   * @param position Cursor position (character offset)
   * @param contextSchema Optional context schema for context-aware completions
   * @returns The replacement range, the filtered prefix and the sorted items
   */
  export function getCompletionResult(
    expression: string,
    position: number,
    contextSchema?: ContextSchema,
  ): CompletionResult {
    const cursor = clampPosition(expression, position);
    // Text inside a string literal is data, not expression syntax: a dot or a
    // `#name` there is part of the string and must not drive completion.
    if (isInsideStringLiteral(expression, cursor)) {
      return { from: cursor, prefix: '', items: [] };
    }
    const member = findMemberAccess(expression, cursor);
    if (member) {
      const items =
        contextSchema && member.chain
          ? memberCompletionItems(resolveReceiver(member.chain, contextSchema), member.prefix)
          : [];
      return { from: member.from, prefix: member.prefix, items };
    }

    const prefix = getPrefixAt(expression, cursor);
    return {
      from: cursor - prefix.length,
      prefix,
      items: flatCompletionItems(prefix, contextSchema),
    };
  }

  /**
   * Get static keyword and operator completions (no context needed).
   */
  export function getStaticCompletions(): CompletionItem[] {
    return [...STATIC_COMPLETIONS];
  }

  /**
   * Get context-aware completions based on a ContextSchema.
   *
   * Without an explicit `prefix`, the expression and cursor position decide the
   * result: after a member-access dot the receiver's members are returned
   * filtered by the member prefix, and elsewhere the context entities
   * (variables, root fields, functions, beans, types) are filtered by the
   * reference at the cursor. Passing `prefix` keeps the original flat
   * filtering, independent of the expression.
   */
  export function getContextCompletions(
    expression: string,
    position: number,
    contextSchema: ContextSchema,
    prefix?: string,
  ): CompletionItem[] {
    if (prefix !== undefined) {
      return contextCompletionItems(contextSchema, prefix);
    }
    const cursor = clampPosition(expression, position);
    if (isInsideStringLiteral(expression, cursor)) return [];
    const member = findMemberAccess(expression, cursor);
    if (member) {
      if (!member.chain) return [];
      return memberCompletionItems(resolveReceiver(member.chain, contextSchema), member.prefix);
    }
    return contextCompletionItems(contextSchema, getPrefixAt(expression, cursor));
  }

  /** Flat context entities (no keywords or operators), filtered by `prefix`. */
  function contextCompletionItems(contextSchema: ContextSchema, prefix: string): CompletionItem[] {
    const items: CompletionItem[] = [];

    // Variables from context schema
    for (const [name, schema] of Object.entries(contextSchema.variables)) {
      const label = '#' + name;
      if (matchesPrefix(label, prefix)) {
        items.push({
          label,
          kind: CompletionKind.VARIABLE,
          detail: schema.type ? `Variable (${schema.type})` : 'Variable',
          insertText: '#' + name,
          sortPriority: 100,
        });
      }
    }

    // Root object fields
    if (contextSchema.root) {
      for (const [name, schema] of Object.entries(contextSchema.root.fields)) {
        if (matchesPrefix(name, prefix)) {
          items.push({
            label: name,
            kind: CompletionKind.PROPERTY,
            detail: `Field (${schema.type})`,
            insertText: name,
            sortPriority: 90,
          });
        }
      }

      // Root object methods
      for (const [name, schema] of Object.entries(contextSchema.root.methods)) {
        if (matchesPrefix(name, prefix)) {
          items.push({
            label: name + '()',
            kind: CompletionKind.METHOD,
            detail: schema.returnType ? `→ ${schema.returnType}` : 'Method',
            insertText: methodInsertText(name, schema.params),
            sortPriority: 85,
          });
        }
      }
    }

    // Registered functions
    for (const [name, schema] of Object.entries(contextSchema.functions)) {
      const label = '#' + name;
      if (matchesPrefix(label, prefix)) {
        items.push({
          label: label + '()',
          kind: CompletionKind.FUNCTION,
          detail: schema.returnType ? `→ ${schema.returnType}` : 'Function',
          insertText: '#' + methodInsertText(name, schema.params),
          sortPriority: 95,
        });
      }
    }

    // Registered beans
    for (const [name, schema] of Object.entries(contextSchema.beans)) {
      const label = '@' + name;
      if (matchesPrefix(label, prefix)) {
        items.push({
          label,
          kind: CompletionKind.BEAN,
          detail: schema.type ? `Bean (${schema.type})` : 'Bean',
          insertText: '@' + name,
          sortPriority: 90,
        });
      }
    }

    // Registered types
    for (const [name, schema] of Object.entries(contextSchema.types)) {
      const label = 'T(' + name + ')';
      if (matchesPrefix(label, prefix)) {
        items.push({
          label,
          kind: CompletionKind.TYPE,
          detail: schema.className ? `Class: ${schema.className}` : 'Type',
          insertText: 'T(' + name + ')',
          sortPriority: 85,
        });
      }
    }

    return items;
  }

  // ===== Private helpers =====

  /**
   * Extract the word at the cursor position as the completion prefix.
   *
   * Scanned backwards rather than matched with `/(#|@|T\()?[\w.]*$/`. That pattern is quadratic
   * when the text before the cursor ends in a long run of name characters that the end anchor
   * then rejects: the engine retries the quantified class from every offset, which measured
   * 615 ms for 32 000 characters, and this receives everything the caller passes as the
   * expression. Boundary is equivalent — the anchor makes the leftmost match the longest run
   * ending at the cursor — and the loop visits each character once. Dots stay in the flat token
   * so a call that cannot resolve a receiver still produces the same prefix as before.
   */
  function getPrefixAt(expression: string, position: number): string {
    let start = position;
    while (start > 0 && isNameCharacter(expression, start - 1)) {
      start--;
    }
    // `#name`, `@bean` and `T(Type` all carry their introducer inside the prefix.
    const introducer = expression.charAt(start - 1);
    if (introducer === '#' || introducer === '@') {
      start--;
    } else if (introducer === '(' && expression.charAt(start - 2) === 'T') {
      start -= 2;
    }
    return expression.slice(start, position);
  }

  /**
   * Check if a label matches the current prefix (case-insensitive).
   */
  function matchesPrefix(label: string, prefix: string): boolean {
    if (!prefix) return true;
    return label.toLowerCase().startsWith(prefix.toLowerCase());
  }

  function clampPosition(expression: string, position: number): number {
    if (!Number.isFinite(position) || position < 0) return 0;
    return position > expression.length ? expression.length : position;
  }

  /**
   * Whether `position` falls inside a single- or double-quoted string literal.
   *
   * Mirrors `Tokenizer.eatStringLiteral`: the only escape is a doubled quote
   * (`'it''s'`), there are no backslash escapes, and an unterminated literal
   * still owns everything after its opening quote. A quote character of the
   * other kind inside a literal is ordinary text.
   */
  function isInsideStringLiteral(expression: string, position: number): boolean {
    let quote = '';
    let i = 0;
    while (i < position) {
      const ch = expression.charAt(i);
      if (!quote) {
        if (ch === "'" || ch === '"') quote = ch;
        i++;
        continue;
      }
      if (ch === quote) {
        if (expression.charAt(i + 1) === quote) {
          i += 2;
          continue;
        }
        quote = '';
      }
      i++;
    }
    return quote !== '';
  }

  /** A character that continues either a flat reference token or a member name. */
  function isNameCharacter(expression: string, index: number): boolean {
    const ch = expression.charAt(index);
    return ch === '.' || isIdentifierPart(expression.charCodeAt(index));
  }

  function isIdentifierPartAt(expression: string, index: number): boolean {
    return index >= 0 && isIdentifierPart(expression.charCodeAt(index));
  }

  /** Callers scan identifier parts first, so only a leading digit still has to be rejected. */
  function isIdentifierStartAt(expression: string, index: number): boolean {
    const code = expression.charCodeAt(index);
    return code < 48 || code > 57;
  }

  function isWhitespace(ch: string): boolean {
    return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n';
  }

  function skipWhitespaceBackward(expression: string, index: number): number {
    let i = index;
    while (i > 0 && isWhitespace(expression.charAt(i - 1))) {
      i--;
    }
    return i;
  }

  interface ChainStep {
    name: string;
    call: boolean;
  }

  type ReceiverPrimary =
    | { kind: 'variable'; name: string }
    | { kind: 'function'; name: string }
    | { kind: 'bean'; name: string }
    | { kind: 'type'; name: string }
    | { kind: 'rootField'; name: string }
    | { kind: 'rootMethod'; name: string };

  interface ReceiverChain {
    primary: ReceiverPrimary;
    steps: ChainStep[];
  }

  interface MemberAccess {
    from: number;
    prefix: string;
    /** Null when the text before the dot looks like a receiver that cannot be parsed. */
    chain: ReceiverChain | null;
  }

  interface MemberSet {
    fields: Record<string, FieldSchema>;
    methods: Record<string, MethodSchema>;
  }

  const EMPTY_MEMBERS: MemberSet = { fields: {}, methods: {} };

  /**
   * Find a member-access dot immediately before the token at the cursor.
   *
   * The member prefix is the identifier run ending at the cursor; the receiver
   * is the chain before the dot, parsed as a reference so a decimal literal or
   * a malformed chain falls back to flat completion.
   */
  function findMemberAccess(expression: string, position: number): MemberAccess | null {
    let memberStart = position;
    while (memberStart > 0 && isIdentifierPartAt(expression, memberStart - 1)) {
      memberStart--;
    }
    if (memberStart === 0 || expression.charAt(memberStart - 1) !== '.') return null;
    if (memberStart >= 2 && expression.charAt(memberStart - 2) === '.') return null;

    const dotIndex = memberStart - 1;
    const safeNav = dotIndex > 0 && expression.charAt(dotIndex - 1) === '?';
    const receiverEnd = safeNav ? dotIndex - 1 : dotIndex;
    const prefix = expression.slice(memberStart, position);
    const chain = parseReceiver(expression, receiverEnd);
    if (chain) return { from: memberStart, prefix, chain };
    // A dot with no receiver before it still offers the collection-operator snippets.
    // When text before the dot looks like a broken receiver, report an empty member
    // list instead of falling back to flat suggestions that do not apply after a dot.
    const before = skipWhitespaceBackward(expression, receiverEnd);
    const tail = before > 0 ? expression.charAt(before - 1) : '';
    if (tail === ')' || tail === ']' || tail === "'" || tail === '"' || tail === '(') {
      return { from: memberStart, prefix, chain: null };
    }
    if (before > 0 && isIdentifierPartAt(expression, before - 1)) {
      return { from: memberStart, prefix, chain: null };
    }
    return null;
  }

  /** Parse the receiver chain that ends at `end` (exclusive). */
  function parseReceiver(expression: string, end: number): ReceiverChain | null {
    let i = end;
    const steps: ChainStep[] = [];

    for (;;) {
      i = skipWhitespaceBackward(expression, i);
      if (i <= 0) return null;

      const last = expression.charAt(i - 1);
      if (last === ']') {
        const open = findMatchingOpen(expression, i - 1, '[', ']');
        if (open < 0) return null;
        // A selection or projection modifier is written after a dot. First and
        // last selection (`.^[]`, `.$[]`) return one matching element, so they
        // narrow to the element type like a plain index. Select-all (`.?[]`)
        // and projection (`.![]`) keep a collection result, so a member after
        // them is not an element member. `.*[]` is not SpEL at all.
        const operator = expression.charAt(open - 1);
        if (expression.charAt(open - 2) === '.') {
          if (operator === '^' || operator === '$') {
            i = open - 2;
            continue;
          }
          if (operator === '?' || operator === '!' || operator === '*') {
            return null;
          }
        }
        i = open;
        continue;
      }
      const segment =
        last === ')'
          ? parseParenSegment(expression, i)
          : isIdentifierPartAt(expression, i - 1)
            ? parseNameSegment(expression, i)
            : null;
      if (!segment) return null;

      if (segment.primary) {
        const before = skipWhitespaceBackward(expression, segment.start);
        if (before > 0 && expression.charAt(before - 1) === '.') return null;
        return { primary: segment.primary, steps: steps.reverse() };
      }

      const step = segment.step;
      const before = skipWhitespaceBackward(expression, segment.start);
      if (before > 0 && expression.charAt(before - 1) === '.') {
        let separatorStart = before - 1;
        if (separatorStart > 0 && expression.charAt(separatorStart - 1) === '?') {
          separatorStart--;
        }
        if (separatorStart > 0 && expression.charAt(separatorStart - 1) === '.') return null;
        steps.push(step);
        i = separatorStart;
        continue;
      }

      if (step.call) {
        return { primary: { kind: 'rootMethod', name: step.name }, steps: steps.reverse() };
      }
      return { primary: { kind: 'rootField', name: step.name }, steps: steps.reverse() };
    }
  }

  type Segment =
    | { primary: ReceiverPrimary; start: number; step?: undefined }
    | { step: ChainStep; start: number; primary?: undefined };

  /** Parse an identifier token ending at `end`, with its `#` or `@` introducer. */
  function parseNameSegment(expression: string, end: number): Segment | null {
    let start = end;
    while (start > 0 && isIdentifierPartAt(expression, start - 1)) {
      start--;
    }
    if (!isIdentifierStartAt(expression, start)) return null;
    const name = expression.slice(start, end);
    const introducer = expression.charAt(start - 1);
    if (introducer === '#' || introducer === '@') {
      const beforeIntroducer = expression.charAt(start - 2);
      if (
        beforeIntroducer &&
        (isIdentifierPartAt(expression, start - 2) || beforeIntroducer === '.')
      ) {
        return null;
      }
      return {
        primary: { kind: introducer === '#' ? 'variable' : 'bean', name },
        start: start - 1,
      };
    }
    return { step: { name, call: false }, start };
  }

  /** Parse a `(...)` call ending at `end`, or a `T(Type)` reference. */
  function parseParenSegment(expression: string, end: number): Segment | null {
    const open = findMatchingOpen(expression, end - 1, '(', ')');
    if (open < 0) return null;

    const nameEnd = skipWhitespaceBackward(expression, open);
    let nameStart = nameEnd;
    while (nameStart > 0 && isIdentifierPartAt(expression, nameStart - 1)) {
      nameStart--;
    }
    if (nameStart === nameEnd || !isIdentifierStartAt(expression, nameStart)) return null;
    const name = expression.slice(nameStart, nameEnd);
    const introducer = expression.charAt(nameStart - 1);

    if (introducer === '#') {
      const beforeIntroducer = expression.charAt(nameStart - 2);
      if (
        beforeIntroducer &&
        (isIdentifierPartAt(expression, nameStart - 2) || beforeIntroducer === '.')
      ) {
        return null;
      }
      return { primary: { kind: 'function', name }, start: nameStart - 1 };
    }

    if (isTypeReferenceCall(name, introducer, expression, nameStart)) {
      const inner = expression.slice(open + 1, end - 1).trim();
      const typeName = normalizeTypeName(inner);
      if (!typeName) return null;
      return { primary: { kind: 'type', name: typeName }, start: nameStart };
    }

    return { step: { name, call: true }, start: nameStart };
  }

  function isTypeReferenceCall(
    name: string,
    introducer: string,
    expression: string,
    nameStart: number,
  ): boolean {
    if (name !== 'T') return false;
    if (introducer === '.' || introducer === '#' || introducer === '@') return false;
    if (introducer && isIdentifierPartAt(expression, nameStart - 2)) return false;
    return true;
  }

  /** Join a `T(type)` type path and reject anything that is not a dotted identifier path. */
  function normalizeTypeName(text: string): string | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    let result = '';
    let expectIdentifier = true;
    for (const ch of trimmed) {
      if (ch === '.') {
        if (expectIdentifier) return null;
        result += '.';
        expectIdentifier = true;
        continue;
      }
      if (!isIdentifierPart(ch.charCodeAt(0))) return null;
      if (expectIdentifier) {
        const code = ch.charCodeAt(0);
        if (code >= 48 && code <= 57) return null;
      }
      result += ch;
      expectIdentifier = false;
    }
    return expectIdentifier ? null : result;
  }

  /** Find the opening delimiter matching the closing one at `closeIndex`, skipping quoted strings. */
  function findMatchingOpen(
    expression: string,
    closeIndex: number,
    openChar: string,
    closeChar: string,
  ): number {
    let depth = 0;
    for (let i = closeIndex; i >= 0; i--) {
      const ch = expression.charAt(i);
      if (ch === closeChar) {
        depth++;
        continue;
      }
      if (ch === openChar) {
        depth--;
        if (depth === 0) return i;
        continue;
      }
      if (ch === "'" || ch === '"') {
        // No opening quote leaves `i` negative, so the loop ends and the
        // function reports no match, the same as returning immediately.
        i = findOpeningQuote(expression, i);
      }
    }
    return -1;
  }

  /**
   * Find the opening quote of a literal whose closing quote is at `quoteIndex`.
   *
   * Walks backwards and skips doubled quotes (`'it''s'`), which is how SpEL
   * escapes a delimiter; a backslash is an ordinary character here, matching
   * `Tokenizer.eatStringLiteral`.
   */
  function findOpeningQuote(expression: string, quoteIndex: number): number {
    const quote = expression.charAt(quoteIndex);
    let i = quoteIndex - 1;
    for (; i >= 0; i--) {
      const ch = expression.charAt(i);
      if (ch !== quote) continue;
      if (expression.charAt(i - 1) === quote) {
        i--;
        continue;
      }
      break;
    }
    return i;
  }

  function flatCompletionItems(prefix: string, contextSchema?: ContextSchema): CompletionItem[] {
    const items: CompletionItem[] = [];
    for (const item of STATIC_COMPLETIONS) {
      if (matchesPrefix(item.label, prefix)) {
        items.push(item);
      }
    }
    if (contextSchema) {
      items.push(...contextCompletionItems(contextSchema, prefix));
    }
    return sortItems(items);
  }

  function memberCompletionItems(members: MemberSet, prefix: string): CompletionItem[] {
    const items: CompletionItem[] = [];
    for (const [name, field] of Object.entries(members.fields)) {
      if (matchesPrefix(name, prefix)) {
        items.push({
          label: name,
          kind: CompletionKind.PROPERTY,
          detail: `Field (${field.type})`,
          documentation: field.description,
          insertText: name,
          sortPriority: 90,
        });
      }
    }
    collectMethodItems(items, members.methods, prefix);
    return sortItems(items);
  }

  function collectMethodItems(
    items: CompletionItem[],
    methods: Record<string, MethodSchema>,
    prefix: string,
  ): void {
    for (const [name, method] of Object.entries(methods)) {
      const label = `${name}()`;
      if (matchesPrefix(label, prefix)) {
        items.push({
          label,
          kind: CompletionKind.METHOD,
          detail: method.returnType ? `→ ${method.returnType}` : 'Method',
          documentation: method.description,
          insertText: methodInsertText(name, method.params),
          sortPriority: 85,
        });
      }
    }
  }

  /** Methods with parameters take one snippet placeholder per parameter; zero-argument methods insert `()`. */
  function methodInsertText(
    name: string,
    params?: readonly { name: string; type: string }[],
  ): string {
    if (!params || params.length === 0) return `${name}()`;
    const placeholders = params.map((_, index) => `$${index + 1}`).join(', ');
    return `${name}(${placeholders})`;
  }

  function sortItems(items: CompletionItem[]): CompletionItem[] {
    return items.sort((a, b) => {
      if (b.sortPriority !== a.sortPriority) return b.sortPriority - a.sortPriority;
      return a.label.localeCompare(b.label);
    });
  }

  function resolveReceiver(chain: ReceiverChain, schema: ContextSchema): MemberSet {
    let members = resolvePrimary(chain.primary, schema);
    for (const step of chain.steps) {
      members = resolveStep(members, step, schema);
    }
    return members;
  }

  function resolvePrimary(primary: ReceiverPrimary, schema: ContextSchema): MemberSet {
    switch (primary.kind) {
      case 'variable':
        return resolveVariable(primary.name, schema);
      case 'function': {
        const fn = schema.functions[primary.name];
        return fn ? membersForType(fn.returnType, schema) : EMPTY_MEMBERS;
      }
      case 'bean': {
        const bean = schema.beans[primary.name];
        return bean ? membersForType(bean.type, schema) : EMPTY_MEMBERS;
      }
      case 'type': {
        const type = findTypeSchema(primary.name, schema);
        return type ? { fields: {}, methods: type.staticMethods ?? {} } : EMPTY_MEMBERS;
      }
      case 'rootField': {
        const field = schema.root?.fields[primary.name];
        return field ? membersForField(field, schema) : EMPTY_MEMBERS;
      }
      case 'rootMethod': {
        const method = schema.root?.methods[primary.name];
        return method ? membersForType(method.returnType, schema) : EMPTY_MEMBERS;
      }
    }
  }

  function resolveVariable(name: string, schema: ContextSchema): MemberSet {
    if (name === 'root' || name === 'this' || name === schema.root?.name) {
      if (!schema.root) return EMPTY_MEMBERS;
      return { fields: schema.root.fields, methods: schema.root.methods };
    }
    const variable = schema.variables[name];
    return variable ? membersForType(variable.type, schema) : EMPTY_MEMBERS;
  }

  function resolveStep(members: MemberSet, step: ChainStep, schema: ContextSchema): MemberSet {
    if (step.call) {
      const method = members.methods[step.name];
      return method ? membersForType(method.returnType, schema) : EMPTY_MEMBERS;
    }
    const field = members.fields[step.name];
    return field ? membersForField(field, schema) : EMPTY_MEMBERS;
  }

  function membersForType(typeName: string, schema: ContextSchema): MemberSet {
    const type = findTypeSchema(typeName, schema);
    if (!type) return EMPTY_MEMBERS;
    return {
      fields: type.fields ?? {},
      methods: type.methods ?? {},
    };
  }

  function membersForField(field: FieldSchema, schema: ContextSchema): MemberSet {
    const inlineFields = field.fields ?? {};
    // A collection resolves to its element type when one is declared; otherwise
    // it falls back to the field's own type.
    const elementType = field.elementType ? findTypeSchema(field.elementType, schema) : undefined;
    const type = elementType ?? findTypeSchema(field.spelType ?? field.type, schema);
    return {
      fields: { ...(type?.fields ?? {}), ...inlineFields },
      methods: type?.methods ?? {},
    };
  }

  function findTypeSchema(typeName: string, schema: ContextSchema): TypeSchema | undefined {
    if (!typeName) return undefined;
    const direct = schema.types[typeName];
    if (direct) return direct;
    const simple = simpleTypeName(typeName);
    for (const [name, type] of Object.entries(schema.types)) {
      if (type.className === typeName) return type;
      if (simpleTypeName(name) === simple) return type;
      if (type.className && simpleTypeName(type.className) === simple) return type;
    }
    return undefined;
  }

  function simpleTypeName(name: string): string {
    const dot = name.lastIndexOf('.');
    return dot >= 0 ? name.slice(dot + 1) : name;
  }
}
