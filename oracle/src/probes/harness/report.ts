// Result reporting: rows on the page plus copyable JSON, each stamped with
// the device context (methodology rule 4: a number without its device is noise).

import type { CapabilityReport } from '../../engine/device';

export interface ResultRow {
  readonly probe: string;
  readonly case: string;
  readonly params: Record<string, string | number | boolean>;
  readonly numbers: Record<string, number | string>;
}

export class Reporter {
  private readonly rows: ResultRow[] = [];

  constructor(
    private readonly container: HTMLElement,
    private readonly capabilities: CapabilityReport,
  ) {}

  log(row: ResultRow): void {
    this.rows.push(row);
    const line = document.createElement('div');
    line.className = 'row';
    const numbers = Object.entries(row.numbers)
      .map(([k, v]) => `${k}=${typeof v === 'number' ? formatNumber(v) : v}`)
      .join('  ');
    const params = Object.entries(row.params)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(' ');
    line.textContent = `[${row.probe}] ${row.case}  (${params})  →  ${numbers}`;
    this.container.append(line);
    console.log(`PROBE ${line.textContent}`); // live progress for headless runs
  }

  note(text: string): void {
    const line = document.createElement('div');
    line.className = 'note';
    line.textContent = text;
    this.container.append(line);
    console.log(`PROBE ${text}`);
  }

  /** Full JSON payload for transcription into design/02's results section. */
  json(): string {
    return JSON.stringify({ capabilities: this.capabilities, rows: this.rows }, null, 2);
  }
}

function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  if (v !== 0 && Math.abs(v) < 0.01) return v.toExponential(3);
  return v.toFixed(v >= 100 ? 0 : 3);
}
