import { Component, OnInit } from '@angular/core';
import {platform} from './runtime';
import {Access, Fix} from './platform';
import {Point, Place, State, TripApi, Unauthorized, parseState, radii} from './trip';
import {mapPins, MapTab, osmTiles} from './map-style';
import * as L from 'leaflet';
import { meters, arrivals, nearest, coordinates } from './geo.mjs';

import {searchPlaces, Result} from './search';

@Component({selector:'trip-map',standalone:true,templateUrl:'./map.html'})
export class TripMap implements OnInit {
  map!: L.Map;
  pins = L.layerGroup();
  private readonly pinIcon = L.divIcon({className:'saved-pin',iconSize:[44,44],iconAnchor:[22,33]});
  people = L.layerGroup();
  draft?: L.LatLng;
  marker?: L.CircleMarker;
  saving = false;
  pinError = '';
  private readonly api = new TripApi(platform);
  private key = '';
  private checkedPlaces = 0;
  private checkedLocation = 0;
  private initialized = false;
  closing = false;
  readonly native = platform.name !== 'web';
  access: Access = {location:'unavailable', notifications:'unavailable'};
  readonly radii = radii;
  radius = 500;
  cacheError = '';
  offline = !navigator.onLine;
  restoring = true;
  state?: State;
  mine?: Fix;
  alarms = false;
  sharing = false;
  error = '';
  gps = '';
  alert = '';
  inside = new Set<string>();
  audio?: AudioContext;
  private unwatch?: () => void;
  private watchVersion = 0;
  lastPost = 0;
  pending = false;
  revision = 0;
  autoFrame = true;
  tab: MapTab = 'Pins';
  expanded = false;
  selected = '';
  draftName = '';
  query = '';
  searching = false;
  results: Result[] = [];
  status = '';
  controller?: AbortController;
  swipeY = 0;
  readonly abs = Math.abs;
  readonly fallback = L.latLng(19.4326,-99.1332);

  get sorted() { return nearest(this.state?.places ?? [],this.mine ?? this.fallback); }
  get matches() {
    const q = this.query.trim().toLowerCase();
    return this.sorted.filter(p=>p.name.toLowerCase().includes(q));
  }
  get visiblePins() {
    const pins = this.sorted;
    if (this.expanded) return pins;
    const selected = pins.find(p=>p.id===this.selected);
    return selected ? [selected] : pins.slice(0,2);
  }

  frame() {
    const origin = this.mine ?? this.fallback;
    const points = this.sorted.slice(0,3).map(p=>L.latLng(p));
    if (this.mine || !points.length) points.push(L.latLng(origin));
    const bounds = L.latLngBounds(points);
    const height = this.map.getSize().y;
    this.map.fitBounds(bounds,{paddingTopLeft:[42,Math.min(100,height*.2)],
      paddingBottomRight:[42,Math.min(270,height*.48)],maxZoom:16,animate:false});
  }

  private showLayers(tab:MapTab, selection='') {
    if (this.tab===tab && this.selected===selection) return;
    const switched = this.tab!==tab;
    this.tab = tab;
    this.selected = selection;
    this.drawPins();
    if (switched) this.drawPeople();
  }

  open(tab:MapTab) {
    if (this.saving) return;
    this.cancel();
    this.resetSearch();
    if (tab==='Pins') {
      this.expanded = this.tab==='Pins' && !this.expanded;
      this.autoFrame = !this.mine;
      this.frame();
    } else this.expanded = true;
    this.showLayers(tab);
    if (tab!=='Pins') void this.permissions();
    if (tab==='Find' && navigator.onLine && !this.pending) void this.refresh(true);
    document.querySelector('aside')?.scrollTo(0,0);
  }

  resizeSheet(expand:boolean) {
    if (this.tab!=='Pins' && !expand) this.showLayers('Pins');
    this.expanded = expand;
    document.querySelector('aside')?.scrollTo(0,0);
  }

  selectPin(p:Place) {
    if (this.saving) return;
    this.cancel();
    this.resetSearch();
    this.showLayers('Pins',p.id);
    this.expanded=false;
    this.focus(p);
  }

