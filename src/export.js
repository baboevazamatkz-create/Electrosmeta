import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

const amount = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Number(value) || 0);
const quantityText = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value) || 0);
const safeName = value => String(value || 'Расчёт работ').replace(/[\\/:*?"<>|]/g, '_');
const activeRows = estimate => estimate.items.filter(item => Number(item.quantity) > 0);
const total = estimate => {
  const base = estimate.items.reduce((sum, item) => sum + Number(item.price) * Number(item.quantity), 0);
  const discountPercent = Number(estimate.discountPercent) || 0;
  const discount = base * discountPercent / 100;
  return { base, discountPercent, discount, final: base - discount };
};
const dateText = value => value ? value.split('-').reverse().join('.') : '';

export async function createPdf(estimate, profile) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(await (await fetch('/fonts/Onest-Regular.ttf')).arrayBuffer());
  const bold = await pdf.embedFont(await (await fetch('/fonts/Onest-SemiBold.ttf')).arrayBuffer());
  const pageWidth = 595.28, pageHeight = 841.89;
  const left = 48, right = 548, width = right - left;
  const positions = [48, 72, 314, 360, 423, 467, 548];
  const ink = rgb(.08,.08,.08), blue = rgb(.01,.36,.76);
  let page, y, count = 0;
  const draw = (value, x, top, size = 8.5, font = regular, align = 'left') => {
    const label = String(value ?? '');
    const measured = font.widthOfTextAtSize(label, size);
    page.drawText(label, { x: align === 'right' ? x - measured : align === 'center' ? x - measured / 2 : x, y: top - size, font, size, color: ink });
  };
  const fit = (value, maxWidth, size = 8.5) => {
    let text = String(value ?? '');
    if (regular.widthOfTextAtSize(text, size) <= maxWidth) return text;
    while (text.length && regular.widthOfTextAtSize(text + '…', size) > maxWidth) text = text.slice(0, -1);
    return text + '…';
  };
  const numericCell = (value, x, maxWidth, top, font = regular) => {
    const label = String(value);
    let size = 8.2;
    while (size > 5.5 && font.widthOfTextAtSize(label, size) > maxWidth) size -= .2;
    draw(font.widthOfTextAtSize(label, size) <= maxWidth ? label : fit(label, maxWidth, size), x, top, size, font, 'right');
  };
  const rule = () => page.drawLine({ start: { x: left, y }, end: { x: right, y }, color: blue, thickness: .8 });
  const addPage = () => { page = pdf.addPage([pageWidth, pageHeight]); y = pageHeight - 34; };
  const tableHeader = () => {
    draw('№', (positions[0] + positions[1]) / 2, y, 8.5, bold, 'center');
    draw('п/п', (positions[0] + positions[1]) / 2, y - 11, 8.5, bold, 'center');
    draw('Наименование работ', (positions[1] + positions[2]) / 2, y - 8, 8.5, bold, 'center');
    draw('Ед. изм.', (positions[2] + positions[3]) / 2, y - 8, 8.1, bold, 'center');
    draw('Цена,', (positions[3] + positions[4]) / 2, y, 8.2, bold, 'center');
    draw('руб.', (positions[3] + positions[4]) / 2, y - 11, 8.2, bold, 'center');
    draw('Кол-во', (positions[4] + positions[5]) / 2, y - 8, 8.2, bold, 'center');
    draw('Стоимость,', (positions[5] + positions[6]) / 2, y, 8.1, bold, 'center');
    draw('руб.', (positions[5] + positions[6]) / 2, y - 11, 8.1, bold, 'center');
    y -= 27;
  };
  addPage();
  draw('Стоимость', pageWidth / 2, y, 13, bold, 'center'); y -= 20;
  draw('электромонтажных работ', pageWidth / 2, y, 13, bold, 'center'); y -= 28;
  const contractor = [profile.name, profile.details].filter(Boolean).join(', ').replace(/\s*\n\s*/g, ', ');
  for (const [label, value] of [['Объект', estimate.object], ['Заказчик', estimate.customer], ['Исполнитель', contractor], ['Дата', dateText(estimate.date) + ' г.']]) {
    draw(label + ':', left, y, 8.8, bold);
    const x = left + bold.widthOfTextAtSize(label + ':', 8.8) + 4;
    const words = String(value || '').split(/\s+/);
    let line = '';
    for (const word of words) {
      const next = line ? line + ' ' + word : word;
      if (line && regular.widthOfTextAtSize(next, 8.8) > 355 - (x - left)) { draw(fit(line, 355 - (x - left), 8.8), x, y, 8.8); y -= 12; line = word; }
      else line = next;
    }
    draw(fit(line, 355 - (x - left), 8.8), x, y, 8.8);
    y -= 14;
  }
  const logo = profile.logo;
  if (logo) {
    try {
      const bytes = logo.startsWith('data:') ? Uint8Array.from(atob(logo.split(',')[1]), char => char.charCodeAt(0)) : await (await fetch(logo)).arrayBuffer();
      const image = logo.includes('image/png') ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const scale = Math.min(118.75 / image.width, 67.5 / image.height);
      page.drawImage(image, { x: right - image.width * scale, y: pageHeight - 132, width: image.width * scale, height: image.height * scale });
    } catch (error) { console.warn('Логотип не добавлен', error); }
  }
  y -= 9; tableHeader();
  let group = '';
  for (const item of activeRows(estimate)) {
    if (item.section !== group) {
      group = item.section;
      if (group !== 'Выезд и мелкие работы') {
        if (y < 80) { addPage(); tableHeader(); }
        y -= 7;
        draw(group || 'Работы', pageWidth / 2, y, 8.8, bold, 'center');
        y -= 14;
      }
    }
    if (y < 69) { addPage(); tableHeader(); }
    count++;
    const quantity = Number(item.quantity) || 0;
    draw(count, (positions[0] + positions[1]) / 2, y, 8.2, regular, 'center');
    draw(fit(item.name, positions[2] - positions[1] - 5, 8.2), positions[1] + 2, y, 8.2);
    numericCell(item.unit, positions[3] - 2, positions[3] - positions[2] - 4, y);
    numericCell(amount(item.price) + ' руб.', positions[4] - 2, positions[4] - positions[3] - 4, y);
    numericCell(quantityText(quantity), positions[5] - 3, positions[5] - positions[4] - 5, y);
    numericCell(amount(quantity * Number(item.price)) + ' руб.', right - 2, right - positions[5] - 4, y);
    y -= 11.6; rule();
  }
  const values = total(estimate);
  const summary = (label, value, emphasize = false, percent = '') => {
    if (y < 48) addPage();
    draw(label, positions[1] + 2, y - 1, 8.5, emphasize ? bold : regular);
    if (percent) draw(percent, positions[4] - 6, y - 1, 8.5, regular, 'right');
    numericCell(amount(value) + ' руб.', right - 2, right - positions[5] - 4, y - 1, emphasize ? bold : regular);
    y -= 13; rule();
  };
  summary('ИТОГО', values.base, true);
  if (values.discountPercent) summary('Персональная скидка', values.discount, false, amount(values.discountPercent) + '%');
  summary(values.discountPercent ? 'ИТОГО со скидкой' : 'ИТОГО К ОПЛАТЕ', values.final, true);
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

export async function saveFile(blob,filename){
  const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export {safeName};
