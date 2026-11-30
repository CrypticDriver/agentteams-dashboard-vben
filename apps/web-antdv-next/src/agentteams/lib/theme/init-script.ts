import { THEME_SCOPE_SELECTOR, THEME_SCOPE_STYLE_ID } from './apply';
import { hostHslTokenPattern } from './color';

/**
 * Builds the inline <head> script that applies the persisted theme before
 * first paint (prevents flash / FOUC on reload).
 *
 * The script only depends on the localStorage format of `theme-store.ts`
 * (zustand persist envelope: {"state":{...},"version":N}).
 *
 * 嵌进宿主后，首帧不闪由 `ensureThemeInstalled()`（`@/components/theme/theme-provider`）
 * 在模块页面 setup 时同步应用一次来保证，本脚本不是必需的；宿主若想把主题标记提前
 * 到 `index.html`，可以内联它。与 `./apply` 同一套写法：
 *
 * - 不碰 `html.dark` / `data-theme` / `color-scheme`（归宿主偏好设置管）；
 * - 标记写在 `<html>` 上（`data-at-theme`、`high-contrast` / `warm` 类）；
 * - 自定义主题的变量写进 `html:root .at-root { … }` 这条受管规则。宿主的 HSL token
 *   用 CSS 相对色语法（`from <颜色> h s l`）交给浏览器换算，等 `applyTheme` 接手后
 *   换成算好的三元组。
 */

export function buildThemeInitScript(storageKey: string): string {
  // Written as a compact IIFE; keep it dependency-free and ES5-ish so it
  // runs before any framework code.
  return `(function(){try{
var KEY=${JSON.stringify(storageKey)};
var raw=window.localStorage.getItem(KEY);
var themeId='light';
var customs=[];
if(raw){var p=JSON.parse(raw);if(p&&p.state){themeId=p.state.themeId||'light';customs=p.state.customThemes||[];}}
if(themeId==='scheduled')themeId='light';
var resolved=themeId;
if(themeId==='system'){resolved=(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light';}
var root=document.documentElement;
root.setAttribute('data-at-theme',resolved);
var theme=null;
for(var i=0;i<customs.length;i++){if(customs[i].id===themeId){theme=customs[i];break;}}
root.classList.toggle('high-contrast',resolved==='high-contrast');
root.classList.toggle('warm',resolved==='warm');
if(theme){
var HOST=new RegExp(${JSON.stringify(hostHslTokenPattern())});
var TRIPLET=/^[\\d.+-]+(deg|grad|rad|turn)?[\\s,]+[\\d.]+%[\\s,]+[\\d.]+%(\\s*\\/\\s*[\\d.]+%?)?$/i;
var old=document.getElementById(${JSON.stringify(THEME_SCOPE_STYLE_ID)});
if(old&&old.parentNode)old.parentNode.removeChild(old);
var el=document.createElement('style');
el.id=${JSON.stringify(THEME_SCOPE_STYLE_ID)};
document.head.appendChild(el);
el.sheet.insertRule(${JSON.stringify(`${THEME_SCOPE_SELECTOR} {}`)},0);
var scope=el.sheet.cssRules[0].style;
var vars=theme.variables||{};
for(var k in vars){if(k.indexOf('--')===0&&typeof vars[k]==='string'){var v=vars[k].replace(/^\\s+|\\s+$/g,'');scope.setProperty(k,HOST.test(k)&&!TRIPLET.test(v)?'from '+v+' h s l':vars[k]);}}
if(typeof theme.radius==='number')scope.setProperty('--radius',theme.radius+'rem');
var scale=null;
if(typeof theme.fontSize==='number'){scale=theme.fontSize/16;root.setAttribute('data-at-font-scale',String(scale));scope.setProperty('--at-font-scale',String(scale));}
if(typeof theme.spacing==='number'||scale!==null){var sp=(typeof theme.spacing==='number'?theme.spacing:0.25)+'rem';scope.setProperty('--spacing',scale===null?sp:'calc('+sp+' * '+scale+')');}
var font=null;
if(theme.fontFamily==='system')font='ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
else if(theme.fontFamily==='serif')font='ui-serif, Georgia, Cambria, "Times New Roman", Times, serif';
else if(theme.fontFamily==='mono')font='ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, monospace';
if(font){scope.setProperty('font-family',font);scope.setProperty('--font-family',font);}
}
}catch(e){}})();`;
}
