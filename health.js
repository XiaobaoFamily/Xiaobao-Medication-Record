import { scaleWeightKg, kgToScaleWeight, displayNumber as fmt, validateFoods, foodTotals, foodDay, dailyHealthTrend, foodEntryDefaults } from './health-data.js';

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
        <label id="${kind}-time-field"><span>记录时间</span><input id="${kind}-time" type="datetime-local" required /></label>
        ${kind === 'breathing' ? `
          <label><span>呼吸频率（次／分钟）</span><input id="breathing-value" type="number" min="0.1" step="any" inputmode="decimal" required /></label>
          <label><span>测量状态</span><select id="breathing-state"><option value="sleeping">睡眠中</option><option value="resting">安静休息</option><option value="active">活动后</option><option value="other">其他</option></select></label>
        ` : kind === 'weight' ? `
          <div class="weight-scale-fields">
            <label><span>磅（lb）</span><input id="weight-lb" type="number" min="0" step="1" inputmode="numeric" placeholder="例如 11" required /></label>
            <label><span>盎司（oz）</span><input id="weight-oz" type="number" min="0" max="15.9" step="0.1" inputmode="decimal" placeholder="例如 12.7" required /></label>
          </div>
          <p class="food-total">换算体重 <output id="weight-kg-preview" for="weight-lb weight-oz">—</output> kg</p>
        ` : `
          <label><span>食物分类</span>
            <select id="food-mode"><option value="staple">主食</option><option value="snack">零食</option><option value="settings">热量设置</option></select>
          </label>
          <div id="food-items" class="food-lines"></div>
          <p id="food-preview" class="food-total" aria-live="polite"></p>
          <div id="food-settings" class="stack hidden">
            <div id="food-rates" class="food-lines"></div>
            <button id="food-defaults" class="primary" type="button">保存热量设置</button>
          </div>
        `}
        <label id="${kind}-note-field"><span>备注（可选）</span><textarea id="${kind}-note" rows="2"></textarea></label>
        <div id="${kind}-actions" class="health-actions"><button id="${kind}-save" class="primary" type="submit">保存记录</button><button id="${kind}-cancel" class="secondary hidden" type="button">取消编辑</button></div>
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

