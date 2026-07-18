// The assembler is cat plus one platform-mandated transformation: enable
// directives hoisted to the top, deduplicated, order otherwise preserved.
import { describe, expect, it } from 'vitest';
import { assembleShader } from '../../src/engine/assemble';

describe('engine/assemble', () => {
  it('concatenates snippets in order', () => {
    const out = assembleShader(['fn a() {}', 'fn b() {}']);
    expect(out.indexOf('fn a')).toBeLessThan(out.indexOf('fn b'));
  });

  it('hoists enable directives to the top and deduplicates', () => {
    const out = assembleShader([
      'fn a() {}',
      'enable subgroups;\nfn b() {}',
      'enable f16;\nenable subgroups;\nfn c() {}',
    ]);
    const lines = out.trim().split('\n').filter(Boolean);
    expect(lines[0]).toBe('enable subgroups;');
    expect(lines[1]).toBe('enable f16;');
    expect(out.match(/enable subgroups;/g)).toHaveLength(1);
    expect(out.indexOf('fn a')).toBeLessThan(out.indexOf('fn b'));
    expect(out.indexOf('fn b')).toBeLessThan(out.indexOf('fn c'));
  });

  it('leaves directive-free snippets untouched apart from joining', () => {
    expect(assembleShader(['fn only() {}'])).toBe('fn only() {}\n');
  });
});
