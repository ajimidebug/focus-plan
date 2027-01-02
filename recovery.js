'use strict';
document.getElementById('export').onclick=function(){
  try{
    const raw=localStorage.getItem('focusPlanData.v1');
    if(raw===null){document.getElementById('status').textContent='当前浏览器没有找到主记录。未创建或覆盖数据。';return;}
    const link=document.createElement('a'),url=URL.createObjectURL(new Blob([raw],{type:'application/json;charset=utf-8'}));
    link.href=url;link.download='focus-plan-raw-recovery-'+new Date().toISOString().slice(0,10)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    document.getElementById('status').textContent='已请求下载原始主记录。此文件不包含独立图片。';
  }catch(error){document.getElementById('status').textContent='读取失败：'+error.message;}
};

document.getElementById('export-sync-recovery').onclick=function(){
  const status=document.getElementById('status');
  if(!window.indexedDB){status.textContent='浏览器数据库不可用。';return;}
  const req=indexedDB.open('focus-plan');
  req.onupgradeneeded=()=>req.transaction.abort(); // Never create a database from recovery.
  req.onerror=()=>{status.textContent='未找到可读取的同步备份，原记录未改动。';};
  req.onsuccess=()=>{
    const db=req.result;
    if(!db.objectStoreNames.contains('backup')){db.close();status.textContent='没有同步前备份。';return;}
    const tx=db.transaction('backup','readonly'),read=tx.objectStore('backup').get('sync-v1-recovery');
    tx.oncomplete=()=>{
      db.close();
      if(typeof read.result!=='string'){status.textContent='尚无同步前完整备份。';return;}
      const a=document.createElement('a'),url=URL.createObjectURL(new Blob([read.result],{type:'application/json'}));
      a.href=url;a.download='focus-plan-before-sync.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      status.textContent='已请求下载同步前完整备份（含图片），当前记录未改动。';
    };
    tx.onerror=tx.onabort=()=>{db.close();status.textContent='同步前备份读取失败。';};
  };
};
