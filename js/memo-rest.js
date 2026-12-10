/* Each click adds an ordinary note stamp. No rest session or task timer is changed. */
(function(){
  'use strict';const A=window.App,S=()=>A.store,M=()=>A.memoCore;
  function stampCore(now=Date.now(),label='休息'){
    const day=M().userDay(now),blocks=M().segments(M().read(day)),text=blocks.map(x=>x.text).join(''),block={id:S().uid(),text:(text&&!text.endsWith('\n')?'\n':'')+(M().naturalDay(now)!==day?'次日':'')+M().clock(now).replace(':','')+' '+label+'\n'};
    blocks.push(block);M().write(day,blocks.map(x=>x.text).join(''),new Date(now).toISOString(),blocks);return {day,blockId:block.id,offset:text.length+block.text.length-1,label};
  }
  function latestNode(now=Date.now()){
    const day=M().userDay(now),floor=Date.parse(day+'T04:00:00+08:00'),data=S().data();
    let latest=floor;
    const consider=at=>{if(Number.isFinite(at)&&at>=floor&&at<=now)latest=Math.max(latest,at);};
    const note=M().read(day)?.text||'';
    for(const line of note.split('\n')){
      const m=line.match(/^(?:【补记】\s*(?:次日)?\d{2}:?\d{2}\s*[—–-]\s*)?(次日)?([01]\d|2[0-3]):?([0-5]\d)(?=\s|【|$)/);
      if(m)consider(Date.parse((m[1]?M().shiftDay(day,1):day)+'T'+m[2]+':'+m[3]+':00+08:00'));
    }
    for(const e of data.memoEvents||[])if(e.active)consider(Date.parse(e.at));
    for(const s of data.memoSchedule?.sessions||[])for(const ch of s.chunks||[]){consider(ch.start);if(ch.end!=null)consider(ch.end);}
    for(const key of [day,M().shiftDay(day,1)])for(const item of data.days?.[key]?.timeline||[]){
      if(item.memoHidden||item.hourPlanId)continue;
      const base=Date.parse(key+'T00:00:00+08:00');
      if(Number.isFinite(item.start))consider(base+item.start*60000);
      if(Number.isFinite(item.end))consider(base+item.end*60000);
    }
    return {day,start:latest,end:now};
  }
  function supplementCore(now=Date.now()){
    const {day,start,end}=latestNode(now),blocks=M().segments(M().read(day)),text=blocks.map(x=>x.text).join('');
    const clock=at=>(M().naturalDay(at)!==day?'次日':'')+M().clock(at);
    const label='【补记】'+clock(start)+'—'+clock(end)+' ';
    const block={id:S().uid(),text:(text&&!text.endsWith('\n')?'\n':'')+label+'\n'};
    blocks.push(block);M().write(day,blocks.map(x=>x.text).join(''),new Date(now).toISOString(),blocks);
    return {day,blockId:block.id,offset:text.length+block.text.length-1,label};
  }
  function focusStamp(result){
    A.memo.show(result.day);const root=document.getElementById('memo-editor');if(root.contentEditable==='false')return;
    const blocks=M().segments(M().read(result.day));let offset=0,found=false;for(const b of blocks){if(b.id===result.blockId){offset+=b.text.lastIndexOf(result.label||'休息')+(result.label||'休息').length;found=true;break;}offset+=b.text.length;}
    root.focus({preventScroll:true});A.memoEditor.select(found?offset:Math.min(result.offset,A.memoEditor.text().length));
  }
  function init(){
    [['memo-rest','休息','休息'],['memo-backfill','补记','【补记】']].forEach(([id,title,label])=>{const b=document.createElement('button');b.id=id;b.className='btn';b.textContent=title;document.getElementById(id==='memo-rest'?'memo-time':'memo-rest').after(b);let pending=false,result=null;
    b.onclick=async()=>{
      if(pending)return;if(A.memoEditor.busy())return A.ui.toast('请先完成正在输入的文字');if(!result&&A.memoActions.busy())return A.ui.toast('请先重试保存当前操作');pending=true;b.disabled=true;
      try{if(await A.memoActions.commit(()=>{if(!result)result=id==='memo-backfill'?supplementCore():stampCore(Date.now(),label);})){focusStamp(result);result=null;}}
      catch(e){A.ui.toast(e.message+(result?'；再点“'+title+'”重试保存':''));}finally{pending=false;b.disabled=false;}
    };});
  }
  A.memoRest={stampCore,supplementCore,latestNode,focusStamp,init};
})();
