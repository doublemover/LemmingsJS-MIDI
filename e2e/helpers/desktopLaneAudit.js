// Runs in the production document. Use computed values so theme cascades,
// hidden meters and pointer interception are observed on the actual controls.
export function desktopLaneAudit() {
  const rows=[...document.querySelectorAll('.studio-lane-header')], issues=new Set(), contrasts=[];
  const colors={normal:[[1,0,0],[0,1,0],[0,0,1]],
    gray:[[.2126,.7152,.0722],[.2126,.7152,.0722],[.2126,.7152,.0722]],
    protan:[[.152286,1.052583,-.204868],[.114503,.786281,.099216],[-.003882,-.048116,1.051998]],
    deutan:[[.367322,.860646,-.227968],[.280085,.672501,.047413],[-.01182,.04294,.968881]],
    tritan:[[1.255528,-.076749,-.178779],[-.078411,.930809,.147602],[.004733,.691367,.3039]]};
  const linear=color=>color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255<=.04045?v/255/12.92:((v/255+.055)/1.055)**2.4);
  const luminance=(color,matrix)=>{
    const channels=linear(color);
    return matrix.reduce((total,row,i)=>total+[.2126,.7152,.0722][i]*Math.max(0,Math.min(1,row.reduce((sum,k,j)=>sum+k*channels[j],0))),0);
  };
  const assess=(node,foreground,background,minimum,kind)=>{
    const ratios=Object.fromEntries(Object.entries(colors).map(([id,matrix])=>{
      const a=luminance(foreground,matrix),b=luminance(background,matrix);
      return [id,(Math.max(a,b)+.05)/(Math.min(a,b)+.05)];
    }));
    if(Object.values(ratios).some(value=>value<minimum))issues.add('contrast-'+kind);
    contrasts.push({name:node.getAttribute('aria-label')||node.className,kind,foreground,background,minimum,ratios});
  };
  const rects=[];
  for(const row of rows){
    const controls=[...row.querySelectorAll('.studio-lane-title,[data-lane-control],.studio-slots button')];
    for(const control of controls){
      const rect=control.getBoundingClientRect();if(!rect.width||!rect.height) continue;
      const style=window.getComputedStyle(control);
      if(!control.getAttribute('aria-label')||!control.hasAttribute('aria-pressed'))issues.add('name-or-state');
      if(rect.left<0||rect.right>window.innerWidth||rect.top<0||rect.bottom>window.innerHeight)issues.add('overflow');
      if(rects.some(other=>Math.min(rect.right,other.right)-Math.max(rect.left,other.left)>1&&Math.min(rect.bottom,other.bottom)-Math.max(rect.top,other.top)>1))issues.add('overlap');
      rects.push(rect);
      if(!control.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)))issues.add('intercepted');
      assess(control,style.color,style.backgroundColor,4.5,'text');
      if(control.classList.contains('queued')){
        if(style.borderStyle!=='dashed'||!control.getAttribute('aria-label').includes('queued'))issues.add('queued');
        assess(control,style.borderTopColor,style.backgroundColor,3,'queued');
      }
      if(control.getAttribute('aria-pressed')==='true')assess(control,style.borderTopColor,style.backgroundColor,3,'selected');
    }
    const display=row.querySelector('.studio-lane-display');
    if(display){const style=window.getComputedStyle(display);assess(display,style.color,style.backgroundColor,4.5,'display');}
  }
  const focused=document.activeElement;
  if(!focused?.matches('.studio-lane-header :focus-visible'))issues.add('focus');
  else{
    const style=window.getComputedStyle(focused);
    if(style.outlineStyle==='none'||parseFloat(style.outlineWidth)<2)issues.add('focus');
    else assess(focused,style.outlineColor,style.backgroundColor,3,'focus');
  }
  if(document.documentElement.scrollWidth>window.innerWidth)issues.add('overflow');
  const playback=window.__PROCGEN_STUDIO__.getPlaybackState();
  if(!playback.enabled&&[...document.querySelectorAll('.studio-lane-header meter,.studio-lane-display-dialog meter')].some(n=>n.getClientRects().length&&n.value>0))issues.add('fake-meter');
  return {rows:rows.length,targets:rects.length,issues:[...issues],contrasts,viewport:[window.innerWidth,window.innerHeight],audio:playback.enabled,midi:window.__WEBMIDI_STUB__.metrics()};
}
