export function bindExcel({button,input,time,source,msg,clearPreview,call,getRole,action}){
  button.addEventListener('click',action(async()=>{
    clearPreview();
    const file=input.files[0];
    if(!file||!file.name.toLowerCase().endsWith('.xlsx'))
      throw Error('Выберите файл .xlsx. Старый .xls пока сохраните в Excel как .xlsx.');
    if(file.size>1024*1024)throw Error('Для стенда нужен XLSX не больше 1 МБ.');
    const asOf=new Date(time.value);
    if(!Number.isFinite(asOf.valueOf()))throw Error('Укажите дату и время выгрузки в своём часовом поясе.');
    const resp=await fetch('/api/excel/rows',{method:'POST',headers:{
      Authorization:'Bearer demo-'+getRole(),'Content-Type':'application/octet-stream'
    },body:file});
    const result=await resp.json();
    if(!resp.ok)throw Error(result.error??'Не удалось прочитать XLSX.');
    const info=await call('snapshot-info');
    source.value=JSON.stringify({asOf:asOf.toISOString(),expectedVersion:info.version,rows:result.rows},null,2);
    msg('Файл прочитан локально. Нажмите «Проверить»; снимок ещё не применён.');
  }));
}
