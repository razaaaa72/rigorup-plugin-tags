import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCanvas} from '@napi-rs/canvas';

// A local protocol fixture only. It is deliberately a diagram, not a photograph.
const dir=await mkdtemp(join(tmpdir(),'rigorup-routing-'));
const canvas=createCanvas(160,120),g=canvas.getContext('2d');
g.fillStyle='white';g.fillRect(0,0,160,120);
g.strokeStyle='#222';g.lineWidth=3;g.strokeRect(30,25,100,70);
g.beginPath();g.moveTo(30,60);g.lineTo(130,60);g.stroke();
g.fillStyle='#222';g.fillRect(75,20,10,10);
const path=join(dir,'protocol-diagram.png');
await writeFile(path,await canvas.encode('png'),{flag:'wx',mode:0o600});
process.stdout.write(path+'\n');
