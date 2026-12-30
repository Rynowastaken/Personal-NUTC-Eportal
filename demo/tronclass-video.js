// A local, silent simulation of the player contract used by production TronClass.
// It has no media URL, YouTube API or network capability.
export function installDemoVideoPlayer() {
  const state={PLAYING:1,PAUSED:2,ENDED:0};
  class DemoPlayer {
    constructor(slot,options={}) {
      this.slot=slot;this.events=options.events||{};this.seconds=0;this.timer=null;
      slot.className='demo-video-player';
      const label=document.createElement('div');label.className='demo-video-label';label.textContent='離線示範影片 · 不連線 YouTube';
      this.button=document.createElement('button');this.button.type='button';this.button.className='btn demo-video-play';this.button.textContent='播放';
      this.button.addEventListener('click',()=>this.timer?this.pauseVideo():this.playVideo());
      this.progress=document.createElement('progress');this.progress.className='demo-video-progress';this.progress.max=45;this.progress.value=0;this.progress.setAttribute('aria-label','示範影片播放進度');
      this.label=document.createElement('div');this.label.className='demo-video-time';this.update();
      slot.replaceChildren(label,this.button,this.progress,this.label);
    }
    update(){this.progress.value=this.seconds;this.label.textContent=`0:${String(this.seconds).padStart(2,'0')} / 0:45`;}
    playVideo(){if(this.timer)return;if(this.seconds>=45)this.seconds=0;this.button.textContent='暫停';this.timer=setInterval(()=>{this.seconds=Math.min(45,this.seconds+1);this.update();if(this.seconds>=45){this.pauseVideo();this.events.onStateChange?.({data:state.ENDED});}},1000);this.events.onStateChange?.({data:state.PLAYING});}
    pauseVideo(){if(this.timer!==null){clearInterval(this.timer);this.timer=null;this.button.textContent='播放';this.events.onStateChange?.({data:state.PAUSED});}}
    getCurrentTime(){return this.seconds;}
    destroy(){this.pauseVideo();this.slot.replaceChildren();}
  }
  window.YT={Player:DemoPlayer,PlayerState:state};
}
