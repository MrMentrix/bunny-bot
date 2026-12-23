// Groups the item catalogue by the building that makes it, for the /request pickers.
// Discord select menus hold at most 25 options, so bigger groups are split into numbered pages.
import { ITEMS } from "./itemCatalog.js";

const GROUPS = [
  ["Bakery", "Bread|Corn bread|Cookie|Pancake|Banana bread|Banana pancakes|Potato bread|Blackberry muffin|Raspberry muffin|Honey toast|Goat cheese toast"],
  ["Pie Oven", "Apple pie|Bacon pie|Carrot pie|Fish pie|Pumpkin pie|Feta pie|Pizza|Spicy pizza|Frutti di Mare pizza|Casserole|Baked potato"],
  ["Cake Oven", "Cream cake|Cheesecake|Strawberry cake|Chocolate cake|Fancy cake|Lemon cake|Potato feta cake|Honey apple cake|Carrot cake|Pineapple cake|Red berry cake"],
  ["Dairy", "Milk|Goat milk|Cream|Butter|Cheese|Goat cheese"],
  ["Sugar Mill", "White sugar|Brown sugar|Syrup|Toffee|Sesame brittle"],
  ["Jam Maker", "Apple jam|Blackberry jam|Cherry jam|Grape jam|Peach jam|Plum jam|Raspberry jam|Strawberry jam|Lemon curd"],
  ["Juice Press", "Apple juice|Berry juice|Carrot juice|Cherry juice|Grape juice|Orange juice|Pineapple juice|Tomato juice|Watermelon juice"],
  ["Smoothies & Tea", "Black sesame smoothie|Cucumber smoothie|Green smoothie|Mixed smoothie|Plum smoothie|Yogurt smoothie|Honey tea|Milk tea|Mint tea|Orange tea|Hot chocolate"],
  ["Popcorn Pot", "Popcorn|Buttered popcorn|Chili popcorn|Honey popcorn"],
  ["Grill & Sandwiches", "Bacon|Bacon and eggs|Hamburger|Hot dog|Tofu dog|Fish and chips|Grilled eggplant|Grilled onion|Lobster skewer|Eggplant parmesan|Cucumber sandwich|Sushi roll|Summer rolls"],
  ["Soups, Pasta & Sweets", "Bell pepper soup|Broccoli soup|Mushroom soup|Broccoli pasta|Mushroom pasta|Mushroom salad|Olive dip|Olive oil|Roasted tomatoes|Sesame ice cream|Vanilla ice cream"],
  ["Textiles", "Cotton fabric|Cotton shirt|Sweater|Blue sweater|Blue woolly hat|Violet dress|Wooly chaps"],
  ["Candles & Bouquets", "Raspberry candle|Strawberry candle|Bright bouquet|Rustic bouquet"],
  ["Smelter", "Iron bar|Silver bar|Gold bar|Platinum bar|Refined coal"],
  ["Crops", "Asparagus|Beetroot|Bell pepper|Black bean|Broccoli|Cabbage|Carrot|Chamomile|Chickpea|Chili pepper|Corn|Cotton|Cucumber|Eggplant|Garlic|Ginger|Indigo|Lettuce|Lily|Mint|Mushroom|Oats|Onion|Peony|Pineapple|Potato|Pumpkin|Rice|Sesame|Soybean|Strawberry|Sugarcane|Sunflower|Tea leaf|Tomato|Watermelon|Wheat"],
  ["Animal Products & Fruit", "Egg|Wool|Grapes"],
];

export const MAX_OPTIONS = 25;

// [{ id, label, items: [name] }] covering every catalogue item exactly once; leftovers land in "Other".
export function buildCategories(catalogNames = ITEMS.map((i) => i.name)) {
  const known = new Set(catalogNames);
  const used = new Set();
  const groups = GROUPS.map(([label, names]) => [label, names.split("|").filter((n) => known.has(n) && !used.has(n) && used.add(n))]);
  const rest = catalogNames.filter((n) => !used.has(n));
  if (rest.length) groups.push(["Other", rest]);
  const out = [];
  for (const [label, names] of groups) {
    if (!names.length) continue;
    const pages = Math.ceil(names.length / MAX_OPTIONS);
    const size = Math.ceil(names.length / pages);
    for (let p = 0; p < pages; p++) {
      out.push({ id: out.length, label: pages > 1 ? `${label} (${p + 1}/${pages})` : label, items: names.slice(p * size, (p + 1) * size) });
    }
  }
  return out;
}

export const CATEGORIES = buildCategories();
