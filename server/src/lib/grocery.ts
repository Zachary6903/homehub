/** Lightweight grocery categorisation and common-item suggestions (no external service). */
export const CATEGORIES = ['Produce', 'Dairy & Eggs', 'Meat & Seafood', 'Bakery', 'Pantry', 'Frozen', 'Beverages', 'Snacks',
  'Household', 'Personal Care', 'Baby & Pets', 'Other'] as const;

const words: Record<string, string[]> = {
  'Produce': ['apple', 'banana', 'lettuce', 'tomato', 'onion', 'garlic', 'potato', 'carrot', 'pepper', 'spinach', 'avocado', 'lemon', 'lime',
    'berries', 'strawberr', 'blueberr', 'grape', 'orange', 'cucumber', 'broccoli', 'celery', 'mushroom', 'herb', 'cilantro', 'basil',
    'zucchini', 'kale', 'fruit', 'vegetable', 'ginger', 'corn', 'squash', 'pear', 'peach', 'melon'],
  'Dairy & Eggs': ['milk', 'cheese', 'yogurt', 'butter', 'egg', 'cream', 'sour cream', 'cheddar', 'mozzarella', 'parmesan'],
  'Meat & Seafood': ['chicken', 'beef', 'pork', 'turkey', 'bacon', 'sausage', 'salmon', 'shrimp', 'fish', 'steak', 'ham', 'ground', 'tuna steak'],
  'Bakery': ['bread', 'bagel', 'bun', 'tortilla', 'muffin', 'croissant', 'roll', 'pita'],
  'Pantry': ['rice', 'pasta', 'flour', 'sugar', 'oil', 'vinegar', 'sauce', 'beans', 'cereal', 'oat', 'spice', 'salt', 'soup', 'broth',
    'peanut butter', 'jam', 'honey', 'canned', 'tuna', 'ketchup', 'mustard', 'mayo', 'syrup', 'baking', 'noodle', 'lentil'],
  'Frozen': ['frozen', 'ice cream', 'pizza', 'waffle', 'fries'],
  'Beverages': ['coffee', 'tea', 'juice', 'soda', 'water', 'wine', 'beer', 'sparkling', 'kombucha'],
  'Snacks': ['chips', 'cracker', 'cookie', 'popcorn', 'pretzel', 'nuts', 'granola', 'chocolate', 'candy', 'bar'],
  'Household': ['paper towel', 'toilet paper', 'detergent', 'soap', 'trash bag', 'foil', 'wrap', 'sponge', 'cleaner', 'bleach', 'battery',
    'light bulb', 'napkin', 'dish'],
  'Personal Care': ['shampoo', 'toothpaste', 'deodorant', 'lotion', 'razor', 'conditioner', 'floss', 'tissue', 'sunscreen', 'vitamin'],
  'Baby & Pets': ['diaper', 'wipes', 'formula', 'dog', 'cat', 'litter', 'pet'],
};

export function categorize(name: string): string {
  const n = name.toLowerCase();
  let best = 'Other'; let bestLen = 0;
  for (const [cat, list] of Object.entries(words)) {
    for (const w of list) if (n.includes(w) && w.length > bestLen) { best = cat; bestLen = w.length; }
  }
  return best;
}

export const COMMON_ITEMS = ['Milk', 'Eggs', 'Bread', 'Butter', 'Bananas', 'Apples', 'Chicken breast', 'Ground beef', 'Rice', 'Pasta',
  'Cheese', 'Yogurt', 'Coffee', 'Orange juice', 'Lettuce', 'Tomatoes', 'Onions', 'Garlic', 'Potatoes', 'Carrots', 'Cereal',
  'Paper towels', 'Toilet paper', 'Dish soap', 'Trash bags', 'Olive oil', 'Strawberries', 'Avocados', 'Spinach', 'Tortillas'];
