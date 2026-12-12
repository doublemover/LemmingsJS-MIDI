import { qualifySoundContent } from './QualifySoundContent.js';

const { passed, ...summary } = await qualifySoundContent(process.argv.slice(2));
console.log(JSON.stringify(summary, null, 2));
if (!passed) process.exitCode = 1;
