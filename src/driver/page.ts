import type { CdpClient } from "../cdp/client.js";

/**
 * The "hands": page actions over CDP's Runtime.evaluate. Interactive elements are
 * tagged in-page with `data-ubh-idx` and acted on by that index, so the explorer
 * and any future vision overlay share one numbering scheme.
 */
export interface InteractiveElement {
  index: number;
  tag: string;
  role: string;
  name: string;
  type: string | null;
  editable: boolean;
}

/** A cheap, programmatic layout/visual issue — found without any vision tokens. */
export interface LayoutIssue {
  rule: string;
  message: string;
  selector: string;
}

interface EvalResult<T> {
  result?: { value?: T };
}

export class Page {
  constructor(private readonly cdp: CdpClient) {}

  async navigate(url: string): Promise<void> {
    await this.cdp.send("Page.navigate", { url });
  }

  async url(): Promise<string> {
    return (await this.evalJson<string>("location.href")) ?? "";
  }

  /** Tag and list the currently visible interactive elements. */
  async interactiveElements(): Promise<InteractiveElement[]> {
    return (await this.evalJson<InteractiveElement[]>(COLLECT_JS)) ?? [];
  }

  async click(index: number): Promise<boolean> {
    return (
      (await this.evalJson<boolean>(
        `(()=>{const el=document.querySelector('[data-ubh-idx="${index}"]');` +
          `if(!el)return false;try{el.scrollIntoView({block:'center'});}catch(e){}` +
          `el.click();return true;})()`,
      )) ?? false
    );
  }

  async type(index: number, text: string): Promise<boolean> {
    const t = JSON.stringify(text);
    return (
      (await this.evalJson<boolean>(
        `(()=>{const el=document.querySelector('[data-ubh-idx="${index}"]');` +
          `if(!el)return false;el.focus();el.value=${t};` +
          `el.dispatchEvent(new Event('input',{bubbles:true}));` +
          `el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`,
      )) ?? false
    );
  }

  /** True when the page renders essentially nothing (white-screen oracle). */
  async isBlank(): Promise<boolean> {
    const r = await this.evalJson<{ textLen: number; interactive: number }>(
      `(()=>{const b=document.body;const t=((b&&b.innerText)||'').trim();` +
        `const n=document.querySelectorAll('a,button,input,textarea,select,[role]').length;` +
        `return{textLen:t.length,interactive:n};})()`,
    );
    if (!r) return true;
    return r.textLen < 5 && r.interactive === 0;
  }

  /** Run the cheap layout/CSS probe (no vision tokens). */
  async layoutIssues(): Promise<LayoutIssue[]> {
    return (await this.evalJson<LayoutIssue[]>(PROBE_JS)) ?? [];
  }

