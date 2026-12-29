/**
 * The one gate every ad tag request goes through (owner 2026-12-29).
 *
 * Google's, Meta's and TikTok's scripts read the full page address and keep
 * reporting on their own once loaded, and offer no complete switch for it. So
 * this runs in <head> before any of them and, for requests to their hosts:
 *   - sends nothing while adTagsOff() (any page not in AD_PAGES, staff, GPC, a
 *     secret in the address), at once, without a reload;
 *   - cuts the ?query and #hash off every address of our site, the page's and
 *     the referrer's (an ad click id is kept: the tags send it separately);
 *   - to Meta (and the gateway its pixel also reports to), only the events
 *     metaPixel.ts sends. Its own click, form and page-data events are switched
 *     off there; this holds whatever Meta changes on its side;
 *   - to TikTok, only page views and the hashed email and
 *     phone its script reads there. Never an address, a click or the text of a
 *     page. Anything it cannot read is not sent.
 * Requests to any other host are untouched.
 *
 * Plain JS in a string because it must run before the site's own scripts.
 */
import { AD_TAGS_OFF_JS } from '@/lib/internalVisitor'
import { AD_PAGES } from '@/lib/pageKinds'

export const META_EVENTS = ['PageView', 'CompleteRegistration']

export const AD_GUARD_JS = String.raw`(function(w){
if(w.ggAdGuard)return;w.ggAdGuard=1;
var AD=/(^|\.)(facebook\.com|facebook\.net|doubleclick\.net|googleadservices\.com|googletagmanager\.com|google-analytics\.com|analytics\.google\.com|googlesyndication\.com|tiktok\.com|tiktokw\.us|on\.aws|cloud\.run)$/;
var GOOGLE=/^\/(ccm|rmkt|pagead|measurement|g|td|gmp|ads)\//;
function off(l){${AD_TAGS_OFF_JS}return gi||(/(^|\.)tiktok/.test(l.hostname)&&${JSON.stringify(AD_PAGES)}.indexOf(gp)<0)}
function link(u){try{return new URL(String(u),w.location.href)}catch(e){return null}}
function isAd(l){return !!l&&(AD.test(l.hostname)||(/(^|\.)google\.[a-z.]+$/.test(l.hostname)&&GOOGLE.test(l.pathname)))}
var HOST='(?:(?:www\\.)?groundgoat\\.com|'+w.location.hostname.replace(/\./g,'\\.')+')(?![\\w.-])';
var CUT='(?:[?#]|%(?:25)?3F|%(?:25)?23)';
function rule(end){return new RegExp('(https?(?::\\/\\/|%(?:25)?3A%(?:25)?2F%(?:25)?2F)'+HOST+'(?:(?!'+CUT+')[^'+end+'])*)'+CUT+'[^'+end+']*','gi')}
var inUrl=rule('&;"\'\\s<>\\\\'),inJson=rule('"\\s<>\\\\');
// clean: an address or an encoded body. whole: JSON, or one plain value.
function whole(s){return s.replace(inJson,'$1')}
function clean(s){return /^\s*[\[{]/.test(s)?whole(s):s.replace(inUrl,'$1')}
// Meta: is this one of our own events? The name is in the address or the body.
var META=/(^|\.)facebook\.com$|\.on\.aws$|\.cloud\.run$/;
function ours(l,b){if(!META.test(l.hostname))return true;
var s=typeof b==='string'?b:'',n=l.searchParams.get('ev')||(b&&typeof b.get==='function'&&b.get('ev'))||(/"event_name"\s*:\s*"([^"]*)"/.exec(s)||/(?:^|&)ev=([^&]*)/.exec(s)||[])[1];
return ${JSON.stringify(META_EVENTS)}.indexOf(n)>=0}
// The body to send, or null: send nothing.
function body(l,b){
if(!ours(l,b))return null;
if(/(^|\.)tiktok/.test(l.hostname)){try{
var j=JSON.parse(b);if(j.event!=='Pageview'&&j.event!=='EnrichAM')return null;
var u=(j.context&&j.context.user)||{},k={};['anonymous_id','auto_email','auto_phone_number'].forEach(function(n){if(u[n])k[n]=u[n]});j.context.user=k;j.properties={};
return clean(JSON.stringify(j))}catch(e){return null}}
if(b==null)return b===null?undefined:b;
if(typeof b==='string')return clean(b);
if(b instanceof URLSearchParams||b instanceof FormData){var f=new b.constructor();b.forEach(function(v,k){f.append(k,typeof v==='string'?whole(v):v)});return f}
return null}
var beacon=w.navigator.sendBeacon;
if(beacon)w.navigator.sendBeacon=function(u,b){var l=link(u);if(!isAd(l))return beacon.apply(w.navigator,arguments);
if(off(l))return true;var c=body(l,b);return c===null?true:beacon.call(w.navigator,clean(l.href),c)};
var ask=w.fetch;
if(ask)w.fetch=function(i,o){var r=typeof Request!=='undefined'&&i instanceof Request,l=link(r?i.url:i);if(!isAd(l))return ask.apply(w,arguments);
var b=o&&o.body,c=off(l)||(r&&i.body)?null:(b==null&&!/tiktok/.test(l.hostname)&&ours(l)?undefined:body(l,b));
if(c===null)return Promise.resolve(new Response(null,{status:204}));
var n=Object.assign({},o);if(c!==undefined)n.body=c;return ask.call(w,r?new Request(clean(l.href),i):clean(l.href),n)};
var X=w.XMLHttpRequest&&w.XMLHttpRequest.prototype;
if(X){var open=X.open,send=X.send;
X.open=function(m,u){var l=link(u),a=[].slice.call(arguments);this.ggAd=isAd(l)?l:null;if(this.ggAd)a[1]=clean(l.href);return open.apply(this,a)};
X.send=function(b){if(!this.ggAd)return send.apply(this,arguments);if(off(this.ggAd))return;var c=body(this.ggAd,b);if(c!==null)send.call(this,c)}}
['HTMLImageElement','HTMLScriptElement','HTMLIFrameElement'].forEach(function(n){
var p=w[n]&&w[n].prototype,d=p&&Object.getOwnPropertyDescriptor(p,'src');if(!d||!d.set)return;
Object.defineProperty(p,'src',{configurable:true,enumerable:d.enumerable,get:d.get,set:function(v){
var l=link(v);if(!isAd(l))return d.set.call(this,v);
if(off(l)||(n==='HTMLImageElement'&&(/tiktok/.test(l.hostname)||!ours(l))))return;
var c=clean(l.href);d.set.call(this,c===l.href?v:c)}})});
var F=w.HTMLFormElement&&w.HTMLFormElement.prototype;
if(F){var submit=F.submit;F.submit=function(){var l=link(this.getAttribute('action'));if(isAd(l)){var ev=[].filter.call(this.elements,function(e){return e.name==='ev'})[0];
if(off(l)||!ours(l,ev&&'ev='+ev.value))return;
[].forEach.call(this.elements,function(e){if(typeof e.value==='string')e.value=whole(e.value)})}return submit.apply(this,arguments)}}
})(window);`
