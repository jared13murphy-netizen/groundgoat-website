import { AD_TAGS_OFF_JS } from '@/lib/internalVisitor'
import { AD_GUARD_JS } from '@/lib/adGuard'

export const GTM_ID = 'GTM-M6FXC226'

// Google's official snippet, unchanged but for ggAdLoaded, run only when this browser is not
// Ground Goat staff (owner 2026-11-20) and the page is one with ad tags (rules
// in src/lib/internalVisitor.ts); adPageReady() calls it again on the next
// page. The guard goes first, before any ad tag. Runs from <head>, or from
// mayTrack() (adEvents.ts) on a page the server sent without our <head>.
export const GTM_HEAD_SNIPPET = `${AD_GUARD_JS}
(window.ggLoadGtm=function(){if(window.ggGtm)return;${AD_TAGS_OFF_JS}if(gi)return;window.ggGtm=1;
(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.onload=function(){w.ggAdLoaded&&w.ggAdLoaded()};j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${GTM_ID}');
})();`
