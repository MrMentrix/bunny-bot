// The animated picture of a giveaway post: the materials follow the prize, the colour follows the highest neighbourhood that can enter.
// Files: assets/giveaway/<materials>-<neighbourhood>.gif
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "giveaway");
const MATERIALS = {
  bem: /\bBEMs?\b|\bbarn\b|\bbolts?\b|\bplanks?\b|\bduct tapes?\b/i,
  sem: /\bSEMs?\b|\bsilo\b|\bnails?\b|\bscrews?\b|\bwood(en)? panels?\b/i,
  land: /\bLEMs?\b|\bland\b|\bdeeds?\b|\bmallets?\b|\bstakes?\b/i,
};
// Highest first; guests only count when nobody else can enter.
export const COLORS = [
  ["sugar", "1544221467271761970"],
  ["honey", "1544222283818737804"],
  ["fudge", "1544222918345629758"],
  ["butter", "1544223178467835944"],
  ["cream", "1544223386924753006"],
  ["guest", "1556457667218907216"],
];

// Prizes with materials of several kinds, or none of them, get the mixed picture.
export function pictureFor(prize, roleIds) {
  const found = Object.keys(MATERIALS).filter((key) => MATERIALS[key].test(prize));
  const color = COLORS.find(([, id]) => roleIds?.includes(id))?.[0] ?? "sugar";
  return `${found.length === 1 ? found[0] : "mix"}-${color}.gif`;
}
export const pictureFile = (name) => ({ attachment: path.join(dir, name), name });
