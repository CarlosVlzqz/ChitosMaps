import 'reflect-metadata';
import { BadRequestException, Body, Controller, Delete, Get, Header, Headers,
  Inject, Param, Post, Query, UnauthorizedException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Places } from './places';

const keys = [process.env.TRIP_A, process.env.TRIP_B];
if (keys.some(k => !k || !/^[\w-]{16,128}$/.test(k)) || keys[0] === keys[1])
  throw Error('Set TRIP_A and TRIP_B to different random codes (16–128 letters, digits, _ or -).');

function identify(header?: string) {
  const id = keys.findIndex(key => header === 'Bearer ' + key);
  if (id < 0) throw new UnauthorizedException();
  return id;
}

type Point = { lat: number; lng: number };
type Fix = Point & { accuracy: number; at: number };
function point(body: Point) {
  if (!Number.isFinite(body?.lat) || !Number.isFinite(body?.lng) ||
      Math.abs(body.lat) > 90 || Math.abs(body.lng) > 180) throw new BadRequestException();
  return { lat: body.lat, lng: body.lng };
}

const live = new Map<number, Fix>();
setInterval(() => {
  for (const [id, fix] of live) if (Date.now() - fix.at >= 60000) live.delete(id);
}, 1000).unref();

@Controller('api')
export class Trips {
  constructor(@Inject('PLACES') private readonly places: Places) {}

  onApplicationShutdown() { return this.places.close(); }

  @Get('state')
  @Header('Cache-Control','no-store')
  async state(@Headers('authorization') auth: string, @Query('revision') revision?: string) {
    identify(auth);
    if (revision !== undefined && (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)))
      throw new BadRequestException();
    const pins = await this.places.list();
    const version = createHash('sha256').update(JSON.stringify(pins)).digest('hex');
    return {...this.location(auth), revision: version, places: revision === version ? undefined : pins};
  }

  @Get('location')
  @Header('Cache-Control','no-store')
  location(@Headers('authorization') auth: string) {
    const me = identify(auth);
    const other = live.get(1 - me);
    const now = Date.now();
    return { me, now, other: other && now - other.at < 60000 ? other : null };
  }

  @Post('places')
  add(@Headers('authorization') auth: string, @Body() body: Point & {name:string}) {
    identify(auth);
    const coords = point(body);
    const name = typeof body.name === 'string' && body.name.trim();
    if (!name || name.length > 80) throw new BadRequestException();
    return this.places.add({...coords, name, id: randomUUID()});
  }

  @Delete('places/:id')
  remove(@Headers('authorization') auth: string, @Param('id') id: string) {
    identify(auth);
    if (!/^[\w-]{1,128}$/.test(id)) throw new BadRequestException();
    return this.places.remove(id);
  }

  @Post('location')
  update(@Headers('authorization') auth: string, @Body() body: Point & {accuracy:number; at?:number}) {
    const me = identify(auth);
    const coords = point(body);
    if (!Number.isFinite(body.accuracy) || body.accuracy < 0) throw new BadRequestException();
    const now = Date.now();
    const at = body.at === undefined ? now : body.at;
    if (!Number.isSafeInteger(at) || at < now-30000 || at > now+5000) throw new BadRequestException();
    if ((live.get(me)?.at ?? 0) > at) return;
    live.set(me, {...coords, accuracy: body.accuracy, at: Math.min(at, now)});
  }

  @Delete('location')
  stop(@Headers('authorization') auth: string) {
    live.delete(identify(auth));
  }
}

