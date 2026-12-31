import { SpelExpressionParser } from '../spel-expression-parser.js';

/**
 * Options for SpEL expression formatting.
 */
export interface FormatOptions {
  indentSize?: number;
  spacing?: 'always' | 'compact';
  maxLineWidth?: number;
}

const DEFAULT_OPTIONS: Required<FormatOptions> = {
  indentSize: 2,
  spacing: 'always',
  maxLineWidth: 120,
};

export namespace SpelFormatter {
  export function format(expression: string, options?: FormatOptions): string {
    const opts = { ...DEFAULT_OPTIONS, ...options };
    try {
      const parser = new SpelExpressionParser();
      const ast = parser.parseRaw(expression);
      const formatted = ast.toStringAST();
      if (opts.spacing === 'compact') {
        return compactSpaces(formatted);
      }
      return formatted;
    } catch {
      return SpelFormatter.minify(expression);
    }
  }

  export function minify(expression: string): string {
    let inString: string | null = null;
    let result = '';
    for (let i = 0; i < expression.length; i++) {
      const ch = expression[i] ?? '';
      const prev = result[result.length - 1];
      if (inString === null) {
        if (ch === "'" || ch === '"') inString = ch;
      } else if (ch === inString) {
        // SpEL escapes a delimiter by doubling it (`'it''s'`); a backslash is an
        // ordinary character, so `'a\'` is a complete literal and the spaces of
        // whatever follows it are still outside the string.
        if (expression[i + 1] === inString) {
          result += ch + ch;
          i++;
          continue;
        }
        inString = null;
      }
      if (inString !== null) {
        result += ch;
        continue;
      }
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        if (prev && prev !== ' ' && isTokenChar(prev)) {
          result += ' ';
        }
        continue;
      }
      result += ch;
    }
    return result.trim();
  }

  export function semanticallyEqual(a: string, b: string): boolean {
    try {
      const parser = new SpelExpressionParser();
      return parser.parseRaw(a).toStringAST() === parser.parseRaw(b).toStringAST();
    } catch {
      return SpelFormatter.minify(a) === SpelFormatter.minify(b);
    }
  }

  function compactSpaces(expr: string): string {
    return expr
      .replace(/\s*([+\-*/%=<>!&|^?:.,;()[\]{}])\s*/g, '$1')
      .replace(/\s+(and|or|not|eq|ne|lt|gt|le|ge|mod|matches|between|instanceof|new)\s+/gi, ' $1 ')
      .trim();
  }

  function isTokenChar(ch: string): boolean {
    return /[\w#@]/.test(ch);
  }
}
