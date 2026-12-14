// Short explanations for prize abbreviations. A giveaway whose prize matches shows the text in its embed.
export const TERMS = [
  { pattern: /\bBEM sets?\b/i, text: "**BEM set** = Barn Expansion Materials: 30 Bolts, 30 Planks and 29 Duct Tape." },
  { pattern: /\bBEMs?\b(?! sets?)/i, text: "**BEM** = Barn Expansion Materials: Bolts, Planks and Duct Tape, the items you need to upgrade your barn." },
  { pattern: /\bSEMs?\b/i, text: "**SEM** = Silo Expansion Materials: Nails, Screws and Wood Panels, the items you need to upgrade your silo." },
];

export const explain = (prize) => TERMS.filter((term) => term.pattern.test(prize)).map((term) => `ℹ️ ${term.text}`);
