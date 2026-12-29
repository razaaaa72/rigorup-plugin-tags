import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {totalmem,arch} from 'node:os';
import {multiscaleSimilarity} from '../dist/pictures/multiscale.js';
import {regionSimilarity,perceptualSimilarity} from '../dist/pictures/workflow.js';

const [first,second,...rest]=process.argv.slice(2);
if(!first || !second || rest.length) {
  process.stderr.write('Usage: node scripts/benchmark-image-matching.js <reference> <candidate>\n');
  process.exitCode=2;
} else {
  const [a,b]=await Promise.all([readFile(first),readFile(second)]);
  const timings={};
  for(const [name,fn] of [['global',perceptualSimilarity],['regions',regionSimilarity],['multiscale',multiscaleSimilarity]]) {
    const start=performance.now(), result=await fn(a,b);
    timings[name]={milliseconds:Math.round(performance.now()-start),result};
  }
  console.log(JSON.stringify({architecture:arch(),memory_gib:Math.round(totalmem()/2**30),
    rss_mib:Math.round(process.memoryUsage().rss/2**20),
    peak_rss_mib:Math.round(process.resourceUsage().maxRSS/1024),...timings},null,2));
}
