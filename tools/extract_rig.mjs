// assets/models/character.glb -> assets/game/rig.json: odam skeleti.
// (Asl fayldagi tana to'ri bo'laklarga ajralgan, tana src/person.ts da, harakatlar src/motion.ts da quriladi.)
import fs from 'node:fs';
const root = new URL('../', import.meta.url);
const b = fs.readFileSync(new URL('assets/models/character.glb', root));
const n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n));
const r4 = (v) => +v.toFixed(4) || 0, id = (s) => s.replace('.', '');
const joints = j.skins[0].joints, parent = new Map(j.nodes.flatMap((x, i) => (x.children ?? []).map((c) => [c, i])));
const depth = (i) => (parent.has(i) ? 1 + depth(parent.get(i)) : 0);
const order = [...joints].sort((a, c) => depth(a) - depth(c));
const bones = order.map((i) => ({ name: id(j.nodes[i].name), parent: order.indexOf(parent.get(i)), t: (j.nodes[i].translation ?? [0, 0, 0]).map(r4), q: (j.nodes[i].rotation ?? [0, 0, 0, 1]).map(r4) }));
const out = JSON.stringify({ bones });
fs.writeFileSync(new URL('assets/game/rig.json', root), out);
console.log(`rig.json: ${bones.length} suyak, ${Math.round(out.length / 1024)} KB`);
