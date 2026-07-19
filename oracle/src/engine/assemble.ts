// Shader assembly: ordered concatenation of hand-written WGSL snippets.
// Deliberately `cat`, not codegen (design/00: the first tracer is hand-written
// WGSL; no module graphs, no variants). The one transformation performed is
// mandated by the platform: `enable` directives must precede all other
// declarations in a module (milestone-0 lesson, design/02), so any directive
// appearing in any snippet is hoisted to the top, deduplicated, in first-
// appearance order.

const ENABLE_DIRECTIVE = /^\s*enable\s+[^;]+;\s*$/gm;

export function assembleShader(snippets: readonly string[]): string {
  const enables: string[] = [];
  const bodies: string[] = [];
  for (const snippet of snippets) {
    for (const match of snippet.matchAll(ENABLE_DIRECTIVE)) {
      const directive = match[0].trim();
      if (!enables.includes(directive)) enables.push(directive);
    }
    bodies.push(snippet.replace(ENABLE_DIRECTIVE, '').trim());
  }
  return [...enables, ...bodies].join('\n\n') + '\n';
}
