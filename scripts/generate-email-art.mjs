import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const jobs = [
  { svg: 'public/email/art-interest.svg', png: 'public/email/art-interest.png', width: 600 },
  { svg: 'public/email/art-message.svg', png: 'public/email/art-message.png', width: 600 },
];

for (const job of jobs) {
  const svg = readFileSync(job.svg, 'utf8');
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: job.width } });
  const png = resvg.render().asPng();
  writeFileSync(job.png, png);
  console.log(`wrote ${job.png} (${png.byteLength} bytes)`);
}