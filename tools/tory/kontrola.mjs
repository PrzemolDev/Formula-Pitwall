/** Wypisuje wynik kontroli toru albo wszystkich torów z folderu tory: npm run tor -- sprawdz [tor] */
import { fileURLToPath } from 'node:url';
import { checkTrack, trackFolders } from './sprawdz.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
let wrong = 0;
for (const id of process.argv[2] ? [process.argv[2]] : trackFolders(root)) {
  const list = await checkTrack(root, id);
  wrong += list.length;
  console.log(list.length ? `${id}: ${list.length} do poprawy` : `${id}: w porządku`);
  for (const line of list) console.log(`  ${line}`);
}
process.exit(wrong ? 1 : 0);
