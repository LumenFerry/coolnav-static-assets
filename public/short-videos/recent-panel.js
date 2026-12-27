/* Optional recent-history rendering. No new persistent storage or requests. */
(() => {
 'use strict';
 if(window.NGShortRecentPanel)return;
 function render({state,recent,$,cacheUI,clock,attr,cleanItem,detail,article,closeSheet,go,toast}){
  const list=$('svRecentList');list.replaceChildren();const items=recent?.list()||[];cacheUI();
  if(!items.length){const box=document.createElement('div'),mark=document.createElement('span'),heading=document.createElement('strong'),note=document.createElement('p');box.className='sv-empty-state';mark.className='sv-empty-mark';mark.textContent='↶';mark.setAttribute('aria-hidden','true');heading.textContent='还没有观看记录';note.textContent='看过的片段会保存在这里，最多 20 条。';box.append(mark,heading,note);list.append(box);}
  items.forEach((item,order)=>{
   const b=document.createElement('button'),index=document.createElement('span'),copy=document.createElement('span'),title=document.createElement('strong'),time=document.createElement('small'),arrow=document.createElement('span');
   b.type='button';index.className='sv-recent-order';index.textContent=String(order+1).padStart(2,'0');copy.className='sv-recent-copy';title.textContent=item.title;
   const minutes=Math.max(0,Math.floor((Date.now()-item.at)/60000));time.textContent='已观看 '+clock(item.position)+' · '+(minutes<1?'刚刚':minutes<60?minutes+' 分钟前':Math.floor(minutes/60)+' 小时前');
   arrow.className='sv-recent-arrow';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');copy.append(title,time);b.append(index,copy,arrow);
   b.addEventListener('click',async()=>{
    if(b.disabled)return;const serial=state.recentSerial,controller=new AbortController();state.recentController?.abort();state.recentController=controller;b.disabled=true;attr(b,'aria-busy',true);
    try{let at=state.items.findIndex(x=>x.id===item.id),entry;if(at<0){entry=cleanItem(await detail(item.id,controller.signal));if(!entry)throw Error('视频可能已下架，可以查看其他片段。');}if(state.disposed||controller.signal.aborted||serial!==state.recentSerial||!$('svRecentSheet').open)return;if(entry){state.items.push(entry);$('svFeed').append(article(entry));at=state.items.length-1;}closeSheet('svRecentSheet');go(at);}
    catch(error){if(!controller.signal.aborted&&!state.disposed)toast(error.message);}
    finally{if(state.recentController===controller)state.recentController=null;if(b.isConnected){b.disabled=false;b.removeAttribute('aria-busy');}}
   });list.append(b);
  });
 }
 window.NGShortRecentPanel=Object.freeze({render});
})();
