// The Bluetooth module on the web: Web Bluetooth, which Chrome and Edge have.

import {moduleError} from 'crosstive/src/web';

import type {
  BluetoothPermission,
  BluetoothState,
  ChooseOptions,
  ChosenDevice,
  ConnectOptions,
  Disconnection,
  Service,
  ValueChange,
  ValueId,
} from '../src';
import type {Characteristic, Device, WebBluetooth} from './types';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Bluetooth', 'BluetoothError', code, fields);

const bluetooth = (): WebBluetooth | undefined => (navigator as {bluetooth?: WebBluetooth}).bluetooth;

function required(): WebBluetooth {
  const api = bluetooth();
  if (api === undefined) {
    throw error('unavailable');
  }
  return api;
}

const STANDARD = '-0000-1000-8000-00805f9b34fb';

/** The long UUID of a long or a short text. */
function long(text: string): string {
  const id = text.toLowerCase();
  return id.length === 4 ? `0000${id}${STANDARD}` : id.length === 8 ? id + STANDARD : id;
}

/** Short for the ones that the Bluetooth standard defines. */
function short(id: string): string {
  return id.endsWith(STANDARD) ? id.slice(0, -STANDARD.length).replace(/^0000/, '') : id;
}

/** Listeners of one event. */
function listeners<T>() {
  const set = new Set<(event: T) => void>();
  return {
    emit: (event: T) => set.forEach((listener) => listener(event)),
    add(listener: (event: T) => void): {remove(): void} {
      set.add(listener);
      return {remove: () => void set.delete(listener)};
    },
  };
}

const states = listeners<BluetoothState>();
const disconnections = listeners<Disconnection>();
const changes = listeners<ValueChange>();

export const onDisconnected = disconnections.add;
export const onValueChanged = changes.add;

export async function state(): Promise<BluetoothState> {
  const api = bluetooth();
  if (api === undefined) {
    return 'unavailable';
  }
  return (await api.getAvailability()) ? 'on' : 'off';
}

let isWatching = false;

export function onStateChanged(listener: (state: BluetoothState) => void): {remove(): void} {
  if (!isWatching) {
    isWatching = true;
    bluetooth()?.addEventListener('availabilitychanged', async () => states.emit(await state()));
  }
  return states.add(listener);
}

export async function requestPermission(): Promise<BluetoothPermission> {
  required();
  return 'granted';
}

/** The devices the user chose, and those that are connected with their values. */
const devices = new Map<string, Device>();
const connected = new Map<string, Map<string, Characteristic>>();

/** One `connect` that goes on. */
interface Attempt {
  id: string;
  isOver: boolean;
}

const attempts = new Set<Attempt>();

export async function chooseWeb({
  services,
  namePrefix,
  optionalServices,
}: ChooseOptions): Promise<ChosenDevice | null> {
  const api = required();
  const prefix = namePrefix ? {namePrefix} : {};
  const filters = services?.length
    ? services.map((service) => ({services: [long(service)], ...prefix}))
    : namePrefix
      ? [prefix]
      : undefined;
  const optional = [...(services ?? []), ...(optionalServices ?? [])].map(long);
  try {
    const device = await api.requestDevice(
      filters ? {filters, optionalServices: optional} : {acceptAllDevices: true, optionalServices: optional},
    );
    if (!devices.has(device.id)) {
      device.addEventListener('gattserverdisconnected', () => {
        if (connected.delete(device.id)) {
          disconnections.emit({device: device.id, message: 'The device ended the connection.'});
        }
      });
    }
    devices.set(device.id, device);
    return {id: device.id, name: device.name ?? null};
  } catch (thrown) {
    // The browser gives the same name to a closed list and to one that found nothing.
    if (thrown instanceof DOMException && thrown.name === 'NotFoundError') {
      return null;
    }
    // What the browser throws for a service that is not a UUID.
    if (thrown instanceof TypeError) {
      throw error('invalid-input', {message: thrown.message});
    }
    throw failure(thrown);
  }
}

function failure(thrown: unknown): Error {
  if (thrown instanceof DOMException) {
    if (thrown.name === 'SecurityError') {
      return error('permission-denied');
    }
    if (thrown.name === 'NetworkError' && /disconnected/i.test(thrown.message)) {
      return error('not-connected');
    }
  }
  return error('failed', {message: thrown instanceof Error ? thrown.message : String(thrown)});
}

export async function connect(id: string, options?: ConnectOptions | null): Promise<Service[]> {
  required();
  const device = devices.get(id);
  if (device === undefined) {
    throw error('not-found');
  }
  const attempt = {id, isOver: false};
  attempts.add(attempt);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    // Browsers take a longer time for none.
    const time = Math.min(options?.timeoutMs ?? 15_000, 2 ** 31 - 1);
    timer = setTimeout(() => reject(error('timed-out')), time);
  });
  try {
    return await Promise.race([open(device, attempt), late]);
  } catch (thrown) {
    attempt.isOver = true;
    letGo(device);
    throw typeof (thrown as {code?: unknown}).code === 'string' ? thrown : failure(thrown);
  } finally {
    attempts.delete(attempt);
    clearTimeout(timer);
  }
}

