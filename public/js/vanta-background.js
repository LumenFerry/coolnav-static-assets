(() => {
  'use strict';
  if (window.NGVantaBackground) return;
  // One frozen flight profile: themes differ only through colours().
  const flight=Object.freeze({effect:'BIRDS',quantity:3,birdSize:.85,wingSpan:22,speedLimit:2.6,separation:50,alignment:24,cohesion:16});
  const themes=Object.freeze(Object.fromEntries(['original','cosmic','aurora','particles','esports','arcade','gold','botanical','porcelain','ink','pearl','ocean'].map(theme=>[theme,flight])));
  const sources={
    three:'/vendor/vanta/three.r134.min.js',
    BIRDS:'/vendor/vanta/vanta.birds.0.5.24.min.js',
  };
  const lineSources={three:'/vanta-three.r134.min.js',BIRDS:'/vanta-birds.0.5.24.min.js'};
  const pending=new Map(),failed=new Set();
  let instance=null,renderer=null,generation=0,key='',lastState={renderer:'none',effect:null};
  const root=document.documentElement;
  // three r134 把 BufferAttribute.length/.dynamic 定义为不可配置(Configurable:false)的废弃 getter，
  // 无法覆盖；vanta.birds 0.5.24 每次 init 都会读它，控制台因此刷屏。
  // 这里安装一次性、精确匹配的 warn 过滤器，只吞掉这两条 three 废弃消息，运行时语义与其余日志不受影响。
  function silenceThreeDeprecations(){
    if(window.__ngThreeWarnQuiet)return;
    window.__ngThreeWarnQuiet=true;
    const orig=console.warn.bind(console);
    const muted=[
      'THREE.BufferAttribute: .length has been deprecated. Use .count instead.',
      'THREE.BufferAttribute: .dynamic has been deprecated. Use .usage instead.'
    ];
    console.warn=function(...args){
      if(typeof args[0]==='string'&&muted.includes(args[0]))return;
      return orig(...args);
    };
  }
  const allowed=()=>!document.hidden&&!root.classList.contains('ng-motion-reduced')&&root.dataset.motion!=='off';
  const rgb=value=>{const a=value.match(/[\d.]+/g);return a&&a.length>=3?(Math.round(+a[0])<<16)+(Math.round(+a[1])<<8)+Math.round(+a[2]):0x71839f;};
  function colours(){
    const probe=document.createElement('span');probe.style.color='var(--ng-motion-primary)';root.append(probe);
    const primary=rgb(getComputedStyle(probe).color);probe.style.color='var(--ng-motion-secondary)';
    const secondary=rgb(getComputedStyle(probe).color);probe.style.color='var(--ng-page-deep,var(--ng-page,#edf1f7))';
    const background=rgb(getComputedStyle(probe).color);probe.remove();return{primary,secondary,background};
  }
  function load(name){
    const source=(window.NGLineTheme?lineSources:sources)[name];
    if(pending.has(source))return pending.get(source);
    const promise=new Promise((resolve,reject)=>{const script=document.createElement('script');
      script.src=source;script.defer=true;script.dataset.ngVantaAsset=name;
      script.onload=resolve;script.onerror=()=>{pending.delete(source);script.remove();reject(Error('VANTA_ASSET_UNAVAILABLE'));};
      document.head.append(script);
    });pending.set(source,promise);return promise;
  }
  function dispose(){
    generation++;key='';const old=instance,oldRenderer=renderer;instance=renderer=null;
    if(old){
      // Vanta 0.5.24 does not itself dispose WebGLRenderer or every GPU target.
      for(const v of old.gpuCompute?.variables||[])for(const t of v.renderTargets||[])t.dispose?.();
      try{old.destroy();}catch{}
    }
    oldRenderer?.dispose?.();oldRenderer?.forceContextLoss?.();
    lastState={renderer:'none',effect:null};
  }
  function fallback(ambient,effect){
    let detail='';
    for(let i=0;i<18;i++){const x=40+(i*137)%920,y=70+(i*193)%850;
      detail+='<g class="ng-vanta-bird"><path d="M'+x+' '+y+'l-12 -7 5 13Z"/><path class="ng-vanta-wing" d="M'+x+' '+y+'l15 -10 -5 15Z"/></g>';
    }
    ambient.innerHTML='<svg class="ng-vanta-fallback ng-vanta-'+effect.toLowerCase()+'" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g>'+detail+'</g></svg>';
    ambient.querySelectorAll('.ng-vanta-bird').forEach((n,i)=>n.style.setProperty('--bird-delay','-'+(i*.9)+'s'));
    ambient.dataset.renderer='svg-fallback';lastState={renderer:'svg-fallback',effect,reason:'WebGL or local asset unavailable',running:allowed()};
  }
  async function sync(){
    const ambient=document.querySelector('.ng-motion-ambient');if(!ambient)return;
    if(!allowed()){dispose();ambient.innerHTML='';ambient.dataset.renderer='paused';return;}
    const theme=root.dataset.uiTheme in themes?root.dataset.uiTheme:'original',mode=root.dataset.theme==='dark'?'dark':'light';
    const profile=themes[theme],nextKey=theme+':'+mode;
    if(key===nextKey)return;
    dispose();key=nextKey;const token=generation;
    ambient.dataset.scene=theme;ambient.dataset.sceneMode=mode;ambient.dataset.effect=profile.effect;ambient.dataset.referenceSource='vantajs.com';
    fallback(ambient,profile.effect);
    if(failed.has(profile.effect))return;
    try{
      if(!window.THREE)await load('three');
      silenceThreeDeprecations();
      if(!window.VANTA?.[profile.effect])await load(profile.effect);
      if(token!==generation||!allowed()||!ambient.isConnected)return;
      ambient.innerHTML='';ambient.dataset.renderer='loading';
      const c=colours(),dpr=window.devicePixelRatio||1;
      const config={...profile,el:ambient,THREE:window.THREE,backgroundColor:c.background,backgroundAlpha:1,color:c.primary,color1:c.primary,color2:c.secondary,
        mouseControls:true,touchControls:true,gyroControls:false,minWidth:200,minHeight:200,scale:Math.max(1,dpr),scaleMobile:Math.max(1.25,dpr),colorMode:'varianceGradient'};
      const active=window.VANTA[profile.effect](config);instance=active;renderer=active.renderer;
      if(!renderer?.domElement?.isConnected||!active.scene||!active.req)throw Error('WEBGL_INITIALIZATION_FAILED');
      ambient.dataset.renderer='vanta';
      const canvas=renderer.domElement;canvas.addEventListener('webglcontextlost',()=>{if(instance===active){failed.add(profile.effect);dispose();fallback(ambient,profile.effect);}},{once:true});
      lastState={renderer:'vanta',effect:profile.effect,theme,mode,running:true,profile:flight,colours:c,quantity:config.quantity,canvasWidth:canvas.width,canvasHeight:canvas.height};
    }catch{
      if(token!==generation)return;
      failed.add(profile.effect);dispose();fallback(ambient,profile.effect);
    }
  }
  window.NGVantaBackground=Object.freeze({sync,dispose,snapshot:()=>({...lastState,time:instance?.t||0,activeCanvases:document.querySelectorAll('.ng-motion-ambient canvas').length}),profiles:themes});
})();

