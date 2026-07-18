// The path microscope's driver (design/07): owns a dedicated GPU renderer
// instance per (scene, engine) so traced waves never pollute the live view's
// film, produces the two transcripts of a path identity, and runs the fork
// protocol between them. The CPU side goes through renderSample's real
// per-sample contract (transcribeSample); the GPU side through the engine's
// traceSample dump. Comparison is reference/'s compareTranscripts — this
// module only plumbs.

import { PinholeCamera, type PinholeCameraSpec } from '../endpoints';
import type { DeviceContext } from '../engine/device';
import { R0Renderer } from '../engine/r0';
import { WavefrontRenderer } from '../engine/wavefront';
import { packScene } from '../engine/scene-pack';
import {
  compareTranscripts,
  transcribeSample,
  type ForkReport,
  type PathTranscript,
  type Scene,
} from '../reference';
import type { CieObserver } from '../spectral';

export type EngineKind = 'r0' | 'r1' | 'r2';

export interface MicroscopeOptions {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly maxDepth: number;
}

export interface MicroscopeResult {
  readonly px: number;
  readonly py: number;
  readonly sampleIndex: number;
  readonly engine: EngineKind;
  readonly cpu: PathTranscript;
  readonly gpu: PathTranscript;
  readonly report: ForkReport;
}

export interface ScanRow {
  readonly sampleIndex: number;
  readonly forkKind: string | null;
  readonly forkBounce: number | null;
  readonly cpuBounces: number;
  readonly gpuBounces: number;
  /** Per-lane |Δ| between the two radiance estimates, summed over lanes. */
  readonly radianceDelta: number;
}

export interface ScanResult {
  readonly px: number;
  readonly py: number;
  readonly engine: EngineKind;
  readonly rows: readonly ScanRow[];
  /** Full detail for every forked sample. */
  readonly forked: readonly MicroscopeResult[];
}

export class Microscope {
  private readonly camera: PinholeCamera;
  private readonly gpu: R0Renderer | WavefrontRenderer;

  constructor(
    private readonly ctx: DeviceContext,
    private readonly scene: Scene,
    cameraSpec: PinholeCameraSpec,
    private readonly observer: CieObserver,
    readonly engine: EngineKind,
    private readonly options: MicroscopeOptions,
  ) {
    this.camera = new PinholeCamera(cameraSpec);
    const packed = packScene(scene, observer);
    this.gpu =
      engine === 'r0'
        ? R0Renderer.create(ctx, packed, cameraSpec, options)
        : WavefrontRenderer.create(ctx, packed, cameraSpec, options, engine, 'aos');
  }

  async inspect(px: number, py: number, sampleIndex: number): Promise<MicroscopeResult> {
    const cpu = transcribeSample(
      this.scene,
      this.camera,
      this.observer,
      px,
      py,
      sampleIndex,
      this.options,
    );
    const gpu = await this.gpu.traceSample(px, py, sampleIndex);
    const report = compareTranscripts(cpu, gpu, {
      maxDepth: this.options.maxDepth,
      wavefrontB: this.engine !== 'r0',
    });
    return { px, py, sampleIndex, engine: this.engine, cpu, gpu, report };
  }

  /** Re-trace every sample of one pixel and fork-check each — the film
   * stores only sums, so per-sample dissection is always a re-trace. */
  async scan(px: number, py: number, spp: number): Promise<ScanResult> {
    const rows: ScanRow[] = [];
    const forked: MicroscopeResult[] = [];
    for (let s = 0; s < spp; s++) {
      const result = await this.inspect(px, py, s);
      const delta = result.cpu.radiance.reduce(
        (sum, lane, i) => sum + Math.abs(lane - result.gpu.radiance[i]!),
        0,
      );
      rows.push({
        sampleIndex: s,
        forkKind: result.report.fork?.kind ?? null,
        forkBounce: result.report.fork?.bounce ?? null,
        cpuBounces: result.cpu.bounces.length,
        gpuBounces: result.gpu.bounces.length,
        radianceDelta: delta,
      });
      if (result.report.fork) forked.push(result);
    }
    return { px, py, engine: this.engine, rows, forked };
  }
}

// --- Presentation: a compact side-by-side table for the twins page. ---

function fmt(v: number | null | undefined, digits = 6): string {
  if (v === null || v === undefined) return '·';
  if (Number.isInteger(v)) return String(v);
  return v.toPrecision(digits);
}