  private async evalJson<T>(expression: string): Promise<T | undefined> {
    const res = await this.cdp.send<EvalResult<T>>("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result?.value;
  }
}

const COLLECT_JS = `(()=>{
  const sel='a[href],button,input,select,textarea,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[onclick],[tabindex]';
  const out=[];let i=0;
  document.querySelectorAll(sel).forEach((el)=>{
    const r=el.getBoundingClientRect();const cs=getComputedStyle(el);
    if(!(r.width>0&&r.height>0)||cs.visibility==='hidden'||cs.display==='none')return;
    el.setAttribute('data-ubh-idx',String(i));
    const tag=el.tagName.toLowerCase();const type=el.getAttribute('type');
    const editable=(tag==='input'&&['button','submit','checkbox','radio','file','range','color','hidden'].indexOf(type||'text')<0)||tag==='textarea'||el.isContentEditable;
    const name=((el.getAttribute('aria-label')||el.textContent||el.getAttribute('placeholder')||el.getAttribute('name')||el.getAttribute('value')||'')+'').trim().replace(/\\s+/g,' ').slice(0,80);
    out.push({index:i,tag,role:el.getAttribute('role')||'',name,type,editable});i++;
  });
  return out;
})()`;

// Cheap layout/visual probe. Reads the RENDERED result (geometry + computed
// styles), so it catches a real slice of design/layout bugs with zero vision
// tokens. Every check is wrapped so a single weird node never breaks the probe;
// contrast is only judged on a FLAT background (gradients/images are left to the
// vision tier — "undecidable, needs pixel" — rather than guessed wrong).
const PROBE_JS = `(()=>{
  const issues=[];const vw=innerWidth,vh=innerHeight;
  const sel=(el)=>{try{if(el.id)return el.tagName.toLowerCase()+'#'+el.id;let p=el,parts=[];for(let d=0;d<3&&p&&p.nodeType===1;d++){let s=p.tagName.toLowerCase();const par=p.parentElement;if(par){const sib=[].slice.call(par.children).filter(c=>c.tagName===p.tagName);if(sib.length>1)s+=':nth-of-type('+(sib.indexOf(p)+1)+')';}parts.unshift(s);p=p.parentElement;}return parts.join('>');}catch(e){return (el.tagName||'?').toLowerCase();}};
  const lum=(r,g,b)=>{const a=[r,g,b].map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2];};
  const parse=(c)=>{const m=c&&c.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;const p=m[1].split(',').map(x=>parseFloat(x));return{r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1};};
  try{document.querySelectorAll('img').forEach(img=>{const src=(img.getAttribute('src')||'').trim();if(src&&img.complete&&img.naturalWidth===0)issues.push({rule:'broken-image',message:'Image failed to load: '+src.slice(0,120),selector:sel(img)});});}catch(e){}
  try{if(document.documentElement.scrollWidth>vw+2)issues.push({rule:'horizontal-overflow',message:'Page overflows horizontally ('+document.documentElement.scrollWidth+'px content vs '+vw+'px viewport)',selector:'html'});}catch(e){}
  try{document.querySelectorAll('a[href],button,input,select,textarea,[role="button"],[role="link"]').forEach(el=>{const cs=getComputedStyle(el);if(cs.display==='none'||cs.visibility==='hidden')return;const r=el.getBoundingClientRect();if(r.width===0||r.height===0){issues.push({rule:'zero-size-target',message:'Interactive element has zero size',selector:sel(el)});return;}if(r.right<0||r.bottom<0||r.left>vw||r.top>vh){issues.push({rule:'offscreen-target',message:'Interactive element rendered off-screen',selector:sel(el)});}else if(r.width<10||r.height<10){issues.push({rule:'tiny-target',message:'Interactive target is tiny ('+Math.round(r.width)+'x'+Math.round(r.height)+'px) — likely unclickable',selector:sel(el)});}});}catch(e){}
  try{let n=0;const tags=document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,span,a,button,label,li,td,th');for(let k=0;k<tags.length;k++){const el=tags[k];if(n++>400)break;const txt=(el.textContent||'').trim();if(txt.length<2)continue;const cs=getComputedStyle(el);if(cs.visibility==='hidden'||cs.display==='none')continue;const r=el.getBoundingClientRect();if(r.width<4||r.height<4)continue;const fg=parse(cs.color);if(!fg||fg.a<0.5)continue;let bgEl=el,bg=null;for(let d=0;d<6&&bgEl;d++){const bs=getComputedStyle(bgEl);if(bs.backgroundImage&&bs.backgroundImage!=='none'){bg='img';break;}const b=parse(bs.backgroundColor);if(b&&b.a>0.5){bg=b;break;}bgEl=bgEl.parentElement;}if(bg==='img')continue;if(!bg)bg={r:255,g:255,b:255,a:1};const L1=lum(fg.r,fg.g,fg.b)+0.05,L2=lum(bg.r,bg.g,bg.b)+0.05;const ratio=L1>L2?L1/L2:L2/L1;const fw=parseInt(cs.fontWeight)||400;const big=parseFloat(cs.fontSize)>=24||(parseFloat(cs.fontSize)>=18.66&&fw>=700);const min=big?3:4.5;if(ratio<min)issues.push({rule:'low-contrast',message:'Low text contrast '+ratio.toFixed(2)+':1 (needs '+min+':1): "'+txt.slice(0,40)+'"',selector:sel(el)});}}catch(e){}
  return issues;
})()`;
