'use strict';
const $=id=>document.getElementById(id),canvas=$('canvas'),ctx=canvas.getContext('2d');
const audio=new Audio();audio.preload='auto';let ac,analyser,source,destination,buffer,recorder,chunks=[],url,recording=false,demo=false,elapsed=0,last=0,phase=0,low=0,mid=0,high=0;let vocalEnergy=0;let colorKick=0,colorSnare=0,colorCymbal=0;let clipStart=0,recordEnd=0;const symbols=[];const symbolMasks=[];const waveformBands=[];
const layerState=Array.from({length:8},(_,i)=>({enabled:true,opacity:i===0?.8:.24,scale:[1,1.25,.8,1.5,1.05,1,.85,1.15][i],response:['kick','snare','cymbal'][i%3]}));
const feedback=document.createElement('canvas');let feedbackReady=false;
for(const id of ['trails','tunnel','echoes'])$(id).oninput=()=>$(id+'-out').value=$(id).value+(id==='tunnel'?'':'%');
const detector=new PercussionDetector();let hits={kick:0,snare:0,cymbal:0};
// Trim transparent SVG margins once; canvas placement then uses the artwork center.
function centeredMask(img){
 const raster=document.createElement('canvas');
 const factor=1200/Math.max(img.naturalWidth,img.naturalHeight);
 raster.width=Math.max(1,Math.round(img.naturalWidth*factor));raster.height=Math.max(1,Math.round(img.naturalHeight*factor));
 const g=raster.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0,raster.width,raster.height);
 const data=g.getImageData(0,0,raster.width,raster.height).data;
 let minX=raster.width,minY=raster.height,maxX=-1,maxY=-1;
 for(let y=0;y<raster.height;y++)for(let x=0;x<raster.width;x++)if(data[(y*raster.width+x)*4+3]>0){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
 if(maxX<0)return raster;
 const crop=document.createElement('canvas');crop.width=maxX-minX+1;crop.height=maxY-minY+1;
 crop.getContext('2d').drawImage(raster,minX,minY,crop.width,crop.height,0,0,crop.width,crop.height);
 return crop;
}
for(let i=0;i<layerState.length;i++){
 const img=new Image();symbols.push(img);
 img.onload=()=>{symbolMasks[i]=centeredMask(img);};
 img.onerror=()=>message(`Geometry 00${i+1} could not decode.`);
 img.src=SVG_ASSETS[i===0?'geometry.svg':`geometry-${i+1}.svg`];
 const row=document.createElement('div');row.className='layer-row';row.innerHTML=`<label class="toggle"><input type="checkbox" checked aria-label="Enable geometry 00${i+1}">Geometry 00${i+1}</label><div class="layer-controls"><label>Opacity <output>${Math.round(layerState[i].opacity*100)}%</output><input type="range" min="0" max="100" value="${layerState[i].opacity*100}" aria-label="Geometry 00${i+1} opacity"></label><label>Scale <output>${layerState[i].scale}×</output><input type="range" min="0.3" max="2" step="0.05" value="${layerState[i].scale}" aria-label="Geometry 00${i+1} scale"></label><label>React to<select aria-label="Geometry 00${i+1} response"><option value="kick">Kick</option><option value="snare">Snare</option><option value="cymbal">Cymbals</option><option value="all">All hits</option></select></label></div>`;
 row.querySelector('input[type=checkbox]').onchange=e=>layerState[i].enabled=e.target.checked;
 const ranges=row.querySelectorAll('input[type=range]');ranges[0].oninput=e=>{layerState[i].opacity=e.target.value/100;e.target.previousElementSibling.value=e.target.value+'%';};ranges[1].oninput=e=>{layerState[i].scale=+e.target.value;e.target.previousElementSibling.value=e.target.value+'×';};
 const select=row.querySelector('select');select.value=layerState[i].response;select.onchange=e=>layerState[i].response=e.target.value;$('layers').append(row);
}
$('focus').onchange=()=>{detector.reset();['low','mid','high'].forEach((id,i)=>$(id+'-label').textContent=($('focus').value==='drums'?['KICK','SNARE','CYMBAL']:['LOW','MID','HIGH'])[i]);};
const psychedelicPalettes={"jungle": {"hue": 145, "spread": 165, "accents": [0, 150, 260]}, "vine": {"hue": 250, "spread": 190, "accents": [0, 190, 70]}, "serpent": {"hue": 175, "spread": 105, "accents": [0, 105, 265]}, "orchid": {"hue": 315, "spread": 230, "accents": [0, 230, 85]}, "morpho": {"hue": 225, "spread": 55, "accents": [0, -50, 55]}, "solar": {"hue": 45, "spread": 235, "accents": [0, 310, 235]}, "prism": {"hue": 285, "spread": 280, "accents": [0, 60, 120, 180, 240, 300]}, "biolume": {"hue": 165, "spread": 70, "accents": [0, -65, 70]}, "cosmic": {"hue": 270, "spread": 260, "accents": [0, 105, 260]}};
let paletteClock=0,paletteSignature=null,paletteBass=0,paletteMid=0,paletteAir=0;
let journeyHue=null,journeySpread=null;
$('auto-palette').onchange=()=>{paletteClock=0;paletteSignature=null;$('palette-status').textContent=$('auto-palette').checked?'Listening for changes in the song…':'Auto palette off. Choose a fixed palette below.';};
function updatePaletteJourney(dt){
 if(!$('auto-palette').checked||audio.paused||!ac)return;
 paletteClock+=dt;
 const smoothing=1-Math.exp(-dt*.6);
 paletteBass+=(band(35,220)-paletteBass)*smoothing;
 paletteMid+=(band(220,3400)-paletteMid)*smoothing;
 paletteAir+=(band(3400,14000)-paletteAir)*smoothing;
 const signature=[paletteBass,paletteMid,paletteAir,vocalEnergy];
 const change=paletteSignature?signature.reduce((sum,x,i)=>sum+Math.abs(x-paletteSignature[i]),0):1;
 if(paletteClock<+$('palette-pace').value||change<.12)return;
 const energy=paletteBass+paletteMid+paletteAir;
 const pool=energy<.2?['morpho','cosmic','vine']:paletteAir>paletteMid*.65?['prism','orchid','biolume']:paletteBass>paletteMid*1.15?['serpent','jungle','solar']:['orchid','cosmic','jungle'];
 const candidates=pool.filter(p=>p!==$('palette').value);
 const index=Math.floor((paletteBass*13+paletteMid*7+paletteAir*19)*100)%candidates.length;
 $('palette').value=candidates[index];paletteSignature=signature;paletteClock=0;
 $('palette-status').textContent='Following the song · '+$('palette').selectedOptions[0].textContent;
}
$('palette').onchange=()=>{paletteClock=0;paletteSignature=null;};
const tintCache=new Map();
function tintedSymbol(i,hue,palette){
 const quantizedHue=Math.round(hue/15)*15;const key=`${i}-${palette}-${quantizedHue}`;if(tintCache.has(key))return tintCache.get(key);
 const img=symbolMasks[i],c=document.createElement('canvas');c.width=1000;c.height=Math.max(1,Math.round(1000*img.height/img.width));
 const g=c.getContext('2d');g.drawImage(img,0,0,c.width,c.height);g.globalCompositeOperation='source-in';g.fillStyle=palette==='mono'?'#dce3e9':`hsl(${quantizedHue+(psychedelicPalettes[palette]?.accents[i%psychedelicPalettes[palette].accents.length]??i*12)},${psychedelicPalettes[palette]?92:80}%,${psychedelicPalettes[palette]?68:75}%)`;g.fillRect(0,0,c.width,c.height);if(tintCache.size>=90)tintCache.delete(tintCache.keys().next().value);tintCache.set(key,c);return c;
}
$('video-format').onchange=()=>{
 const horizontal=$('video-format').value==='horizontal';
 canvas.width=horizontal?1920:1080;canvas.height=horizontal?1080:1920;
 canvas.classList.toggle('horizontal',horizontal);feedbackReady=false;
 $('format-info').textContent=horizontal?'LANDSCAPE · 16:9 · 1920 × 1080 · 30 FPS':'STORIES · 9:16 · 1080 × 1920 · 30 FPS';
};
function graph(){if(ac)return;ac=new AudioContext();analyser=ac.createAnalyser();analyser.fftSize=2048;analyser.smoothingTimeConstant=0;buffer=new Uint8Array(analyser.frequencyBinCount);source=ac.createMediaElementSource(audio);destination=ac.createMediaStreamDestination();source.connect(analyser);analyser.connect(ac.destination);analyser.connect(destination);
 for(const [name,min,max,color] of [['KICK',35,180,'#ccff98'],['SNARE',180,3500,'#72d8ff'],['CYMBALS',4500,14000,'#ee95ff']]){
  const hp=ac.createBiquadFilter(),lp=ac.createBiquadFilter(),scope=ac.createAnalyser();
  hp.type='highpass';hp.frequency.value=min;hp.Q.value=.707;
  lp.type='lowpass';lp.frequency.value=Math.min(max,ac.sampleRate*.45);lp.Q.value=.707;
  scope.fftSize=2048;source.connect(hp);hp.connect(lp);lp.connect(scope);
  waveformBands.push({name,color,scope,data:new Float32Array(scope.fftSize)});
 }
}
function message(s){$('notice').textContent=s;}
const stamp=s=>`${Math.floor((s||0)/60)}:${String(Math.floor((s||0)%60)).padStart(2,'0')}`;
for(const [id,unit] of [['vocal-color-blend','%'],['vocal-hue','°']])$(id).oninput=()=>$(id+'-out').value=$(id).value+unit;
function updateClipRange(){
 const duration=Number.isFinite(audio.duration)?audio.duration:0,length=+$('clip-length').value;
 clipStart=Math.max(0,Math.min(clipStart,Math.max(0,duration-.1)));
 const start=length?clipStart:0,end=duration?(length?Math.min(duration,start+length):duration):(length||0);
 $('clip-range').textContent=`Clip: ${stamp(start)} → ${stamp(end)}${duration?' · '+stamp(end-start)+' duration':' · Load a song to set the start.'}`;
}
$('clip-length').onchange=updateClipRange;
$('clip-start').onclick=()=>{if(recording)return;clipStart=audio.currentTime;updateClipRange();message('Clip starts at '+stamp(clipStart)+'.');};
audio.addEventListener('timeupdate',()=>{if(recording&&audio.currentTime>=recordEnd)stopRecording();});
for(const id of ['sensitivity','depth','motion','threshold','color-intensity','vocal-color-gain'])$(id).addEventListener('input',()=>$(id+'-out').value=$(id).value+(id==='depth'?'':'×'));
$('file').onchange=async()=>{if(recording)return;const file=$('file').files[0];if(!file)return;audio.pause();if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(file);audio.src=url;paletteClock=0;paletteSignature=null;feedbackReady=false;clipStart=0;detector.reset();demo=false;$('demo').textContent='Explore demo';$('trackname').textContent=file.name.replace(/\.[^.]+$/,'');$('trackinfo').textContent='LOCAL FILE · READY TO PLAY';$('mode').textContent='● AUDIO READY';message('');};
audio.onseeking=()=>detector.reset();
audio.onloadedmetadata=()=>{updateClipRange();$('clip-start').disabled=false;$('play').disabled=false;$('seek').disabled=false;$('record').disabled=false;$('time').textContent=`0:00 / ${stamp(audio.duration)}`;};audio.onerror=()=>{message('This audio format could not be decoded. Try an MP3, WAV, or M4A.');$('play').disabled=$('record').disabled=true;};
$('play').onclick=async()=>{try{graph();if(audio.paused){demo=false;$('demo').textContent='Explore demo';audio.muted=false;audio.volume=1;await Promise.all([ac.resume(),audio.play()]);}else audio.pause();}catch(e){message('Playback could not start: '+e.message);}};
audio.onplay=()=>{$('play').textContent='Ⅱ';$('mode').textContent=recording?'● RECORDING':'● AUDIO REACTIVE';};audio.onpause=()=>{$('play').textContent='▶';if(!recording)$('mode').textContent='● PAUSED';};audio.onended=()=>{if(recording)stopRecording();};
$('seek').oninput=()=>{if(Number.isFinite(audio.duration)&&!recording)audio.currentTime=$('seek').value/1000*audio.duration;};
$('demo').onclick=()=>{if(recording)return;audio.pause();demo=!demo;$('demo').textContent=demo?'Stop demo':'Explore demo';$('mode').textContent=demo?'● SIMULATED AUDIO':'● GENERATIVE PREVIEW';};
$('fullscreen').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen();else canvas.requestFullscreen?.();};
function stopRecording(){if(recorder?.state==='recording')recorder.stop();}
$('record').onclick=async()=>{if(recording){stopRecording();return;}if(!canvas.captureStream||!window.MediaRecorder){message('Recording is unavailable in this browser. Open in Chrome or Edge.');return;}try{graph();await ac.resume();const mime=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(x=>MediaRecorder.isTypeSupported(x));if(!mime)throw Error('No supported video encoder');audio.pause();const clipLength=+$('clip-length').value;const recordStart=clipLength?clipStart:0;recordEnd=clipLength?Math.min(audio.duration,recordStart+clipLength):audio.duration;if(!Number.isFinite(recordEnd)||recordEnd<=recordStart)throw Error('Choose a start before the end of the song');audio.currentTime=recordStart;feedbackReady=false;detector.reset();demo=false;const stream=canvas.captureStream(30);destination.stream.getAudioTracks().forEach(t=>stream.addTrack(t));chunks=[];recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:12000000});recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onstop=()=>{recording=false;$('video-format').disabled=false;$('clip-length').disabled=false;$('clip-start').disabled=false;$('record').textContent='◉ Export video';$('file').disabled=false;$('seek').disabled=false;$('play').disabled=false;stream.getVideoTracks().forEach(t=>t.stop());audio.pause();const blob=new Blob(chunks,{type:recorder.mimeType});const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='sacred-signal-'+$('video-format').value+'-'+Math.floor(recordStart)+'s-'+Math.floor(recordEnd)+'s-'+canvas.width+'x'+canvas.height+'.'+(mime.includes('mp4')?'mp4':'webm');link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);message(mime.includes('mp4')?`MP4 exported with audio · ${canvas.width} × ${canvas.height}.`:`WebM exported with audio · ${canvas.width} × ${canvas.height}. Convert to MP4 if needed; this browser does not support MP4 recording.`);$('hint').textContent='Load audio to record a video with sound. Files stay on your device.';};recorder.onerror=e=>{message('Recording failed: '+(e.error?.message||'Encoder error'));stopRecording();};recorder.start(1000);recording=true;$('video-format').disabled=true;$('clip-length').disabled=true;$('clip-start').disabled=true;$('record').textContent='■ Finish & download';$('file').disabled=true;$('seek').disabled=true;$('play').disabled=true;$('hint').textContent=`Recording ${stamp(recordStart)} → ${stamp(recordEnd)}. Keep this tab visible. Stops automatically at the bracket end.`;await audio.play();$('mode').textContent='● RECORDING';}catch(e){message('Could not record: '+e.message);if(recorder?.state==='recording')stopRecording();}};
function band(a,b){let sum=0,start=Math.floor(a/ac.sampleRate*analyser.fftSize),end=Math.min(buffer.length,Math.ceil(b/ac.sampleRate*analyser.fftSize));for(let i=start;i<end;i++)sum+=buffer[i];return sum/Math.max(1,end-start)/255;}
function circle(x,y,r){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();}
const eyeImage=new Image(),eyeTints=new Map();let eyeMask;
eyeImage.onload=()=>{eyeMask=centeredMask(eyeImage);eyeTints.clear();};
eyeImage.onerror=()=>message('Eye artwork could not decode.');
eyeImage.src=SVG_ASSETS['eye.svg'];
function eye(x,y,r,angle,hue){
 if(!eyeMask)return;
 const key=((Math.round(hue/15)*15)%360+360)%360;
 if(!eyeTints.has(key)){
  const c=document.createElement('canvas');c.width=256;c.height=Math.round(256*eyeMask.height/eyeMask.width);
  const g=c.getContext('2d');g.drawImage(eyeMask,0,0,c.width,c.height);g.globalCompositeOperation='source-in';g.fillStyle=`hsl(${key},75%,72%)`;g.fillRect(0,0,c.width,c.height);eyeTints.set(key,c);
 }
 const img=eyeTints.get(key),w=r*2,h=w*img.height/img.width;
 ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.globalAlpha=.55;ctx.drawImage(img,-w/2,-h/2,w,h);ctx.restore();
}

