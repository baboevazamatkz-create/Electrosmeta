import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import XLSX from 'xlsx-js-style';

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
  for (const [label, value] of [['Объект', estimate.object], ['Заказчик', estimate.customer], ['Исполнитель', profile.name], ['Дата', dateText(estimate.date) + ' г.']]) {
    draw(label + ':', left, y, 8.8, bold);
    draw(fit(value || '', 355 - bold.widthOfTextAtSize(label + ':', 8.8), 8.8), left + bold.widthOfTextAtSize(label + ':', 8.8) + 4, y, 8.8);
    y -= 14;
  }
  const logo = profile.logo || (!profile.logoRemoved && '/craft-system-logo.jpg');
  if (logo) {
    try {
      const bytes = logo.startsWith('data:') ? Uint8Array.from(atob(logo.split(',')[1]), char => char.charCodeAt(0)) : await (await fetch(logo)).arrayBuffer();
      const image = logo.includes('image/png') ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const scale = Math.min(142.5 / image.width, 81 / image.height);
      page.drawImage(image, { x: right - image.width * scale, y: pageHeight - 145, width: image.width * scale, height: image.height * scale });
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
  if (profile.details) {
    y -= 20;
    for (const line of profile.details.split('\n')) { if (y < 35) addPage(); draw(fit(line, width, 7.5), left, y, 7.5); y -= 11; }
  }
  for (const photo of estimate.photos || []) {
    try {
      const bytes = Uint8Array.from(atob(photo.dataUrl.split(',')[1]), char => char.charCodeAt(0));
      const image = photo.dataUrl.startsWith('data:image/png') ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      addPage();
      draw('Фото объекта', left, y, 12, bold);
      const scale = Math.min(width / image.width, (pageHeight - 100) / image.height);
      page.drawImage(image, { x: left + (width - image.width * scale) / 2, y: pageHeight - 62 - image.height * scale, width: image.width * scale, height: image.height * scale });
    } catch (error) { console.warn('Фото не добавлено', error); }
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

export function createExcel(estimate,profile){
  const rows=[['Стоимость'],['электромонтажных работ'],[],[`Объект: ${estimate.object||''}`],[`Заказчик: ${estimate.customer||''}`],[`Исполнитель: ${profile.name||''}`],[`Дата: ${dateText(estimate.date)}`],[],['№ п/п','Наименование работ','Ед. изм.','Цена, руб.','Кол-во','Стоимость, руб.']];
  let section='',index=0;const sectionRows=[];
  for(const item of activeRows(estimate)){
    if(item.section!==section){section=item.section;if(section!=='Выезд и мелкие работы'){sectionRows.push(rows.length);rows.push([section]);}}
    rows.push([++index,item.name,item.unit,Number(item.price),Number(item.quantity),Number(item.price)*Number(item.quantity)]);
  }
  const values=total(estimate);
  const summaryStart=rows.length;
  rows.push(['','ИТОГО','','','',values.base]);
  if(values.discountPercent)rows.push(['','Персональная скидка','',`${values.discountPercent}%`,'',values.discount]);
  rows.push(['',values.discountPercent?'ИТОГО со скидкой':'ИТОГО К ОПЛАТЕ','','','',values.final]);
  if(profile.details)rows.push([],['Реквизиты'],...profile.details.split('\n').map(line=>[line]));
  const sheet=XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols']=[{wch:8},{wch:57},{wch:11},{wch:14},{wch:11},{wch:19}];
  sheet['!rows']=rows.map((_,i)=>({hpt:i===0||i===1?25:i===8?30:sectionRows.includes(i)?23:21}));
  const merges=[{s:{r:0,c:0},e:{r:0,c:5}},{s:{r:1,c:0},e:{r:1,c:5}}];
  for(const r of [3,4,5,6,...sectionRows])merges.push({s:{r,c:0},e:{r,c:5}});
  for(let r=summaryStart;r<summaryStart+(values.discountPercent?1:0)+2;r++)merges.push({s:{r,c:1},e:{r,c:4}});
  sheet['!merges']=merges;
  const edge={style:'thin',color:{rgb:'0065BC'}};
  for(let r=0;r<rows.length;r++){
    for(let c=0;c<6;c++){
      const address=XLSX.utils.encode_cell({r,c});
      const cell=sheet[address];
      if(!cell)continue;
      const isHeading=r===8,isSection=sectionRows.includes(r),isSummary=r>=summaryStart&&r<summaryStart+(values.discountPercent?1:0)+2;
      cell.s={font:{name:'Arial',sz:r<=1?14:9,bold:r<=1||isHeading||isSection||isSummary,color:{rgb:'111111'}},alignment:{vertical:'center',horizontal:c===0||r<=1||isHeading||isSection?'center':c>=3?'right':'left',wrapText:true},border:r>=8?{bottom:edge}:undefined};
      if((c===3||c===5)&&typeof cell.v==='number')cell.z='#,##0\" руб.\";[Red]-#,##0\" руб.\";\"-\"';
      if(c===4&&typeof cell.v==='number')cell.z='0.##;-0.##;\"-\"';
    }
  }
  sheet['!printOptions']={horizontalCentered:true};
  sheet['!margins']={left:.35,right:.35,top:.45,bottom:.45,header:.2,footer:.2};
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Стоимость работ');
  return new Blob([XLSX.write(book,{type:'array',bookType:'xlsx'})],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

export async function saveFile(blob,filename){
  if(window.showSaveFilePicker){
    try {
      const handle=await window.showSaveFilePicker({suggestedName:filename,types:[{description:blob.type,accept:{[blob.type]:[filename.slice(filename.lastIndexOf('.'))]}}]});
      const stream=await handle.createWritable();await stream.write(blob);await stream.close();return;
    } catch(error) {
      if(error.name==='AbortError')throw error;
    }
  }
  const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export {safeName};
