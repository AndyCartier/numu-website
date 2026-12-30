import { SAVED_KEY } from '@/lib/tile-designer/saved'
import { STARTED_KEY } from '../intro/entry'

/** Keep the still tile for the default design, even when a saved default skips the intro. */
export const ownDesignScript = (defaultCode: string, direct: boolean) => `(function(){
  var tag=document.currentScript, own=/[?&]d=/.test(location.search), tool=${direct};
  try{if(localStorage.getItem(${JSON.stringify(STARTED_KEY)})==='1')tool=true}catch(e){}
  try{
    var s=JSON.parse(localStorage.getItem(${JSON.stringify(SAVED_KEY)}));
    if(s&&typeof s.d==='string'&&s.d)tool=true;
    if(s&&(s.d!==${JSON.stringify(defaultCode)}||s.step!=='shape'))own=true;
  }catch(e){}
  if(own)tag.setAttribute('data-own','');
  if(!tool)tag.setAttribute('data-intro','');
})()`
