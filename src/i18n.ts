const script = typeof document !== 'undefined' && document.getElementById('translations');
const words: Record<string,string> = script ? JSON.parse(script.textContent!) : {};
export const locale = typeof document === 'undefined' ? 'en' : document.documentElement.lang;
export const homePath = locale === 'en' ? '/' : '/'+(locale==='zh-Hans'?'zh':locale.toLowerCase())+'/';
export function t(key:string, ...args:(string|number)[]) {
  const pattern = Object.hasOwn(words,key) ? words[key] : key;
  return pattern.replace(/\{(\d+)\}/g,(_,n)=>String(args[n]));
}
export function phrase(key:string, english:string,...args:(string|number)[]) {
  return words[key] ? t(key,...args) : english;
}
