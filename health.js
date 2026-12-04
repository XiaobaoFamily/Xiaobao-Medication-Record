import { DEFAULT_FOODS, kgToLbs, lbsToKg, displayNumber as fmt, validateFoods, foodTotals, foodDay, dailyHealthTrend } from './health-data.js';

const $ = id => document.getElementById(id);
import { renderDailyHealthChart } from './charts.js';

const titles = { breathing: '呼吸', weight: '体重', food: '食物' };
const trends = {
  breathing: { label: '每日平均呼吸频率', unit: '次／分钟' },
  weight: { label: '每日平均体重', unit: 'kg' },
  food: { label: '每日总热量', unit: '卡' },
};
const localTime = (date = new Date()) => new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const timeLabel = value => new Intl.DateTimeFormat('zh-CN', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const clone = value => structuredClone(value);
const message = (kind, text, error = false) => {
  for (const id of [`${kind}-message`, `${kind}-history-message`]) {
    const target = $(id);
    target.textContent = text;
    target.classList.toggle('error', error);
  }
};

// Build panels during module evaluation, before the app restores its selected tab.
$('health-panels').innerHTML = Object.entries(titles).map(([kind, title]) => `
  <section class="health-panel hidden" data-trend-panel="${kind}" aria-labelledby="${kind}-trend-title">
    <div id="${kind}-entry" class="health-entry hidden">
      <h2 id="${kind}-entry-title">记录${title}</h2>
      <form id="${kind}-form" class="stack">
        <label><span>记录时间</span><input id="${kind}-time" type="datetime-local" required /></label>
        ${kind === 'breathing' ? `
          <label><span>呼吸频率（次／分钟）</span><input id="breathing-value" type="number" min="0.1" step="any" inputmode="decimal" required /></label>
          <label><span>测量状态</span><select id="breathing-state"><option value="sleeping">睡眠中</option><option value="resting">安静休息</option><option value="active">活动后</option><option value="other">其他</option></select></label>
        ` : kind === 'weight' ? `
          <div class="form-grid">
            <label><span>体重（kg，保存单位）</span><input id="weight-kg" type="number" min="0.001" step="any" inputmode="decimal" required /></label>
            <label><span>快速换算（lbs）</span><input id="weight-lbs" type="number" min="0.001" step="any" inputmode="decimal" /></label>
          </div><p class="muted">输入 kg 或 lbs 自动换算，记录统一保存为 kg。</p>
        ` : `
          <p class="muted">每份热量 ÷ 每份数量 × 食用量，自动计算本次总热量。湿粮按袋、猫条按根；克重汇总只包含按克计量或已填写克重的食物。</p>
          <div id="food-items" class="food-items"></div>
          <div class="health-actions"><button id="food-add" class="secondary" type="button">添加食物</button><button id="food-defaults" class="secondary" type="button">存为默认食物和用量</button><button id="food-reset" class="text-button" type="button">使用已存默认值</button></div>
          <p id="food-preview" class="food-total" aria-live="polite"></p>
        `}
        <label><span>备注（可选）</span><textarea id="${kind}-note" rows="2"></textarea></label>
        <div class="health-actions"><button id="${kind}-save" class="primary" type="submit">保存记录</button><button id="${kind}-cancel" class="secondary hidden" type="button">取消编辑</button></div>
      </form>
      <p id="${kind}-message" class="form-message" role="status"></p>
    </div>
    <div class="card">
      <h2 id="${kind}-trend-title">${trends[kind].label}</h2>
      ${kind === 'food' ? '<p class="muted">按芝加哥时间计算，早上 6 点前的饮食计入前一天。</p>' : ''}
      <div id="${kind}-chart" class="health-trend hidden" role="img" aria-labelledby="${kind}-trend-title"></div>
      <p id="${kind}-chart-empty" class="empty">暂无趋势记录</p>
    </div>
    <div class="card health-history">
      <div class="health-actions"><button id="${kind}-new" class="secondary" type="button">记录${title}</button><button id="${kind}-refresh" class="text-button" type="button">刷新</button></div>
      <div class="section-heading"><h2 id="${kind}-title">${kind === 'food' ? '每日饮食' : `${title}历史`}</h2>${kind === 'food' ? '<label><span>日期（芝加哥）</span><input id="food-day" type="date" required /></label>' : ''}</div>
      <p id="${kind}-history-message" class="form-message" role="status"></p>
      <p id="${kind}-summary" class="food-total" aria-live="polite"></p>
      <div id="${kind}-history" class="records"></div>
      <nav id="${kind}-pages" class="pagination" aria-label="${title}记录分页"><button id="${kind}-prev" class="secondary" type="button">上一页</button><span id="${kind}-page"></span><button id="${kind}-next" class="secondary" type="button">下一页</button></nav>
    </div>
  </section>`).join('');

for (const kind of Object.keys(titles)) {
  $('health-entry-panels').append($(`${kind}-entry`));
}

export function selectHealthEntry(type) {
  const isHealth = Object.hasOwn(titles, type);
  $('legacy-record-fields').classList.toggle('hidden', isHealth);
  $('legacy-record-fields').querySelectorAll('input, select, textarea, button').forEach(control => {
    control.disabled = isHealth;
  });
  for (const kind of Object.keys(titles)) {
    $(`${kind}-entry`).classList.toggle('hidden', kind !== type);
  }
}

export function createHealthUI(client, openRecord) {
  let session = null;
  let generation = 0;
  let rows = [];
  let defaults = clone(DEFAULT_FOODS);
  let foodsDirty = false;
  let defaultsLoaded = false;
  let ready = false;
  let loadingVersion = 0;
  const editing = {};
  const pages = { breathing: 1, weight: 1, food: 1 };
  const states = { sleeping: '睡眠中', resting: '安静休息', active: '活动后', other: '其他' };
  const errorText = error => /health_records|health_settings|schema cache|PGRST20[45]|42P01/i.test(error.message ?? error.code ?? '')
    ? '新功能的数据表尚未就绪，请先在 Supabase 运行 supabase/add_health_tracking.sql，然后刷新。'
    : `操作失败：${error.message ?? '请检查网络后重试。'}`;
  function clearEditor(kind) {
    delete editing[kind];
    $(`${kind}-form`).reset();
    $(`${kind}-time`).value = localTime();
    $(`${kind}-save`).textContent = '保存记录';
    $(`${kind}-cancel`).classList.add('hidden');
    if (kind === 'food') { foodsDirty = false; renderFoods(defaults); }
  }
  function readFoods() {
    return validateFoods([...$('food-items').children].map(card => {
      const val = name => card.querySelector(`[data-field="${name}"]`).value;
      const num = name => val(name).trim() === '' ? NaN : Number(val(name));
      return { name: val('name').trim(), unit: val('unit').trim(), base: num('base'), calories: num('calories'),
        quantity: num('quantity'), trackGrams: card.dataset.trackGrams !== 'false',
        grams: card.dataset.trackGrams === 'false' || val('grams') === '' ? null : num('grams') };
    }));
  }
  function totalsLabel(foods) {
    const total = foodTotals(foods);
    return `${fmt(total.calories)} 卡 · 已知克重 ${fmt(total.grams)} 克${total.unknownGrams ? '（部分食物未填克重）' : ''}`;
  }
  function preview() {
    try {
      const foods = readFoods();
      $('food-preview').textContent = `本次：${totalsLabel(foods)}`;
      [...$('food-items').children].forEach((card, i) => {
        card.querySelector('output').textContent = `${fmt(foods[i].quantity / foods[i].base * foods[i].calories)} 卡`;
      });
    } catch (error) { $('food-preview').textContent = error.message; }
  }
  function renderFoods(foods) {
    $('food-items').replaceChildren();
    for (const food of foods) {
      const card = document.createElement('fieldset');
      card.className = 'food-item';
      card.dataset.trackGrams = String(food.trackGrams !== false);
      const legend = document.createElement('legend');
      legend.textContent = food.name || '自定义食物';
      card.append(legend);
      const fields = [['name', '食物名称', 'text'], ['unit', '单位（颗／根／袋／克）', 'text'],
        ['base', '每份数量', 'number'], ['calories', '每份热量（卡）', 'number'],
        ...(food.trackGrams === false ? [] : [['grams', '每份克重（可选）', 'number']]), ['quantity', '食用量', 'number']];
      for (const [key, labelText, type] of fields) {
        const label = document.createElement('label');
        const span = document.createElement('span'); span.textContent = labelText;
        const input = document.createElement('input');
        input.type = type; input.dataset.field = key; input.value = food[key] ?? '';
        input.required = key !== 'grams';
        if (type === 'number') { input.min = ['base', 'grams'].includes(key) ? '0.000001' : '0'; input.step = 'any'; input.inputMode = 'decimal'; }
        label.append(span, input); card.append(label);
      }
      const output = document.createElement('output'); output.className = 'food-subtotal';
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'text-button'; remove.textContent = '移除';
      remove.addEventListener('click', () => { card.remove(); foodsDirty = true; preview(); });
      card.append(output, remove); $('food-items').append(card);
    }
    preview();
  }
  function filtered(kind) { return rows.filter(row => row.kind === kind && (kind !== 'food' || foodDay(row.occurred_at) === $('food-day').value)); }
  function renderTrend(kind) {
    const points = dailyHealthTrend(rows, kind);
    const container = $(`${kind}-chart`);
    container.classList.toggle('hidden', !points.length);
    $(`${kind}-chart-empty`).classList.toggle('hidden', Boolean(points.length));
    renderDailyHealthChart(container, points, trends[kind].unit);
  }
  function render(kind) {
    const selected = filtered(kind);
    const count = Math.max(1, Math.ceil(selected.length / 10));
    pages[kind] = Math.min(pages[kind], count);
    const list = $(`${kind}-history`); list.replaceChildren();
    if (!selected.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = '暂无记录'; list.append(p); }
    if (kind === 'food') {
      const allFoods = selected.flatMap(row => row.foods);
      $(`${kind}-summary`).textContent = selected.length ? `${$('food-day').value}：${fmt(foodTotals(allFoods).calories)} 卡` : '';
    } else {
      const latest = selected[0];
      $(`${kind}-summary`).textContent = latest ? `最近一次：${kind === 'weight' ? `${fmt(latest.value)} kg / ${fmt(kgToLbs(latest.value))} lbs` : `${fmt(latest.value)} 次／分钟`}` : '';
    }
    for (const row of selected.slice((pages[kind] - 1) * 10, pages[kind] * 10)) {
      const article = document.createElement('article'); article.className = 'health-row';
      const main = document.createElement('div');
      const time = document.createElement('time'); time.dateTime = row.occurred_at; time.textContent = timeLabel(row.occurred_at);
      const title = document.createElement('strong');
      title.textContent = kind === 'food' ? totalsLabel(row.foods) : kind === 'weight'
        ? `${fmt(row.value)} kg / ${fmt(kgToLbs(row.value))} lbs` : `${fmt(row.value)} 次／分钟 · ${states[row.state] ?? '未注明状态'}`;
      main.append(time, title);
      if (kind === 'food') { const p = document.createElement('p'); p.textContent = row.foods.map(f => `${f.name} ${fmt(f.quantity)} ${f.unit}（${fmt(f.quantity / f.base * f.calories)} 卡）`).join('；'); main.append(p); }
      if (row.note) { const p = document.createElement('p'); p.textContent = row.note; main.append(p); }
      const actions = document.createElement('div'); actions.className = 'health-actions';
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'text-button'; edit.textContent = '编辑';
      edit.onclick = () => {
        openRecord(kind);
        editing[kind] = row.id;
        $(`${kind}-time`).value = localTime(new Date(row.occurred_at)); $(`${kind}-note`).value = row.note ?? '';
        if (kind === 'food') { foodsDirty = true; renderFoods(row.foods); }
        else if (kind === 'weight') { $('weight-kg').value = row.value; $('weight-lbs').value = fmt(kgToLbs(row.value)); }
        else { $('breathing-value').value = row.value; $('breathing-state').value = row.state ?? 'other'; }
        $(`${kind}-save`).textContent = '保存修改'; $(`${kind}-cancel`).classList.remove('hidden');
        $(`${kind}-form`).scrollIntoView({ behavior: 'smooth', block: 'start' });
        message(kind, '正在编辑记录');
      };
      const del = document.createElement('button'); del.type = 'button'; del.className = 'text-button'; del.textContent = '删除';
      del.onclick = async () => {
        if (!session || !window.confirm('确定删除这条记录？')) return;
        const version = generation; del.disabled = true;
        try {
          const { data, error } = await client.from('health_records').delete().eq('id', row.id).select('id');
          if (version !== generation) return;
          if (error) throw error;
          if (!data?.length) throw new Error('记录已不存在，请刷新。');
          loadingVersion++;
          rows = rows.filter(r => r.id !== row.id);
          if (editing[kind] === row.id) clearEditor(kind);
          render(kind); renderTrend(kind); message(kind, '已删除记录');
        } catch (error) { if (version === generation) message(kind, errorText(error), true); }
        finally { del.disabled = false; }
      };
      actions.append(edit, del); article.append(main, actions); list.append(article);
    }
    $(`${kind}-page`).textContent = `第 ${pages[kind]} / ${count} 页`;
    $(`${kind}-prev`).disabled = pages[kind] === 1; $(`${kind}-next`).disabled = pages[kind] === count;
  }
  async function load() {
    if (!session) return;
    const version = generation; const request = ++loadingVersion;
    for (const kind of Object.keys(titles)) message(kind, '同步中…');
    try {
      const next = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await client.from('health_records').select('*').order('occurred_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + 499);
        if (error) throw error;
        next.push(...data); if (data.length < 500) break;
      }
      const { data: settings, error } = await client.from('health_settings').select('foods').eq('id', 'food_defaults').maybeSingle();
      if (error) throw error;
      if (version !== generation || request !== loadingVersion) return;
      if (settings) defaults = validateFoods(settings.foods);
      defaultsLoaded = true;
      if (!foodsDirty && !editing.food) renderFoods(defaults);
      rows = next; ready = true;
      for (const kind of Object.keys(titles)) { render(kind); renderTrend(kind); message(kind, '已同步'); }
    } catch (error) { if (version === generation && request === loadingVersion) for (const kind of Object.keys(titles)) message(kind, errorText(error), true); }
  }
  for (const kind of Object.keys(titles)) {
    clearEditor(kind);
    $(`${kind}-cancel`).onclick = () => { clearEditor(kind); message(kind, '已取消编辑'); };
    $(`${kind}-refresh`).onclick = load;
    $(`${kind}-new`).onclick = () => { clearEditor(kind); message(kind, ''); openRecord(kind); };
    $(`${kind}-prev`).onclick = () => { pages[kind]--; render(kind); };
    $(`${kind}-next`).onclick = () => { pages[kind]++; render(kind); };
    $(`${kind}-form`).onsubmit = async event => {
      event.preventDefault();
      if (!session) return;
      const version = generation; const button = $(`${kind}-save`); button.disabled = true;
      try {
        const occurredAt = new Date($(`${kind}-time`).value);
        if (!Number.isFinite(occurredAt.getTime())) throw new Error('请填写有效时间。');
        const payload = { kind, occurred_at: occurredAt.toISOString(), note: $(`${kind}-note`).value.trim() || null,
          value: null, state: null, foods: null };
        if (kind === 'food') {
          payload.foods = readFoods().filter(f => f.quantity > 0);
          if (!payload.foods.length) throw new Error('请至少填写一种食物的食用量。');
        } else {
          payload.value = Number($(kind === 'weight' ? 'weight-kg' : 'breathing-value').value);
          if (!Number.isFinite(payload.value) || payload.value <= 0) throw new Error('请输入大于 0 的有效数值。');
          if (kind === 'breathing') payload.state = $('breathing-state').value;
        }
        const id = editing[kind];
        const query = id ? client.from('health_records').update(payload).eq('id', id)
          : client.from('health_records').insert({ ...payload, user_id: session.user.id });
        const { data, error } = await query.select('*').single();
        if (version !== generation) return;
        if (error) throw error;
        // A complete history is required before presenting a complete daily total.
        loadingVersion++;
        const complete = ready;
        rows = rows.filter(r => r.id !== data.id).concat(data).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id.localeCompare(a.id));
        if (kind === 'food') $('food-day').value = foodDay(data.occurred_at);
        pages[kind] = 1; clearEditor(kind);
        if (complete) { render(kind); renderTrend(kind); } else await load();
        message(kind, complete || ready ? '已保存并同步记录' : '记录已保存，但历史同步失败，请刷新后核对每日合计。', !ready);
      } catch (error) { if (version === generation) message(kind, errorText(error), true); }
      finally { button.disabled = false; }
    };
  }
  $('food-day').value = foodDay();
  $('food-day').onchange = () => { pages.food = 1; render('food'); };
  $('food-items').oninput = () => { foodsDirty = true; preview(); };
  $('food-add').onclick = () => {
    try { const foods = readFoods(); foods.push({ name: '', unit: '克', base: 1, calories: 0, grams: 1, quantity: 0 }); renderFoods(foods); foodsDirty = true; }
    catch (error) { message('food', error.message, true); }
  };
  $('food-reset').onclick = () => { renderFoods(defaults); foodsDirty = false; };
  $('food-defaults').onclick = async () => {
    if (!session) return;
    if (!defaultsLoaded) { message('food', '请先刷新并成功读取现有默认值。', true); return; }
    const version = generation; $('food-defaults').disabled = true;
    try {
      const foods = readFoods();
      const { error } = await client.from('health_settings').upsert({ id: 'food_defaults', foods });
      if (version !== generation) return;
      if (error) throw error;
      loadingVersion++;
      defaults = clone(foods); foodsDirty = false; message('food', '默认食物、热量和用量已保存，两位照护者共享。历史记录保持原来的热量。');
    } catch (error) { if (version === generation) message('food', errorText(error), true); }
    finally { $('food-defaults').disabled = false; }
  };
  $('weight-kg').oninput = () => {
    const value = Number($('weight-kg').value); $('weight-lbs').value = value > 0 && Number.isFinite(value) ? Number(kgToLbs(value).toFixed(6)) : '';
  };
  $('weight-lbs').oninput = () => {
    const value = Number($('weight-lbs').value); $('weight-kg').value = value > 0 && Number.isFinite(value) ? Number(lbsToKg(value).toFixed(6)) : '';
  };
  return { load, setSession(next) {
    if (session?.user.id === next?.user.id) { session = next; return; }
    session = next; generation++; rows = []; defaults = clone(DEFAULT_FOODS); ready = false; defaultsLoaded = false; foodsDirty = false;
    for (const kind of Object.keys(titles)) { pages[kind] = 1; clearEditor(kind); render(kind); renderTrend(kind); message(kind, ''); }
  } };
}
