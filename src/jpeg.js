const money = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Number(value) || 0) + ' руб.';
const quantity = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value) || 0);
const date = value => value ? value.split('-').reverse().join('.') + ' г.' : '';
const columns = [70, 128, 792, 902, 1060, 1174, 1430];

function wrap(ctx, value, width) {
  const words = String(value || '').replace(/\s*\n\s*/g, ', ').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function drawRight(ctx, text, right, width, top, bold = false) {
  let size = 20;
  do { ctx.font = `${bold ? 600 : 400} ${size}px Onest, Arial, sans-serif`; size--; }
  while (ctx.measureText(text).width > width && size >= 13);
  const scale = Math.min(1, width / ctx.measureText(text).width);
  ctx.save(); ctx.translate(right, top); ctx.scale(scale, 1); ctx.textAlign = 'right';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

async function imageFrom(source) {
  if (!source) return null;
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = source;
  });
}

export async function createJpeg(estimate, profile) {
  await document.fonts.load('20px Onest');
  await document.fonts.load('600 20px Onest');
  const measure = document.createElement('canvas').getContext('2d');
  const contractor = [profile.name, profile.details].filter(Boolean).join(', ');
  const metadata = [['Объект', estimate.object], ['Заказчик', estimate.customer], ['Исполнитель', contractor], ['Дата', date(estimate.date)]];
  const metaLines = metadata.map(([label, value]) => {
    measure.font = '20px Onest, Arial, sans-serif';
    return [label, wrap(measure, value, 800)];
  });
  const entries = [];
  let section = '';
  for (const row of estimate.items.filter(item => Number(item.quantity) > 0)) {
    if (row.section !== section) {
      section = row.section;
      if (section !== 'Выезд и мелкие работы') entries.push({ type: 'section', title: section || 'Работы', height: 42 });
    }
    measure.font = '20px Onest, Arial, sans-serif';
    const lines = wrap(measure, row.name, columns[2] - columns[1] - 18);
    entries.push({ type: 'work', row, lines, height: Math.max(35, lines.length * 25 + 10) });
  }
  const metaHeight = metaLines.reduce((sum, [, lines]) => sum + Math.max(1, lines.length) * 28 + 7, 0);
  const contentHeight = 145 + metaHeight + 72 + entries.reduce((sum, entry) => sum + entry.height, 0) + 115 + (Number(estimate.discountPercent) ? 36 : 0);
  if (contentHeight > 30000) throw Error('Расчёт слишком длинный для одного JPEG. Используйте PDF.');
  const canvas = document.createElement('canvas');
  canvas.width = 1500;
  canvas.height = Math.max(520, contentHeight);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#171717'; ctx.textBaseline = 'top';
  ctx.font = '600 28px Onest, Arial, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('Стоимость', 750, 42);
  ctx.fillText('электромонтажных работ', 750, 78);
  ctx.textAlign = 'left';
  let y = 145;
  for (const [label, lines] of metaLines) {
    ctx.font = '600 20px Onest, Arial, sans-serif';
    ctx.fillText(label + ':', columns[0], y);
    const x = columns[0] + ctx.measureText(label + ':').width + 9;
    ctx.font = '20px Onest, Arial, sans-serif';
    for (const line of lines) { ctx.fillText(line, x, y); y += 28; }
    y += 7;
  }
  const logo = await imageFrom(profile.logo);
  if (logo) {
    const scale = Math.min(297 / logo.width, 169 / logo.height);
    ctx.drawImage(logo, columns[6] - logo.width * scale, 135, logo.width * scale, logo.height * scale);
  }
  y = Math.max(y + 18, logo ? 325 : y + 18);
  ctx.font = '600 18px Onest, Arial, sans-serif'; ctx.textAlign = 'center';
  const mid = (a, b) => (columns[a] + columns[b]) / 2;
  for (const [label, a, b] of [['№ п/п',0,1],['Наименование работ',1,2],['Ед. изм.',2,3],['Цена, руб.',3,4],['Кол-во',4,5],['Стоимость, руб.',5,6]]) ctx.fillText(label, mid(a,b), y);
  ctx.textAlign = 'left'; y += 39;
  const line = () => { ctx.strokeStyle = '#0065bc'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(columns[0], y); ctx.lineTo(columns[6], y); ctx.stroke(); };
  line();
  let index = 0;
  for (const entry of entries) {
    if (entry.type === 'section') {
      ctx.textAlign = 'center'; ctx.font = '600 20px Onest, Arial, sans-serif';
      ctx.fillText(entry.title, 750, y + 10); ctx.textAlign = 'left'; y += entry.height;
      continue;
    }
    const { row, lines } = entry;
    ctx.fillStyle = '#171717'; ctx.font = '20px Onest, Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.fillText(String(++index), mid(0,1), y + 7); ctx.textAlign = 'left';
    lines.forEach((text, number) => ctx.fillText(text, columns[1] + 6, y + 7 + number * 25));
    drawRight(ctx, String(row.unit || ''), columns[3] - 5, columns[3] - columns[2] - 10, y + 7);
    drawRight(ctx, money(row.price), columns[4] - 5, columns[4] - columns[3] - 10, y + 7);
    drawRight(ctx, quantity(row.quantity), columns[5] - 5, columns[5] - columns[4] - 10, y + 7);
    drawRight(ctx, money(Number(row.price) * Number(row.quantity)), columns[6] - 5, columns[6] - columns[5] - 10, y + 7);
    y += entry.height; line();
  }
  const base = estimate.items.reduce((sum, row) => sum + (Number(row.quantity) || 0) * (Number(row.price) || 0), 0);
  const discountPercent = Number(estimate.discountPercent) || 0;
  const summary = (label, value, bold = false, percent = '') => {
    ctx.font = `${bold ? 600 : 400} 20px Onest, Arial, sans-serif`;
    ctx.fillText(label, columns[1] + 6, y + 7);
    if (percent) drawRight(ctx, percent, columns[4] - 5, columns[4] - columns[3] - 10, y + 7);
    drawRight(ctx, money(value), columns[6] - 5, columns[6] - columns[5] - 10, y + 7, bold);
    y += 36; line();
  };
  summary('ИТОГО', base, true);
  if (discountPercent) summary('Персональная скидка', base * discountPercent / 100, false, quantity(discountPercent) + '%');
  summary(discountPercent ? 'ИТОГО со скидкой' : 'ИТОГО К ОПЛАТЕ', base * (1 - discountPercent / 100), true);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('Не удалось создать JPEG')), 'image/jpeg', .92));
}
