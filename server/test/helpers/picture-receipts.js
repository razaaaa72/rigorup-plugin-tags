import { registerPicture } from '../../dist/pictures/approval.js';
export async function seedPictureReceipts(ctx) {
  const base='https://sb.example.test/storage/v1/object/public/question-images/u1/';
  for(const name of ['cell-1.png','graph.png','diagram.png','drawn-1.png','drawn-9.png'])
    await registerPicture(ctx.config.stateDir,base+name);
}
