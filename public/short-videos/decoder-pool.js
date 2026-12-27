/* A decoder is not a startup-byte cache. Only two live media elements at most. */
((root,factory)=>{const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.NGShortDecoders=api;})(typeof window==='undefined'?globalThis:window,()=>{
  'use strict';
  function capacity(deviceMemory,heap){return Number(deviceMemory)>0&&Number(deviceMemory)<=2||heap?.jsHeapSizeLimit>0&&heap.usedJSHeapSize/heap.jsHeapSizeLimit>.8?1:2;}
  function frame(video,signal){return new Promise((resolve,reject)=>{
    let callback=0,animation=0,done=false;
    const cleanup=()=>{signal.removeEventListener('abort',abort);video.removeEventListener('loadeddata',fallback);video.removeEventListener('seeked',fallback);if(callback)video.cancelVideoFrameCallback?.(callback);if(animation)cancelAnimationFrame(animation);};
    const finish=method=>{if(done)return;done=true;cleanup();resolve(method);};
    const abort=()=>{if(done)return;done=true;cleanup();reject(new DOMException('Aborted','AbortError'));};
    const fallback=()=>{if(video.readyState>=2&&video.videoWidth>0&&!video.seeking&&!animation)animation=requestAnimationFrame(()=>{animation=0;if(video.readyState>=2&&!video.seeking)finish('loadeddata');});};
    signal.addEventListener('abort',abort,{once:true});if(signal.aborted)return abort();
    if(typeof video.requestVideoFrameCallback==='function'){
      const next=()=>{callback=video.requestVideoFrameCallback(()=>{callback=0;if(video.readyState>=2&&!video.seeking)finish('video-frame');else next();});};next();
    }else{video.addEventListener('loadeddata',fallback);video.addEventListener('seeked',fallback);fallback();}
  });}
  function settle(commit,{delay=45,set=setTimeout,clear=clearTimeout}={}){let timer=0,stopped=false;return{push(){if(stopped)return;clear(timer);timer=set(()=>{timer=0;commit();},delay);},flush(){if(stopped)return;clear(timer);timer=0;commit();},stop(){stopped=true;clear(timer);timer=0;},resume(){stopped=false;}};}
  return Object.freeze({capacity,frame,settle});
});