  resetSearch(value='') {
    this.controller?.abort();
    this.query=value;
    this.results=[];
    this.status='';
    this.searching=false;
  }

  async search() {
    const q = this.query.trim();
    if (!q || this.saving) return;
    this.resetSearch(q);
    const point = coordinates(q);
    if (point===null) {
      this.status='Latitude must be within ±90 and longitude within ±180.';
      return;
    }
    if (point) return this.previewResult({...point,name:'',address:''});
    this.searching=true;
    const controller = this.controller = new AbortController();
    try {
      const results = await searchPlaces(q,this.mine ?? this.map.getCenter(),
        AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]));
      if (controller.signal.aborted) return;
      this.results=results;
      if (!results.length) this.status='No new places found. Try a more specific address.';
    } catch {
      if (!controller.signal.aborted) this.status='Search unavailable. Try coordinates or hold the map to drop a pin.';
    } finally {
      if (!controller.signal.aborted) this.searching=false;
    }
  }

  previewResult(p:Result) {
    this.focus(p);
    this.placePin(L.latLng(p.lat,p.lng));
    this.draftName=p.name.slice(0,80);
  }

  expire = 0;

  ngOnInit() {
    this.map = L.map('map',{zoomControl:false}).setView(this.fallback,13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',osmTiles).addTo(this.map);

    this.pins.addTo(this.map);
    this.people.addTo(this.map);
    this.map.on('dragstart zoomstart',()=>this.autoFrame=false);
    this.map.on('contextmenu',e=>this.placePin(e.latlng));
    this.map.on('click',e=>{
      if (this.draft) this.placePin(e.latlng);
      else {
        this.resetSearch();
        this.showLayers('Pins');
        this.resizeSheet(false);
      }
    });
    new ResizeObserver(()=>this.map.invalidateSize()).observe(this.map.getContainer());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (this.alarms) void this.keepAwake();
      if (this.state) void this.permissions();
      if (this.state && !this.pending) void this.refresh();
    });
    window.addEventListener('offline', () => { this.offline = true; });
    window.addEventListener('online', () => {
      if (!this.state) this.offline = false;
      else if (!this.pending && !document.hidden) void this.refresh();
    });
    void this.restore();
    setInterval(()=>{
      if (document.hidden || this.closing) return;
      const now = Date.now();
      if (this.state && !this.pending && navigator.onLine) {
        if (now-this.checkedPlaces >= 60000) void this.refresh();
        else if (now-this.checkedLocation >= (this.tab==='Find' ? 5000 : 30000)) void this.refresh(true);
      }
      if (this.mine && now-this.mine.at > 30000) {
        this.mine = undefined;
        this.gps = 'Waiting for a fresh GPS fix…';
        this.drawPeople();
      }
    },5000);
  }

  async permissions(request?: keyof Access) {
    try { this.access = await platform.permissions(request); }
    catch { this.access = {location:'unavailable', notifications:'unavailable'}; }
  }

  private async restore() {
    try {
      const saved = await this.api.restore();
      if (!saved) return;
      this.key = saved.code;
      if (saved.pins) {
        if (saved.selection && saved.pins.places.some(p=>p.id===saved.selection?.destination.id)) {
          this.target = saved.selection.destination.id;
          this.radius = saved.selection.radius;
        }
        this.applyState({...saved.pins, other:null, now:Date.now()}, 0);
        this.offline = true;
      }
      await this.refresh();
    } catch {
      this.cacheError = 'Device storage unavailable. Unlock your phone or sign in again.';
    } finally { this.restoring = false; }
  }

  login(code:string) {
    if (this.pending || this.restoring || this.closing) return;
    this.key = code.trim();
    void this.refresh();
  }

  private async refresh(locationOnly=false) {
    if (this.closing) return;
    if (!navigator.onLine) {
      this.offline = true;
      if (!this.state) this.error = 'Connect to sign in.';
      return;
    }
    this.pending = true;
    const version = ++this.revision;
    const started = this.checkedLocation = Date.now();
    if (!locationOnly) this.checkedPlaces = started;
    try {
      const revision = this.state?.revision;
      const path = locationOnly ? 'location' : 'state'+(revision ? '?revision='+revision : '');
      const result: unknown = await (await this.api.request(this.key,path)).json();
      if (version!==this.revision) return;
      const next = parseState(result,this.state,locationOnly);
      if (!locationOnly) {
        this.offline = false;
        this.error = '';
        if (!this.state || this.cacheError || next.places !== this.state.places) {
          const login = !this.state;
          try {
            await this.api.cache(next,login ? this.key : undefined);
            this.cacheError = '';
          } catch {
            this.cacheError = 'Could not save the local cache.';
          }
          if (version!==this.revision) return;
        }
      }
      if (this.sync==='Partner update unavailable') this.sync = '';
      this.applyState(next, Date.now()-started);
    } catch(e) {
      if (version!==this.revision) return;
      if (e instanceof Unauthorized) {
        if (this.state || this.restoring) await this.logout(false);
        else this.error = e.message;
      } else if (!locationOnly || !navigator.onLine) {
        this.offline = true;
        this.error = 'Sync unavailable · saved places are read-only';
      } else this.sync = 'Partner update unavailable';
    } finally { if (version===this.revision) this.pending = false; }
  }

  private applyState(next: State, elapsed: number) {
    const changed = this.state?.places !== next.places;
    this.state = next;
    if (!this.initialized) {
      this.initialized = true;
      if (next.places.length && this.autoFrame) {
        this.frame();
        this.autoFrame = true;
      }
      void this.start();
    }
    clearTimeout(this.expire);
    if (next.other) this.expire = window.setTimeout(()=>{
      next.other = null;
      this.drawPeople();
    },60000-(next.now-next.other.at)-elapsed);
    if (changed) {
      if (this.selected && !next.places.some(p=>p.id===this.selected)) this.selected = '';
      if (this.target && !next.places.some(p=>p.id===this.target)) {
        this.target = '';
        this.stopAlarm();
        this.saveAlarm();
        this.alarmNotice = 'Alarm destination was removed.';
      }
      this.drawPins();
      this.check();
    }
    this.drawPeople();
  }

  placePin(position:L.LatLng) {
    if (!this.state || this.saving || this.offline) return;
    this.autoFrame=false;
    this.resetSearch();
    this.expanded=false;
    this.showLayers('Pins');
    this.pins.clearLayers();
    this.marker?.remove();
    this.draft = position.wrap();
    this.marker = L.circleMarker(position,{
      radius:10,color:'#fff',fillColor:'#326653',fillOpacity:1,interactive:false
    }).addTo(this.map);
    document.querySelector('aside')?.scrollTo(0,0);
    this.map.panInside(position,{paddingTopLeft:[35,45],paddingBottomRight:[35,Math.min(260,this.map.getSize().y*.5)],animate:false});
  }

  cancel() {
    this.pinError = '';
    if (!this.draft) return;
    this.marker?.remove();
    this.draft = undefined;
    this.draftName='';
    this.drawPins();
  }

  async change(id:string,name='') {
    if (!navigator.onLine || this.offline || this.saving || (!id && (!this.draft || !name.trim()))) return;
    if (id && !confirm('Remove this place for both of you?')) return;
    this.saving = true;
    this.pinError = '';
    try {
      if (id) await this.api.request(this.key,'places/'+id,'DELETE');
      else {
        await this.api.request(this.key,'places','POST',{...this.draft,name:name.trim()});
        this.cancel();
      }
      await this.refresh();
    } catch {
      this.pinError = 'Could not update places. Check your connection and try again.';
    } finally {
      this.saving = false;
    }
  }

  focus(p:Point) {
    this.autoFrame=false;
    const offset = Math.min(85,this.map.getSize().y*.12);
    this.map.setView(this.map.unproject(this.map.project(p,16).add([0,offset]),16),16,{animate:false});
  }

  drawPins() {
    this.pins.clearLayers();
    for (const p of mapPins(this.state?.places ?? [],this.tab,this.target,!!this.draft)) {
      const destination = this.tab==='Alarm';
      if (destination) {
        L.circle(p,{radius:this.radius,color:'#b98039',dashArray:'6 5',weight:2,
          fillColor:'#d9a35f',fillOpacity:.12,interactive:false}).addTo(this.pins);
      }
      const selected = destination || this.selected===p.id;
      const pin = L.marker(p,{icon:this.pinIcon,zIndexOffset:selected ? 1000 : 0})
        .on('click',()=>this.selectPin(p)).addTo(this.pins);
      pin.getElement()?.setAttribute('aria-label',p.name);
      const label = document.createElement('span');
      label.textContent = p.name;
      pin.bindTooltip(label,{permanent:selected,direction:'top',offset:[0,-29],className:'pin-name'});
    }
  }

  drawPeople() {
    this.people.clearLayers();
    const dot = (p:Fix,color:string,title:string)=>{
      const finding = this.tab==='Find';
      if (finding) L.circle(p,{radius:p.accuracy,color,weight:1,interactive:false}).addTo(this.people);
      L.circleMarker(p,{radius:9,color:'white',fillColor:color,fillOpacity:1})
        .bindTooltip(title,{permanent:finding,direction:'bottom'}).addTo(this.people);
    };
    if (this.mine) dot(this.mine,'#146beb','You');
    if (this.state?.other) dot(this.state.other,'#843cd1','Partner');
  }

  locate() {
    this.resizeSheet(false);
    if (this.mine) this.focus(this.mine);
    else this.start(true);
  }

  private stopWatching() {
    this.watchVersion++;
    this.unwatch?.();
    this.unwatch = undefined;
  }

  async start(center=false) {
    if (center) this.autoFrame=true;
    this.stopWatching();
    const version = this.watchVersion;
    this.gps = 'Finding your location…';
    const fail = (denied:boolean) => {
      if (version!==this.watchVersion) return;
      this.gps = denied ? 'Location permission denied.' : 'Waiting for GPS · monitoring unavailable';
      void this.permissions();
      if (denied) {
        this.stopWatching();
        if (this.sharing) this.toggleShare();
        this.stopAlarm();
      }
    };
    try {
      const stop = await platform.watch(fix => {
        if (version!==this.watchVersion || !Number.isFinite(fix.at) ||
            Date.now()-fix.at>30000 || fix.at>Date.now()+5000 || !Number.isFinite(fix.accuracy) ||
            fix.accuracy<0 || !Number.isFinite(fix.lat) || Math.abs(fix.lat)>90 ||
            !Number.isFinite(fix.lng) || Math.abs(fix.lng)>180) return;
        this.mine = fix;
        this.gps = 'GPS ±'+Math.round(fix.accuracy)+' m';
        if (this.autoFrame) {
          this.autoFrame=false;
          if (center) this.focus(fix);
          else this.frame();
        }
        this.drawPeople();
        this.check();
        if (this.sharing && Date.now()-this.lastPost>=3000) {
          this.lastPost = Date.now();
          void this.publish(fix);
        }
      }, fail);
      if (version!==this.watchVersion) stop();
      else this.unwatch = stop;
    } catch {
      if (version!==this.watchVersion) return;
      this.stopWatching();
      if (this.sharing) this.toggleShare();
      this.stopAlarm();
      this.gps = 'Location unavailable. Check permissions and GPS access.';
      void this.permissions();
    }
  }

  sync = '';
  queue = Promise.resolve();
  publish(fix?:Fix) {
    this.queue = this.queue.then(async()=>{
      if (fix && (!this.sharing || Date.now()-fix.at>30000)) return;
      try {
        await this.api.request(this.key,'location',fix?'POST':'DELETE',
          fix ? {...fix,at:Math.floor(fix.at)} : undefined);
        this.sync = '';
      } catch {
        this.sync = fix?'Location upload failed.':'Could not clear location. It expires automatically.';
      }
    });
    return this.queue;
  }

  toggleShare() {
    this.sharing = !this.sharing;
    if (this.sharing) {
      this.lastPost = 0;
      this.start();
    } else void this.publish();
  }

  saveAlarm() {
    const destination = this.state?.places.find(p=>p.id===this.target);
    if (this.tab==='Alarm') this.drawPins();
    this.alarmNotice = '';
    void this.api.configure(destination ? {destination,radius:this.radius} : undefined)
      .catch(()=>this.alarmNotice='Could not save alarm settings.');
  }

  target = '';
  alarmNotice = '';
  soundNotice = '';
  testing = false;
  wake?: WakeLockSentinel;
  requestingWake = false;

  async keepAwake() {
    if (!navigator.wakeLock || this.requestingWake || (this.wake && !this.wake.released)) return;
    this.requestingWake = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!this.alarms) await lock.release();
      else this.wake = lock;
    } catch {
      this.wake = undefined;
    } finally { this.requestingWake = false; }
  }

  prepareAudio() {
    this.soundNotice = '';
    try {
      this.audio ??= new AudioContext();
      void this.audio.resume().catch(()=>this.warnSound());
    } catch { this.warnSound(); }
  }

  warnSound() {
    this.soundNotice = 'Sound unavailable. Check browser audio permissions and test again.';
  }

  stopAlarm() {
    this.alarms = false;
    this.inside.clear();
    this.dismiss();
    void this.wake?.release();
    this.wake = undefined;

  }

  toggleAlarm() {
    if (this.alarms) return this.stopAlarm();
    if (!this.target || !this.state?.places.some(p=>p.id===this.target)) return;
    this.saveAlarm();
    this.alarms = true;
    this.prepareAudio();
    this.start();
    if (this.alarms) {
      void this.keepAwake();
      this.check();
    }
  }

  testAlarm() {
    this.prepareAudio();
    this.testing = true;
    this.alert = 'Check your volume and vibration';
    this.repeat();
  }

  timer = 0;
  dismiss() {
    clearInterval(this.timer);
    this.timer = 0;
    this.testing = false;
    this.alert = '';
    navigator.vibrate?.(0);
  }

  repeat() {
    if (!this.timer) this.timer = window.setInterval(()=>this.ring(),1500);
    this.ring();
  }

  ring() {
    navigator.vibrate?.([400,200,400]);
    const ctx = this.audio;
    if (!ctx) return;
    if (ctx.state !== 'running') {
      const timer = this.timer;
      void ctx.resume().then(()=>{
        if (timer === this.timer && timer && ctx.state === 'running') this.playTone(ctx);
      }).catch(()=>this.warnSound());
      return;
    }
    this.playTone(ctx);
  }

  playTone(ctx:AudioContext) {
    try {
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = .24;
      tone.frequency.value = 880;
      tone.connect(gain).connect(ctx.destination);
      tone.start();
      tone.stop(ctx.currentTime+.55);
    } catch { this.warnSound(); }
  }

  check() {
    if (!this.alarms || !this.mine || !this.state) return;
    const hits = arrivals(this.inside,this.state.places,this.target,this.mine,Date.now(),this.radius);
    if (!hits.length) return;
    if (this.testing) this.dismiss();
    this.alert = [this.alert,...hits].filter(Boolean).join(', ');
    this.repeat();
  }

  distance(p:Point) {
    if (!this.mine) return '';
    const d = meters(this.mine,p);
    return d<1000 ? Math.round(d)+' m' : (d/1000).toFixed(1)+' km';
  }
  async logout(revoke=true) {
    this.closing = true;
    this.pending = false;
    this.error = '';
    this.resetSearch();
    this.cancel();
    this.revision++;
    this.sharing = false;
    this.stopWatching();
    this.stopAlarm();
    this.state = undefined;
    this.pins.clearLayers();
    this.people.clearLayers();
    this.map.setView(this.fallback,13,{animate:false});
    this.mine = undefined;
    const removal = revoke ? this.publish() : Promise.resolve();
    try {
      await this.api.clear();
      await removal;
      location.reload();
    } catch {
      this.error = 'Could not clear device storage. Retry logout.';
    }
  }
}
