import { readFile, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { hashData } from '../js/core/CanonicalData.js';

const args=process.argv.slice(2), options={},inputs=[];
for (const arg of args) {
  const m=/^--(out|name|input)=(.+)$/.exec(arg);
  if (!m || m[1]!=='input' && options[m[1]]) throw new Error('Use --name, --out and repeated --input=cohort/directory.');
  if (m[1]==='input') inputs.push(m[2]);else options[m[1]]=m[2];
}
if (!inputs.length || inputs.length>256 || !options.out) throw new Error('Choose one to 256 evidence directories and a new output.');
const round=x=>Number.isFinite(x)?Number(x.toPrecision(7)):null;
const counts={}, seen=new Set(),reports=[];
const count=k=>{ counts[k]=(counts[k]||0)+1; };
for (const input of inputs.sort()) {
  const path=join(input,'report.json');
  if ((await stat(path)).size>64*1048576) throw new Error('Report exceeds size limit');
  const {report,environment,browserErrors}=JSON.parse(await readFile(path,'utf8')), {reportHash,...data}=report;
  const limit={maxBytes:16*1048576,maxNodes:1000000};
  // Older JSON.stringify envelopes could erase negative zero. Recover only
  // byte-verified individual rows, and require the entire original report hash.
  const plan=JSON.parse(await readFile(join(input,'plan.json'),'utf8')), {planHash,...planData}=plan;
  if (planHash!==report.planHash || planHash!==await hashData(planData,limit)) throw new Error('Mismatched plan '+input);
  let recoveredRows=0,recoveredDefaults=0;
  if (reportHash!==await hashData(data,limit)) {
    for (const macro of report.macroCoverage) {
      const original=plan.macroIntents.find(m=>m.id===macro.id);
      if (Object.is(original?.default01,-0) && Object.is(macro.default01,0)) {macro.default01=-0;recoveredDefaults++;}
    }
    for (const [index,row] of report.results.entries()) {
      const {caseHash,...fields}=row;
      if (caseHash===await hashData(fields)) continue;
      if (!/^case:\d+$/.test(row.case.id)) throw new Error('Invalid case ID');
      const original=JSON.parse(await readFile(join(input,row.case.id.replace(':','-')+'.json'),'utf8'));
      if (caseHash!==await hashData(original) || await hashData(JSON.parse(JSON.stringify(original)))!==await hashData(fields))
        throw new Error('Case content changed '+input);
      report.results[index]={...original,caseHash};recoveredRows++;
    }
  }
  if (seen.has(reportHash) || browserErrors.length || reportHash!==await hashData(data,limit) ||
      report.coverage.expectedCases!==report.results.length || report.coverage.stopReason) throw new Error('Duplicate, changed or incomplete evidence '+input);
  seen.add(reportHash);
  const id=report.source.patchIdentity, rows=report.results, reasons={},fixtureIds={};
  for (const r of rows) {
    count('cases');
    if (r.artifact) count('renders');
    const failures=r.failure?[r.failure.code||r.failure.message]:r.digitalReceipt?.findings||[];
    if (!failures.length) count('noFindings');
    for (const f of failures) {count(f);reasons[f]=(reasons[f]||0)+1;}
    fixtureIds[r.case.fixtureHash]=r.sourceFixture.id;
  }
  const macros=report.macroCoverage.map(m=>({id:m.id,intent:m.intent,targets:m.targets.map(t=>t.parameter),
    observations:m.comparisons.map(c=>{
      const [hash,rate]=c.fixtureAndRate.split(':'),d=c.measuredDifference;
      const points=[0,0.5,1].map(value=>{
        const row=rows.find(r=>r.case.role==='macro-endpoint' && r.case.fixtureHash===hash && r.case.sampleRate===Number(rate) && r.case.controls.macros[m.id]===value);
        if (!row) throw new Error('Missing macro point in '+input);
        const metrics=row.digitalReceipt?.metrics, target=row.admissionReceipt?.effectiveTargets?.[0]?.values;
        return [value,row.case.id,metrics?round(metrics.peak):null,metrics?round(metrics.rms):null,round(metrics?.spectralCentroidHz),
          m.targets.map(t=>round(target?.[t.parameter])),row.failure?.code??row.digitalReceipt?.findings??null];
      });
      return {fixture:fixtureIds[hash],rate:Number(rate),state:c.state,points,nearDuplicate:d?.nearDuplicate??null,spectrumDistance:round(d?.spectrumDistance),
        temporalDistance:round(d?.temporalDistance),levelDifferenceDb:round(d?.levelDifferenceDb)};
    })}));
  const controls=rows.filter(r=>r.case.role!=='macro-endpoint').map(r=>[r.case.id,r.case.role,r.sourceFixture.id,
    r.semanticReceipt?.begins??null,round(r.digitalReceipt?.metrics.peak),round(r.digitalReceipt?.metrics.rms),round(r.digitalReceipt?.metrics.spectralCentroidHz),
    round(r.digitalReceipt?.repeat?.maximumAbsoluteError),round(r.digitalReceipt?.panic?.postPanicPeak),r.failure?.code??r.digitalReceipt?.findings??null]);
  reports.push({id,recoveredRows,recoveredDefaults,definition:report.definitionHash,build:report.applicationBuildId,reportHash,planHash,browser:environment.browserVersion,
    fixtures:plan.fixtures.filter(f=>fixtureIds[f.fixtureHash] && f.physicalTakeEvidence).map(f=>({id:f.id,hash:f.fixtureHash,profile:f.captureProfile,observed:f.observed})),
    rate:rows[0].case.sampleRate,technicalFailures:report.acceptance.technicalFailures,reasons,controls,macros});
}
const summary={schema:'sound-endpoint-review/v1',agent:options.name,
  scope:'Offline 48 kHz desktop diagnostic subsets. Includes superseded revisions, negative admission observations and explicit zero excitation. Missing physical bindings remain flagged on authored controls. Each row refers to its own build. No continuous-domain, device or listening qualification.',
  reproduce:'Use create-sound-qualification-fixtures --profile for each listed physical profile, then qualify-sound-content --sample-rates=48000 --include-macro-grid=false with --control-profile=endpoints for the controls or tactile traces and --control-profile=physical for motion and single-strike traces.',
  controlColumns:['case','role','fixture','begins','peak','rms','centroidHz','repeatMaximumError','postPanicPeak','findingsOrRefusal'],
  pointColumns:['normalized','case','peak','rms','centroidHz','firstOnsetValuesInTargetOrder','findingsOrRefusal'],
  counts,reportCount:reports.length};
await writeFile(options.out,JSON.stringify(summary,null,2).slice(0,-2)+',\n  "reports": [\n'+reports.map(r=>'    '+JSON.stringify(r)).join(',\n')+'\n  ]\n}\n',{flag:'wx'});
console.log(summary.counts);
