import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../health-data.js', import.meta.url), 'utf8');
const { DEFAULT_FOODS, kgToLbs, lbsToKg, scaleWeightKg, kgToScaleWeight, weightAxis, foodTotals, validateFoods, chicagoDay, foodDay, dailyHealthTrend, foodEntryDefaults } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const close = (actual, expected) => assert(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);
assert.ok(DEFAULT_FOODS.every(food => food.quantity === 0));
const meal = structuredClone(DEFAULT_FOODS);
meal.find(food => food.unit === '袋').quantity = 1.5;
meal.find(food => food.unit === '克').quantity = 15;
assert.deepEqual(foodTotals(meal), { calories: 181.5, grams: 15, unknownGrams: false });
const snack = structuredClone(meal);
snack[0].quantity = 3; snack[1].quantity = 2; snack[2].quantity = 0.3;
close(foodTotals(snack).calories, 193);
assert.equal(foodTotals(snack).unknownGrams, true);
snack[0].grams = 6; snack[1].grams = 1;
assert.deepEqual(foodTotals(snack), { calories: 193, grams: 23, unknownGrams: false });
assert.equal(DEFAULT_FOODS[2].unit, '根'); assert.equal(DEFAULT_FOODS[2].trackGrams, false);
assert.equal(DEFAULT_FOODS[3].unit, '袋'); assert.equal(DEFAULT_FOODS[3].trackGrams, false);
const snapshot = structuredClone(snack);
snack[3].calories = 100; close(foodTotals(snapshot).calories, 193); close(foodTotals(snack).calories, 223);
for (const kg of [0.1, 3.5, 4.25, 6]) close(lbsToKg(kgToLbs(kg)), kg);
close(lbsToKg(1), 0.45359237);
assert.equal(scaleWeightKg(11, 12.7), 5.35);
assert.equal(scaleWeightKg(9, 14.7), 4.50);
assert.equal(scaleWeightKg(0, 0), null);
assert.equal(scaleWeightKg(11, 16), null);
assert.equal(scaleWeightKg(11.5, 12.7), null);
assert.equal(scaleWeightKg(11, NaN), null);
assert.deepEqual(kgToScaleWeight(5.35), { pounds: 11, ounces: 12.7 });
assert.deepEqual(kgToScaleWeight(lbsToKg(11 + 15.98 / 16)), { pounds: 12, ounces: 0 });
for (const kg of [0.1, 4.49, 4.5, 5.35, 5.7]) {
  const { pounds, ounces } = kgToScaleWeight(kg);
  assert.equal(scaleWeightKg(pounds, ounces), kg);
}
assert.deepEqual(weightAxis([['2026-12-06', 5.35]]), { min: 4.3, max: 5.5, interval: 0.2 });
assert.deepEqual(weightAxis([['2026-12-06', 4.5]]), { min: 4.3, max: 4.7, interval: 0.1 });
assert.equal(chicagoDay('2026-12-04T05:59:00Z'), '2026-12-03');
assert.equal(chicagoDay('2026-12-04T06:00:00Z'), '2026-12-04');
assert.equal(chicagoDay('2026-07-04T04:59:00Z'), '2026-07-03');
assert.equal(chicagoDay('2026-07-04T05:00:00Z'), '2026-07-04');
for (const [key, value] of [['base', 0], ['base', NaN], ['quantity', -1], ['calories', Infinity], ['grams', 0], ['name', ' ']]) {
  const invalid = structuredClone(DEFAULT_FOODS); invalid[0][key] = value;
  assert.throws(() => validateFoods(invalid));
}
assert.throws(() => validateFoods([]));
const zero = DEFAULT_FOODS.map(f => ({ ...f, quantity: 0 }));
assert.deepEqual(foodTotals(zero), { calories: 0, grams: 0, unknownGrams: false });
// The 06:00 cutoff follows local wall time on both daylight saving transitions.
for (const [before, after, previousDay, currentDay] of [
  ['2026-12-04T11:59:59Z', '2026-12-04T12:00:00Z', '2026-12-03', '2026-12-04'],
  ['2026-03-08T10:59:59Z', '2026-03-08T11:00:00Z', '2026-03-07', '2026-03-08'],
  ['2026-11-01T11:59:59Z', '2026-11-01T12:00:00Z', '2026-10-31', '2026-11-01'],
]) {
  assert.equal(foodDay(before), previousDay);
  assert.equal(foodDay(after), currentDay);
}
const rows = [
  { kind: 'breathing', occurred_at: '2026-12-04T18:00Z', value: 32 },
  { kind: 'breathing', occurred_at: '2026-12-05T01:00Z', value: 24 },
  { kind: 'breathing', occurred_at: '2026-12-06T18:00Z', value: 29 },
  { kind: 'weight', occurred_at: '2026-12-04T18:00Z', value: 4.5 },
  { kind: 'weight', occurred_at: '2026-12-05T01:00Z', value: 4 },
  { kind: 'food', occurred_at: '2026-12-05T11:59Z', foods: meal },
  { kind: 'food', occurred_at: '2026-12-04T12:00Z', foods: meal },
  { kind: 'food', occurred_at: '2026-12-05T12:00Z', foods: meal },
];
assert.deepEqual(dailyHealthTrend(rows, 'breathing'), [['2026-12-04', 28], ['2026-12-06', 29]]);
assert.deepEqual(dailyHealthTrend(rows, 'weight'), [['2026-12-04', 4.25]]);
assert.deepEqual(dailyHealthTrend(rows, 'food'), [['2026-12-04', 363], ['2026-12-05', 181.5]]);
const entryDefaults = foodEntryDefaults();
assert.deepEqual(entryDefaults.map(food => [food.base, food.calories, food.quantity]), [
  [1, 1.67, 0], [1, 1, 0], [1, 15, 0], [1, 80, 0], [1, 0, 0], [1, 4.1, 0],
]);
const oldSettings = structuredClone(meal).filter(food => food.unit !== '罐');
const wet = foodEntryDefaults(oldSettings).filter(food => food.name === '湿粮');
assert.deepEqual(wet.map(f => [f.unit, f.quantity, f.calories]), [['袋', 0, 80], ['罐', 0, 0]]);
wet[1].calories = 110;
const mixed = foodEntryDefaults(wet.reverse()).filter(food => food.name === '湿粮');
mixed[0].quantity = 1.5;
mixed[1].quantity = 0.5;
assert.deepEqual(foodTotals(mixed), { calories: 175, grams: 0, unknownGrams: false });
oldSettings[0].calories = 6;
oldSettings[3].quantity = 3;
assert.equal(foodEntryDefaults(oldSettings)[0].calories, 2);
assert.ok(foodEntryDefaults(oldSettings).every(food => food.quantity === 0));
const sql = await readFile(new URL('../supabase/add_health_tracking.sql', import.meta.url), 'utf8');
const seeded = JSON.parse(sql.match(/values \('food_defaults', '(\[[\s\S]*?\])'::jsonb/)[1]);
assert.deepEqual(seeded, DEFAULT_FOODS, 'Database and UI defaults agree');
const schema = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
assert(schema.endsWith(sql), 'Fresh schema includes the same migration');
console.log('Health defaults, fractional portions, grams, snapshots, kg/lbs, date boundaries and migration checks passed.');
