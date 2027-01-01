// The animated picture of a giveaway post: the items follow the prize, the colour follows the highest neighbourhood that can enter.
// Expansion materials have ready files (assets/giveaway/<materials>-<neighbourhood>.gif), everything else is drawn for the post.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { itemsFor } from "./giveawayItems.js";
import { renderGiveaway } from "./giveawayRender.js";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "giveaway");
const MATERIALS = {
  bem: /\bBEMs?\b|\bbarn\b|\bbolts?\b|\bplanks?\b|\bduct tapes?\b/i,
  sem: /\bSEMs?\b|\bsilo\b|\bnails?\b|\bscrews?\b|\bwood(en)? panels?\b/i,
  land: /\bLEMs?\b|\bland\b|\bdeeds?\b|\bmallets?\b|\bstakes?\b/i,
};
// Highest first; guests only count when nobody else can enter.
export const COLORS = [
  ["sugar", "1544221467271761970", "#ff4db8"],
  ["honey", "1544222283818737804", "#ffc107"],
  ["fudge", "1544222918345629758", "#b5713f"],
  ["butter", "1544223178467835944", "#a855f7"],
  ["cream", "1544223386924753006", "#2ea8ff"],
  ["guest", "1556457667218907216", "#69ff6a"],
];

const colorFor = (roleIds) => COLORS.find(([, id]) => roleIds?.includes(id)) ?? COLORS[0];

// Prizes with materials of several kinds, or none of them, get the mixed picture.
export function pictureFor(prize, roleIds) {
  const found = Object.keys(MATERIALS).filter((key) => MATERIALS[key].test(prize));
  const [color] = colorFor(roleIds);
  return `${found.length === 1 ? found[0] : "mix"}-${color}.gif`;
}
export const pictureFile = (name) => ({ attachment: path.join(dir, name), name });

// Files to draw for this prize, or null if one of the ready pictures fits.
const MATERIAL_FILES = new Set(["bolt", "tape", "plank", "nail", "screw", "panel", "deed", "mallet", "stake"].map((name) => path.join(dir, "items", `${name}.png`)));
export function drawnItems(prize) {
  const files = itemsFor(prize);
  return files?.some((file) => !MATERIAL_FILES.has(file)) ? files : null;
}

// Resolves to { name, file } for a new post. If the drawing fails, the giveaway still gets a ready picture.
export async function makePicture(prize, roleIds) {
  const files = drawnItems(prize);
  if (files) {
    try {
      const name = "giveaway.gif";
      return { name, file: { attachment: await renderGiveaway(colorFor(roleIds)[2], files), name } };
    } catch (error) {
      console.error("Could not draw the giveaway picture:", error.message);
    }
  }
  const name = files ? pictureFor("", roleIds) : pictureFor(prize, roleIds);
  return { name, file: pictureFile(name) };
}
