'use strict';
const {Plugin,PluginSettingTab,Setting,Notice}=require('obsidian');
const os=require('node:os'),path=require('node:path');
const {createRequire}=require('node:module');
const {materializeRuntimeAssets}=require('./runtime-assets.cjs');
const {createObsidianRuntimeEntry,chosenPort}=require('./runtime-entry.cjs');
const embedded=__DEVMATE_RUNTIME_ASSETS__;
class RuntimeSettings extends PluginSettingTab{
  display(){
    const el=this.containerEl;el.empty();
    // A wrong directory or Node path stops the plugin before it has any other surface: say so here, where it is fixed.
    if(this.plugin.startupError)el.createEl('p',{cls:'devmate-setup-error',text:'DevMate could not start: '+this.plugin.startupError+' Correct it under Advanced below: a change applies as you leave the field.'});
    el.createEl('p',{text:'The shared runtime starts when you start it, or with Obsidian if you switch that on below.'});
    const toggle=(name,description,key,on=true)=>new Setting(el).setName(name).setDesc(description).addToggle(input=>input.setValue(on?this.plugin.settings[key]!==false:this.plugin.settings[key]===true).onChange(async value=>{this.plugin.settings[key]=value;await this.plugin.saveData(this.plugin.settings);}));
    toggle('Start the runtime with Obsidian','Start the shared DevMate runtime, a background process that keeps running after Obsidian closes, when Obsidian opens this vault, and start it again if it ends unexpectedly. A runtime you stopped stays stopped.','autoStart',false);
    toggle('Attach this vault automatically','While the runtime runs and this vault is a registered project, keep it attached, also after a runtime restart.','autoAttach');
    toggle('Share the active note and selection','Lets a connected model see which note is open and what is selected.','publishEditorContext');
    // Where the runtime is, the Node that starts it and its port are seldom changed: they are folded away (open where
    // they keep DevMate from starting), and a change applies as its field is left (the plugin takes up the runtime they
    // name; the one it used keeps running).
    const advanced=el.createEl('details',{cls:'devmate-advanced'});advanced.createEl('summary',{text:'Advanced'});
    if(this.plugin.startupError)advanced.setAttribute('open','');
    const applied=input=>input.inputEl?.addEventListener('change',()=>{void this.plugin.applyRuntimeSettings().then(()=>this.display());});
    const edit=(name,description,key,placeholder)=>new Setting(advanced).setName(name).setDesc(description).addText(input=>{input.setPlaceholder(placeholder).setValue(String(this.plugin.settings[key]||'')).onChange(async value=>{this.plugin.settings[key]=value.trim();await this.plugin.saveData(this.plugin.settings);});applied(input);});
    edit('Node.js executable','Node.js 24 or newer, installed on this computer. Leave empty to find it on PATH.','nodeCommandPath','node');
    edit('Instance directory','Where DevMate keeps its state, outside the vault. Editors and the command line that use the same directory share one runtime.','runtimeInstanceDirectory',path.join(os.homedir(),'.devmate','runtime'));
    // (Empty: no port of this plugin's own, and a start takes the port the runtime ran on last.)
    new Setting(advanced).setName('Local port').setDesc('A whole number from 1024 to 65535 (8788 too) for this plugin to start the runtime on. Left empty, a start from this plugin takes the port the runtime ran on last (8788 the first time). A runtime that is already running keeps its own port.').addText(input=>{input.setPlaceholder('8788').setValue(Number.isInteger(this.plugin.settings.runtimePort)?String(this.plugin.settings.runtimePort):'').onChange(async value=>{const text=value.trim(),port=/^\d+$/.test(text)?Number(text):NaN,valid=text===''||(Number.isInteger(port)&&port>=1024&&port<=65535);input.inputEl?.classList?.toggle('devmate-invalid',!valid);if(!valid)return;if(text==='')delete this.plugin.settings.runtimePort;else this.plugin.settings.runtimePort=port;await this.plugin.saveData(this.plugin.settings);});applied(input);});
  }
}
module.exports=class DevMateRuntimePlugin extends Plugin{
  async onload(){
    this.settings={nodeCommandPath:'',runtimeInstanceDirectory:'',autoStart:false,autoAttach:true,publishEditorContext:true,...await this.loadData()};
    this.startupError=null;
    // The settings tab comes first: it is the only place a bad instance directory can be corrected.
    this.addSettingTab(new RuntimeSettings(this.app,this));
    // Checking the runtime files takes a moment. Obsidian's own start does not wait for it.
    const workspace=this.app?.workspace;
    if(typeof workspace?.onLayoutReady==='function')workspace.onLayoutReady(()=>{this.started=this.start();});
    else await(this.started=this.start());
  }
  // The client of the runtime the settings name: its files put in its instance directory, and the host client of those.
  connect(){
    const chosen=String(this.settings.runtimeInstanceDirectory||'').trim();
    if(chosen&&!path.isAbsolute(chosen))throw new Error('The instance directory must be an absolute path: '+chosen);
    const instanceRoot=path.resolve(chosen||path.join(os.homedir(),'.devmate','runtime'));
    const runtimeRoot=materializeRuntimeAssets(instanceRoot,embedded);
    const requireRuntime=createRequire(path.join(runtimeRoot,'runtime','host-client.cjs'));
    const {createHostClient}=requireRuntime(path.join(runtimeRoot,'runtime','host-client.cjs'));
    this.connected=this.runtimePlace();
    return createHostClient({instanceRoot,nodePath:this.settings.nodeCommandPath,...(chosenPort(this.settings)!==undefined?{port:chosenPort(this.settings)}:{})});
  }
  runtimePlace(){return JSON.stringify([this.settings.runtimeInstanceDirectory||'',this.settings.nodeCommandPath||'',chosenPort(this.settings)??null]);}
  async start(){
    try{
      this.runtimeEntry=createObsidianRuntimeEntry(this,{client:this.connect()});
      await this.runtimeEntry.activate();
      this.settled();
    }catch(error){this.failed(error);}
  }
  // A change of the instance directory, the Node path or the port: taken up at once, by the entry that runs, or by a
  // start where there was none because the settings before kept it from starting. A field left as it was (or with a
  // port that is not one) changes nothing. One change at a time: one made while the one before is taken up waits for it,
  // so the runtime taken up last is the one the settings name last.
  applyRuntimeSettings(){return this.applying=(this.applying||Promise.resolve()).catch(()=>{}).then(()=>this.applyRuntimeSettingsNow());}
  async applyRuntimeSettingsNow(){
    await this.started;
    if(!this.runtimeEntry)return await(this.started=this.start());
    if(this.connected===this.runtimePlace())return;
    try{await this.runtimeEntry.rebind(this.connect());this.settled();}
    catch(error){this.failed(error);}
  }
  failed(error){
    this.startupError=['ENOTDIR','EACCES','ENOENT','EPERM','EROFS'].includes(error.code)?'The instance directory cannot be created or written ('+error.code+'): '+(error.path||this.settings.runtimeInstanceDirectory||'the default one')+'.'
      :String(error.message||error).replace(/\.?\s*$/,'.');
    (this.setupStatus||=this.addStatusBarItem()).setText('DevMate: setup error');
    this.setupNotice?.hide?.();
    this.setupNotice=new Notice('DevMate could not start: '+this.startupError+' Open Settings → DevMate to correct it.',0);
  }
  settled(){
    this.startupError=null;
    this.setupStatus?.remove?.();this.setupStatus=null;
    this.setupNotice?.hide?.();this.setupNotice=null;
  }
  onunload(){
    return Promise.resolve(this.started).then(()=>{
      const entry=this.runtimeEntry;this.runtimeEntry=null;
      this.setupNotice?.hide?.();this.setupNotice=null;
      return entry?.deactivate().catch(error=>new Notice('DevMate detach: '+error.message));
    });
  }
};