function vec(v: { x: number; y: number; z: number } | null | undefined): string {
  if (!v) return '·';
  return `(${fmt(v.x)}, ${fmt(v.y)}, ${fmt(v.z)})`;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function eventCell(t: PathTranscript, bounce: number): string {
  const e = t.bounces[bounce]?.event;
  if (!e) return '·';
  if (e.kind === 'absorbed') return 'absorbed';
  if (e.kind === 'continuous') return `diffuse pdf=${fmt(e.pdfSolidAngle)}`;
  const comparand = e.uLobe !== null ? ` u=${fmt(e.uLobe, 9)} F=${fmt(e.fresnelF, 9)}` : '';
  return `${e.lobe}${comparand}`;
}

/** Render one inspection as an HTML fragment: identity line, fork verdict,
 * then the per-bounce side-by-side table with the fork row highlighted. */
export function renderInspectionHtml(result: MicroscopeResult): string {
  const { cpu, gpu, report } = result;
  const lines: string[] = [];
  lines.push(
    `<div class="scope-head">path (${result.px}, ${result.py}) sample ${result.sampleIndex} — ` +
      `cpu (f64) vs ${result.engine} (f32) — λ = ${cpu.lambdas.map((l) => l.toFixed(1)).join(' / ')} nm</div>`,
  );
  if (report.fork) {
    lines.push(
      `<div class="scope-fork">FORK — ${report.fork.kind} at bounce ${report.fork.bounce}: ` +
        `${esc(report.fork.description)}` +
        (report.fork.ulpGap !== null ? ` (comparand gap ${fmt(report.fork.ulpGap)} ulps)` : '') +
        `</div>`,
    );
  } else {
    const worst = Object.entries(report.maxRelByField).sort((a, b) => b[1] - a[1])[0];
    lines.push(
      `<div class="scope-agree">structurally identical over ${report.comparedBounces} bounces — ` +
        `worst field diff ${worst ? `${esc(worst[0])} at ${worst[1].toExponential(2)} rel` : 'none'}</div>`,
    );
  }
  for (const note of report.notes) lines.push(`<div class="scope-note">${esc(note)}</div>`);

  const rows: string[] = [];
  rows.push(
    '<tr><th>b</th><th>side</th><th>hit</th><th>t</th><th>position</th>' +
      '<th>emissive</th><th>nee</th><th>event</th><th>roulette</th></tr>',
  );
  const bounceCount = Math.max(cpu.bounces.length, gpu.bounces.length);
  for (let i = 0; i < bounceCount; i++) {
    const forkClass = report.fork?.bounce === i ? ' class="fork-row"' : '';
    for (const [label, t] of [
      ['cpu', cpu],
      ['gpu', gpu],
    ] as const) {
      const b = t.bounces[i];
      const hit = b?.hit;
      const nee = b?.nee;
      const neeText = nee
        ? nee.occluded === null
          ? 'behind light'
          : nee.occluded
            ? 'blocked'
            : `pdf_sa=${fmt(nee.pdfSolidAngle)} w=${fmt(nee.misWeight)}`
        : '·';
      const roulette = b?.roulette
        ? `${b.roulette.survived ? 'lives' : 'dies'} u=${fmt(b.roulette.u, 9)} q=${fmt(b.roulette.q, 9)}`
        : '·';
      rows.push(
        `<tr${forkClass}><td>${i}</td><td>${label}</td>` +
          `<td>${b ? (hit ? `prim ${hit.prim}${hit.secondTriangle ? 'b' : ''}` : 'miss') : '·'}</td>` +
          `<td>${fmt(hit?.t, 8)}</td><td>${vec(hit?.position)}</td>` +
          `<td>${b?.emissive ? `w=${fmt(b.emissive.misWeight)}` : '·'}</td>` +
          `<td>${neeText}</td><td>${t.bounces[i] ? eventCell(t, i) : '·'}</td><td>${roulette}</td></tr>`,
      );
    }
  }
  lines.push(`<table class="scope-table">${rows.join('')}</table>`);
  lines.push(
    `<div class="scope-note">terminal: cpu ${cpu.terminal}, gpu ${gpu.terminal} — ` +
      `radiance Σ|Δ| ${cpu.radiance
        .reduce((s, lane, i) => s + Math.abs(lane - gpu.radiance[i]!), 0)
        .toExponential(3)}</div>`,
  );
  return lines.join('\n');
}

/** Render a scan summary: one line per sample, forked samples in full. */
export function renderScanHtml(scan: ScanResult): string {
  const lines: string[] = [];
  const forkedCount = scan.rows.filter((r) => r.forkKind !== null).length;
  lines.push(
    `<div class="scope-head">scan (${scan.px}, ${scan.py}) — ${scan.rows.length} samples, ` +
      `${forkedCount} forked — engine ${scan.engine}</div>`,
  );
  lines.push(
    `<div class="scope-scan">${scan.rows
      .map((r) =>
        r.forkKind === null
          ? `<span>s${r.sampleIndex} agree</span>`
          : `<span class="scope-fork">s${r.sampleIndex} ${r.forkKind}@b${r.forkBounce}</span>`,
      )
      .join(' · ')}</div>`,
  );
  for (const result of scan.forked) lines.push(renderInspectionHtml(result));
  return lines.join('\n');
}
