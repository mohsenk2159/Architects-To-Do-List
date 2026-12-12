"use strict";
(function officeLoginMotion() {
  "use strict";
  /* Original offline SVG animation: AI drafting, 2D-to-3D projection and robotic construction. */
  const A=window.AO,e=A.esc,l=(fa,en)=>A.l(fa,en),$=id=>document.getElementById(id);
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const DURATION=48000,HOLD=6000,CYCLE=DURATION+HOLD,clamp=n=>Math.max(0,Math.min(1,n));
  const mobile=window.matchMedia('(max-width:760px)');
  const motionDefaults={
    fa:{location:'HAMBURG · 53.5413° N',tagline:'طراحی. ساخت. آینده.',kicker:'معماری، یک قدم جلوتر',headline:'ایده‌ها را\nبه واقعیت بسازیم.',description:'از نقشه هوشمند تا مدل سه‌بعدی؛ آینده را با هم می‌سازیم.',stepPlan:'نقشه هوشمند',stepModel:'مدل حجمی',stepBuild:'ساخت رباتیک',projectTitle:'ELBPHILHARMONIE HAMBURG',projectCaption:'از نقشه تا ساخت · برداشت هنری و پویانمایی محلی',stageDraft:'طراحی نقشه دوبعدی با هوش مصنوعی',stage3d:'تبدیل نقشه به مدل سه‌بعدی',stageFoundation:'پی‌سازی و آماده‌سازی ساخت',stageRobotic:'ساخت سازه با ربات‌ها و تاورکرین‌ها',stageFacade:'اجرای نمای شیشه‌ای',stageRoof:'تکمیل حجم و سقف موج‌دار',stageComplete:'از نقشه دیجیتال تا معماری ساخته‌شده'},
    en:{location:'HAMBURG · 53.5413° N',tagline:'DESIGN. BUILD. TOMORROW.',kicker:'ARCHITECTURE, ONE STEP AHEAD',headline:'Bring ideas\nto life.',description:'From an intelligent floor plan to a 3D model. Building the future together.',stepPlan:'AI FLOOR PLAN',stepModel:'DIGITAL TWIN',stepBuild:'ROBOTIC BUILD',projectTitle:'ELBPHILHARMONIE HAMBURG',projectCaption:'From plan to construction · An original local animation',stageDraft:'AI robots draft the 2D floor plan',stage3d:'The floor plan rises into a 3D model',stageFoundation:'Foundation & site preparation',stageRobotic:'Robots & tower cranes assemble the structure',stageFacade:'Installing the glass facade',stageRoof:'Completing the volume & undulating roof',stageComplete:'From a digital plan to built architecture'}
  };
  const motionSizeDefaults={location:10,tagline:10,kicker:11,headline:42,description:12,process:10,projectTitle:11,projectCaption:10,stage:11};
  const motionSizeRanges={location:[8,16],tagline:[8,18],kicker:[10,22],headline:[22,52],description:[10,22],process:[8,16],projectTitle:[8,18],projectCaption:[8,16],stage:[9,20]};
  const motionFonts={vazir:'var(--font)',tahoma:'Tahoma,sans-serif',arial:'Arial,sans-serif',system:'system-ui,sans-serif'};
  let animation=null,frame=0,branding=null,brandingRequest=null,clockTimer=0,previewSession=null;
  const fallbackMark='<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M7 39V18L24 7l17 11v21M17 39V25h14v14M5 39h38"/></svg>';
  function logoMarkup(name,url){return url?`<img src="${e(url)}" alt="${e(l('نشان ','Logo of ')+name)}">`:fallbackMark;}
  function safeLogoUrl(value){try{const url=new URL(value,location.origin);return url.origin===location.origin&&url.pathname==='/api/branding/logo'?url.pathname+url.search:'';}catch{return '';}}
  function safeMotionUrl(value){try{const url=new URL(value,location.origin);return url.origin===location.origin&&url.pathname==='/api/branding/motion'?url.pathname+url.search:'';}catch{return '';}}
  function motionCopy(key){const language=A.state.lang==='en'?'en':'fa';const configured=branding?.loginMotion?.copy?.[language]?.[key];return typeof configured==='string'?configured:motionDefaults[language][key];}
  function motionSize(key){const config=branding?.loginMotion?.fontSizes||{};const [min,max]=motionSizeRanges[key],value=Number(config[key]??motionSizeDefaults[key]);return Number.isInteger(value)?Math.max(min,Math.min(max,value)):motionSizeDefaults[key];}
  function brandUrl(){return A.data.office?.logoFileId?A.filePreview(A.data.office.logoFileId):safeLogoUrl(branding?.logoUrl);}
  function setBrand(){
    const name=(A.user?A.data.office?.name:'')||A.publicOfficeName||branding?.officeName||l('دفتر معماری','Architecture office'),url=A.user?brandUrl():safeLogoUrl(branding?.logoUrl)||brandUrl();
    document.querySelectorAll('[data-office-auth-logo]').forEach(el=>{const key=name+'|'+url;if(el.dataset.logoKey!==key){el.innerHTML=logoMarkup(name,url);el.dataset.logoKey=key;}});
    document.querySelectorAll('[data-office-auth-name]').forEach(el=>{el.textContent=name;});
  }
  function loadBrand(){
    if(brandingRequest)return brandingRequest;
    brandingRequest=fetch('/api/branding',{credentials:'same-origin',headers:{Accept:'application/json'}}).then(response=>response.ok?response.json():null).then(value=>{if(value){if(previewSession){previewSession.previous=value;branding={...value,loginMotion:{...value.loginMotion,...previewSession.config}};}else branding=value;setBrand();const art=previewSession?.container.querySelector('.login-motion')||document.querySelector('.login-motion');if(art){applyMotionCopy(art);setMotionVisual(art);}}return value;}).catch(()=>null).finally(()=>{brandingRequest=null;});
    return brandingRequest;
  }
  // The same floor-plan coordinates are interpolated into a projected 3D structural volume.
  function wireSegments(){
    const lines=[],add=(a,b)=>lines.push([a,b]),W=392,H=238,Z=72;
    for(const h of [0,55,108,161,H]){
      add([0,h,0],[W,h,0]);add([W,h,0],[W,h,Z]);add([W,h,Z],[0,h,Z]);add([0,h,Z],[0,h,0]);
    }
    for(let x=0;x<=W;x+=56){add([x,0,0],[x,H,0]);add([x,0,Z],[x,H,Z]);add([x,0,0],[x,0,Z]);}
    return lines;
  }
  const segments=wireSegments();
  function robot(i,x,y,s,designer=false){
    return `<g class="construction-robot${designer?' construction-designer':''}" data-robot="${i}" data-home-x="${x}" data-home-y="${y}" data-scale="${s}" data-designer="${designer}" transform="translate(${x} ${y}) scale(${s})">
      <ellipse cy="31" rx="25" ry="5" fill="#061c2c" opacity=".5"/>
      <g fill="${designer?'#b2e4e2':'#a7c8d6'}" stroke="#6ba8b8" stroke-width="1.4"><rect x="-15" y="-25" width="30" height="22" rx="7"/><rect x="-12" y="1" width="24" height="21" rx="5"/><path d="M-8 22v8M8 22v8M-12 8l-12 10" fill="none" stroke-width="4"/><path d="M0-25v-7"/><circle cy="-34" r="2.5" fill="#e7c48f"/></g>
      <rect x="-10" y="-19" width="20" height="10" rx="3" fill="#12374e"/><path d="M-6-14h3M3-14h3" stroke="#9dffe1" stroke-width="2"/>
      ${designer?'<text x="0" y="15" fill="#173b52" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" font-weight="700">AI</text>':'<path d="M-4 7h8v8h-8Z" fill="#66e7d0"/>'}
      <g data-robot-arm><path d="M12 7l13-12 11 5" fill="none" stroke="${designer?'#b2e4e2':'#a7c8d6'}" stroke-width="4"/><path d="${designer?'M29-5l14 4-3 16-14-4Z':'M33-3l10 8-7 8-8-9Z'}" fill="#143d54" stroke="#8deddb" stroke-width="1.5"/>${designer?'<path d="M31 1l7 2M30 5l6 2" stroke="#95fce1"/>':'<circle class="construction-node" cx="42" cy="7" r="2.5" fill="#edda98"/>'}</g>
    </g>`;
  }
  function crane(i,mastX,top,bottom,left,right,color){
    const braces=Array.from({length:Math.ceil((bottom-top)/27)},(_,j)=>{const y=top+j*27;return y+27<bottom?`M${mastX} ${y}l16 27-16 0 16-27`:'';}).join(' ');
    const boomBraces=Array.from({length:Math.floor((right-left)/29)},(_,j)=>`M${left+j*29} ${top+12}l29-12`).join(' ');
    return `<g data-crane="${i}" data-mast-x="${mastX}" data-top="${top}" data-left="${left}" data-right="${right}" class="construction-crane" stroke="${color}" stroke-linejoin="round" fill="none">
      <path d="M${mastX} ${bottom}V${top}h16V${bottom}M${mastX-10} ${bottom}h37" stroke-width="2.3"/><path d="${braces}" stroke-width="1.4"/>
      <path d="M${left} ${top}H${right}v12H${left}ZM${mastX+8} ${top-35}v35M${left} ${top}l${mastX+8-left}-35 ${right-mastX-8} 35" stroke-width="1.6"/><path d="${boomBraces}" stroke-width="1"/>
      <rect x="${mastX-19}" y="${top+16}" width="19" height="20" rx="2" fill="#193c50"/><path d="M${mastX-16} ${top+19}h13v9h-13Z" fill="#77cbd0" stroke="none"/><rect x="${mastX<400?left+2:right-32}" y="${top+13}" width="30" height="15" fill="${color}" stroke="none" opacity=".8"/>
      <g data-trolley="${i}"><rect x="-8" y="${top-2}" width="16" height="19" rx="2" fill="#f2d5a1" stroke="none"/><path data-hoist d="M0 ${top+17}V${top+132}" stroke="#c4e5df" stroke-width="1.4"/><g data-hook><path d="M0-7v9q0 6 6 4M0 7l-25 12M0 7l25 12" stroke="#e6d7ad" stroke-width="1.5"/><rect x="-28" y="19" width="56" height="13" rx="2" fill="#7fc9cf" stroke="#b6fce7"/><path d="M-19 20v11M0 20v11M19 20v11" stroke="#3d8e9e"/></g></g>
    </g>`;
  }
  function scene(){
    const floors=Array.from({length:8},(_,i)=>`<path d="M190 ${302-i*21}H626"/>`).join('');
    const columns=Array.from({length:19},(_,i)=>`<path d="M${198+i*23} 123V307"/>`).join('');
    const windows=Array.from({length:5},(_,r)=>Array.from({length:23},(_,c)=>`<rect x="${201+c*18}" y="${333+r*16}" width="7" height="9" rx="1"/>`).join('')).join('');
    const binary=Array.from({length:14},(_,r)=>`<text x="${r%2?14:30}" y="${39+r*36}" opacity="${.23+(r%4)*.075}">${Array.from({length:54},(_,c)=>((r*7+c*3+c%5)%4<2?'0':'1')).join(' ')}</text>`).join('');
    const planPaths=[
      'M214 281H606V375H214Z','M232 292H588V362H232ZM389 281V375M405 281V375',
      'M260 281V375M316 281V375M372 281V375M428 281V375M484 281V375M540 281V375',
      'M214 328H606M260 303H372V352H260ZM428 303H540V352H428Z',
      'M218 391H602M218 386v10M602 386v10M662 252V340M657 252h10M657 340h10',
      'M229 305h16v16h-16ZM557 339h32v20h-32ZM381 292h39v73h-39Z'
    ];
    return `<svg class="construction-scene" viewBox="0 0 800 540" role="img" aria-labelledby="constructionTitle constructionDesc" xmlns="http://www.w3.org/2000/svg">
      <title id="constructionTitle">${l('از نقشه دوبعدی هوشمند تا ساخت سه‌بعدی الب‌فیل‌هارمونی هامبورگ','From an AI floor plan to a three-dimensional Elbphilharmonie Hamburg')}</title>
      <desc id="constructionDesc">${l('ربات‌های هوش مصنوعی نقشه را رسم می‌کنند. نقشه به مدل حجمی تبدیل می‌شود و سه تاورکرین همراه شش ربات، ساختمان شیشه‌ای با سقف موج‌دار را می‌سازند. اعداد صفر و یک در پس‌زمینه فضای دیجیتال را نمایش می‌دهند.','AI robots draw a floor plan, which rises into a 3D model. Three working tower cranes and six robots build a glass landmark with an undulating roof. Binary digits fill the digital background.')}</desc>
      <defs>
        <linearGradient id="archGlass" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#c2f7f3"/><stop offset=".48" stop-color="#69afbe"/><stop offset="1" stop-color="#2f748f"/></linearGradient>
        <linearGradient id="archSide" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#3d829c"/><stop offset="1" stop-color="#173d59"/></linearGradient>
        <linearGradient id="archBrick" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#b87855"/><stop offset="1" stop-color="#7b453c"/></linearGradient>
        <linearGradient id="archWater" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#4bb6bf" stop-opacity=".15"/><stop offset="1" stop-color="#4bb6bf" stop-opacity="0"/></linearGradient>
        <pattern id="archGrid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#83b9c6" stroke-opacity=".08"/></pattern>
        <pattern id="archBricks" width="34" height="15" patternUnits="userSpaceOnUse"><path d="M0 0H34M0 15H34M17 0V7.5M0 7.5H34M0 7.5V15M34 7.5V15" fill="none" stroke="#f4c9a5" stroke-opacity=".23" stroke-width=".7"/></pattern>
        <clipPath id="archBuildingClip"><path d="M190 191Q218 140 249 188T308 206Q343 171 380 205T448 196Q479 140 512 175T571 187Q601 157 626 127V310H190Z"/></clipPath>
        <clipPath id="archBuildReveal"><rect data-glass-reveal x="186" y="310" width="444" height="0"/></clipPath>
        <clipPath id="archBrickReveal"><rect data-brick-reveal x="188" y="425" width="442" height="0"/></clipPath>
        <clipPath id="archSideBrickReveal"><rect data-side-brick x="625" y="425" width="60" height="0"/></clipPath>
        <clipPath id="archSideGlassReveal"><rect data-side-glass x="625" y="310" width="60" height="0"/></clipPath>
      </defs>
      <rect width="800" height="540" fill="url(#archGrid)"/>
      <g data-binary-field class="construction-binary" fill="#74d8cc" font-family="Consolas,monospace" font-size="10" letter-spacing="2" aria-hidden="true">${binary}</g>
      <g class="construction-city" fill="none" stroke="#6c9cae"><path d="M8 395h31v-49h28v49h24v-91h24v91h39v-61h24M697 395h22v-65h21v65h29v-99h19v99"/><path d="M29 432H771M63 450H738" stroke-dasharray="4 8"/></g>
      <g class="construction-orbit" fill="none" stroke="#4faeae" stroke-opacity=".26"><ellipse cx="409" cy="356" rx="314" ry="121"/><ellipse cx="409" cy="356" rx="282" ry="103" stroke-dasharray="3 13"/></g>
      <g data-blueprint class="construction-blueprint">
        <path d="M180 238L609 220 683 255V393L259 416 180 384Z" fill="#0b354b" fill-opacity=".88" stroke="#4ca5bb" stroke-opacity=".5"/>
        <g data-plan-lines fill="none" stroke="#a0f8e2" stroke-width="1.8" stroke-linejoin="round">${planPaths.map((d,i)=>`<path data-plan-line="${i}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" d="${d}"/>`).join('')}</g>
        <g font-family="Consolas,monospace" font-size="10" fill="#98d8df" letter-spacing="2"><text x="215" y="268">AI / FLOOR PLAN</text><text x="358" y="408">2D · 1:100</text></g>
        <g data-draft-cursor><circle r="6" fill="#a5ffdf" fill-opacity=".18"/><path d="M-11 0H11M0-11V11" stroke="#d0ffe9"/><circle r="2" fill="#effff8"/></g>
        <path data-design-beam d="M154 326L320 311M676 331L507 320" fill="none" stroke="#8affdc" stroke-width="1.3" stroke-dasharray="3 7" opacity=".6"/>
      </g>
      <g data-wireframe class="construction-wireframe" fill="none" stroke="#96f7df" stroke-width="1.3" opacity="0">${segments.map((_,i)=>`<path data-wire-line="${i}"/>`).join('')}<circle class="construction-node" cx="208" cy="423" r="4" fill="#b4ffe7"/><circle class="construction-node" cx="661" cy="145" r="4" fill="#b4ffe7"/></g>
      <g data-crane-field>${crane(2,553,66,416,393,658,'#76aaa9')}${crane(0,126,114,428,49,470,'#e6b96f')}${crane(1,711,93,418,363,773,'#dbb685')}</g>
      <g data-build-volume>
        <path d="M122 427H685L739 515H67Z" fill="url(#archWater)"/>
        <g data-foundation><path d="M176 420H638L693 390 711 401 656 435H160Z" fill="#314e62" stroke="#8ab6bc"/><path d="M188 416H626L680 384V393L626 425H188Z" fill="#8faaa9"/></g>
        <g clip-path="url(#archSideBrickReveal)"><path d="M626 319L680 287V389L626 421Z" fill="#6a403b" stroke="#c09a7b"/><g stroke="#b28b73" stroke-width="1" opacity=".6"><path d="M626 339l54-32M626 361l54-32M626 383l54-32M626 405l54-32M644 308v102M663 297v101"/></g></g>
        <g clip-path="url(#archBrickReveal)"><path d="M190 319H626V421H190Z" fill="url(#archBrick)"/><path d="M190 319H626V421H190Z" fill="url(#archBricks)"/><g fill="#412e31">${windows}</g><g fill="#f2bd82" class="construction-lit-windows"><rect x="291" y="349" width="7" height="9"/><rect x="417" y="381" width="7" height="9"/><rect x="561" y="365" width="7" height="9"/></g><path d="M190 319H626M190 421H626" stroke="#eabf98" stroke-width="2"/></g>
        <g data-skeleton clip-path="url(#archBuildingClip)" fill="none" stroke="#65c8cb" stroke-width="1.3">${floors}${columns}</g>
        <g clip-path="url(#archSideGlassReveal)"><path d="M626 127L680 95V278L626 310Z" fill="url(#archSide)" stroke="#84c9d3"/><path d="M644 116V299M662 106V288M626 176l54-32M626 222l54-32M626 268l54-32" fill="none" stroke="#9ad6da" stroke-opacity=".5"/></g>
        <g clip-path="url(#archBuildReveal)"><g clip-path="url(#archBuildingClip)"><path d="M190 122H626V312H190Z" fill="url(#archGlass)"/><g fill="none" stroke="#d0f1ee" stroke-opacity=".5" stroke-width=".8">${floors}${columns}</g><path d="M216 122L358 310H412L270 122ZM441 122L583 310H620L478 122Z" fill="#efffff" opacity=".16"/><g fill="#d9f9f4" opacity=".62">${Array.from({length:9},(_,i)=>`<path d="M${211+i*46} 218q10-9 18 0v18q-10 8-18 0Z"/>`).join('')}</g></g><path d="M190 191Q218 140 249 188T308 206Q343 171 380 205T448 196Q479 140 512 175T571 187Q601 157 626 127" fill="none" stroke="#e3fffa" stroke-width="3"/></g>
        <path data-roof-volume d="M190 191L244 159Q272 108 303 156T362 174Q397 139 434 173T502 164Q533 108 566 143T625 155Q655 125 680 95L626 127Q601 157 571 187T512 175Q479 140 448 196T380 205Q343 171 308 206T249 188Q218 140 190 191Z" fill="#a3e2de" fill-opacity=".32" stroke="#b6ece3" stroke-width="1"/>
        <g data-plaza><path d="M186 309H630L684 277V288L630 320H186Z" fill="#b9d5d4"/><path d="M190 314H626l54-32" fill="none" stroke="#e5fffb" stroke-width="2"/><path d="M202 318H614" stroke="#27475b"/></g>
        <g data-scan><path d="M182 309H634l54-32" fill="none" stroke="#90ffe0" stroke-width="2"/><path d="M182 309v12M634 309v12" stroke="#90ffe0"/></g>
      </g>
      <g data-site-label font-family="Consolas,monospace" font-size="10" fill="#99d7d5" letter-spacing="2"><text x="286" y="476">AI DESIGN → BIM → ROBOTIC BUILD</text><path d="M252 464H604" stroke="#68b6b7" stroke-dasharray="3 8"/></g>
      ${robot(0,126,335,1,true)}${robot(1,696,344,1,true)}${robot(2,88,437,.72)}${robot(3,728,432,.78)}${robot(4,317,451,.66)}${robot(5,590,444,.7)}
      <g class="construction-network" fill="none" stroke="#6fd6cf"><path d="M25 212h51v-32h43M664 199h43v-36h61M612 495h69v-22h50"/><g fill="#173c50"><circle cx="25" cy="212" r="5"/><circle cx="119" cy="180" r="4"/><circle cx="768" cy="163" r="5"/><circle cx="731" cy="473" r="4"/></g><circle class="construction-node" cx="25" cy="212" r="2" fill="#9effd9"/><circle class="construction-node" cx="768" cy="163" r="2" fill="#9effd9"/></g>
    </svg>`;
  }
  function applyMotionCopy(element){
    if(!element)return;
    element.querySelectorAll('[data-motion-copy]').forEach(node=>{node.textContent=motionCopy(node.dataset.motionCopy);});
    const stage=element.querySelector('[data-construction-stage]'),phase=Number(element.dataset.phase||stage?.dataset.phase||0),stages=['stageDraft','stage3d','stageFoundation','stageRobotic','stageFacade','stageRoof','stageComplete'];
    if(stage)stage.textContent=motionCopy(stages[Math.max(0,Math.min(stages.length-1,phase))]);
    const config=branding?.loginMotion||{},font=motionFonts[config.fontFamily]||motionFonts.vazir;element.style.setProperty('--motion-font-family',font);
    for(const key of Object.keys(motionSizeRanges))element.style.setProperty(`--motion-${key}-size`,`${motionSize(key)}px`);
    const boundedPercent=(value,fallback,max)=>Number.isInteger(Number(value))?Math.max(0,Math.min(max,Number(value))):fallback;
    element.style.setProperty('--motion-text-background-alpha',String(1-boundedPercent(config.textTransparency,20,80)/100));
    element.style.setProperty('--motion-media-opacity',String(1-boundedPercent(config.mediaTransparency,0,70)/100));
    const layout=config.layout||{};
    element.querySelectorAll('[data-motion-key]').forEach(node=>{
      const key=node.dataset.motionKey, item=layout[key]||{visible:true,x:50,y:50};
      node.style.setProperty('--motion-x',String(Math.max(0,Math.min(100,Number(item.x)||0))));
      node.style.setProperty('--motion-y',String(Math.max(0,Math.min(100,Number(item.y)||0))));
      node.hidden=item.visible===false;
    });
    fitMotionCaptions(element);
    updateClock(element);
  }
  // X/Y describe a caption's centre. Keep the whole caption inside its frame,
  // including after a font, text or viewport change. Steps use the process frame.
  function captionFrame(node){return node.hasAttribute('data-motion-inline')?node.closest('.motion-process'):node.closest('.motion-overlay');}
  function captionBounds(node){
    const parent=captionFrame(node),width=parent?.clientWidth||0,height=parent?.clientHeight||0;
    if(!width||!height)return null;
    const inset=node.hasAttribute('data-motion-inline')?3:8;
    const x=Math.min(50,(node.offsetWidth/2+inset)/width*100),y=Math.min(50,(node.offsetHeight/2+inset)/height*100);
    return {parent,width,height,minX:x,maxX:100-x,minY:y,maxY:100-y};
  }
  function boundedPosition(node,x,y,round=false){
    const bounds=captionBounds(node);if(!bounds)return {x,y};
    const fit=(value,min,max)=>{if(!round)return Math.max(min,Math.min(max,value));const lo=Math.ceil(min),hi=Math.floor(max);return lo<=hi?Math.max(lo,Math.min(hi,Math.round(value))):50;};
    return {x:fit(x,bounds.minX,bounds.maxX),y:fit(y,bounds.minY,bounds.maxY)};
  }
  function fitMotionCaptions(element){
    element.querySelectorAll('[data-motion-key]').forEach(node=>{
      if(node.hidden)return;
      const x=Number(node.style.getPropertyValue('--motion-x'))||0,y=Number(node.style.getPropertyValue('--motion-y'))||0;
      const position=boundedPosition(node,x,y);node.style.left=position.x+'%';node.style.top=position.y+'%';
    });
  }
  function observeCaptionFrame(element){
    if(typeof ResizeObserver!=='function')return ()=>{};
    const observer=new ResizeObserver(()=>{if(!element.isConnected){observer.disconnect();return;}fitMotionCaptions(element);});
    element.querySelectorAll('.motion-overlay,[data-motion-key]').forEach(node=>observer.observe(node));
    return ()=>observer.disconnect();
  }
  function updateClock(element){
    const clock=element?.querySelector('[data-motion-clock]');if(!clock)return;
    const now=new Date(),tz=branding?.timezone||'Asia/Tehran',calendar=branding?.calendar==='gregory'?'gregory':'persian';
    try{
      const date=new Intl.DateTimeFormat('fa-IR-u-ca-'+calendar,{year:'numeric',month:'2-digit',day:'2-digit',timeZone:tz}).format(now);
      const time=new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:tz}).format(now);
      const dateNode=clock.querySelector('[data-motion-date]'),timeNode=clock.querySelector('[data-motion-time]');
      if(dateNode)dateNode.textContent=date;if(timeNode)timeNode.textContent=time;
    }catch{clock.textContent='';}
  }
  function startClock(element){if(clockTimer)clearInterval(clockTimer);updateClock(element);clockTimer=setInterval(()=>updateClock(element),1000);}
  function resetMotionToggle(element){const old=element.querySelector('[data-motion-toggle]');if(!old)return null;const button=old.cloneNode(true);old.replaceWith(button);return button;}
  function setMotionVisual(element){
    if(!element)return;const canvas=element.querySelector('.motion-canvas'),progress=element.querySelector('.motion-progress'),url=branding?.loginMotion?.previewMotionUrl||safeMotionUrl(branding?.motionUrl)||'',mime=branding?.loginMotion?.previewMotionMime||branding?.motionMime||'',identity=url||'builtin';
    progress.hidden=!!url||branding?.loginMotion?.layout?.stage?.visible===false;
    if(element.dataset.motionAsset===identity&&(url||canvas.querySelector('.construction-scene')))return;
    stop();const toggle=resetMotionToggle(element);
    if(url){
      canvas.replaceChildren();progress.hidden=true;
      if(String(mime||'').startsWith('video/')){
        const video=document.createElement('video');video.className='motion-media';video.src=url;video.muted=true;video.autoplay=!reduced.matches;video.loop=true;video.playsInline=true;video.preload='metadata';video.setAttribute('aria-label',l('پویانمایی سفارشی دفتر','Office custom animation'));canvas.append(video);
        if(toggle){toggle.hidden=false;const refresh=()=>{toggle.textContent=video.paused?l('پخش پویانمایی','Play animation'):l('توقف پویانمایی','Pause animation');toggle.setAttribute('aria-pressed',String(!video.paused));};toggle.addEventListener('click',()=>{if(video.paused)video.play().catch(()=>{});else video.pause();refresh();});video.addEventListener('play',refresh);video.addEventListener('pause',refresh);refresh();}
        if(!reduced.matches)video.play().catch(()=>{});
      }else{
        const image=document.createElement('img');image.className='motion-media';image.src=url;image.alt='';image.decoding='async';canvas.append(image);if(toggle)toggle.hidden=true;
      }
      element.dataset.motionAsset=identity;return;
    }
    canvas.innerHTML=scene();element.dataset.motionAsset=identity;initialize(element);
  }
  function createMotionArt(preview=false){
    const art=document.createElement('section');art.className='login-motion';art.setAttribute('aria-label',l('پویانمایی طراحی و ساخت معماری','Architectural design and construction animation'));
    if(preview)art.dataset.motionPreview='true';
    art.innerHTML=`<div class="motion-stage"><div class="motion-canvas"></div><div class="motion-overlay"><div class="motion-topline motion-overlay-card" data-motion-key="location"><span class="motion-location"><span aria-hidden="true"></span><bdi data-motion-copy="location"></bdi></span></div><span class="motion-local motion-overlay-card" data-motion-key="tagline" data-motion-copy="tagline"></span><div class="motion-intro"><p class="motion-kicker motion-overlay-card" data-motion-key="kicker" data-motion-copy="kicker"></p><h2 class="motion-headline motion-overlay-card" data-motion-key="headline" data-motion-copy="headline"></h2><p class="motion-description motion-overlay-card" data-motion-key="description" data-motion-copy="description"></p></div><div class="motion-process motion-overlay-card" data-motion-key="process" aria-hidden="true"><span data-process-step="0" data-motion-inline data-motion-key="stepPlan"><bdi>01 / 2D</bdi> <span data-motion-copy="stepPlan"></span></span><i>→</i><span data-process-step="1" data-motion-inline data-motion-key="stepModel"><bdi>02 / 3D</bdi> <span data-motion-copy="stepModel"></span></span><i>→</i><span data-process-step="2" data-motion-inline data-motion-key="stepBuild"><bdi>03</bdi> <span data-motion-copy="stepBuild"></span></span></div><div class="motion-project-title motion-overlay-card" data-motion-key="projectTitle" data-motion-copy="projectTitle"></div><div class="motion-project-caption motion-overlay-card" data-motion-key="projectCaption" data-motion-copy="projectCaption"></div><div class="motion-progress motion-overlay-card" data-motion-key="stage"><div><span data-construction-stage></span><bdi data-construction-percent dir="ltr">0%</bdi></div><progress max="100" value="0" aria-label="${e(l('پیشرفت پویانمایی طراحی و ساخت','Design and construction animation progress'))}"></progress></div><button class="motion-control" data-motion-toggle type="button" aria-pressed="false"></button><div class="motion-clock" data-motion-clock aria-live="off"><span data-motion-date></span><bdi data-motion-time dir="ltr"></bdi></div></div></div>`;
    applyMotionCopy(art);startClock(art);setMotionVisual(art);if(!preview)observeCaptionFrame(art);return art;
  }
  /* Settings uses this small bridge to render the same login artwork without
     leaving the dashboard. The returned handle only changes the local preview
     and never persists anything until the settings form is saved. */
  A.mountLoginMotionPreview=(container,config={},options={})=>{
    if(!container)return null;
    const session={previous:branding,config,container};previewSession=session;
    const applyConfig=next=>{
      session.config=next;
      const previous=session.previous||{},office=A.data.office||{},fileId=office.loginMotion?.fileId;
      const savedFile=A.data.files?.find(file=>file.id===fileId);
      branding={...previous,motionUrl:fileId?'/api/branding/motion?v='+encodeURIComponent(fileId+'-'+(savedFile?.version||1)):'',motionMime:savedFile?.mime||previous.motionMime,loginMotion:{...previous.loginMotion,...next}};
      const art=container.querySelector('.login-motion');
      if(art){applyMotionCopy(art);setMotionVisual(art);}
    };
    applyConfig(config);
    const art=createMotionArt(true);
    container.replaceChildren(art);
    fitMotionCaptions(art);
    const disconnect=observeCaptionFrame(art),removeEditor=enableCaptionDragging(art,options);
    return {update:next=>applyConfig(next||{}),destroy:()=>{removeEditor();disconnect();stop();if(clockTimer)clearInterval(clockTimer);clockTimer=0;branding=session.previous;if(previewSession===session)previewSession=null;container.replaceChildren();}};
  };
  function enableCaptionDragging(art,options){
    const abort=new AbortController(),listener={signal:abort.signal};let selected=null,drag=null;
    const nodes=Array.from(art.querySelectorAll('[data-motion-key]'));
    const select=node=>{
      if(selected!==node){selected?.classList.remove('is-motion-selected');selected=node;node.classList.add('is-motion-selected');}
      options.onSelect?.(node.dataset.motionKey);
    };
    const write=(node,x,y)=>{
      const position=boundedPosition(node,x,y,true);
      node.style.setProperty('--motion-x',position.x);node.style.setProperty('--motion-y',position.y);
      const key=node.dataset.motionKey;
      sessionPosition(key,position);
      fitMotionCaptions(art);options.onPositionChange?.(key,position);
    };
    const sessionPosition=(key,position)=>{
      if(!previewSession)return;
      const config=previewSession.config,layout={...config.layout,[key]:{...config.layout?.[key],...position}};
      previewSession.config={...config,layout};branding={...branding,loginMotion:{...branding.loginMotion,layout}};
    };
    nodes.forEach(node=>{
      node.dataset.motionDraggable='true';node.tabIndex=0;node.setAttribute('role',node.dataset.motionKey==='process'?'group':'button');node.removeAttribute('aria-hidden');
      const label=options.labels?.[node.dataset.motionKey]||node.dataset.motionKey;
      node.setAttribute('aria-label',label);node.setAttribute('aria-roledescription',l('نوشته قابل جابه‌جایی','Movable caption'));
      node.title=label+' · '+l('بکشید یا از کلیدهای جهت استفاده کنید','Drag or use the arrow keys');
    });
    const target=event=>{const node=event.target.closest?.('[data-motion-draggable]');return node&&art.contains(node)?node:null;};
    art.addEventListener('pointerdown',event=>{
      const node=target(event);if(!node||event.button!==0||!event.isPrimary)return;
      const bounds=captionBounds(node);if(!bounds)return;
      event.preventDefault();select(node);node.focus({preventScroll:true});
      const box=node.getBoundingClientRect();
      drag={node,pointer:event.pointerId,offsetX:event.clientX-(box.left+box.width/2),offsetY:event.clientY-(box.top+box.height/2),x:Number(node.style.getPropertyValue('--motion-x')),y:Number(node.style.getPropertyValue('--motion-y'))};
      art.setPointerCapture(event.pointerId);node.classList.add('is-motion-dragging');
    },listener);
    art.addEventListener('pointermove',event=>{
      if(!drag||event.pointerId!==drag.pointer)return;
      const bounds=captionBounds(drag.node);if(!bounds)return;
      const box=bounds.parent.getBoundingClientRect();
      write(drag.node,(event.clientX-drag.offsetX-box.left-bounds.parent.clientLeft)/bounds.width*100,(event.clientY-drag.offsetY-box.top-bounds.parent.clientTop)/bounds.height*100);
    },listener);
    const finish=cancel=>{
      if(!drag)return;
      const previous=drag;drag=null;previous.node.classList.remove('is-motion-dragging');
      if(cancel){previous.node.style.setProperty('--motion-x',previous.x);previous.node.style.setProperty('--motion-y',previous.y);sessionPosition(previous.node.dataset.motionKey,{x:previous.x,y:previous.y});fitMotionCaptions(art);options.onPositionChange?.(previous.node.dataset.motionKey,{x:previous.x,y:previous.y});}
      if(art.hasPointerCapture(previous.pointer))art.releasePointerCapture(previous.pointer);
    };
    art.addEventListener('pointerup',event=>{if(drag?.pointer===event.pointerId)finish(false);},listener);
    art.addEventListener('pointercancel',()=>finish(true),listener);
    art.addEventListener('lostpointercapture',()=>finish(false),listener);
    art.addEventListener('focusin',event=>{const node=target(event);if(node)select(node);},listener);
    art.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&drag){event.preventDefault();event.stopPropagation();finish(true);return;}
      const node=target(event);if(!node)return;
      const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
      if(!direction)return;
      event.preventDefault();event.stopPropagation();select(node);
      const step=event.shiftKey?10:1;write(node,Number(node.style.getPropertyValue('--motion-x'))+direction[0]*step,Number(node.style.getPropertyValue('--motion-y'))+direction[1]*step);
    },listener);
    return ()=>{finish(false);abort.abort();};
  }
  function stop(){if(frame)cancelAnimationFrame(frame);frame=0;animation=null;}
  function paint(progress,time=0){
    if(!animation)return;
    const {element,refs}=animation,p=clamp(progress),build=clamp((p-.34)/.66),morph=clamp((p-.18)/.16),draw=clamp(p/.18);
    const planOpacity=p<.18?1:1-clamp((p-.18)/.13),wireOpacity=p<.15?0:p<.18?clamp((p-.15)/.03):1-clamp((p-.37)/.12);
    refs.blueprint.setAttribute('opacity',String(planOpacity));
    refs.planLines.forEach((line,i)=>line.setAttribute('stroke-dashoffset',String(1-clamp(draw*1.65-i*.12))));
    refs.cursor.setAttribute('transform',`translate(${214+draw*392} ${281+Math.sin(draw*Math.PI*6)*38+47})`);
    refs.beam.setAttribute('stroke-dashoffset',String(-time/95));
    refs.wireframe.setAttribute('opacity',String(wireOpacity));
    if(wireOpacity>0){
      const project=v=>{const[x,h,z]=v;return[208+x+morph*z*.85,290+z*1.3+(423-h-z*.55-(290+z*1.3))*morph];};
      refs.wireLines.forEach((line,i)=>{const a=project(segments[i][0]),b=project(segments[i][1]);line.setAttribute('d',`M${a[0].toFixed(2)} ${a[1].toFixed(2)}L${b[0].toFixed(2)} ${b[1].toFixed(2)}`);});
    }
    refs.volume.setAttribute('opacity',String(clamp((p-.33)/.045)));
    const brick=clamp((build-.06)/.31),glass=clamp((build-.39)/.5),height=glass*188;
    refs.brick.setAttribute('y',String(425-brick*108));refs.brick.setAttribute('height',String(brick*108));
    refs.glass.setAttribute('y',String(310-height));refs.glass.setAttribute('height',String(height));
    refs.sideBrick.setAttribute('y',String(425-brick*140));refs.sideBrick.setAttribute('height',String(brick*140));
    refs.sideGlass.setAttribute('y',String(310-glass*215));refs.sideGlass.setAttribute('height',String(glass*215));
    refs.foundation.setAttribute('opacity',String(clamp(build*15)));
    refs.skeleton.setAttribute('opacity',String(build>.22&&build<.95?clamp((build-.22)*9):0));
    refs.plaza.setAttribute('opacity',String(clamp((build-.34)*10)));
    refs.roof.setAttribute('opacity',String(clamp((build-.83)/.16)));
    refs.scan.setAttribute('opacity',build>.39&&build<.9?'1':'0');refs.scan.setAttribute('transform',`translate(0 ${-height})`);
    const moving=p<1&&!animation.paused&&!reduced.matches;
    refs.craneField.setAttribute('opacity',String(clamp((p-.30)/.07)*(p>=.99?.28:1)));
    refs.cranes.forEach(c=>{
      const x=c.left+64+(c.right-c.left-128)*(.5+.45*Math.sin(time/(2700+c.index*360)+c.index*2.1));
      const hoist=c.top+110+Math.cos(time/(2100+c.index*310)+c.index)*45;
      c.trolley.setAttribute('transform',`translate(${x} 0)`);c.hoist.setAttribute('d',`M0 ${c.top+17}V${hoist}`);c.hook.setAttribute('transform',`translate(0 ${hoist})`);
    });
    refs.robots.forEach((r,i)=>{
      const activity=r.designer?1:clamp((p-.32)/.07),shift=r.designer?clamp((p-.22)/.14)*90:0;
      const bob=moving?Math.sin(time/(1050+i*120)+i)*1.5:0,walk=moving&&!r.designer?Math.sin(time/(2400+i*170)+i)*12:0;
      r.element.setAttribute('opacity',String(activity));r.element.setAttribute('transform',`translate(${r.x+walk} ${r.y+shift+bob}) scale(${r.scale})`);
      r.arm.setAttribute('transform',moving?`rotate(${Math.sin(time/(610+i*55)+i)*14} 12 7)`:'rotate(0 12 7)');
    });
    refs.binary.setAttribute('opacity',String(p<.34?.65:.39));
    const percentage=Math.round(p*100);refs.progress.value=percentage;refs.percent.textContent=percentage+'%';
    refs.progress.setAttribute('aria-valuetext',l(`${percentage} درصد از پویانمایی طراحی و ساخت`,`${percentage} percent of design and construction animation`));
    const stages=['stageDraft','stage3d','stageFoundation','stageRobotic','stageFacade','stageRoof','stageComplete'];
    const phase=p<.18?0:p<.34?1:p<.45?2:p<.64?3:p<.9?4:p<1?5:6;
    if(refs.stage.dataset.phase!==String(phase)){refs.stage.textContent=motionCopy(stages[phase]);refs.stage.dataset.phase=String(phase);}
    element.dataset.phase=String(phase);
    refs.steps.forEach((step,i)=>step.dataset.active=String(i===(phase===0?0:phase===1?1:2)));
  }
  function tick(timestamp){
    if(!animation)return;const a=animation;if(!a.element.isConnected||(!a.element.dataset.motionPreview&&$('authScreen').hidden)){stop();return;}
    if(!a.paused&&!document.hidden&&!reduced.matches)a.elapsed+=Math.min(timestamp-a.last,100);a.last=timestamp;
    const elapsed=a.elapsed%CYCLE;paint(reduced.matches?1:Math.min(elapsed/DURATION,1),a.elapsed);frame=requestAnimationFrame(tick);
  }
  function initialize(element){
    stop();const q=selector=>element.querySelector(selector),qa=selector=>Array.from(element.querySelectorAll(selector));
    animation={element,last:performance.now(),elapsed:0,paused:reduced.matches,refs:{
      brick:q('[data-brick-reveal]'),glass:q('[data-glass-reveal]'),sideBrick:q('[data-side-brick]'),sideGlass:q('[data-side-glass]'),
      foundation:q('[data-foundation]'),skeleton:q('[data-skeleton]'),plaza:q('[data-plaza]'),scan:q('[data-scan]'),roof:q('[data-roof-volume]'),volume:q('[data-build-volume]'),
      blueprint:q('[data-blueprint]'),planLines:qa('[data-plan-line]'),cursor:q('[data-draft-cursor]'),beam:q('[data-design-beam]'),wireframe:q('[data-wireframe]'),wireLines:qa('[data-wire-line]'),binary:q('[data-binary-field]'),
      craneField:q('[data-crane-field]'),cranes:qa('[data-crane]').map(el=>({index:Number(el.dataset.crane),left:Number(el.dataset.left),right:Number(el.dataset.right),top:Number(el.dataset.top),trolley:el.querySelector('[data-trolley]'),hoist:el.querySelector('[data-hoist]'),hook:el.querySelector('[data-hook]')})),
      robots:qa('[data-robot]').map(el=>({element:el,x:Number(el.dataset.homeX),y:Number(el.dataset.homeY),scale:Number(el.dataset.scale),designer:el.dataset.designer==='true',arm:el.querySelector('[data-robot-arm]')})),
      steps:qa('[data-process-step]'),progress:q('progress'),percent:q('[data-construction-percent]'),stage:q('[data-construction-stage]')
    }};
    const toggle=q('[data-motion-toggle]'),refresh=()=>{if(!animation)return;element.dataset.paused=String(animation.paused);toggle.textContent=animation.paused?l('پخش پویانمایی','Play animation'):l('توقف پویانمایی','Pause animation');toggle.setAttribute('aria-pressed',String(animation.paused));};
    toggle.addEventListener('click',()=>{if(!animation)return;animation.paused=!animation.paused;if(reduced.matches){animation.elapsed=DURATION;animation.paused=true;}refresh();paint(reduced.matches?1:Math.min((animation.elapsed%CYCLE)/DURATION,1),animation.elapsed);});
    toggle.hidden=reduced.matches;refresh();paint(reduced.matches?1:0);frame=requestAnimationFrame(tick);
  }
  function decorateAuth(){
    const screen=$('authScreen'),card=screen?.querySelector('.auth-card');if(!screen||screen.hidden||!card||screen.querySelector('.auth-experience'))return;
    const shell=document.createElement('div');shell.className='auth-experience';
    const brand=document.createElement('div');brand.className='auth-office-brand';brand.innerHTML=`<div class="auth-office-logo" data-office-auth-logo>${fallbackMark}</div><strong data-office-auth-name></strong><span>${l('فضای کار یکپارچه دفتر معماری','Your architecture office workspace')}</span>`;card.prepend(brand);
    const language=document.createElement('div');language.className='auth-language-row';
    language.innerHTML=`<label class="auth-language-control" for="authLanguageSelect"><span>${l('زبان / Language','Language / زبان')}</span><select id="authLanguageSelect" aria-label="${e(l('زبان صفحه ورود','Sign-in language'))}"><option value="fa" lang="fa" ${A.state.lang==='fa'?'selected':''}>فارسی</option><option value="en" lang="en" ${A.state.lang==='en'?'selected':''}>English</option></select></label>`;card.prepend(language);
    language.querySelector('select').addEventListener('change',event=>{
      const form=$('authForm');if(form?.querySelector('[type="submit"]')?.disabled)return;
      const values=Array.from(form?.querySelectorAll('input[name]')||[],input=>[input.name,input.value]);
      A.state.lang=event.target.value==='en'?'en':'fa';localStorage.setItem('archoffice-language',A.state.lang);
      A.showAuth(A.setupRequired);
      for(const[name,value]of values){const input=$('authForm')?.elements.namedItem(name);if(input)input.value=value;}
      $('authLanguageSelect')?.focus();
    });
    const submitButton=$('authForm')?.querySelector('[type="submit"]');if(submitButton)new MutationObserver(()=>{language.querySelector('select').disabled=submitButton.disabled;}).observe(submitButton,{attributes:true,attributeFilter:['disabled']});
    const skip=document.querySelector('.skip-link');if(skip)skip.textContent=l('رفتن به محتوای اصلی','Skip to main content');
    const eyebrow=card.querySelector(':scope > .eyebrow');if(eyebrow)eyebrow.classList.add('sr-only');
    const formColumn=document.createElement('div');formColumn.className='auth-form-column';formColumn.append(card);shell.append(formColumn);screen.append(shell);setBrand();syncMotionLayout();loadBrand();
  }
  function syncMotionLayout(){
    const screen=$('authScreen');if(!screen||screen.hidden)return;
    const shell=screen.querySelector('.auth-experience');if(!shell)return;const form=shell.querySelector('.auth-form-column'),existing=shell.querySelector('.login-motion');
    if(mobile.matches){stop();existing?.remove();shell.classList.add('auth-mobile');return;}
    shell.classList.remove('auth-mobile');if(!existing&&form)shell.insertBefore(createMotionArt(),form);else if(existing){applyMotionCopy(existing);setMotionVisual(existing);}
  }
  mobile.addEventListener?.('change',syncMotionLayout);
  const showAuthOriginal=A.showAuth;A.showAuth=(setup,setupAvailable)=>{stop();showAuthOriginal(setup,setupAvailable);decorateAuth();};
  const showAppOriginal=A.showApp;A.showApp=()=>{stop();showAppOriginal();};
  const renderOriginal=A.render;A.render=()=>{renderOriginal();if(!A.user)return;const office=A.data.office||{},name=A.displayName?.(office)||office.name||l('دفتر معماری','Architecture office');
    const heading=document.querySelector('#main .page-heading');if(heading&&office.logoFileId){const identity=document.createElement('span');identity.className='dashboard-office-logo';identity.innerHTML=`<img src="${e(A.filePreview(office.logoFileId))}" alt="${e(l('نشان ','Logo of ')+name)}">`;heading.firstElementChild?.prepend(identity);}
    const brand=$('logo');if(brand)brand.classList.toggle('has-office-logo',!!office.logoFileId);
  };
  reduced.addEventListener?.('change',()=>{if(animation){animation.paused=reduced.matches;animation.elapsed=reduced.matches?DURATION:0;animation.element.dataset.paused=String(animation.paused);const button=animation.element.querySelector('[data-motion-toggle]');button.hidden=reduced.matches;button.textContent=animation.paused?l('پخش پویانمایی','Play animation'):l('توقف پویانمایی','Pause animation');button.setAttribute('aria-pressed',String(animation.paused));}else{document.querySelectorAll('.motion-media').forEach(media=>{if(media.tagName!=='VIDEO')return;if(reduced.matches)media.pause();else media.play().catch(()=>{});});}});
  window.addEventListener('pagehide',()=>{stop();if(clockTimer)clearInterval(clockTimer);clockTimer=0;});
})();
