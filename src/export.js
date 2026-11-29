import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import XLSX from 'xlsx-js-style';

const amount = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value) || 0);
const safeName = value => String(value || 'Расчёт работ').replace(/[\\/:*?"<>|]/g, '_');
const activeRows = estimate => estimate.items.filter(item => Number(item.quantity) > 0);
const total = estimate => {
  const base = activeRows(estimate).reduce((sum, item) => sum + Number(item.price) * Number(item.quantity), 0);
  const changes = (estimate.adjustments || []).map(item => ({ ...item, sum: item.kind === 'percent' ? base * Number(item.value) / 100 : Number(item.value) }));
  return { base, changes, final: base + changes.reduce((sum, item) => sum + item.sum, 0) };
};
const dateText = value => value ? value.split('-').reverse().join('.') : '';

export async function createPdf(estimate, profile) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(await (await fetch('/fonts/Onest-Regular.ttf')).arrayBuffer());
  const bold = await pdf.embedFont(await (await fetch('/fonts/Onest-SemiBold.ttf')).arrayBuffer());
  const W = 595.28, H = 841.89, left = 40, right = W - 40, width = right - left;
  const columns = [28, 229, 49, 70, 45, width - 421];
  const ink = rgb(.13,.12,.10), border = rgb(.72,.70,.66), pale = rgb(.95,.93,.89);
  let page, y;
  const line = (x1,y1,x2,y2,color=border) => page.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},color,thickness:.55});
  const text = (value,x,top,size=9,font=regular,limit=0,align='left') => {
    const str=String(value??''); const fit=limit && font.widthOfTextAtSize(str,size)>limit ? str.slice(0,Math.max(1,Math.floor(limit/font.widthOfTextAtSize('а',size))))+'…':str;
    const w=font.widthOfTextAtSize(fit,size);page.drawText(fit,{x:align==='right'?x-w:x,y:top-size,font,size,color:ink});
  };
  const wrap = (value,font,size,max) => {
    const lines=[];
    for(const paragraph of String(value??'').split('\n')){
      let current='';
      for(const word of paragraph.split(/\s+/)){
        const test=current?current+' '+word:word;
        if(current&&font.widthOfTextAtSize(test,size)>max){lines.push(current);current=word;}else current=test;
      }
      lines.push(current);
    }
    return lines;
  };
  const start = () => {page=pdf.addPage([W,H]);y=H-40;};
  const pageBreak = height => {if(y-height<45){start();tableHeader();}};
  const tableHeader = () => {
    const h=29;page.drawRectangle({x:left,y:y-h,width,height:h,color:pale});
    const labels=['№ п/п','Наименование работ','Ед. изм.','Цена, руб.','Кол-во','Стоимость, руб.'];
    let x=left;labels.forEach((label,i)=>{for(const [j,lineText] of wrap(label,bold,7.5,columns[i]-8).entries())text(lineText,x+4,y-5-j*9,7.5,bold);x+=columns[i];});
    line(left,y,right,y);line(left,y-h,right,y-h);x=left;for(const w of columns){line(x,y,x,y-h);x+=w;}line(right,y,right,y-h);y-=h;
  };
  start();
  text('Стоимость',left,y,17,bold);y-=22;
  text('электромонтажных работ',left,y,17,bold);y-=30;
  for(const [label,value] of [['Объект',estimate.object],['Заказчик',estimate.customer],['Исполнитель',profile.name],['Дата',dateText(estimate.date)]]){
    const lines=wrap(`${label}: ${value||''}`,regular,9,width);
    for(const row of lines){text(row,left,y,9);y-=13;}
  }
  if(profile.logo?.startsWith('data:image/')){
    try{const bytes=Uint8Array.from(atob(profile.logo.split(',')[1]),char=>char.charCodeAt(0));const image=profile.logo.includes('image/png')?await pdf.embedPng(bytes):await pdf.embedJpg(bytes);const scale=Math.min(95/image.width,58/image.height,1);page.drawImage(image,{x:right-image.width*scale,y:H-100,width:image.width*scale,height:image.height*scale});}catch{}
  }
  y-=13;tableHeader();
  let previous='',index=0;
  for(const item of activeRows(estimate)){
    if(item.section!==previous){pageBreak(23);page.drawRectangle({x:left,y:y-22,width,height:22,color:pale});text(item.section||'Работы',left+5,y-5,9,bold);line(left,y,right,y);line(left,y-22,right,y-22);y-=22;previous=item.section;}
    const names=wrap(item.name,regular,8,columns[1]-9),h=Math.max(23,names.length*11+10);pageBreak(h);
    const values=[++index,null,item.unit,amount(item.price),amount(item.quantity),amount(Number(item.price)*Number(item.quantity))];
    let x=left;
    values.forEach((value,i)=>{if(i===1)names.forEach((name,j)=>text(name,x+4,y-5-j*11,8));else text(value,i>=3?x+columns[i]-4:x+4,y-6,8,regular,0,i>=3?'right':'left');line(x,y,x,y-h);x+=columns[i];});
    line(right,y,right,y-h);line(left,y-h,right,y-h);y-=h;
  }
  const values=total(estimate);
  const summary=(label,value,strong=false)=>{pageBreak(24);line(left,y,right,y);text(label,left+columns[0]+4,y-6,9,strong?bold:regular);text(`${amount(value)} руб.`,right-5,y-6,9,strong?bold:regular,0,'right');y-=24;line(left,y,right,y);};
  summary('ИТОГО',values.base,true);
  for(const adjustment of values.changes)summary(`${adjustment.label||'Корректировка'}${adjustment.kind==='percent'?` (${adjustment.value}%)`:''}`,adjustment.sum);
  summary('ИТОГО К ОПЛАТЕ',values.final,true);
  if(profile.details){y-=20;for(const row of wrap(profile.details,regular,8,width)){if(y<45)start();text(row,left,y,8);y-=12;}}
  return new Blob([await pdf.save()],{type:'application/pdf'});
}

