export const DEFAULT_FOODS = [
  { name: '大冻干', unit: '颗', base: 3, calories: 5, grams: null, quantity: 0 },
  { name: '小冻干', unit: '颗', base: 1, calories: 1, grams: null, quantity: 0 },
  { name: '猫条', unit: '根', trackGrams: false, base: 1, calories: 15, grams: null, quantity: 0 },
  { name: '湿粮', unit: '袋', trackGrams: false, base: 1, calories: 80, grams: null, quantity: 1.5 },
  { name: '湿粮', unit: '罐', trackGrams: false, base: 1, calories: 0, grams: null, quantity: 0 },
  { name: '干粮', unit: '克', base: 1, calories: 4.1, grams: 1, quantity: 15 },
];
export const kgToLbs = kg => kg / 0.45359237;
export const lbsToKg = lbs => lbs * 0.45359237;
export const WEIGHT_TARGET_KG = 4.5;

export function scaleWeightKg(pounds, ounces) {
  if (!Number.isInteger(pounds) || pounds < 0 ||
      !Number.isFinite(ounces) || ounces < 0 || ounces >= 16) return null;
  const kg = Number(lbsToKg(pounds + ounces / 16).toFixed(2));
  return Number.isFinite(kg) && kg > 0 ? kg : null;
}

export function kgToScaleWeight(kg) {
  const tenthsOfOunce = Math.round(kgToLbs(kg) * 160);
  return { pounds: Math.floor(tenthsOfOunce / 160), ounces: (tenthsOfOunce % 160) / 10 };
}

export function weightAxis(points) {
  const target = Math.round(WEIGHT_TARGET_KG * 100);
  let lowest = target - 20;
  let highest = target + 20;
  for (const [, kg] of points) {
    const hundredths = Math.round(kg * 100);
    lowest = Math.min(lowest, hundredths - 5);
    highest = Math.max(highest, hundredths + 5);
  }

  const span = highest - lowest;
  const interval = [10, 20, 25, 50, 100, 200, 500].find(step => span <= step * 7)
    ?? Math.ceil(span / 700) * 100;
  return {
    min: (target + Math.floor((lowest - target) / interval) * interval) / 100,
    max: (target + Math.ceil((highest - target) / interval) * interval) / 100,
    interval: interval / 100,
  };
}

export const displayNumber = n => Number(n.toFixed(2)).toString();
export function validateFoods(foods) {
  if (!Array.isArray(foods) || !foods.length) throw new Error('请至少填写一种食物。');
  for (const f of foods) {
    if (!f.name?.trim() || !f.unit?.trim() || !Number.isFinite(f.base) || f.base <= 0 ||
        !Number.isFinite(f.calories) || f.calories < 0 || !Number.isFinite(f.quantity) || f.quantity < 0 ||
        (f.grams !== null && (!Number.isFinite(f.grams) || f.grams <= 0))) {
      throw new Error('请填写食物名称、单位和有效的数值；每份数量、克重须大于 0，热量和食用量可为 0。');
    }
  }
  return foods;
}
export function foodTotals(foods) {
  validateFoods(foods);
  return foods.reduce((total, f) => {
    total.calories += f.quantity / f.base * f.calories;
    if (f.trackGrams === false) return total;
    if (f.quantity > 0 && f.grams === null) total.unknownGrams = true;
    else total.grams += f.quantity / f.base * (f.grams ?? 0);
    return total;
  }, { calories: 0, grams: 0, unknownGrams: false });
}
export function chicagoDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(date));
}

const chicagoClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', hourCycle: 'h23',
});

export function foodDay(date = new Date()) {
  const parts = Object.fromEntries(chicagoClock.formatToParts(new Date(date)).map(({ type, value }) => [type, value]));
  const day = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  return new Date(day - (Number(parts.hour) < 6 ? 86_400_000 : 0)).toISOString().slice(0, 10);
}

export function dailyHealthTrend(rows, kind) {
  const days = new Map();
  for (const row of rows) {
    if (row.kind !== kind) continue;
    const day = kind === 'food' ? foodDay(row.occurred_at) : chicagoDay(row.occurred_at);
    const group = days.get(day) ?? { total: 0, count: 0 };
    group.total += kind === 'food' ? foodTotals(row.foods).calories : Number(row.value);
    group.count++;
    days.set(day, group);
  }
  return [...days.keys()].sort().map(day => {
    const { total, count } = days.get(day);
    return [day, kind === 'food' ? total : total / count];
  });
}

// Older settings store calories per serving. New entries use calories per fixed unit.
export function foodEntryDefaults(saved = DEFAULT_FOODS) {
  return DEFAULT_FOODS.map(food => {
    const previous = saved.find(entry => entry.name === food.name && entry.unit === food.unit) ?? food;
    const calories = previous.base === 3 && previous.calories === 5 && food.name === '大冻干'
      ? 1.67 : previous.calories / previous.base;
    return { ...food, base: 1, calories, grams: food.grams === null ? null : food.grams / food.base };
  });
}