function drawWaveforms(W,H){
 if(!$('waveforms').checked)return;
 const channels=[['KICK',hits.kick],['SNARE',hits.snare],['CYMBALS',hits.cymbal]];
 const landscape=W>H;const left=landscape?96:150,width=landscape?(W-320)/3:W-300,top=H-(landscape?130:400),rowHeight=76;
 ctx.save();ctx.globalCompositeOperation='source-over';ctx.shadowBlur=0;ctx.globalAlpha=1;
 ctx.fillStyle='rgba(6,9,17,.45)';ctx.fillRect(left-18,top-42,landscape?W-156:width+36,landscape?160:292);
 ctx.font='14px monospace';ctx.fillStyle='#778087';ctx.fillText('PERCUSSION / ATTACKS',left,top-18);
 channels.forEach(([name,hit],j)=>{
  ctx.save();if(landscape)ctx.translate(j*(width+64),0);
  const attack=Math.min(1,Math.max(0,hit)),y=top+(landscape?0:j*rowHeight),base=y+43;
  const light=Math.round(110+attack*145),color=`rgb(${light},${light},${light})`;
  ctx.font='bold 17px monospace';ctx.fillStyle=color;ctx.fillText(name,left,y+10);
  ctx.font='12px monospace';ctx.fillStyle='#687178';ctx.fillText(['35–180 Hz','180–3500 Hz','4.5–14 kHz'][j],left+110,y+10);
  ctx.fillStyle='#252a2e';ctx.fillRect(left+width-140,y-2,140,7);
  ctx.fillStyle=color;ctx.fillRect(left+width-140,y-2,140*attack,7);
  // A short bright pulse gives each attack a clear visual accent.
  ctx.globalAlpha=attack*.65;ctx.fillRect(left,y+19,3+attack*4,44);ctx.globalAlpha=1;
  ctx.strokeStyle='#252a2e';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(left,base);ctx.lineTo(left+width,base);ctx.stroke();
  const channel=waveformBands[j];if(channel&&!audio.paused)channel.scope.getFloatTimeDomainData(channel.data);
  ctx.save();ctx.beginPath();ctx.rect(left,y+19,width,46);ctx.clip();ctx.strokeStyle=color;ctx.globalAlpha=.35+attack*.65;ctx.lineWidth=1+attack*2;ctx.shadowColor='#ffffff';ctx.shadowBlur=attack*14;ctx.beginPath();
  for(let k=0;k<700;k++){
   let sample=0;
   if(channel&&!audio.paused)sample=channel.data[Math.floor(k/699*(channel.data.length-1))];
   else if(demo)sample=Math.sin(k*(j===0?.045:j===1?.31:1.7)+elapsed*12)*attack*.65;
   const x=left+k/699*width,py=base-Math.max(-1,Math.min(1,sample*2))*(8+attack*14);
   if(k===0)ctx.moveTo(x,py);else ctx.lineTo(x,py);
  }
  ctx.stroke();ctx.restore();ctx.restore();
 });
 ctx.font='11px monospace';ctx.fillStyle='#586169';ctx.fillText(demo?'SIMULATED SIGNAL':'FILTERED MIX / TRANSIENT RESPONSE',left,top+(landscape?99:239));
 ctx.restore();
}
$('background-motion').oninput=()=> $('background-motion-out').value=$('background-motion').value+'×';
$('background-intensity').oninput=()=>$('background-intensity-out').value=$('background-intensity').value+'%';
// Background-only erosion: preserve the original SVG weight in the foreground.
const kaleidoFineMasks=new Map(),kaleidoFineCanvas=document.createElement('canvas');
function fineKaleidoImage(i,hue,palette){
 if(!kaleidoFineMasks.has(i)){
  const src=symbolMasks[i],mask=document.createElement('canvas');mask.width=src.width;mask.height=src.height;
  const g=mask.getContext('2d');g.drawImage(src,0,0);const pixels=g.getImageData(0,0,mask.width,mask.height),original=new Uint8ClampedArray(pixels.data),w=mask.width,h=mask.height;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
   const a=(y*w+x)*4+3,min=Math.min(original[a],original[a-4],original[a+4],original[a-w*4],original[a+w*4],original[a-8]??0,original[a+8]??0,original[a-w*8]??0,original[a+w*8]??0,original[a-12]??0,original[a+12]??0,original[a-w*12]??0,original[a+w*12]??0);
   pixels.data[a]=Math.round(min*.98+original[a]*.02);
  }
  g.putImageData(pixels,0,0);kaleidoFineMasks.set(i,mask);
 }
 const mask=kaleidoFineMasks.get(i);kaleidoFineCanvas.width=mask.width;kaleidoFineCanvas.height=mask.height;
 const g=kaleidoFineCanvas.getContext('2d');g.drawImage(tintedSymbol(i,hue,palette),0,0,mask.width,mask.height);g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0);
 return kaleidoFineCanvas;
}
const kaleidoTexture=document.createElement('canvas');kaleidoTexture.width=kaleidoTexture.height=1200;
function drawKaleidoscopeBackground(active,radius,n,flow,hue,strength){
 const g=kaleidoTexture.getContext('2d');g.clearRect(0,0,1200,1200);
 g.save();g.translate(600,600);g.rotate(flow*.08);g.globalCompositeOperation='screen';
 active.forEach((i,rank)=>{
  const img=fineKaleidoImage(i,hue+rank*18,$('palette').value),angle=rank*Math.PI*.763+flow*.035;
  const spread=130+rank*24,w=750*layerState[i].scale*(1+Math.min(low,1)*.08),h=w*img.height/img.width;
  g.save();g.translate(Math.cos(angle)*spread+Math.sin(flow*.17)*90,Math.sin(angle)*spread);
  g.rotate(-flow*.11+rank*.4);
  g.fillStyle=`hsla(${hue+rank*38},96%,66%,.10)`;
  g.beginPath();g.moveTo(-w*.4,0);g.bezierCurveTo(-w*.15,-h*.32,w*.15,-h*.32,w*.4,0);g.bezierCurveTo(w*.15,h*.32,-w*.15,h*.32,-w*.4,0);g.fill();
  g.globalAlpha=.20+layerState[i].opacity*.28;g.drawImage(img,-w/2,-h/2,w,h);g.restore();
 });
 // Fine interlacing geometry lives only in the kaleidoscope source field.
 g.save();g.rotate(flow*.025);g.lineWidth=.5;
 for(let ring=1;ring<=12;ring++){
  const r=42+ring*37;
  g.strokeStyle=`hsla(${hue+ring*19},95%,68%,.44)`;
  g.beginPath();g.arc(0,0,r,0,Math.PI*2);g.stroke();
  const points=12+ring*2;
  for(let k=0;k<points;k++){
   const a=k/points*Math.PI*2+ring*.13;
   const b=a+Math.PI*(ring%2?.72:.43);
   g.beginPath();g.moveTo(Math.cos(a)*r,Math.sin(a)*r);g.lineTo(Math.cos(b)*r,Math.sin(b)*r);g.stroke();
  }
 }
 for(let k=0;k<18;k++){
  const a=k/18*Math.PI*2+flow*.015,x=Math.cos(a)*225,y=Math.sin(a)*225;
  g.strokeStyle=`hsla(${hue+k*20},95%,70%,.36)`;
  g.beginPath();g.arc(x,y,190,0,Math.PI*2);g.stroke();
 }
 g.restore();
 g.restore();
 const angle=Math.PI*2/n;
 ctx.save();ctx.rotate(flow*.018);ctx.globalAlpha=Math.min(1,strength*1.4);
 for(let k=0;k<n;k++){
  ctx.save();ctx.rotate(k*angle);ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,radius,0,angle);ctx.closePath();ctx.clip();
  if(k%2){ctx.rotate(angle);ctx.scale(1,-1);}
  ctx.drawImage(kaleidoTexture,-radius,-radius,radius*2,radius*2);ctx.restore();
 }
 ctx.restore();
}
function drawBackgroundSpace(W,H,hue){
 const mode=$('background-space').value,strength=+$('background-intensity').value/100;
 if(mode==='none'||!strength)return;
 const cx=W/2,cy=W>H?H*.5:H*.42,n=+$('dome-symmetry').value;
 const motion=+$('background-motion').value;
 const flow=elapsed*motion,react=motion?Math.min(1,low)*.045:0;
 const radius=Math.max(W,H)*.64*(1+Math.sin(flow*.45)*.035+react);
 const drift=motion?Math.sin(flow*.23)*.05:0;
 ctx.save();ctx.translate(cx,cy);ctx.globalCompositeOperation='screen';
 // Curved latitude and longitude lines create an enclosing hemispherical canopy.
 if(mode==='dome'){
  ctx.strokeStyle=`hsl(${hue+55},70%,65%)`;ctx.lineWidth=.4;ctx.globalAlpha=strength*.24;
  for(let ring=1;ring<=9;ring++){
   const travel=((ring/10+flow*.025)%1);const r=radius*Math.sin(travel*Math.PI/2);
   ctx.beginPath();ctx.ellipse(Math.sin(flow*.3)*r*.025,0,r,r*(.68+Math.sin(flow*.4+ring*.3)*.1),flow*.025,0,Math.PI*2);ctx.stroke();
  }
  for(let k=0;k<n*2;k++){
   ctx.save();ctx.rotate(k/(n*2)*Math.PI*2+flow*.045);ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(radius*.45,-radius*(.22+Math.sin(flow*.5)*.08),radius,0);ctx.stroke();ctx.restore();
  }
 }
 const active=layerState.map((layer,i)=>layer.enabled&&symbolMasks[i]?i:-1).filter(i=>i>=0);
 if(active.length&&mode==='kaleidoscope'){drawKaleidoscopeBackground(active,radius,n,flow,hue,strength);}
 else if(active.length){
  const copies=mode==='reflection'?4:n;
  for(let k=0;k<copies;k++){
   const i=active[k%active.length],img=fineKaleidoImage(i,hue+k*12,$('palette').value);
   ctx.save();
   if(mode==='reflection'){
    ctx.translate((k%2?1:-1)*W*(.34+drift),(k<2?-1:1)*H*(.29+Math.sin(flow*.28)*.025));ctx.scale(k%2?-1:1,k<2?1:-1);ctx.rotate(flow*.06);
   }else{
    const angle=k/copies*Math.PI*2+flow*.065;
    ctx.rotate(angle);ctx.translate(radius*(.48+Math.sin(flow*.5+k*.7)*.055),0);ctx.scale(k%2?-1:1,1);ctx.rotate(flow*(k%2?-.11:.11));
   }
   const w=mode==='reflection'?W*.48:radius*.46*(1+(motion?vocalEnergy:0)*.08+Math.sin(flow*.6+k)*.04),h=w*img.height/img.width;
   ctx.globalAlpha=strength*(mode==='dome'?.13:.2);ctx.drawImage(img,-w/2,-h/2,w,h);ctx.restore();
  }
 }
 // Soft vignette keeps the center readable and makes the canopy recede at the edges.
 ctx.restore();ctx.save();
 const shade=ctx.createRadialGradient(cx,cy,Math.min(W,H)*.22,cx,cy,Math.max(W,H)*.7);
 shade.addColorStop(0,'rgba(3,5,10,0)');shade.addColorStop(1,'rgba(3,5,10,.65)');ctx.fillStyle=shade;ctx.fillRect(0,0,W,H);ctx.restore();
}
const funnelTexture=document.createElement('canvas');funnelTexture.width=funnelTexture.height=1000;
$('funnel-depth').oninput=()=> $('funnel-depth-out').value=$('funnel-depth').value+'%';
function drawEnsembleFunnel(hue,pal,progress){
 const g=funnelTexture.getContext('2d');g.clearRect(0,0,1000,1000);g.globalCompositeOperation='screen';
 const enabled=layerState.map((l,i)=>l.enabled&&symbolMasks[i]?i:-1).filter(i=>i>=0);
 const building=$('song-build').checked;
 enabled.forEach((i,rank)=>{
  const entrance=building?Math.max(0,Math.min(1,progress*enabled.length-rank+1)):1;
  if(!entrance)return;
  const layer=layerState[i],image=tintedSymbol(i,hue,pal);
  const reaction=({kick:low,snare:mid,cymbal:high,all:Math.max(low,mid,high)})[layer.response];
  const w=690*layer.scale*(1+Math.min(1,reaction)*.08),h=w*image.height/image.width;
  g.save();g.translate(500,500);g.rotate(phase*(i%2?1:-1)*(1+i*.18)+i*.22);
  g.globalAlpha=layer.opacity*entrance;g.drawImage(image,-w/2,-h/2,w,h);g.restore();
 });
 const strength=+$('funnel-depth').value/100;
 const rings=Math.round(9+strength*10+(building?progress*9:5));
 const time=Number.isFinite(audio.currentTime)&&!demo?audio.currentTime:elapsed;
 const advance=(time*(.055+strength*.04))%1;
 ctx.save();ctx.globalCompositeOperation='screen';ctx.shadowBlur=0;
 for(let j=rings-1;j>=0;j--){
  const z=(j+advance)/rings;
  const outer=430/(1+z*(3+strength*7));
  const inner=430/(1+(z+1/rings)*(3+strength*7));
  ctx.save();
  // Nested annular masks map the texture onto narrowing, receding funnel walls.
  const offset=Math.sin(time*.17)*strength*z*24;
  ctx.translate(offset,Math.cos(time*.13)*strength*z*16);
  ctx.scale(1,1-strength*.12*z);
  ctx.beginPath();ctx.arc(0,0,outer+1,0,Math.PI*2);ctx.arc(0,0,Math.max(1,inner-1),0,Math.PI*2,true);ctx.clip('evenodd');
  ctx.rotate(z*strength*1.4+Math.sin(time*.15)*.08);
  ctx.globalAlpha=(.3+(1-z)*.6)*(building?.45+progress*.55:1);
  const size=outer*2.6*(1+low*.035);
  ctx.drawImage(funnelTexture,-size/2,-size/2,size,size);
  ctx.strokeStyle=`hsla(${hue+z*75},80%,70%,${.12+(1-z)*.18})`;ctx.lineWidth=.7;circle(0,0,outer);
  ctx.restore();
 }
 ctx.restore();
}
function draw(t){requestAnimationFrame(draw);const dt=Math.min(.05,(t-last)/1000||.016);last=t;elapsed+=dt;const gain=+$('sensitivity').value;const songProgress=audio.duration&&Number.isFinite(audio.duration)?Math.min(1,audio.currentTime/audio.duration):0;const drums=$('focus').value==='drums';
if(ac&&!audio.paused){
 analyser.getByteFrequencyData(buffer);hits=detector.update(buffer,ac.sampleRate,analyser.fftSize,dt,+$('threshold').value);
 if(drums){low=hits.kick*gain;mid=hits.snare*gain;high=hits.cymbal*gain;}
 else{const smooth=1-Math.exp(-dt*9);low+=(band(25,250)*gain-low)*smooth;mid+=(band(250,2500)*gain-mid)*smooth;high+=(band(2500,12000)*gain-high)*smooth;}
}else if(demo){
 const pulse=(rate,offset,decay)=>Math.exp(-((elapsed+offset)%rate)*decay);
 hits={kick:pulse(.6,0,12),snare:pulse(1.2,.6,15),cymbal:pulse(.3,.15,22)};
 low=hits.kick*gain;mid=hits.snare*gain;high=hits.cymbal*gain;
}else{const decay=Math.exp(-dt*8);low*=decay;mid*=decay;high*=decay;hits={kick:0,snare:0,cymbal:0};}
const vocalTarget=ac&&!audio.paused?Math.min(1,band(300,3400)*gain):demo?.3+.2*Math.sin(elapsed*1.7):0;
vocalEnergy+=(vocalTarget-vocalEnergy)*(1-Math.exp(-dt*(vocalTarget>vocalEnergy?9:3)));
const colorSmooth=1-Math.exp(-dt*12);
colorKick+=(hits.kick-colorKick)*colorSmooth;colorSnare+=(hits.snare-colorSnare)*colorSmooth;colorCymbal+=(hits.cymbal-colorCymbal)*colorSmooth;
phase+=dt*(.025+mid*.08)*+$('motion').value;
updatePaletteJourney(dt);
const W=canvas.width,H=canvas.height,pal=$('palette').value;
const colorEnabled=$('reactive-color').checked&&pal!=='mono';
const vocalColor=Math.min(1,vocalEnergy*+$('vocal-color-gain').value),vocalBlend=+$('vocal-color-blend').value/100;
const colorAmount=colorEnabled?+$('color-intensity').value*((1-vocalBlend)+vocalBlend*vocalColor):0;
const colorLight=colorEnabled?(1-vocalBlend)*colorCymbal+vocalBlend*vocalColor:0;
const baseHue=({vision:175,gold:38,violet:275,ember:5,ocean:215,jade:140,rose:320,ice:195,aurora:165,copper:25,ultraviolet:285,sunset:20,ruby:345,mono:210}[pal]??psychedelicPalettes[pal]?.hue??175);
const smoothJourney=$('auto-palette').checked;
if(journeyHue===null||!smoothJourney)journeyHue=baseHue;
else journeyHue+=(((baseHue-journeyHue+540)%360)-180)*(1-Math.exp(-dt*.55));
const hue=journeyHue+colorAmount*((1-vocalBlend)*(-colorKick*45+colorSnare*85+colorCymbal*25)+vocalBlend*vocalColor*+$('vocal-hue').value),depth=Math.max(3,Math.round(+$('depth').value*($('song-build').checked?.5+songProgress*.5:1)));
$('song-build-status').textContent=$('song-build').checked?`Song build · ${Math.round(songProgress*100)}% · complexity follows full-song position`:'Song build off · full complexity';
const targetAccentShift=({aurora:150,copper:155,ultraviolet:160,sunset:305,ruby:230}[pal]??psychedelicPalettes[pal]?.spread??70);

if(journeySpread===null||!smoothJourney)journeySpread=targetAccentShift;
else journeySpread+=(targetAccentShift-journeySpread)*(1-Math.exp(-dt*.55));
const accentShift=journeySpread;
ctx.fillStyle='#060911';ctx.fillRect(0,0,W,H);const bg=ctx.createRadialGradient(W/2,W>H?H*.5:H*.42,10,W/2,W>H?H*.5:H*.42,850);bg.addColorStop(0,`hsla(${hue+accentShift},65%,${20+colorLight*colorAmount*8}%,.8)`);bg.addColorStop(.55,`hsla(${hue+40},70%,9%,.7)`);bg.addColorStop(1,'#060911');ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);drawBackgroundSpace(W,H,hue);
if(feedbackReady&&+$('trails').value>0){
 ctx.save();ctx.globalAlpha=+$('trails').value/100;const cx=W/2,cy=W>H?H*.50:H*.42;
 ctx.translate(cx,cy);ctx.rotate(dt*(.025+colorSnare*.06));const zoom=1+dt*(.08+colorKick*.16);ctx.scale(zoom,zoom);ctx.drawImage(feedback,-cx,-cy);ctx.restore();
}
ctx.save();ctx.translate(W/2,W>H?H*.50:H*.42);const framing=Math.min(W>H?.65:1,(W>H?300:460)/(38+depth*depth*6.2)/(1+Math.min(low,2)*.16));ctx.scale(framing,framing);ctx.globalCompositeOperation='screen';
for(let j=depth;j>=1;j--){const r=38+j*j*6.2*(1+low*.16),n=12+j*4,spin=phase*(j%2?1:-1)+j*.12;ctx.save();ctx.rotate(spin);ctx.strokeStyle=`hsla(${hue+j*(accentShift/7)},75%,${62+Math.min(18,colorLight*colorAmount*18)}%,${.1+high*.15})`;ctx.lineWidth=1;circle(0,0,r);for(let k=0;k<n;k++){let a=k/n*Math.PI*2;let x=Math.cos(a)*r,y=Math.sin(a)*r;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(Math.cos(a+Math.PI*.65)*r,Math.sin(a+Math.PI*.65)*r);ctx.stroke();if($('eyes').checked)eye(x,y,Math.max(9,r*Math.PI/n*.8),a+Math.PI/2,hue+j*accentShift/7);}ctx.restore();}
ctx.save();ctx.rotate(-phase*.7);let size=620*(1+low*.22);ctx.shadowColor=`hsl(${hue},85%,60%)`;ctx.shadowBlur=12+high*35;ctx.globalAlpha=.85;if($('geometry').value==='source'){
 if($('ensemble-space').value==='funnel'){drawEnsembleFunnel(hue,pal,songProgress);}else{
 layerState.forEach((layer,i)=>{const img=symbols[i];if(!layer.enabled||!symbolMasks[i])return;
 const response=layer.response==='all'?Math.max(low,mid,high):({kick:low,snare:mid,cymbal:high}[layer.response]);
 const w=620*layer.scale*(1+Math.min(2,response)*.16),h=w*symbolMasks[i].height/symbolMasks[i].width;
 const choreography=$('ensemble-motion').value;
 const spin=choreography==='spiral'?phase*(.6+i*.22):choreography==='breathe'?phase*.3:phase*(i%2?1:-1)*(1+i*.28);
 ctx.save();ctx.rotate(spin+i*Math.PI/12+mid*.035*(i%2?1:-1));
 const breath=1+Math.sin(elapsed*.65+i*.45)*vocalEnergy*.09;ctx.scale(breath,breath);
 const opacity=Math.min(1,layer.opacity*(.85+response*.45+colorLight*colorAmount*.4));
 ctx.shadowBlur=0;
 const main=tintedSymbol(i,hue+(psychedelicPalettes[pal]?0:(i%2?accentShift:0)),pal),count=+$('tunnel').value;
 for(let copy=count;copy>=1;copy--){
  const travel=(elapsed*(.055+vocalEnergy*.035)+copy/(count+1)+i*.037)%1;
  const scale=.18+travel*.95;
  ctx.save();ctx.rotate((1-travel)*.32*(i%2?1:-1));ctx.scale(scale,scale);ctx.globalAlpha=opacity*.18*Math.sin(travel*Math.PI);ctx.drawImage(main,-w/2,-h/2,w,h);ctx.restore();
 }
 const echo=+$('echoes').value/100,offset=echo*(2+colorCymbal*9+colorKick*4);
 if(echo>0&&pal!=='mono'){
  ctx.globalAlpha=opacity*echo*.22;
  ctx.drawImage(tintedSymbol(i,hue+145,pal),-w/2-offset,-h/2,w,h);
  ctx.drawImage(tintedSymbol(i,hue+285,pal),-w/2+offset,-h/2,w,h);
 }
 ctx.globalAlpha=opacity;ctx.shadowBlur=8+Math.min(high,2)*20;ctx.drawImage(main,-w/2,-h/2,w,h);ctx.restore();});
 }
}else{
 ctx.strokeStyle=`hsl(${hue},85%,76%)`;ctx.lineWidth=2;
 const kind=$('geometry').value,r=size/6;
 if(kind.startsWith('svg-')){const i=Number(kind.slice(4)),img=symbols[i];if(symbolMasks[i]){const h=size*symbolMasks[i].height/symbolMasks[i].width;ctx.drawImage(tintedSymbol(i,hue,pal),-size/2,-h/2,size,h);}}
 else if(kind==='vesica'){circle(-r*.65,0,r*1.3);circle(r*.65,0,r*1.3);}
 else if(kind==='star'||kind==='sri'){const count=kind==='star'?2:9;for(let j=0;j<count;j++){const radius=size*(kind==='star'?.45:.46-j*.04),offset=(j%2?Math.PI/2:-Math.PI/2);ctx.beginPath();for(let k=0;k<=3;k++){const angle=k/3*Math.PI*2+offset;ctx.lineTo(Math.cos(angle)*radius,Math.sin(angle)*radius);}ctx.stroke();}}
 else if(kind==='metatron'){const points=[[0,0]];for(const radius of [r*1.2,r*2.4])for(let k=0;k<6;k++){const a=k/6*Math.PI*2;points.push([Math.cos(a)*radius,Math.sin(a)*radius]);}for(let i=0;i<points.length;i++){circle(...points[i],r*.58);for(let j=i+1;j<points.length;j++){ctx.beginPath();ctx.moveTo(...points[i]);ctx.lineTo(...points[j]);ctx.stroke();}}}
 else if(kind==='mandala'){for(let j=0;j<3;j++){ctx.beginPath();for(let k=0;k<=12;k++){const a=k/12*Math.PI*2+j*.3;ctx.lineTo(Math.cos(a)*size*(.45-j*.1),Math.sin(a)*size*(.45-j*.1));}ctx.stroke();}}
 else{circle(0,0,r);for(let ring=1;ring<=(kind==='seed'?1:2);ring++)for(let k=0;k<6*ring;k++){const a=k/(6*ring)*Math.PI*2;circle(Math.cos(a)*r*ring,Math.sin(a)*r*ring,r);}circle(0,0,size*(kind==='seed'?.34:.49));}
}
ctx.restore();
if($('vocal-aura').checked){
 ctx.save();ctx.strokeStyle=`hsl(${hue+35},65%,82%)`;ctx.shadowColor=`hsl(${hue+35},80%,72%)`;ctx.shadowBlur=6+vocalEnergy*24;
 for(let strand=0;strand<3;strand++){
  ctx.globalAlpha=.08+vocalEnergy*(.55-strand*.12);ctx.lineWidth=1+vocalEnergy*2;ctx.beginPath();
  for(let k=0;k<=256;k++){
   const a=k/256*Math.PI*2;
   const radius=285+strand*17+vocalEnergy*(35+Math.sin(a*6+elapsed*1.6+strand)*20+Math.sin(a*11-elapsed+strand)*10);
   const x=Math.cos(a)*radius,y=Math.sin(a)*radius;
   if(k===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
  }
  ctx.closePath();ctx.stroke();
 }
 ctx.restore();
}
if($('audio-ring').checked){
 const kick=Math.min(1.5,low),snare=Math.min(1.5,mid),cymbal=Math.min(1.5,high);
 const radius=345+kick*45;
 ctx.save();ctx.rotate(phase*.4);ctx.globalAlpha=.65;ctx.strokeStyle=`hsl(${hue},75%,78%)`;ctx.shadowColor=`hsl(${hue},90%,70%)`;ctx.shadowBlur=8+cymbal*22;ctx.lineWidth=1.8+kick*2.5;
 ctx.beginPath();
 for(let k=0;k<=256;k++){
  const a=k/256*Math.PI*2;
  const ripple=Math.sin(a*24+phase*5)*snare*12+Math.sin(a*48-elapsed*3)*cymbal*5;
  const r=radius+ripple,x=Math.cos(a)*r,y=Math.sin(a)*r;
  if(k===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
 }
 ctx.closePath();ctx.stroke();
 ctx.globalAlpha=.2+cymbal*.25;ctx.lineWidth=1;circle(0,0,radius+12);
 ctx.restore();
}
const glow=ctx.createRadialGradient(0,0,0,0,0,80+low*90);glow.addColorStop(0,'rgba(245,255,218,.85)');glow.addColorStop(.13,`hsla(${hue},90%,75%,.6)`);glow.addColorStop(1,'transparent');ctx.fillStyle=glow;ctx.fillRect(-220,-220,440,440);ctx.restore();
if(recording&&audio.currentTime>=recordEnd)stopRecording();
if(feedback.width!==W||feedback.height!==H){feedback.width=W;feedback.height=H;}
feedback.getContext('2d').drawImage(canvas,0,0);feedbackReady=true;
drawWaveforms(W,H);
if(pal==='mono'){ctx.save();ctx.globalCompositeOperation='saturation';ctx.fillStyle='#808080';ctx.fillRect(0,0,W,H);ctx.restore();}
for(const [id,v]of [['low',low],['mid',mid],['high',high]]){const percent=Math.min(100,Math.round(v*100));$(id).textContent=percent+'%';$(id+'-bar').style.width=percent+'%';}if(audio.duration){$('time').textContent=stamp(audio.currentTime)+' / '+stamp(audio.duration);if(!$('seek').matches(':active'))$('seek').value=audio.currentTime/audio.duration*1000;}}
requestAnimationFrame(draw);

$('randomize').onclick=()=>{
 const choose=items=>items[Math.floor(Math.random()*items.length)];
 $('geometry').value=choose(Array.from($('geometry').options,o=>o.value));
 $('palette').value=choose(Array.from($('palette').options,o=>o.value));
 for(const [id,min,max,step] of [['depth',3,11,1],['motion',.2,1.6,.1],['sensitivity',.7,2,.1]]){
  $(id).value=(Math.round((min+Math.random()*(max-min))/step)*step).toFixed(id==='depth'?0:1);
  $(id).dispatchEvent(new Event('input'));
 }
 $('eyes').checked=Math.random()>.2;
 const rows=$('layers').querySelectorAll('.layer-row');
 let enabled=0;
 layerState.forEach((layer,i)=>{
  layer.enabled=i===0||Math.random()>.25;enabled+=Number(layer.enabled);
  layer.opacity=i===0?.55+Math.random()*.25:.1+Math.random()*.3;
  layer.scale=.5+Math.random()*1.1;
  layer.response=choose(['kick','snare','cymbal','all']);
  const row=rows[i];row.querySelector('input[type=checkbox]').checked=layer.enabled;
  const ranges=row.querySelectorAll('input[type=range]');
  ranges[0].value=Math.round(layer.opacity*100);ranges[1].value=(Math.round(layer.scale/.05)*.05).toFixed(2);
  ranges.forEach(input=>input.dispatchEvent(new Event('input')));
  row.querySelector('select').value=layer.response;
 });
 message(`New combination · ${$('geometry').selectedOptions[0].textContent}. Adjust any control to refine it.`);
};

// Personal local default; choosing a file replaces this source for the session.
$('trackname').textContent='TOOL — Lateralus';
$('trackinfo').textContent='PERSONAL DEFAULT · LOADING';
audio.addEventListener('loadedmetadata',()=>{
 if(audio.src===defaultAudioURL){
  $('trackinfo').textContent='PERSONAL DEFAULT · READY TO PLAY';
  $('mode').textContent='● AUDIO READY';
 }
});
const defaultAudioParts=[];
for(let offset=0;offset<DEFAULT_AUDIO_BASE64.length;offset+=32768){
 const raw=atob(DEFAULT_AUDIO_BASE64.slice(offset,offset+32768));
 defaultAudioParts.push(Uint8Array.from(raw,c=>c.charCodeAt(0)));
}
const defaultAudioURL=URL.createObjectURL(new Blob(defaultAudioParts,{type:'audio/mpeg'}));
audio.src=defaultAudioURL;
audio.load();

$('randomize-layers').onclick=()=>{
 const rows=$('layers').querySelectorAll('.layer-row');
 const guaranteed=Math.floor(Math.random()*layerState.length);
 let count=0;
 layerState.forEach((layer,i)=>{
  layer.enabled=i===guaranteed||Math.random()>.35;count+=Number(layer.enabled);
  layer.opacity=+(i===guaranteed?.65:.12+Math.random()*.33).toFixed(2);
  layer.scale=Math.round((.5+Math.random()*.95)/.05)*.05;
  layer.response=['kick','snare','cymbal','all'][Math.floor(Math.random()*4)];
  const row=rows[i];row.querySelector('input[type=checkbox]').checked=layer.enabled;
  const sliders=row.querySelectorAll('input[type=range]');
  sliders[0].value=Math.round(layer.opacity*100);sliders[1].value=layer.scale.toFixed(2);
  sliders.forEach(slider=>slider.dispatchEvent(new Event('input')));
  row.querySelector('select').value=layer.response;
 });
 feedbackReady=false;
 message(`Ensemble roll · ${count} active layers. Select Layered SVG ensemble to view them.`);
};