export function createExcel(estimate,profile){
  const rows=[['Стоимость'],['электромонтажных работ'],[],[`Объект: ${estimate.object||''}`],[`Заказчик: ${estimate.customer||''}`],[`Исполнитель: ${profile.name||''}`],[`Дата: ${dateText(estimate.date)}`],[],['№ п/п','Наименование работ','Ед. изм.','Цена, руб.','Кол-во','Стоимость, руб.']];
  let section='',index=0;const sectionRows=[];
  for(const item of activeRows(estimate)){
    if(item.section!==section){section=item.section;sectionRows.push(rows.length);rows.push([section]);}
    rows.push([++index,item.name,item.unit,Number(item.price),Number(item.quantity),Number(item.price)*Number(item.quantity)]);
  }
  const values=total(estimate);
  const summaryStart=rows.length;
  rows.push(['','ИТОГО','','','',values.base]);
  for(const item of values.changes)rows.push(['',item.label||'Корректировка','',item.kind==='percent'?`${item.value}%`:'','',item.sum]);
  rows.push(['','ИТОГО К ОПЛАТЕ','','','',values.final]);
  if(profile.details)rows.push([],['Реквизиты'],...profile.details.split('\n').map(line=>[line]));
  const sheet=XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols']=[{wch:8},{wch:57},{wch:11},{wch:14},{wch:11},{wch:19}];
  sheet['!rows']=rows.map((_,i)=>({hpt:i===0||i===1?25:i===8?30:sectionRows.includes(i)?23:21}));
  const merges=[{s:{r:0,c:0},e:{r:0,c:5}},{s:{r:1,c:0},e:{r:1,c:5}}];
  for(const r of [3,4,5,6,...sectionRows])merges.push({s:{r,c:0},e:{r,c:5}});
  for(let r=summaryStart;r<summaryStart+values.changes.length+2;r++)merges.push({s:{r,c:1},e:{r,c:4}});
  sheet['!merges']=merges;
  const edge={style:'thin',color:{rgb:'B8B2A7'}};
  for(let r=0;r<rows.length;r++){
    for(let c=0;c<6;c++){
      const address=XLSX.utils.encode_cell({r,c});
      const cell=sheet[address];
      if(!cell)continue;
      const isHeading=r===8,isSection=sectionRows.includes(r),isSummary=r>=summaryStart&&r<summaryStart+values.changes.length+2;
      cell.s={font:{name:'Arial',sz:r<=1?18:10,bold:r<=1||isHeading||isSection||isSummary,color:{rgb:'1B1813'}},fill:{fgColor:{rgb:isHeading||isSection?'EDE9E1':isSummary?'F7F4EF':'FFFFFF'}},alignment:{vertical:'center',horizontal:c>=3?'right':'left',wrapText:true},border:r>=8?{top:edge,bottom:edge,left:edge,right:edge}:undefined};
      if((c===3||c===5)&&typeof cell.v==='number')cell.z='#,##0.00';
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