/** Disconnects a device, unless another `connect` got it or still tries. */
function letGo({id, gatt}: Device): void {
  if (!connected.has(id) && ![...attempts].some((it) => it.id === id && !it.isOver)) {
    gatt.disconnect();
  }
}

/** Tries until the device answers, as phones do. A browser tries only once. */
async function reach(device: Device, attempt: Attempt): ReturnType<Device['gatt']['connect']> {
  for (;;) {
    try {
      const server = await device.gatt.connect();
      if (!attempt.isOver) {
        return server;
      }
      letGo(device);
    } catch (thrown) {
      const isAway = thrown instanceof DOMException && thrown.name === 'NetworkError';
      if (!isAway && !attempt.isOver) {
        throw thrown;
      }
    }
    if (!attempt.isOver) {
      await new Promise((done) => setTimeout(done, 500));
    }
    if (attempt.isOver) {
      throw error('not-connected');
    }
  }
}

async function open(device: Device, attempt: Attempt): Promise<Service[]> {
  const server = await reach(device, attempt);
  const values = new Map<string, Characteristic>();
  const services: Service[] = [];
  for (const service of await server.getPrimaryServices().catch(none)) {
    const characteristics = await service.getCharacteristics().catch(none);
    for (const characteristic of characteristics) {
      values.set(`${service.uuid} ${characteristic.uuid}`, characteristic);
      characteristic.oncharacteristicvaluechanged = () => {
        // The browser tells it for a read too.
        if (watched.has(characteristic) && characteristic.value) {
          changes.emit({
            device: device.id,
            service: short(service.uuid),
            value: short(characteristic.uuid),
            data: bytesOf(characteristic.value),
          });
        }
      };
    }
    services.push({
      id: short(service.uuid),
      values: characteristics.map(({uuid, properties}) => ({
        id: short(uuid),
        readable: properties.read,
        writable: properties.write || properties.writeWithoutResponse,
        watchable: properties.notify || properties.indicate,
      })),
    });
  }
  connected.set(device.id, values);
  return services;
}

/** A device may offer nothing that the page named. */
function none(thrown: unknown): [] {
  if (thrown instanceof DOMException && thrown.name === 'NotFoundError') {
    return [];
  }
  throw thrown;
}

const watched = new Set<Characteristic>();

const bytesOf = ({buffer, byteOffset, byteLength}: DataView): ArrayBuffer =>
  buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer;

export async function disconnect(id: string): Promise<void> {
  connected.delete(id);
  for (const attempt of attempts) {
    attempt.isOver ||= attempt.id === id;
  }
  devices.get(id)?.gatt.disconnect();
}

function find({device, service, value}: ValueId, can: (it: Characteristic) => boolean): Characteristic {
  const values = connected.get(device);
  if (values === undefined) {
    throw error('not-connected');
  }
  const characteristic = values.get(`${long(service)} ${long(value)}`);
  if (characteristic === undefined || !can(characteristic)) {
    throw error('not-found');
  }
  return characteristic;
}

/** The browser takes one request at a time for each device. */
const turns = new Map<string, Promise<unknown>>();

async function ask<T>(device: string, request: () => Promise<T>): Promise<T> {
  const before = turns.get(device) ?? Promise.resolve();
  const answer = before.then(request, request);
  turns.set(device, answer);
  try {
    return await answer;
  } catch (thrown) {
    throw connected.has(device) ? failure(thrown) : error('not-connected');
  }
}

export async function read(value: ValueId): Promise<ArrayBuffer> {
  const characteristic = find(value, ({properties}) => properties.read);
  return bytesOf(await ask(value.device, () => characteristic.readValue()));
}

export async function write(
  value: ValueId,
  bytes: ArrayBuffer | ArrayBufferView<ArrayBuffer>,
): Promise<void> {
  const characteristic = find(value, ({properties}) => properties.write || properties.writeWithoutResponse);
  await ask(value.device, () =>
    characteristic.properties.write
      ? characteristic.writeValueWithResponse(bytes)
      : characteristic.writeValueWithoutResponse(bytes),
  );
}

export async function watch(value: ValueId): Promise<void> {
  const characteristic = find(value, ({properties}) => properties.notify || properties.indicate);
  watched.add(characteristic);
  await ask(value.device, () => characteristic.startNotifications());
}

export async function unwatch(value: ValueId): Promise<void> {
  const characteristic = find(value, ({properties}) => properties.notify || properties.indicate);
  await ask(value.device, () => characteristic.stopNotifications());
  watched.delete(characteristic);
}

/** The browser does not tell, and splits what is longer than the connection carries. */
export async function maxWriteLength(id: string): Promise<number> {
  if (!connected.has(id)) {
    throw error('not-connected');
  }
  return 512;
}
