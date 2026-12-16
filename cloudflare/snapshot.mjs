// Only fields consumed by the dashboard are accepted; never store raw service credentials.
const fields={
 overview:{bot:'text',members:'number'},
 tickets:{channel:'id',user:'id'},
 scripts:{name:'text',url:'url'},
 giveaways:{id:'id',prize:'text',ends:'number',done:'number'},
 audit:{actor:'id',action:'text',detail:'text',time:'text'}
};
const sensitive=/WYRIX-[a-f0-9]{48}/gi;
function clean(value,type){
 if(type==='number')return value===null?null:Number.isSafeInteger(value)?value:undefined;
 if(typeof value!=='string')return undefined;
 if(type==='id')return /^\d{16,22}$/.test(value)?value:undefined;
 if(type==='url'){
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&u.href.length<=2048?u.href:undefined;}catch{return undefined;}
 }
 return value.replace(sensitive,'[redacted]').slice(0,500);
}
export function normalizeSnapshot(data){
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid snapshot');
 const result={};
 for(const [name,schema] of Object.entries(fields)){
  if(!Array.isArray(data[name])||data[name].length>100)throw Error('Invalid snapshot section');
  result[name]=data[name].map(item=>{
   if(!item||typeof item!=='object'||Array.isArray(item))throw Error('Invalid snapshot row');
   const row={};
   for(const [key,type] of Object.entries(schema)){
    const value=clean(item[key],type);
    if(value!==undefined)row[key]=value;
   }
   return row;
  });
 }
 return result;
}