export function createHealthUI(client, openRecord, onRowsChanged) {
  let session = null;
  let generation = 0;
  let rows = [];
  let defaults = foodEntryDefaults();
  let foodDraft = [];
  let defaultsLoaded = false;
  let ready = false;
  let loadingVersion = 0;
  const editing = {};
  const foodMode = $('food-mode');
  const category = food => ['干粮', '湿粮'].includes(food.name) ? 'staple' : 'snack';
  const pages = { breathing: 1, weight: 1, food: 1 };
  const states = { sleeping: '睡眠中', resting: '安静休息', active: '活动后', other: '其他' };
  const errorText = error => /health_records|health_settings|schema cache|PGRST20[45]|42P01/i.test(error.message ?? error.code ?? '')
    ? '新功能的数据表尚未就绪，请先在 Supabase 运行 supabase/add_health_tracking.sql，然后刷新。'
    : `操作失败：${error.message ?? '请检查网络后重试。'}`;
  function readWeightKg() {
    return scaleWeightKg($('weight-lb').valueAsNumber, $('weight-oz').valueAsNumber);
  }
  function previewWeight() {
    $('weight-kg-preview').textContent = readWeightKg()?.toFixed(2) ?? '—';
  }
  function clearEditor(kind) {
    const keepCategory = kind === 'food' && !editing.food && foodMode.value === 'snack';
    delete editing[kind];
    $(`${kind}-form`).reset();
    $(`${kind}-time`).value = localTime();
    $(`${kind}-save`).textContent = '保存记录';
    $(`${kind}-cancel`).classList.add('hidden');
    if (kind === 'weight') previewWeight();
    if (kind === 'food') {
      foodMode.value = keepCategory ? 'snack' : 'staple';
      renderFoodDraft(defaults);
      renderFoodRates();
    }
  }
  function readFoods() {
    return foodDraft.flatMap(({ food, input }) => input.disabled ? [] : [
      { ...food, quantity: input.value === '' ? 0 : input.valueAsNumber },
    ]);
  }
  function totalsLabel(foods) {
    return `${fmt(foodTotals(foods).calories)} 卡`;
  }
  const canRateMessage = '请先在「热量设置」中填写湿粮每罐的热量。';
  function needsCanRate(foods) {
    return foods.some(f => f.name === '湿粮' && f.unit === '罐' && f.quantity > 0 && !f.calories);
  }
  function preview() {
    try {
      const foods = readFoods();
      $('food-preview').textContent = needsCanRate(foods) ? canRateMessage : `本次热量：${totalsLabel(foods)}`;
    } catch {
      $('food-preview').textContent = '请输入有效的食用量。';
    }
  }
  function foodLine(food, value, field) {
    const label = document.createElement('label');
    label.className = 'food-line';
    const name = document.createElement('span');
    name.textContent = food.name;
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.step = 'any';
    input.inputMode = 'decimal';
    input.value = value;
    const unit = document.createElement('span');
    unit.textContent = field === '食用量' ? food.unit : `卡/${food.unit}`;
    input.setAttribute('aria-label', `${food.name}${field}（${unit.textContent}）`);
    label.append(name, input, unit);
    return { food, label, input };
  }
  function updateFoodMode() {
    const settings = !editing.food && foodMode.value === 'settings';
    foodMode.closest('label').classList.toggle('hidden', Boolean(editing.food));
    $('food-settings').classList.toggle('hidden', !settings);
    for (const id of ['food-time-field', 'food-note-field', 'food-actions', 'food-items', 'food-preview']) {
      $(id).classList.toggle('hidden', settings);
    }
    $('food-time').disabled = settings;
    $('food-rates').querySelectorAll('input').forEach(input => { input.disabled = !settings; });
    for (const { food, label, input } of foodDraft) {
      const visible = !settings && (editing.food || category(food) === foodMode.value);
      label.classList.toggle('hidden', !visible);
      input.disabled = !visible;
    }
    if (!settings) preview();
  }
  function renderFoodDraft(foods) {
    foodDraft = foods.map(food => foodLine(food, food.quantity || '', '食用量'));
    $('food-items').replaceChildren(...foodDraft.map(({ label }) => label));
    updateFoodMode();
  }
  function updateDraftRates() {
    if (editing.food) return;
    for (const entry of foodDraft) {
      entry.food = defaults.find(food => food.name === entry.food.name && food.unit === entry.food.unit) ?? entry.food;
    }
    if (foodMode.value !== 'settings') preview();
  }
  function renderFoodRates() {
    const lines = defaults.map(food => foodLine(food, food.calories, '每单位热量'));
    for (const { input } of lines) input.disabled = foodMode.value !== 'settings' || Boolean(editing.food);
    $('food-rates').replaceChildren(...lines.map(({ label }) => label));
  }
  function filtered(kind) { return rows.filter(row => row.kind === kind && (kind !== 'food' || foodDay(row.occurred_at) === $('food-day').value)); }
  function renderTrend(kind) {
    const points = dailyHealthTrend(rows, kind);
    const container = $(`${kind}-chart`);
    container.classList.toggle('hidden', !points.length);
    $(`${kind}-chart-empty`).classList.toggle('hidden', Boolean(points.length));
    renderDailyHealthChart(container, points, trends[kind].unit, kind === 'weight');
  }
  function renderSelectedTrend() {
    const kind = $('trend-kind').value;
    if (Object.hasOwn(trends, kind)) renderTrend(kind);
  }
  $('trend-kind').addEventListener('change', renderSelectedTrend);
  $('insights-tab').addEventListener('click', renderSelectedTrend);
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
      $(`${kind}-summary`).textContent = latest ? `最近一次：${kind === 'weight' ? `${Number(latest.value).toFixed(2)} kg` : `${fmt(latest.value)} 次／分钟`}` : '';
    }
    for (const row of selected.slice((pages[kind] - 1) * 10, pages[kind] * 10)) {
      const article = document.createElement('article'); article.className = 'health-row';
      const main = document.createElement('div');
      const time = document.createElement('time'); time.dateTime = row.occurred_at; time.textContent = timeLabel(row.occurred_at);
      const title = document.createElement('strong');
      title.textContent = kind === 'food' ? totalsLabel(row.foods) : kind === 'weight'
        ? `${Number(row.value).toFixed(2)} kg` : `${fmt(row.value)} 次／分钟 · ${states[row.state] ?? '未注明状态'}`;
      main.append(time, title);
      if (kind === 'food') { const p = document.createElement('p'); p.textContent = row.foods.map(f => `${f.name} ${fmt(f.quantity)} ${f.unit}（${fmt(f.quantity / f.base * f.calories)} 卡）`).join('；'); main.append(p); }
      if (row.note) { const p = document.createElement('p'); p.textContent = row.note; main.append(p); }
      const actions = document.createElement('div'); actions.className = 'health-actions';
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'text-button'; edit.textContent = '编辑';
      edit.onclick = () => {
        openRecord(kind);
        editing[kind] = row.id;
        $(`${kind}-time`).value = localTime(new Date(row.occurred_at)); $(`${kind}-note`).value = row.note ?? '';
        if (kind === 'food') renderFoodDraft(row.foods);
        else if (kind === 'weight') {
          const { pounds, ounces } = kgToScaleWeight(row.value);
          $('weight-lb').value = pounds;
          $('weight-oz').value = ounces.toFixed(1);
          previewWeight();
        }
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
          if (await deleteHealthRecord(row)) message(kind, '已删除记录');
        } catch (error) { if (version === generation) message(kind, errorText(error), true); }
        finally { del.disabled = false; }
      };
      actions.append(edit, del); article.append(main, actions); list.append(article);
    }
    $(`${kind}-page`).textContent = `第 ${pages[kind]} / ${count} 页`;
    $(`${kind}-prev`).disabled = pages[kind] === 1; $(`${kind}-next`).disabled = pages[kind] === count;
  }
  async function deleteHealthRecord({ id, kind }) {
    if (!session) return false;
    const version = generation;
    const { data, error } = await client.from('health_records').delete().eq('id', id).select('id');
    if (version !== generation) return false;
    if (error) throw error;
    if (!data?.length) throw new Error('记录已不存在，请刷新。');
    loadingVersion++;
    rows = rows.filter(row => row.id !== id);
    if (editing[kind] === id) clearEditor(kind);
    render(kind);
    renderTrend(kind);
    onRowsChanged();
    return true;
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
      defaults = foodEntryDefaults(settings?.foods);
      defaultsLoaded = true;
      updateDraftRates();
      if (!$('food-rates').contains(document.activeElement)) renderFoodRates();
      rows = next; ready = true;
      onRowsChanged();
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
          if (!editing.food && foodMode.value === 'settings') return;
          if (!editing.food && !defaultsLoaded) throw new Error('请先同步热量设置，再保存食物记录。');
          payload.foods = validateFoods(readFoods()).filter(f => f.quantity > 0);
          if (needsCanRate(payload.foods)) throw new Error(canRateMessage);
          if (!payload.foods.length) throw new Error('请至少填写一种食物的食用量。');
        } else {
          payload.value = kind === 'weight' ? readWeightKg() : $('breathing-value').valueAsNumber;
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
        if (complete) { render(kind); renderTrend(kind); onRowsChanged(); } else await load();
        message(kind, complete || ready ? '已保存并同步记录' : '记录已保存，但历史同步失败，请刷新后核对每日合计。', !ready);
      } catch (error) { if (version === generation) message(kind, errorText(error), true); }
      finally { button.disabled = false; }
    };
  }
  $('food-day').value = foodDay();
  $('food-day').onchange = () => { pages.food = 1; render('food'); };
  $('food-items').oninput = preview;
  foodMode.onchange = () => {
    updateFoodMode();
    message('food', '');
  };
  $('food-defaults').onclick = async () => {
    if (!session) return;
    if (!defaultsLoaded) { message('food', '请先刷新并成功读取现有默认值。', true); return; }
    const version = generation; $('food-defaults').disabled = true;
    try {
      const inputs = [...$('food-rates').querySelectorAll('input')];
      const foods = validateFoods(defaults.map((food, index) => ({
        ...food,
        calories: inputs[index].valueAsNumber,
      })));
      const { error } = await client.from('health_settings').upsert({ id: 'food_defaults', foods });
      if (version !== generation) return;
      if (error) throw error;
      defaults = foods;
      updateDraftRates();
      message('food', '热量设置已保存，两位照护者共享。');
    } catch (error) { if (version === generation) message('food', errorText(error), true); }
    finally { $('food-defaults').disabled = false; }
  };
  $('weight-lb').addEventListener('input', previewWeight);
  $('weight-oz').addEventListener('input', previewWeight);
  return { load, getRows: () => rows, hasLoaded: () => ready, deleteHealthRecord, setSession(next) {
    if (session?.user.id === next?.user.id) { session = next; return; }
    session = next; generation++; rows = []; defaults = foodEntryDefaults(); ready = false; defaultsLoaded = false;
    for (const kind of Object.keys(titles)) { pages[kind] = 1; clearEditor(kind); render(kind); renderTrend(kind); message(kind, ''); }
  } };
}
