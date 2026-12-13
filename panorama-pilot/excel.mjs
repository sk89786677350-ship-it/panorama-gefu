import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const py=process.platform==='win32'?'python':'python3';
const script=fileURLToPath(new URL('excel.py',import.meta.url));
const MAX=1024*1024;
const error=(status,message)=>Object.assign(new Error(message),{status});
let active=false;
export async function parseUpload(req){
  if(req.headers['content-type']!=='application/octet-stream')throw error(415,'Выберите файл XLSX.');
  if(Number(req.headers['content-length'])>MAX)throw error(413,'Размер XLSX превышает 1 МБ для стенда.');
  if(active)throw error(429,'Предыдущая проверка файла ещё выполняется.');
  active=true;
  try{
    let size=0,chunks=[];
    for await (const c of req.iterator({destroyOnReturn:false})){
      size+=c.length;
      if(size>MAX){req.resume();throw error(413,'Размер XLSX превышает 1 МБ для стенда.');}
      chunks.push(c);
    }
    return await new Promise((resolve,reject)=>{
      const child=spawn(py,['-B','-I',script],{windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:7000});
      let result='', adequate=true;
      child.on('error',()=>reject(error(503,'Для импорта нужен локальный Python 3.')));
      child.stdin.on('error',()=>{});
      child.stdout.setEncoding('ascii');
      child.stdout.on('data',c=>{
        if(result.length+c.length>65536){adequate=false;child.kill();}else result+=c;
      });
      child.on('close',code=>{
        if(!adequate||code!==0)return reject(error(422,'Не удалось прочитать XLSX.'));
        let parsed;
        try{parsed=JSON.parse(result);}catch{return reject(error(422,'Не удалось прочитать XLSX.'));}
        if(parsed.error)return reject(error(422,parsed.error));
        if(!Array.isArray(parsed.rows))return reject(error(422,'Не удалось прочитать XLSX.'));
        resolve({rows:parsed.rows});
      });
      child.stdin.end(Buffer.concat(chunks));
    });
  }finally{active=false;}
}
