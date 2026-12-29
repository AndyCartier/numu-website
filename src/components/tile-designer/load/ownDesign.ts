import { SAVED_KEY } from '@/lib/tile-designer/saved'

/** Marks its own script tag when the visitor arrives with a shared (?d=) or saved design. Runs before the first paint. */
export const ownDesignScript = (defaultCode: string) => `(function(){var o=/[?&]d=/.test(location.search);try{var s=JSON.parse(localStorage.getItem(${JSON.stringify(SAVED_KEY)}));if(s&&(s.d!==${JSON.stringify(defaultCode)}||s.step!=='shape'))o=true}catch(e){}if(o)document.currentScript.setAttribute('data-own','')})()`
