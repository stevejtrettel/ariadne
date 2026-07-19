// Probe runner page. Each probe is a button; results accumulate on the page
// and in the JSON box for transcription into docs/design/02-platform-probes.md.

import spectralWgsl from '../spectral/spectral.wgsl?raw';
import geometryWgsl from '../geometry/geometry.wgsl?raw';
import propagatorWgsl from '../propagator/propagator.wgsl?raw';
import materialsWgsl from '../materials/materials.wgsl?raw';
import endpointsWgsl from '../endpoints/endpoints.wgsl?raw';
import reflectanceCsv from '../../../data/cornell-box/reflectance.csv?raw';
import lightEmissionCsv from '../../../data/cornell-box/light-emission.csv?raw';
import cieCsv from '../../../data/cie/CIE_xyz_1931_2deg.csv?raw';
import { spectralMirrorSuite } from '../spectral/mirror';
import { geometryMirrorSuite } from '../geometry/mirror';
import { propagatorMirrorSuite } from '../propagator/mirror';
import { materialsMirrorSuite } from '../materials/mirror';
import { endpointsMirrorSuite } from '../endpoints/mirror';
import { acquireDevice, type DeviceContext } from '../engine/device';
import { runMirrorSuite } from './harness/parity';
import { Reporter } from './harness/report';
import { runP1 } from './p1-sampling-mirror/p1';
import { runP2 } from './p2-dispatch-overhead/p2';
import { runP3 } from './p3-queue-idiom/p3';
import { runP4 } from './p4-bandwidth/p4';
import { runP5 } from './p5-split-vs-fused/p5';
import { runP5b } from './p5b-realistic-divergence/p5b';
import { runP5c } from './p5c-optimization-ladder/p5c';
import { runP7 } from './p7-film-splat/p7';
import { runRLadder } from './r-ladder/rladder';

const capabilitiesEl = document.getElementById('capabilities')!;
const buttonsEl = document.getElementById('buttons')!;
const resultsEl = document.getElementById('results')!;
const jsonEl = document.getElementById('json') as HTMLTextAreaElement;

async function main(): Promise<void> {
  let ctx: DeviceContext;
  try {
    ctx = await acquireDevice();
  } catch (error) {
    capabilitiesEl.textContent = `WebGPU unavailable: ${String(error)}`;
    return;
  }
  capabilitiesEl.textContent =
    `${ctx.report.vendor} ${ctx.report.architecture} — features: ${ctx.report.features.join(', ')}\n` +
    `timestamps: ${ctx.hasTimestamps ? 'yes (note: quantized to 100µs unless the WebGPU Developer Features flag is on)' : 'no'}`;

  const reporter = new Reporter(resultsEl, ctx.report);

  const probes: [string, (ctx: DeviceContext, r: Reporter) => Promise<unknown>][] = [
    ['P1 sampling mirror', runP1],
    ['P2 dispatch overhead', runP2],
    ['P3 queue idiom', runP3],
    ['P4 bandwidth curve', runP4],
    ['P5 split vs fused', runP5],
    ['P5b realistic divergence', runP5b],
    ['P5c optimization ladder', runP5c],
    ['P7 film splat idiom', runP7],
    [
      'Parity — spectral twin',
      (c, r) =>
        runMirrorSuite(
          c,
          r,
          spectralMirrorSuite({ spectralWgsl, reflectanceCsv, lightEmissionCsv, cieCsv }),
        ),
    ],
    ['Parity — geometry twin', (c, r) => runMirrorSuite(c, r, geometryMirrorSuite(geometryWgsl))],
    [
      'Parity — propagator twin',
      (c, r) => runMirrorSuite(c, r, propagatorMirrorSuite(propagatorWgsl)),
    ],
    [
      'Parity — materials twin',
      (c, r) => runMirrorSuite(c, r, materialsMirrorSuite(materialsWgsl)),
    ],
    [
      'Parity — endpoints twin',
      (c, r) => runMirrorSuite(c, r, endpointsMirrorSuite(endpointsWgsl)),
    ],
    ['R-ladder (experiments 001/002)', runRLadder],
  ];

  const allButtons: HTMLButtonElement[] = [];
  for (const [label, run] of probes) {
    const button = document.createElement('button');
    button.textContent = label;
    button.addEventListener('click', () => {
      void (async () => {
        allButtons.forEach((b) => (b.disabled = true));
        reporter.note(`— ${label} —`);
        try {
          await run(ctx, reporter);
        } catch (error) {
          reporter.note(`${label} threw: ${String(error)}`);
        }
        jsonEl.value = reporter.json();
        allButtons.forEach((b) => (b.disabled = false));
      })();
    });
    allButtons.push(button);
    buttonsEl.append(button);
  }

  const runAll = document.createElement('button');
  runAll.textContent = 'Run all';
  runAll.addEventListener('click', () => {
    void (async () => {
      allButtons.forEach((b) => (b.disabled = true));
      runAll.disabled = true;
      for (const [label, run] of probes) {
        reporter.note(`— ${label} —`);
        try {
          await run(ctx, reporter);
        } catch (error) {
          reporter.note(`${label} threw: ${String(error)}`);
        }
        jsonEl.value = reporter.json();
      }
      allButtons.forEach((b) => (b.disabled = false));
      runAll.disabled = false;
    })();
  });
  buttonsEl.append(runAll);

  // Headless/automated runs: ?autorun runs everything (or ?autorun=P3 one
  // probe) and prints the JSON to the console between sentinels.
  const autorun = new URLSearchParams(location.search).get('autorun');
  if (autorun !== null) {
    const selected = probes.filter(([label]) => autorun === '' || label.startsWith(autorun));
    for (const [label, run] of selected) {
      reporter.note(`— ${label} —`);
      try {
        await run(ctx, reporter);
      } catch (error) {
        reporter.note(`${label} threw: ${String(error)}`);
      }
    }
    jsonEl.value = reporter.json();
    console.log('PROBES_JSON_BEGIN');
    console.log(reporter.json());
    console.log('PROBES_JSON_END');
    window.close(); // lets a headless browser exit as soon as the run is done
  }
}

void main();
